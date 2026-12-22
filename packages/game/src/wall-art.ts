import type { OfficeMapData, WallKind } from '@vo/shared';
import { renderModel, type ModelBox, type ModelFace, type RenderedArt } from './art-model';
import type { Paint } from './iso-raster';
import { hash2, hexRgb, mix, shade, tint, type Rgb } from './pixels';

/**
 * Paredes procedurais. Reboco e tijolo são blocos opacos do tamanho do tile;
 * o vidro é um painel fino e translúcido, com caixilho, que estende braços até
 * as paredes vizinhas. A face de um bloco encostada noutro bloco opaco não é
 * desenhada, e a borda do topo só aparece onde o trecho muda ou termina: uma
 * fileira de blocos vira uma parede contínua, sem costura.
 *
 * Espaço local: o canto de trás do tile é a origem, `u` = x, `v` = y.
 */

export const WALL_HEIGHT = 64;

/** Paredes nos quatro vizinhos: SE = +x, SW = +y, NW = −x, NE = −y. */
export interface WallNeighbors {
  SE: WallKind | null;
  SW: WallKind | null;
  NW: WallKind | null;
  NE: WallKind | null;
}

export function wallNeighbors(map: OfficeMapData, x: number, y: number): WallNeighbors {
  const at = (tx: number, ty: number): WallKind | null =>
    tx < 0 || ty < 0 || tx >= map.width || ty >= map.height
      ? null
      : (map.walls[ty * map.width + tx] ?? null);
  return { SE: at(x + 1, y), SW: at(x, y + 1), NW: at(x - 1, y), NE: at(x, y - 1) };
}

const isOpaque = (k: WallKind | null) => k === 'plaster' || k === 'brick';
const bit = (b: boolean) => (b ? '1' : '0');

/** Chave da arte: paredes com o mesmo desenho dividem a textura. */
export function wallArtKey(kind: WallKind, n: WallNeighbors): string {
  if (kind === 'glass') {
    return `wall:glass:${bit(!!n.SE)}${bit(!!n.SW)}${bit(!!n.NW)}${bit(!!n.NE)}`;
  }
  const same = (k: WallKind | null) => k === kind;
  return (
    `wall:${kind}:${bit(isOpaque(n.SE))}${bit(isOpaque(n.SW))}` +
    `${bit(same(n.SE))}${bit(same(n.SW))}${bit(same(n.NW))}${bit(same(n.NE))}`
  );
}

// ------------------------------------------------------------------ cores

const PLASTER = hexRgb(0xe7e0d1);
const PLASTER_CAP = hexRgb(0xb9af9f);
const BASEBOARD = hexRgb(0x7b7064);
const BRICK = hexRgb(0xa9543b);
const MORTAR = hexRgb(0xcdbca6);
const BRICK_CAP = hexRgb(0x9d978f);
const CAP_LINE = hexRgb(0x5d564d);

const GLASS = hexRgb(0xa3d4ea);
const GLASS_SHINE = hexRgb(0xdaf1fb);
const FRAME = hexRgb(0x8e99a6);

const EDGE = 1 / 32;
const solid = (c: Rgb): Paint => ({ c, a: 255 });

/** Topo do bloco: realce nas bordas da frente e linha escura nas de trás, só onde o trecho acaba. */
function capPaint(cap: Rgb, kind: WallKind, n: WallNeighbors) {
  const open = (k: WallKind | null) => k !== kind;
  return (u: number, v: number): Paint => {
    if ((open(n.NW) && u < EDGE) || (open(n.NE) && v < EDGE)) return solid(CAP_LINE);
    if ((open(n.SE) && u >= 1 - EDGE) || (open(n.SW) && v >= 1 - EDGE))
      return solid(tint(cap, 0.35));
    return solid(cap);
  };
}

function plasterSide(along: number, z: number): Paint {
  if (z < 5) return solid(z >= 4 ? tint(BASEBOARD, 0.25) : BASEBOARD);
  const n = hash2(Math.floor(along * 32), Math.floor(z), 5);
  let c = shade(PLASTER, 0.985 + 0.03 * n);
  if (z >= WALL_HEIGHT - 2) c = shade(c, 0.94);
  return solid(c);
}

function brickSide(along: number, z: number): Paint {
  const zi = Math.floor(z);
  if (zi >= WALL_HEIGHT - 3) return solid(BRICK_CAP);
  const row = Math.floor(zi / 7);
  if (zi - row * 7 < 1) return solid(MORTAR);
  const a = Math.floor(along * 32) + (row % 2) * 8;
  if (((a % 16) + 16) % 16 < 1) return solid(MORTAR);
  const brick = Math.floor(a / 16);
  const t = hash2(brick, row, 9);
  let c = mix(BRICK, hexRgb(0x8f412d), t * 0.6);
  if (hash2(a, zi, 11) < 0.06) c = shade(c, 0.9);
  return solid(c);
}

function opaqueWall(kind: 'plaster' | 'brick', n: WallNeighbors): ModelBox {
  const side = kind === 'plaster' ? plasterSide : brickSide;
  const cap = capPaint(kind === 'plaster' ? PLASTER_CAP : BRICK_CAP, kind, n);
  const hide: ModelFace[] = [];
  if (isOpaque(n.SE)) hide.push('+u');
  if (isOpaque(n.SW)) hide.push('+v');
  return {
    u0: 0,
    v0: 0,
    z0: 0,
    u1: 1,
    v1: 1,
    z1: WALL_HEIGHT,
    color: kind === 'plaster' ? PLASTER : BRICK,
    flat: true,
    hide,
    paint: (f) => {
      if (f.face === 'top') return cap(f.u, f.v);
      return side(f.face === '+v' ? f.u : f.v, f.z);
    },
  };
}

// ------------------------------------------------------------------ vidro

const BAND0 = 14 / 32;
const BAND1 = 18 / 32;

function glassPaint(along: number, z: number): Paint {
  if (z < 3 || z >= WALL_HEIGHT - 3) return solid(FRAME);
  const s = (((along * 32 + z * 0.9) % 22) + 22) % 22;
  if (s < 2.5) return { c: GLASS_SHINE, a: 150 };
  return { c: GLASS, a: 78 };
}

function glassWall(n: WallNeighbors): ModelBox[] {
  const pane = (box: Omit<ModelBox, 'color' | 'paint' | 'z0' | 'z1' | 'flat'>): ModelBox => ({
    ...box,
    z0: 0,
    z1: WALL_HEIGHT,
    color: GLASS,
    flat: true,
    paint: (f) => {
      if (f.face === 'top') return solid(tint(FRAME, 0.25));
      const alongX = f.face === '+v' || f.face === '-v';
      return glassPaint(alongX ? f.u : f.v, f.z);
    },
  });
  const boxes: ModelBox[] = [
    {
      u0: BAND0,
      v0: BAND0,
      z0: 0,
      u1: BAND1,
      v1: BAND1,
      z1: WALL_HEIGHT,
      color: FRAME,
      flat: true,
    },
  ];
  // Os braços para +x e +y não desenham a ponta: o vizinho, desenhado depois, cobre esse lado.
  if (n.SE) boxes.push(pane({ u0: BAND1, v0: BAND0, u1: 1, v1: BAND1, hide: ['+u'] }));
  if (n.NW) boxes.push(pane({ u0: 0, v0: BAND0, u1: BAND0, v1: BAND1 }));
  if (n.SW) boxes.push(pane({ u0: BAND0, v0: BAND1, u1: BAND1, v1: 1, hide: ['+v'] }));
  if (n.NE) boxes.push(pane({ u0: BAND0, v0: 0, u1: BAND1, v1: BAND0 }));
  return boxes;
}

const cache = new Map<string, RenderedArt>();

/** Arte de uma parede (origem local no canto de trás do tile). */
export function renderWall(kind: WallKind, n: WallNeighbors): RenderedArt {
  const key = wallArtKey(kind, n);
  const hit = cache.get(key);
  if (hit) return hit;
  const boxes = kind === 'glass' ? glassWall(n) : [opaqueWall(kind, n)];
  const art = renderModel({ w: 1, h: 1, boxes }, 0);
  cache.set(key, art);
  return art;
}
