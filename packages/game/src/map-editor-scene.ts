import {
  FURNITURE_KINDS,
  WALL_KINDS,
  type FurnitureInstance,
  type OfficeMapData,
  type TilePos,
  type WallKind,
} from '@vo/shared';
import type { Pixels } from './pixels';
import { furnitureSprites, wallSprite, type PlanSprite } from './scene-plan';
import { renderWall, wallArtKey } from './wall-art';

/**
 * O que muda na cena do editor de um mapa para o outro, sem Phaser. Redesenhar o mapa inteiro a
 * cada tile pintado travaria a pintura; aqui, cada edição só mexe no que ela mudou.
 */

export interface SceneChanges {
  /** Mapa de outro tamanho: tudo foi jogado fora, e as listas trazem o mapa inteiro. */
  resized: boolean;
  /** Índices de tile (`y * width + x`) com piso diferente. */
  floor: number[];
  /** Índices com a parede diferente, inclusive as vizinhas, que mudam de desenho. */
  walls: number[];
  /** Ids dos móveis que saíram do lugar onde estavam. */
  removed: string[];
  /** Móveis novos ou em outro lugar. */
  added: FurnitureInstance[];
}

interface Item {
  item: FurnitureInstance;
  sprites: PlanSprite[];
}

export class EditorScenePlan {
  private map: OfficeMapData | null = null;
  private walls: (PlanSprite | null)[] = [];
  private furniture = new Map<string, Item>();
  /** A arte usada. Para o Phaser, `editorFrames` já tem todas. */
  readonly frames = new Map<string, Pixels>();

  update(map: OfficeMapData): SceneChanges {
    const before = this.map;
    const resized = !before || before.width !== map.width || before.height !== map.height;
    if (resized) {
      this.walls = new Array<PlanSprite | null>(map.width * map.height).fill(null);
      this.furniture = new Map();
    }
    const old = resized ? null : before;
    this.map = map;

    const all = resized ? Array.from({ length: map.floor.length }, (_, i) => i) : [];
    const floor = old ? differences(old.floor, map.floor) : all;
    const walls = old ? withNeighbors(differences(old.walls, map.walls), map) : all;
    for (const i of walls) {
      this.walls[i] = wallSprite(map, i % map.width, Math.floor(i / map.width), this.frames);
    }

    const removed: string[] = [];
    const added: FurnitureInstance[] = [];
    if (old?.furniture !== map.furniture) {
      const now = new Map(map.furniture.map((f) => [f.id, f]));
      for (const [id, { item }] of this.furniture) {
        const next = now.get(id);
        if (next && samePlace(item, next)) continue;
        removed.push(id);
        this.furniture.delete(id);
      }
      for (const item of map.furniture) {
        if (this.furniture.has(item.id)) continue;
        added.push(item);
        this.furniture.set(item.id, { item, sprites: furnitureSprites(item, this.frames) });
      }
    }
    return { resized, floor, walls, removed, added };
  }

  wallAt(index: number): PlanSprite | null {
    return this.walls[index] ?? null;
  }

  spritesOf(furnitureId: string): readonly PlanSprite[] {
    return this.furniture.get(furnitureId)?.sprites ?? [];
  }

  *sprites(): Generator<PlanSprite> {
    for (const wall of this.walls) if (wall) yield wall;
    for (const { sprites } of this.furniture.values()) yield* sprites;
  }
}

function samePlace(a: FurnitureInstance, b: FurnitureInstance): boolean {
  return a === b || (a.kind === b.kind && a.x === b.x && a.y === b.y && a.rotation === b.rotation);
}

function differences<T>(before: readonly T[], after: readonly T[]): number[] {
  if (before === after) return [];
  const changed: number[] = [];
  for (let i = 0; i < after.length; i++) if (before[i] !== after[i]) changed.push(i);
  return changed;
}

/** As paredes mudadas e as que encostam nelas (o desenho depende dos quatro vizinhos). */
function withNeighbors(changed: number[], map: OfficeMapData): number[] {
  const { width, height } = map;
  const all = new Set(changed);
  const touch = (i: number) => {
    if (map.walls[i] != null) all.add(i);
  };
  for (const i of changed) {
    const x = i % width;
    if (x > 0) touch(i - 1);
    if (x < width - 1) touch(i + 1);
    if (i >= width) touch(i - width);
    if (i < width * (height - 1)) touch(i + width);
  }
  return [...all].sort((a, b) => a - b);
}

/**
 * Todos os recortes de parede e de móvel que existem. Com eles prontos num atlas só, nenhuma
 * edição precisa criar textura no meio da pintura.
 */
export function editorFrames(): Map<string, Pixels> {
  const frames = new Map<string, Pixels>();
  const kinds: (WallKind | null)[] = [null, ...WALL_KINDS];
  for (const kind of WALL_KINDS) {
    for (const SE of kinds) {
      for (const SW of kinds) {
        for (const NW of kinds) {
          for (const NE of kinds) {
            const n = { SE, SW, NW, NE };
            const key = wallArtKey(kind, n);
            if (!frames.has(key)) frames.set(key, renderWall(kind, n).slices[0]!.pixels);
          }
        }
      }
    }
  }
  for (const kind of FURNITURE_KINDS) {
    for (const rotation of [0, 1, 2, 3] as const) {
      furnitureSprites({ id: '', kind, x: 0, y: 0, rotation }, frames);
    }
  }
  return frames;
}

// ------------------------------------------------------------------ salas

export type Side = 'NE' | 'SE' | 'SW' | 'NW';
const SIDES: readonly Side[] = ['NE', 'SE', 'SW', 'NW'];

/** Nome do quadro com estes lados marcados: `'NE SW'`; nenhum lado é `''`. */
export function sidesKey(on: Record<Side, boolean>): string {
  return SIDES.filter((side) => on[side]).join(' ');
}

/** Cada tile da sala com os lados que dão para fora dela, para desenhar o contorno. */
export function zoneCells(
  width: number,
  tiles: readonly number[],
): Array<{ tile: TilePos; sides: string }> {
  const own = new Set(tiles);
  return tiles.map((i) => {
    const x = i % width;
    const y = Math.floor(i / width);
    const sides = sidesKey({
      NE: !own.has(i - width),
      SE: x === width - 1 || !own.has(i + 1),
      SW: !own.has(i + width),
      NW: x === 0 || !own.has(i - 1),
    });
    return { tile: { x, y }, sides };
  });
}

/** Onde escrever o nome da sala: o tile dela mais perto do meio. */
export function labelTile(width: number, tiles: readonly number[]): TilePos | null {
  if (tiles.length === 0) return null;
  const at = (i: number): TilePos => ({ x: i % width, y: Math.floor(i / width) });
  let mx = 0;
  let my = 0;
  for (const i of tiles) {
    mx += (i % width) / tiles.length;
    my += Math.floor(i / width) / tiles.length;
  }
  const distance = (t: TilePos) => (t.x - mx) ** 2 + (t.y - my) ** 2;
  return tiles.map(at).reduce((best, t) => (distance(t) < distance(best) - 1e-9 ? t : best));
}
