import { TILE_HEIGHT, TILE_WIDTH } from './constants.js';

/** Posição de tile (inteiros). x cresce para baixo-direita, y para baixo-esquerda na tela. */
export interface TilePos {
  x: number;
  y: number;
}

/** Posição contínua em unidades de tile (avatar no meio de um passo). */
export interface Point {
  x: number;
  y: number;
}

/** As 4 diagonais isométricas: +x = SE, +y = SW, −x = NW, −y = NE. */
export type Direction = 'NE' | 'SE' | 'SW' | 'NW';
export const DIRECTIONS: readonly Direction[] = ['SE', 'SW', 'NW', 'NE'];

const HALF_W = TILE_WIDTH / 2;
const HALF_H = TILE_HEIGHT / 2;

/** Centro do losango do tile em pixels. O tile (0,0) fica em (0,0). */
export function tileToScreen(p: Point): Point {
  return { x: (p.x - p.y) * HALF_W, y: (p.x + p.y) * HALF_H };
}

/** Inverso contínuo de `tileToScreen`. */
export function screenToTileFloat(p: Point): Point {
  const diff = p.x / HALF_W; // x − y
  const sum = p.y / HALF_H; // x + y
  return { x: (sum + diff) / 2, y: (sum - diff) / 2 };
}

/** Tile cujo losango contém o ponto de tela. */
export function screenToTile(p: Point): TilePos {
  const f = screenToTileFloat(p);
  // `+ 0` normaliza −0 para 0.
  return { x: Math.round(f.x) + 0, y: Math.round(f.y) + 0 };
}

/** Direção dominante de `from` para `to`. Pontos iguais → 'SE'. */
export function directionBetween(from: Point, to: Point): Direction {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  if (dx === 0 && dy === 0) return 'SE';
  if (Math.abs(dx) >= Math.abs(dy)) return dx > 0 ? 'SE' : 'NW';
  return dy > 0 ? 'SW' : 'NE';
}

/** Distância euclidiana em tiles (usada para voz e vídeo por proximidade). */
export function tileDistance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/** Chave de ordenação de profundidade: quanto maior, mais à frente. */
export function isoDepth(p: Point): number {
  return p.x + p.y;
}

export function sameTile(a: TilePos, b: TilePos): boolean {
  return a.x === b.x && a.y === b.y;
}
