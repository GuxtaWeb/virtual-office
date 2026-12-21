import type { FloorKind, FurnitureKind, WallKind } from '@vo/shared';

/** Cores do stub de render (identidade própria). Números no formato 0xRRGGBB. */

export interface FloorStyle {
  fill: number;
  /** Cor alternada em xadrez, para dar textura ao piso. */
  alt: number;
  edge: number;
}

export const FLOOR_STYLE: Record<FloorKind, FloorStyle> = {
  wood: { fill: 0xb98a5e, alt: 0xb08156, edge: 0x8f6643 },
  'carpet-blue': { fill: 0x4f6d9e, alt: 0x4a6795, edge: 0x3b557d },
  'carpet-gray': { fill: 0x80868f, alt: 0x7a8089, edge: 0x646a73 },
  'tile-white': { fill: 0xe6e3da, alt: 0xdcd9cf, edge: 0xbdb9ae },
  concrete: { fill: 0x95958f, alt: 0x8e8e88, edge: 0x76766f },
};

export interface WallStyle {
  top: number;
  left: number;
  right: number;
  alpha: number;
  height: number;
}

export const WALL_STYLE: Record<WallKind, WallStyle> = {
  plaster: { top: 0xf3efe6, left: 0xc9c1b1, right: 0xded7c9, alpha: 1, height: 48 },
  glass: { top: 0xd8f1fb, left: 0x86c3de, right: 0xa9d7ec, alpha: 0.45, height: 48 },
  brick: { top: 0xd38a6a, left: 0x9b4f3a, right: 0xb5614a, alpha: 1, height: 48 },
};

export interface FurnitureStyle {
  color: number;
  /** Altura da caixa em pixels (0 = plano, como tapete). */
  height: number;
  /** Recuo da caixa em relação às bordas dos tiles, em tiles. */
  inset: number;
  /** Painel fino (quadro, TV): recuo grande no eixo curto. */
  thin?: boolean;
}

export const FURNITURE_STYLE: Record<FurnitureKind, FurnitureStyle> = {
  desk: { color: 0xc49a6c, height: 14, inset: 0.08 },
  'desk-pc': { color: 0xc49a6c, height: 14, inset: 0.08 },
  chair: { color: 0x7d5a3c, height: 9, inset: 0.28 },
  'office-chair': { color: 0x2f3542, height: 10, inset: 0.26 },
  sofa: { color: 0x5b7c99, height: 12, inset: 0.1 },
  armchair: { color: 0x8a5a83, height: 12, inset: 0.14 },
  'meeting-table': { color: 0x9c7451, height: 14, inset: 0.1 },
  'coffee-table': { color: 0xa67b52, height: 8, inset: 0.15 },
  'reception-desk': { color: 0xe0e4ea, height: 18, inset: 0.06 },
  bookshelf: { color: 0x7a5236, height: 40, inset: 0.12 },
  plant: { color: 0x9a6a44, height: 8, inset: 0.3 },
  lamp: { color: 0x3b3f47, height: 22, inset: 0.44 },
  'coffee-machine': { color: 0x3b3f47, height: 20, inset: 0.22 },
  whiteboard: { color: 0xf6f7f9, height: 34, inset: 0.06, thin: true },
  'tv-screen': { color: 0x20232b, height: 30, inset: 0.06, thin: true },
  rug: { color: 0xc96f5b, height: 0, inset: 0.05 },
};

export const PLANT_LEAVES = 0x3f8f4e;
export const LAMP_SHADE = 0xf2d27a;
export const MONITOR = 0x1d2330;
export const OUTLINE = 0x1b1a26;
export const LOCKED_ZONE = 0xff5d5d;
export const MARKER_HOVER = 0x5eead4;
export const MARKER_SELF = 0xffffff;

function channel(c: number, shift: number): number {
  return (c >> shift) & 255;
}

function pack(r: number, g: number, b: number): number {
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return (clamp(r) << 16) | (clamp(g) << 8) | clamp(b);
}

/** Escurece (`f < 1`). */
export function shadeColor(c: number, f: number): number {
  return pack(channel(c, 16) * f, channel(c, 8) * f, channel(c, 0) * f);
}

/** Clareia, misturando com branco na proporção `f`. */
export function tintColor(c: number, f: number): number {
  const mix = (v: number) => v + (255 - v) * f;
  return pack(mix(channel(c, 16)), mix(channel(c, 8)), mix(channel(c, 0)));
}

/** `#rrggbb` para o canvas. */
export function cssColor(c: number): string {
  return `#${c.toString(16).padStart(6, '0')}`;
}
