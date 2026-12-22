import {
  furnitureFootprint,
  tileIndex,
  type FloorKind,
  type FurnitureInstance,
  type FurnitureKind,
  type OfficeMapData,
  type TilePos,
  type WallKind,
  type ZoneDef,
} from '@vo/shared';
import type { FurnitureGhost, MapPointerEvent } from '@vo/game';
import { applyEdit, type MapEdit, type Rotation } from './edits';
import { createHistory, push, redo, undo, type History } from './history';

/**
 * O editor inteiro como um valor (puro): o mapa com o desfazer, a ferramenta na mão e o gesto em
 * andamento. A tela mostra este estado e manda ações; o motor só desenha.
 */

export type EditorTab = 'floor' | 'walls' | 'furniture' | 'zones';
export type FloorTool = FloorKind | 'erase' | 'spawn';
export type WallTool = WallKind | 'erase';
export type ZoneTool = 'paint' | 'erase';

type Gesture =
  /** Pincelada: `draft` é o mapa como ficaria se o botão soltasse agora. */
  | { type: 'stroke'; draft: OfficeMapData; corner: TilePos | null }
  /** Móvel arrastado; `from` é o tile onde o ponteiro o agarrou. */
  | { type: 'drag'; item: FurnitureInstance; from: TilePos | null; to: FurnitureInstance };

export interface EditorState {
  history: History<OfficeMapData>;
  /** O mapa como está no servidor, na versão `baseVersion`. */
  saved: OfficeMapData;
  baseVersion: number;
  tab: EditorTab;
  floorTool: FloorTool;
  wallTool: WallTool;
  /** Móvel da paleta que segue o ponteiro. */
  placing: FurnitureKind | null;
  rotation: Rotation;
  selectedId: string | null;
  zoneId: string | null;
  zoneTool: ZoneTool;
  pointer: TilePos | null;
  gesture: Gesture | null;
  /** Aviso passageiro (por que a edição não valeu). Um objeto novo a cada vez, mesmo com o mesmo texto. */
  message: { text: string } | null;
}

export type EditorAction =
  | { type: 'pointer'; event: MapPointerEvent }
  | { type: 'tab'; tab: EditorTab }
  | { type: 'floor-tool'; tool: FloorTool }
  | { type: 'wall-tool'; tool: WallTool }
  | { type: 'place-kind'; kind: FurnitureKind }
  | { type: 'rotate' }
  | { type: 'delete' }
  | { type: 'escape' }
  | { type: 'undo' }
  | { type: 'redo' }
  | { type: 'select-zone'; zoneId: string }
  | { type: 'zone-tool'; tool: ZoneTool }
  | { type: 'create-zone'; zone: Omit<ZoneDef, 'tiles'> }
  | { type: 'edit-zone'; zone: Omit<ZoneDef, 'tiles'> }
  | { type: 'delete-zone' }
  | { type: 'dismiss' }
  | { type: 'saved'; map: OfficeMapData; version: number }
  | { type: 'load'; map: OfficeMapData; version: number; notice?: string };

export function createEditorState(map: OfficeMapData, version: number): EditorState {
  return {
    history: createHistory(map),
    saved: map,
    baseVersion: version,
    tab: 'floor',
    floorTool: 'wood',
    wallTool: 'plaster',
    placing: null,
    rotation: 0,
    selectedId: null,
    zoneId: null,
    zoneTool: 'paint',
    pointer: null,
    gesture: null,
    message: null,
  };
}

/** O mapa na tela, com a pincelada em andamento. */
export function currentMap(state: EditorState): OfficeMapData {
  return state.gesture?.type === 'stroke' ? state.gesture.draft : state.history.present;
}

export function isDirty(state: EditorState): boolean {
  return !sameMap(currentMap(state), state.saved);
}

export function selectedFurniture(state: EditorState): FurnitureInstance | null {
  return state.history.present.furniture.find((f) => f.id === state.selectedId) ?? null;
}

export function selectedZone(state: EditorState): ZoneDef | null {
  return currentMap(state).zones.find((zone) => zone.id === state.zoneId) ?? null;
}

/** O móvel que acompanha o ponteiro: o da paleta ou o que está sendo arrastado. */
export function ghostOf(
  state: Pick<EditorState, 'gesture' | 'placing' | 'pointer' | 'rotation' | 'history'>,
): FurnitureGhost | null {
  const { gesture, placing, pointer, rotation } = state;
  const map = state.history.present;
  if (gesture?.type === 'drag') {
    const { item, to } = gesture;
    if (samePlace(item, to)) return null;
    const { kind, x, y } = to;
    const fits = !('refused' in applyEdit(map, moveTo(to)));
    return { kind, x, y, rotation: to.rotation, fits, movingId: item.id };
  }
  if (!placing || !pointer) return null;
  const place = { kind: placing, ...pointer, rotation };
  const fits = !('refused' in applyEdit(map, { type: 'place', ...place }));
  return { ...place, fits, movingId: null };
}

export function reduceEditor(state: EditorState, action: EditorAction): EditorState {
  switch (action.type) {
    case 'pointer':
      return reducePointer(state, action.event);
    case 'tab':
      if (action.tab === state.tab) return state;
      return { ...state, ...HANDS_FREE, tab: action.tab };
    case 'floor-tool':
      return { ...state, floorTool: action.tool, gesture: null };
    case 'wall-tool':
      return { ...state, wallTool: action.tool, gesture: null };
    case 'place-kind': {
      const placing = action.kind === state.placing ? null : action.kind;
      return { ...state, ...HANDS_FREE, placing };
    }
    case 'rotate':
      return rotate(state);
    case 'delete':
      if (!selectedFurniture(state)) return state;
      return commit({ ...state, ...HANDS_FREE }, { type: 'remove', id: state.selectedId! });
    case 'escape':
      if (state.gesture) return { ...state, gesture: null };
      if (state.placing) return { ...state, placing: null };
      return state.selectedId ? { ...state, selectedId: null } : state;
    case 'undo':
    case 'redo':
      if (state.gesture) return { ...state, gesture: null };
      return {
        ...state,
        history: action.type === 'undo' ? undo(state.history) : redo(state.history),
        message: null,
      };
    case 'select-zone':
      return { ...state, zoneId: action.zoneId, zoneTool: 'paint', gesture: null };
    case 'zone-tool':
      return { ...state, zoneTool: action.tool, gesture: null };
    case 'create-zone': {
      const next = commit({ ...state, gesture: null }, { type: 'zone', zone: action.zone });
      return next.message ? next : { ...next, zoneId: action.zone.id, zoneTool: 'paint' };
    }
    case 'edit-zone':
      return commit({ ...state, gesture: null }, { type: 'zone', zone: action.zone });
    case 'delete-zone':
      if (!state.zoneId) return state;
      return commit(
        { ...state, gesture: null, zoneId: null },
        { type: 'remove-zone', zoneId: state.zoneId },
      );
    case 'dismiss':
      return state.message ? { ...state, message: null } : state;
    case 'saved':
      return { ...state, saved: action.map, baseVersion: action.version };
    case 'load':
      return {
        ...state,
        ...HANDS_FREE,
        history: createHistory(action.map),
        saved: action.map,
        baseVersion: action.version,
        message: action.notice ? { text: action.notice } : null,
      };
  }
}

/** Nada na mão nem selecionado. */
const HANDS_FREE = { placing: null, selectedId: null, gesture: null, message: null } as const;

/** Uma edição que já é um passo inteiro. */
function commit(state: EditorState, edit: MapEdit): EditorState {
  const result = applyEdit(state.history.present, edit);
  if ('refused' in result) return { ...state, message: { text: result.refused } };
  return { ...state, history: push(state.history, result.map), message: null };
}

// ------------------------------------------------------------------ ponteiro

function reducePointer(before: EditorState, event: MapPointerEvent): EditorState {
  const { phase, tile } = event;
  const moved = before.pointer?.x !== tile?.x || before.pointer?.y !== tile?.y;
  const state = moved ? { ...before, pointer: tile } : before;
  switch (phase) {
    case 'down':
      return pointerDown({ ...state, gesture: null, message: null }, event);
    case 'move':
      return pointerMove(state, event);
    case 'up':
      return pointerUp(state);
    case 'cancel':
      return state.gesture ? { ...state, gesture: null } : state;
  }
}

function pointerDown(state: EditorState, event: MapPointerEvent): EditorState {
  const { tile, shiftKey } = event;
  if (state.tab === 'furniture') return pressFurniture(state, event);
  if (!tile) return state;
  if (state.tab === 'floor' && state.floorTool === 'spawn') {
    return commit(state, { type: 'spawn', tile });
  }
  if (state.tab === 'zones' && !selectedZone(state)) {
    const i = tileIndex(state.history.present, tile);
    const zone = state.history.present.zones.find((other) => other.tiles.includes(i));
    if (zone) return { ...state, zoneId: zone.id, zoneTool: 'paint' };
    return { ...state, message: { text: 'Escolha ou crie uma sala primeiro.' } };
  }
  const draft = state.history.present;
  return paint({ ...state, gesture: { type: 'stroke', draft, corner: shiftKey ? tile : null } }, [
    tile,
  ]);
}

function pointerMove(state: EditorState, { tile, path }: MapPointerEvent): EditorState {
  const { gesture } = state;
  if (!gesture) return state;
  if (gesture.type === 'drag') {
    if (!tile) return state;
    const from = gesture.from ?? tile;
    const x = gesture.item.x + tile.x - from.x;
    const y = gesture.item.y + tile.y - from.y;
    return { ...state, gesture: { ...gesture, from, to: { ...gesture.to, x, y } } };
  }
  if (!gesture.corner) return path.length > 0 ? paint(state, path) : state;
  if (!tile) return state;
  // O retângulo recomeça do mapa de antes: encolher devolve o que tinha sido coberto.
  const draft = state.history.present;
  return paint({ ...state, gesture: { ...gesture, draft } }, rectangle(gesture.corner, tile));
}

function pointerUp(state: EditorState): EditorState {
  const { gesture } = state;
  if (!gesture) return state;
  const idle = { ...state, gesture: null };
  if (gesture.type === 'stroke') return { ...idle, history: push(state.history, gesture.draft) };
  if (samePlace(gesture.item, gesture.to)) return idle;
  return commit(idle, moveTo(gesture.to));
}

function paint(state: EditorState, tiles: TilePos[]): EditorState {
  const { gesture } = state;
  if (gesture?.type !== 'stroke') return state;
  const result = applyEdit(gesture.draft, brush(state, tiles));
  if ('refused' in result) return { ...state, message: { text: result.refused } };
  if (result.map === gesture.draft) return state;
  return { ...state, gesture: { ...gesture, draft: result.map }, message: null };
}

function brush(state: EditorState, tiles: TilePos[]): MapEdit {
  const { tab, floorTool, wallTool, zoneTool } = state;
  if (tab === 'walls') {
    return { type: 'wall', tiles, kind: wallTool === 'erase' ? null : wallTool };
  }
  if (tab === 'zones') {
    return { type: 'zone-tiles', zoneId: state.zoneId!, tiles, inside: zoneTool === 'paint' };
  }
  const kind = floorTool === 'erase' || floorTool === 'spawn' ? null : floorTool;
  return { type: 'floor', tiles, kind };
}

function rectangle(a: TilePos, b: TilePos): TilePos[] {
  const tiles: TilePos[] = [];
  for (let y = Math.min(a.y, b.y); y <= Math.max(a.y, b.y); y++) {
    for (let x = Math.min(a.x, b.x); x <= Math.max(a.x, b.x); x++) tiles.push({ x, y });
  }
  return tiles;
}

// ------------------------------------------------------------------ móveis

const samePlace = (a: FurnitureInstance, b: FurnitureInstance) =>
  a.x === b.x && a.y === b.y && a.rotation === b.rotation;

const moveTo = ({ id, x, y, rotation }: FurnitureInstance): MapEdit => ({
  type: 'move',
  id,
  x,
  y,
  rotation,
});

const turned = (rotation: Rotation, steps = 1) => ((rotation + steps) % 4) as Rotation;

function pressFurniture(state: EditorState, { tile, furnitureId }: MapPointerEvent): EditorState {
  const map = state.history.present;
  const under = map.furniture.find((f) => f.id === furnitureId) ?? furnitureOn(map, tile);
  if (state.placing) {
    if (!tile) return state;
    const next = commit(state, {
      type: 'place',
      kind: state.placing,
      ...tile,
      rotation: state.rotation,
    });
    // Clicou num móvel que já estava lá: a intenção é mexer nele.
    if (!next.message || !under) return next;
  }
  if (!under) return state.selectedId ? { ...state, selectedId: null } : state;
  return {
    ...state,
    placing: null,
    selectedId: under.id,
    gesture: { type: 'drag', item: under, from: tile, to: under },
  };
}

/** O móvel que ocupa o tile; o tapete só conta se não há nada em cima. */
function furnitureOn(map: OfficeMapData, tile: TilePos | null): FurnitureInstance | undefined {
  if (!tile) return undefined;
  const here = map.furniture.filter((f) =>
    furnitureFootprint(f).some((t) => t.x === tile.x && t.y === tile.y),
  );
  return here.find((f) => f.kind !== 'rug') ?? here[0];
}

function rotate(state: EditorState): EditorState {
  const { gesture } = state;
  if (gesture?.type === 'drag') {
    const to = { ...gesture.to, rotation: turned(gesture.to.rotation) };
    return { ...state, gesture: { ...gesture, to } };
  }
  if (state.placing) return { ...state, rotation: turned(state.rotation) };
  const item = selectedFurniture(state);
  if (!item) return state;
  for (const steps of [1, 2, 3]) {
    const next = commit(state, moveTo({ ...item, rotation: turned(item.rotation, steps) }));
    if (!next.message) return next;
  }
  return { ...state, message: { text: 'Não há espaço para girar aqui.' } };
}

// ------------------------------------------------------------------ comparação

const sameItems = <T>(a: readonly T[], b: readonly T[], same: (x: T, y: T) => boolean): boolean =>
  a === b || (a.length === b.length && a.every((item, i) => item === b[i] || same(item, b[i]!)));

const never = () => false;

/** Dois mapas com o mesmo conteúdo: desfazer à mão também conta como não ter mudado nada. */
export function sameMap(a: OfficeMapData, b: OfficeMapData): boolean {
  return (
    a === b ||
    (a.width === b.width &&
      a.height === b.height &&
      a.spawn.x === b.spawn.x &&
      a.spawn.y === b.spawn.y &&
      sameItems(a.floor, b.floor, never) &&
      sameItems(a.walls, b.walls, never) &&
      sameItems(
        a.furniture,
        b.furniture,
        (f, g) => f.id === g.id && f.kind === g.kind && samePlace(f, g),
      ) &&
      sameItems(
        a.zones,
        b.zones,
        (z, w) =>
          z.id === w.id &&
          z.name === w.name &&
          z.kind === w.kind &&
          sameItems(z.tiles, w.tiles, never),
      ))
  );
}
