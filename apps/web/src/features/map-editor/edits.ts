import {
  buildWalkGrid,
  FURNITURE_CATALOG,
  furnitureFootprint,
  isWalkable,
  tileIndex,
  zoneDefSchema,
  zoneIdSchema,
  type FloorKind,
  type FurnitureInstance,
  type FurnitureKind,
  type OfficeMapData,
  type TilePos,
  type WallKind,
  type ZoneDef,
} from '@vo/shared';

export type Rotation = FurnitureInstance['rotation'];

export type MapEdit =
  | { type: 'floor'; tiles: TilePos[]; kind: FloorKind | null }
  | { type: 'wall'; tiles: TilePos[]; kind: WallKind | null }
  | { type: 'place'; kind: FurnitureKind; x: number; y: number; rotation: Rotation }
  | { type: 'move'; id: string; x: number; y: number; rotation: Rotation }
  | { type: 'remove'; id: string }
  /** Cria a sala ou, com um id que já existe, muda o nome e o tipo dela. */
  | { type: 'zone'; zone: Omit<ZoneDef, 'tiles'> }
  | { type: 'zone-tiles'; zoneId: string; tiles: TilePos[]; inside: boolean }
  | { type: 'remove-zone'; zoneId: string }
  | { type: 'spawn'; tile: TilePos };

export type EditResult = { map: OfficeMapData } | { refused: string };

/** Os mesmos limites do `officeMapSchema`. */
export const MAX_FURNITURE = 2_000;
export const MAX_ZONES = 64;

const OUTSIDE = 'Fora do mapa.';
const FURNITURE_HERE = 'Há um móvel aqui. Tire o móvel primeiro.';
const SPAWN_HERE = 'Este é o ponto de entrada. Mude a entrada de lugar primeiro.';
const NO_FURNITURE = 'Este móvel não existe mais.';
const NO_ZONE = 'Esta sala não existe mais.';

const refuse = (refused: string): EditResult => ({ refused });

/**
 * O mapa depois da edição, sempre válido; ou o motivo, em pt-BR, para não aceitar. Puro: o mapa
 * recebido não muda, e uma edição sem efeito devolve o próprio mapa.
 *
 * Uma pincelada vale para os tiles em que cabe: só é recusada quando não serve em nenhum.
 */
export function applyEdit(map: OfficeMapData, edit: MapEdit): EditResult {
  switch (edit.type) {
    case 'floor':
      return paintFloor(map, edit.tiles, edit.kind);
    case 'wall':
      return paintWalls(map, edit.tiles, edit.kind);
    case 'place': {
      if (map.furniture.length >= MAX_FURNITURE) return refuse('O mapa já tem 2.000 móveis.');
      const { kind, x, y, rotation } = edit;
      const item = { id: newFurnitureId(map), kind, x, y, rotation };
      const problem = furnitureProblem(map, item);
      return problem ? refuse(problem) : { map: { ...map, furniture: [...map.furniture, item] } };
    }
    case 'move': {
      const before = map.furniture.find((f) => f.id === edit.id);
      if (!before) return refuse(NO_FURNITURE);
      const { x, y, rotation } = edit;
      if (before.x === x && before.y === y && before.rotation === rotation) return { map };
      const after = { ...before, x, y, rotation };
      const problem = furnitureProblem(map, after);
      if (problem) return refuse(problem);
      return { map: { ...map, furniture: map.furniture.map((f) => (f === before ? after : f)) } };
    }
    case 'remove': {
      const furniture = map.furniture.filter((f) => f.id !== edit.id);
      if (furniture.length === map.furniture.length) return refuse(NO_FURNITURE);
      return { map: { ...map, furniture } };
    }
    case 'zone':
      return defineZone(map, edit.zone);
    case 'zone-tiles':
      return paintZone(map, edit.zoneId, edit.tiles, edit.inside);
    case 'remove-zone': {
      const zones = map.zones.filter((zone) => zone.id !== edit.zoneId);
      if (zones.length === map.zones.length) return refuse(NO_ZONE);
      return { map: { ...map, zones } };
    }
    case 'spawn': {
      const { x, y } = edit.tile;
      if (!inBounds(map, edit.tile)) return refuse(OUTSIDE);
      if (map.spawn.x === x && map.spawn.y === y) return { map };
      if (!isWalkable(buildWalkGrid(map), edit.tile)) {
        return refuse('A entrada precisa de um tile livre, com piso.');
      }
      return { map: { ...map, spawn: { x, y } } };
    }
  }
}

function inBounds(map: OfficeMapData, t: TilePos): boolean {
  return (
    Number.isInteger(t.x) &&
    Number.isInteger(t.y) &&
    t.x >= 0 &&
    t.y >= 0 &&
    t.x < map.width &&
    t.y < map.height
  );
}

// ------------------------------------------------------------------ piso e parede

function paintFloor(map: OfficeMapData, tiles: TilePos[], kind: FloorKind | null): EditResult {
  const painted = paintLayer(map, map.floor, tiles, kind, kind === null);
  if ('refused' in painted) return painted;
  if (!painted.layer) return { map };
  const zones = kind === null ? withoutTiles(map.zones, painted.changed) : map.zones;
  return { map: { ...map, floor: painted.layer, zones } };
}

function paintWalls(map: OfficeMapData, tiles: TilePos[], kind: WallKind | null): EditResult {
  const painted = paintLayer(map, map.walls, tiles, kind, kind !== null);
  if ('refused' in painted) return painted;
  if (!painted.layer) return { map };
  const zones = kind === null ? map.zones : withoutTiles(map.zones, painted.changed);
  return { map: { ...map, walls: painted.layer, zones } };
}

/**
 * Pinta uma camada. `solid`: o tile deixa de ser caminhável, então não vale embaixo de móvel nem
 * no ponto de entrada.
 */
function paintLayer<K>(
  map: OfficeMapData,
  layer: readonly K[],
  tiles: TilePos[],
  kind: K,
  solid: boolean,
): { refused: string } | { layer: K[] | null; changed: Set<number> } {
  const occupied = solid ? furnitureTiles(map) : null;
  const spawn = tileIndex(map, map.spawn);
  const changed = new Set<number>();
  let problem: string | null = null;
  let already = false;
  for (const tile of tiles) {
    if (!inBounds(map, tile)) {
      problem ??= OUTSIDE;
      continue;
    }
    const i = tileIndex(map, tile);
    if (layer[i] === kind) already = true;
    else if (occupied?.has(i)) problem = FURNITURE_HERE;
    else if (solid && i === spawn) problem = SPAWN_HERE;
    else changed.add(i);
  }
  if (changed.size === 0) {
    return problem && !already ? { refused: problem } : { layer: null, changed };
  }
  const next = [...layer];
  for (const i of changed) next[i] = kind;
  return { layer: next, changed };
}

function furnitureTiles(map: OfficeMapData): Set<number> {
  const tiles = new Set<number>();
  for (const f of map.furniture) {
    for (const tile of furnitureFootprint(f)) tiles.add(tileIndex(map, tile));
  }
  return tiles;
}

// ------------------------------------------------------------------ móveis

/** `f` e um número acima dos que já existem. Um id fora desse padrão não conta. */
function newFurnitureId(map: OfficeMapData): string {
  let last = 0;
  for (const f of map.furniture) {
    const n = /^f(\d{1,9})$/.exec(f.id)?.[1];
    if (n) last = Math.max(last, Number(n));
  }
  return `f${last + 1}`;
}

/** Por que `item` não cabe onde está (sem contar ele mesmo), ou `null` se cabe. */
function furnitureProblem(map: OfficeMapData, item: FurnitureInstance): string | null {
  const isRug = item.kind === 'rug';
  const footprint = furnitureFootprint(item);
  if (!footprint.every((tile) => inBounds(map, tile))) return 'Não cabe: passa da borda do mapa.';
  const tiles = new Set(footprint.map((tile) => tileIndex(map, tile)));
  for (const i of tiles) {
    if (map.walls[i] != null) return 'Não cabe: há uma parede.';
    if (map.floor[i] == null) return 'Não cabe: falta piso.';
  }
  if (FURNITURE_CATALOG[item.kind].blocking && tiles.has(tileIndex(map, map.spawn))) {
    return 'Não cabe: é o ponto de entrada.';
  }
  for (const other of map.furniture) {
    // O tapete fica no chão, embaixo dos outros: só não divide o tile com outro tapete.
    if (other.id === item.id || (other.kind === 'rug') !== isRug) continue;
    if (furnitureFootprint(other).some((tile) => tiles.has(tileIndex(map, tile)))) {
      return isRug ? 'Não cabe: já há um tapete aqui.' : 'Não cabe: já há um móvel aqui.';
    }
  }
  return null;
}

// ------------------------------------------------------------------ salas

function withoutTiles(zones: ZoneDef[], tiles: ReadonlySet<number>): ZoneDef[] {
  if (!zones.some((zone) => zone.tiles.some((i) => tiles.has(i)))) return zones;
  return zones.map((zone) => ({ ...zone, tiles: zone.tiles.filter((i) => !tiles.has(i)) }));
}

function defineZone(map: OfficeMapData, zone: Omit<ZoneDef, 'tiles'>): EditResult {
  if (!zoneIdSchema.safeParse(zone.id).success) return refuse('Esta sala não pode ser criada.');
  const name = zoneDefSchema.shape.name.safeParse(zone.name);
  if (!name.success) return refuse('Dê um nome à sala, de até 40 letras.');
  const before = map.zones.find((other) => other.id === zone.id);
  if (!before) {
    if (map.zones.length >= MAX_ZONES) return refuse('O mapa já tem 64 salas.');
    const created: ZoneDef = { id: zone.id, name: name.data, kind: zone.kind, tiles: [] };
    return { map: { ...map, zones: [...map.zones, created] } };
  }
  if (before.name === name.data && before.kind === zone.kind) return { map };
  const after = { ...before, name: name.data, kind: zone.kind };
  return { map: { ...map, zones: map.zones.map((other) => (other === before ? after : other)) } };
}

function paintZone(
  map: OfficeMapData,
  zoneId: string,
  tiles: TilePos[],
  inside: boolean,
): EditResult {
  const zone = map.zones.find((other) => other.id === zoneId);
  if (!zone) return refuse(NO_ZONE);
  const own = new Set(zone.tiles);
  const changed = new Set<number>();
  let problem: string | null = null;
  let already = false;
  for (const tile of tiles) {
    if (!inBounds(map, tile)) {
      problem ??= OUTSIDE;
      continue;
    }
    const i = tileIndex(map, tile);
    if (own.has(i) === inside) already = true;
    else if (inside && (map.floor[i] == null || map.walls[i] != null)) {
      problem = 'Uma sala só cobre piso livre de paredes.';
    } else changed.add(i);
  }
  if (changed.size === 0) return problem && !already ? refuse(problem) : { map };

  // Um tile é de uma sala só: entrar nesta é sair das outras.
  const zones = withoutTiles(map.zones, changed).map((other) => {
    if (other.id !== zoneId || !inside) return other;
    return { ...other, tiles: [...other.tiles, ...changed].sort((a, b) => a - b) };
  });
  return { map: { ...map, zones } };
}
