import { screenToTile, tileToScreen, type Point, type TilePos } from '@vo/shared';

/** Geometria isométrica pura (pixels de mundo, escala 1x). Sem Phaser. */

export interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/** Área em tiles: canto de menor x,y e tamanho. */
export interface TileArea {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface BoxOptions {
  /** Altura da caixa em pixels. */
  height: number;
  /** Recuo nas bordas do eixo x, em tiles. */
  insetX?: number;
  /** Recuo nas bordas do eixo y, em tiles. Padrão: `insetX`. */
  insetY?: number;
  /** Quanto a base fica acima do chão, em pixels. */
  lift?: number;
}

/** Faces visíveis de uma caixa: topo, lateral esquerda (SW) e lateral direita (SE). */
export interface BoxFaces {
  top: Point[];
  left: Point[];
  right: Point[];
}

const up = (p: Point, dy: number): Point => ({ x: p.x, y: p.y - dy });

/** Faces de uma caixa isométrica sobre uma área de tiles. Pontos em pixels de mundo. */
export function boxFaces(area: TileArea, opts: BoxOptions): BoxFaces {
  const ix = opts.insetX ?? 0;
  const iy = opts.insetY ?? ix;
  const lift = opts.lift ?? 0;
  const back = up(tileToScreen({ x: area.x - 0.5 + ix, y: area.y - 0.5 + iy }), lift);
  const right = up(tileToScreen({ x: area.x + area.w - 0.5 - ix, y: area.y - 0.5 + iy }), lift);
  const front = up(
    tileToScreen({ x: area.x + area.w - 0.5 - ix, y: area.y + area.h - 0.5 - iy }),
    lift,
  );
  const left = up(tileToScreen({ x: area.x - 0.5 + ix, y: area.y + area.h - 0.5 - iy }), lift);
  const h = opts.height;
  return {
    top: [up(back, h), up(right, h), up(front, h), up(left, h)],
    right: [up(right, h), up(front, h), front, right],
    left: [up(left, h), up(front, h), front, left],
  };
}

/** Losango do tile (topo, direita, baixo, esquerda). `inset` em tiles encolhe o losango. */
export function tileDiamond(tile: Point, inset = 0): Point[] {
  return boxFaces({ x: tile.x, y: tile.y, w: 1, h: 1 }, { height: 0, insetX: inset }).top;
}

export function boundsOf(points: Iterable<Point>): Bounds {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  if (minX === Infinity) return { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  return { minX, minY, maxX, maxY };
}

export function boundsCenter(b: Bounds): Point {
  return { x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 };
}

/** Retângulo de tela ocupado pelo piso de um mapa (sem a altura das paredes). */
export function mapFloorBounds(map: { width: number; height: number }): Bounds {
  return boundsOf([
    ...tileDiamond({ x: 0, y: 0 }),
    ...tileDiamond({ x: map.width - 1, y: 0 }),
    ...tileDiamond({ x: 0, y: map.height - 1 }),
    ...tileDiamond({ x: map.width - 1, y: map.height - 1 }),
  ]);
}

export function clampPoint(p: Point, b: Bounds): Point {
  return {
    x: Math.min(b.maxX, Math.max(b.minX, p.x)),
    y: Math.min(b.maxY, Math.max(b.minY, p.y)),
  };
}

/** Tile sob um ponto de mundo, ou `null` se cair fora do mapa. */
export function pickTile(map: { width: number; height: number }, world: Point): TilePos | null {
  const t = screenToTile(world);
  if (t.x < 0 || t.y < 0 || t.x >= map.width || t.y >= map.height) return null;
  return t;
}
