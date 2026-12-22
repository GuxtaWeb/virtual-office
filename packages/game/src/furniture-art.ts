import { FURNITURE_CATALOG, type Direction, type FurnitureKind } from '@vo/shared';
import {
  renderModel,
  type Model,
  type ModelBox,
  type ModelFragment,
  type ModelPaint,
  type RenderedArt,
  type Rotation,
} from './art-model';
import { hash2, hexRgb, mix, shade, tint, type Rgb } from './pixels';

/**
 * Móveis procedurais, feitos de caixas no espaço do modelo (ver `art-model`).
 *
 * Convenção de rotação: na rotação 0 a frente do móvel (+v) olha para +y (SW).
 * Assentos são o contrário: quem senta olha para −v e o encosto fica em +v,
 * então a cadeira na frente de uma mesa, as duas na rotação 0, olha para ela.
 * Cada rotação gira a peça 90° no mesmo sentido na tela (SW → SE → NE → NW).
 *
 * Medidas em 1/32 de tile (u, v) e pixels (z), para as arestas caírem em pixel exato.
 */

type Extra = Partial<Omit<ModelBox, 'u0' | 'v0' | 'z0' | 'u1' | 'v1' | 'z1' | 'color'>>;

/** Caixa com u e v em 1/32 de tile. */
function B(
  u0: number,
  v0: number,
  z0: number,
  u1: number,
  v1: number,
  z1: number,
  color: Rgb,
  extra: Extra = {},
): ModelBox {
  return { u0: u0 / 32, v0: v0 / 32, z0, u1: u1 / 32, v1: v1 / 32, z1, color, ...extra };
}

const solid = (c: Rgb): ModelPaint => ({ c, a: 255 });
const glow = (c: Rgb): ModelPaint => ({ c, a: 255, glow: true });

// ------------------------------------------------------------------ paleta

const OUTLINE = hexRgb(0x1b1d26);
const BIRCH = hexRgb(0xd8b88a);
const WALNUT = hexRgb(0x7b5236);
const WALNUT_DARK = hexRgb(0x5e3f2b);
const GRAPHITE = hexRgb(0x4b5260);
const BLACK = hexRgb(0x23262d);
const METAL = hexRgb(0x9aa3ad);
const WHITE = hexRgb(0xeeeae2);
const CHAIR_FABRIC = hexRgb(0x4f7a8a);
const OFFICE_FABRIC = hexRgb(0x343a46);
const SOFA = hexRgb(0x3f7f78);
const ARMCHAIR = hexRgb(0xc28a3e);
const ACCENT = hexRgb(0x2a9d8f);
const TERRACOTTA = hexRgb(0xb8653f);
const SOIL = hexRgb(0x4a3426);
const LEAF = hexRgb(0x4c9a4f);
const LEAF_DARK = hexRgb(0x2f6e3b);
const LEAF_LIGHT = hexRgb(0x79c365);
const BRASS = hexRgb(0xa88a5a);
const SHADE = hexRgb(0xf3e4c0);
const BOOKS = [0xb5483c, 0x3d6c9e, 0xd9a441, 0x4f8a5b, 0x8a5a9e, 0xe0d6c0, 0x2f4858, 0xc76f3a].map(
  hexRgb,
);

/** Veio de madeira discreto no topo. */
function grain(base: Rgb, seed: number) {
  return (f: ModelFragment): ModelPaint | null => {
    if (f.face !== 'top') return null;
    const row = Math.floor(f.v * 32);
    const n = hash2(row, Math.floor((f.u * 32) / 7), seed);
    return solid(shade(base, n < 0.25 ? 0.95 : 1));
  };
}

// ------------------------------------------------------------------ peças

function deskBase(top: Rgb): ModelBox[] {
  return [
    B(4, 6, 0, 6, 26, 24, GRAPHITE),
    B(58, 6, 0, 60, 26, 24, GRAPHITE),
    B(6, 6, 10, 58, 8, 24, GRAPHITE),
    B(2, 4, 24, 62, 28, 27, top, { paint: grain(top, 3) }),
  ];
}

/** Tela de monitor ou TV: moldura, fundo em degradê e uns blocos claros. */
function screenPaint(s0: number, s1: number, z0: number, z1: number, kind: 'pc' | 'tv') {
  return (f: ModelFragment): ModelPaint | null => {
    if (f.face !== '+v') return null;
    const s = f.u * 32 - s0;
    const t = f.z - z0;
    const w = s1 - s0;
    const h = z1 - z0;
    if (s < 1 || s >= w - 1 || t < 1 || t >= h - 1) return solid(hexRgb(0x16181d));
    const k = t / h;
    let c = mix(hexRgb(0x2a5d8f), hexRgb(0x4a93c4), k);
    if (kind === 'pc') {
      if (t >= h - 4 && t < h - 2) c = hexRgb(0xcfe9f7);
      else if (t >= 3 && t < h - 5 && t % 2 === 1 && s >= 3 && s < w - 3 - ((t * 5) % 6)) {
        c = hexRgb(0x9fd0ec);
      }
    } else {
      // Slide claro com título, mais um reflexo diagonal.
      if (s >= 5 && s < w * 0.6 && t >= 5 && t < h - 5) {
        c = t >= h - 9 ? hexRgb(0x2a9d8f) : hexRgb(0xe8eef5);
        if (t < h - 9 && t >= 8 && t % 3 === 0 && s < w * 0.5) c = hexRgb(0x9aa8b8);
      }
      if ((((s - t * 1.4) % 26) + 26) % 26 < 2) c = tint(c, 0.25);
    }
    return glow(c);
  };
}

function desk(): Model {
  return { w: 2, h: 1, outline: OUTLINE, boxes: deskBase(BIRCH) };
}

function deskPc(): Model {
  const boxes = deskBase(BIRCH);
  for (const i of [0, 32]) {
    boxes.push(
      B(12 + i, 9, 27, 20 + i, 14, 28, BLACK),
      B(15 + i, 10, 28, 17 + i, 12, 33, BLACK),
      B(6 + i, 10, 33, 26 + i, 12, 47, BLACK, { paint: screenPaint(6 + i, 26 + i, 33, 47, 'pc') }),
      B(9 + i, 18, 27, 23 + i, 23, 28, hexRgb(0x3a3f4a), {
        paint: (f) =>
          f.face === 'top' && (Math.floor(f.u * 32) + Math.floor(f.v * 32)) % 2 === 0
            ? solid(hexRgb(0x5d6370))
            : null,
      }),
      B(25 + i, 19, 27, 27 + i, 22, 28, hexRgb(0xe6e8ec)),
    );
  }
  return { w: 2, h: 1, outline: OUTLINE, boxes };
}

function chair(): Model {
  const legs = [9, 21].flatMap((u) => [9, 21].map((v) => B(u, v, 0, u + 2, v + 2, 14, GRAPHITE)));
  return {
    w: 1,
    h: 1,
    outline: OUTLINE,
    boxes: [
      ...legs,
      B(8, 8, 14, 24, 24, 17, CHAIR_FABRIC),
      B(8, 21, 17, 24, 24, 33, CHAIR_FABRIC, { front: true }),
    ],
  };
}

function officeChair(): Model {
  const base = hexRgb(0x2a2e36);
  return {
    w: 1,
    h: 1,
    outline: OUTLINE,
    boxes: [
      B(6, 15, 0, 26, 17, 2, base),
      B(15, 6, 0, 17, 26, 2, base),
      B(15, 15, 2, 17, 17, 12, METAL),
      B(8, 7, 12, 24, 24, 17, OFFICE_FABRIC),
      B(7, 14, 17, 9, 16, 21, base, { front: true }),
      B(7, 11, 21, 9, 20, 23, base, { front: true }),
      B(23, 14, 17, 25, 16, 21, base, { front: true }),
      B(23, 11, 21, 25, 20, 23, base, { front: true }),
      B(15, 24, 12, 17, 26, 20, base, { front: true }),
      B(9, 24, 19, 23, 27, 36, OFFICE_FABRIC, { front: true }),
    ],
  };
}

function upholstered(w: number, color: Rgb): Model {
  const W = w * 32;
  const feet = [4, W - 6].flatMap((u) => [8, 24].map((v) => B(u, v, 0, u + 2, v + 2, 2, BLACK)));
  const cushions: ModelBox[] = [];
  const n = w;
  const span = (W - 12) / n;
  for (let i = 0; i < n; i++) {
    cushions.push(
      B(6 + i * span, 6, 12, 6 + (i + 1) * span, 22, 16, tint(color, 0.08), {
        paint: (f) =>
          f.face === 'top' && f.u * 32 - (6 + i * span) < 1 ? solid(shade(color, 0.8)) : null,
      }),
    );
  }
  return {
    w,
    h: 1,
    outline: OUTLINE,
    boxes: [
      ...feet,
      B(2, 6, 2, W - 2, 28, 12, color),
      ...cushions,
      B(2, 22, 12, W - 2, 28, 30, color, { front: true }),
      B(2, 6, 12, 7, 28, 22, shade(color, 0.95), { front: true }),
      B(W - 7, 6, 12, W - 2, 28, 22, shade(color, 0.95), { front: true }),
    ],
  };
}

function meetingTable(): Model {
  return {
    w: 3,
    h: 2,
    outline: OUTLINE,
    boxes: [
      B(10, 12, 0, 24, 52, 2, GRAPHITE),
      B(72, 12, 0, 86, 52, 2, GRAPHITE),
      B(14, 22, 2, 20, 42, 22, GRAPHITE),
      B(76, 22, 2, 82, 42, 22, GRAPHITE),
      B(4, 5, 22, 92, 59, 26, WALNUT, { paint: grain(WALNUT, 5) }),
    ],
  };
}

function coffeeTable(): Model {
  const legs = [8, 53].flatMap((u) => [8, 21].map((v) => B(u, v, 0, u + 3, v + 3, 11, WALNUT)));
  return {
    w: 2,
    h: 1,
    outline: OUTLINE,
    boxes: [
      ...legs,
      B(9, 9, 3, 55, 23, 5, WALNUT),
      B(6, 6, 11, 58, 26, 14, BIRCH, { paint: grain(BIRCH, 7) }),
      B(14, 11, 14, 26, 19, 15, hexRgb(0xc8513e)),
      B(40, 12, 14, 44, 16, 19, hexRgb(0xf1efe9)),
    ],
  };
}

function receptionDesk(): Model {
  return {
    w: 3,
    h: 1,
    outline: OUTLINE,
    boxes: [
      B(2, 3, 0, 4, 14, 22, WHITE),
      B(92, 3, 0, 94, 14, 22, WHITE),
      B(2, 3, 22, 94, 14, 25, BIRCH),
      B(48, 8, 25, 50, 10, 28, BLACK),
      B(42, 7, 28, 56, 9, 40, BLACK),
      B(2, 14, 0, 94, 28, 30, WHITE, {
        paint: (f) => {
          if (f.face !== '+v') return null;
          if (f.z >= 14 && f.z < 18) return solid(ACCENT);
          if (Math.floor(f.u * 32) % 16 === 2) return solid(shade(WHITE, 0.88));
          return null;
        },
      }),
      B(1, 13, 30, 95, 30, 33, BIRCH, { paint: grain(BIRCH, 9) }),
    ],
  };
}

function bookshelf(): Model {
  const boxes: ModelBox[] = [
    B(2, 8, 0, 62, 10, 58, WALNUT_DARK),
    B(2, 8, 0, 4, 28, 58, WALNUT),
    B(60, 8, 0, 62, 28, 58, WALNUT),
    B(2, 8, 58, 62, 28, 61, WALNUT),
    B(4, 10, 0, 60, 28, 4, WALNUT),
    B(4, 10, 20, 60, 28, 22, WALNUT),
    B(4, 10, 39, 60, 28, 41, WALNUT),
  ];
  [4, 22, 41].forEach((z0, level) => {
    let u = 5;
    let i = 0;
    while (u < 58) {
      const r = hash2(level, i, 21);
      const width = r < 0.5 ? 2 : 3;
      if (u + width > 59) break;
      if (hash2(level, i, 22) < 0.1) {
        u += 3;
        i++;
        continue;
      }
      const height = 10 + Math.floor(hash2(level, i, 23) * 6);
      const depth = 24 + Math.floor(hash2(level, i, 24) * 4);
      const color = BOOKS[Math.floor(hash2(level, i, 25) * BOOKS.length)]!;
      boxes.push(B(u, 11, z0, u + width, depth, z0 + height, color));
      u += width;
      i++;
    }
  });
  return { w: 2, h: 1, outline: OUTLINE, boxes };
}

function leafPaint(f: ModelFragment): ModelPaint {
  const n = hash2(Math.floor(f.u * 32) * 7 + Math.floor(f.z), Math.floor(f.v * 32), 31);
  if (f.face === 'top') return solid(n < 0.3 ? LEAF : LEAF_LIGHT);
  return solid(n < 0.35 ? LEAF_DARK : n > 0.85 ? LEAF_LIGHT : LEAF);
}

function plant(): Model {
  const leaf = (u0: number, v0: number, z0: number, u1: number, v1: number, z1: number) =>
    B(u0, v0, z0, u1, v1, z1, LEAF, { paint: leafPaint, flat: true });
  return {
    w: 1,
    h: 1,
    outline: OUTLINE,
    boxes: [
      B(10, 10, 0, 22, 22, 10, TERRACOTTA),
      B(9, 9, 10, 23, 23, 13, tint(TERRACOTTA, 0.1), {
        paint: (f) =>
          f.face === 'top' && f.u * 32 >= 10 && f.u * 32 < 22 && f.v * 32 >= 10 && f.v * 32 < 22
            ? solid(SOIL)
            : null,
      }),
      B(15, 15, 13, 17, 17, 20, hexRgb(0x5b7a3a)),
      leaf(7, 9, 18, 17, 19, 28),
      leaf(14, 12, 20, 25, 23, 31),
      leaf(9, 14, 26, 20, 25, 36),
      leaf(12, 8, 29, 22, 18, 39),
      leaf(13, 13, 37, 19, 19, 44),
    ],
  };
}

function lamp(): Model {
  return {
    w: 1,
    h: 1,
    outline: OUTLINE,
    boxes: [
      B(11, 11, 0, 21, 21, 2, BLACK),
      B(15, 15, 2, 17, 17, 42, BRASS),
      B(9, 9, 40, 23, 23, 54, SHADE, {
        paint: (f) =>
          f.face === 'top'
            ? solid(shade(SHADE, 0.9))
            : glow(mix(SHADE, hexRgb(0xfff8e6), (54 - f.z) / 14)),
      }),
    ],
  };
}

function coffeeMachine(): Model {
  const body = hexRgb(0x2d3138);
  return {
    w: 1,
    h: 1,
    outline: OUTLINE,
    boxes: [
      B(4, 6, 0, 28, 28, 22, BIRCH, {
        paint: (f) =>
          f.face === '+v' && Math.floor(f.u * 32) === 16 ? solid(shade(BIRCH, 0.75)) : null,
      }),
      B(3, 5, 22, 29, 29, 24, hexRgb(0x4a4f59)),
      B(9, 9, 24, 23, 22, 42, body, {
        paint: (f) => {
          if (f.face !== '+v') return null;
          const s = f.u * 32;
          if (f.z >= 35 && f.z < 39 && s >= 12 && s < 20) return glow(hexRgb(0x67d8c4));
          if (f.z >= 27 && f.z < 33 && s >= 12 && s < 20) return solid(hexRgb(0x1a1c21));
          return null;
        },
      }),
      B(11, 20, 24, 21, 24, 26, METAL),
      B(14, 18, 26, 18, 22, 30, hexRgb(0xf3f1ec)),
      B(12, 11, 42, 20, 19, 46, hexRgb(0x3d3a37)),
    ],
  };
}

function whiteboard(): Model {
  const board = hexRgb(0xf7f7f3);
  const frame = hexRgb(0xb4bcc6);
  const paint = (f: ModelFragment): ModelPaint | null => {
    const s = f.u * 32 - 5;
    const t = f.z - 22;
    if (f.face === 'top' || s < 1 || s >= 53 || t < 1 || t >= 31) return solid(frame);
    if (f.face !== '+v') return null;
    const bars = [
      [6, 8],
      [10, 18],
      [14, 12],
      [18, 22],
    ] as const;
    for (const [x0, top] of bars)
      if (s >= x0 && s < x0 + 2 && t >= 6 && t < top) return solid(hexRgb(0x2f6fd6));
    if ((t === 5 && s >= 5 && s < 22) || (s >= 5 && s < 6 && t >= 5 && t < 24))
      return solid(hexRgb(0x3a3f4a));
    if (s >= 44 && s < 50 && t >= 6 && t < 12) return solid(hexRgb(0xf2d14b));
    const box = s >= 30 && s < 40 && t >= 6 && t < 14;
    if (box && (s < 31 || s >= 39 || t < 7 || t >= 13)) return solid(hexRgb(0xd64545));
    if (
      (t === 18 || t === 21 || t === 24) &&
      s >= 27 &&
      s < 48 &&
      hash2(Math.floor(s / 4), t, 41) > 0.25
    ) {
      return solid(hexRgb(0x8d95a3));
    }
    return null;
  };
  return {
    w: 2,
    h: 1,
    outline: OUTLINE,
    boxes: [
      B(1, 8, 0, 7, 24, 2, hexRgb(0x6f7782)),
      B(57, 8, 0, 63, 24, 2, hexRgb(0x6f7782)),
      B(3, 14, 2, 5, 18, 54, METAL),
      B(59, 14, 2, 61, 18, 54, METAL),
      B(5, 15, 22, 59, 17, 54, board, { paint, flat: true }),
      B(7, 17, 21, 57, 20, 23, frame),
      B(20, 18, 23, 23, 19, 24, hexRgb(0xd64545)),
      B(26, 18, 23, 29, 19, 24, hexRgb(0x2f6fd6)),
    ],
  };
}

function tvScreen(): Model {
  return {
    w: 2,
    h: 1,
    outline: OUTLINE,
    boxes: [
      B(4, 8, 0, 60, 26, 14, WALNUT, {
        paint: (f) =>
          f.face === '+v' && Math.abs(f.u * 32 - 32) < 0.5
            ? solid(WALNUT_DARK)
            : grain(WALNUT, 11)(f),
      }),
      B(24, 11, 14, 40, 19, 15, BLACK),
      B(30, 13, 15, 34, 16, 18, BLACK),
      B(3, 14, 17, 61, 16, 47, hexRgb(0x1b1e24), { paint: screenPaint(3, 61, 17, 47, 'tv') }),
    ],
  };
}

function rug(): Model {
  const field = hexRgb(0x2f4468);
  const border = hexRgb(0xe2d3b0);
  const line = hexRgb(0xb5543c);
  const motif = hexRgb(0x40598a);
  return {
    w: 3,
    h: 2,
    outline: OUTLINE,
    outlineAlpha: 120,
    boxes: [
      B(2, 2, 0, 94, 62, 1, field, {
        flat: true,
        paint: (f) => {
          if (f.face !== 'top') return solid(shade(border, 0.8));
          const s = f.u * 32 - 2;
          const t = f.v * 32 - 2;
          const edge = Math.min(s, t, 92 - s, 60 - t);
          if (edge < 4) return solid(border);
          if (edge >= 6 && edge < 7) return solid(line);
          const d = Math.abs(s - 46) / 2 + Math.abs(t - 30);
          if (edge >= 9 && Math.floor(d) % 8 < 2) return solid(motif);
          return null;
        },
      }),
    ],
  };
}

const MODELS: Record<FurnitureKind, () => Model> = {
  desk,
  'desk-pc': deskPc,
  chair,
  'office-chair': officeChair,
  sofa: () => upholstered(2, SOFA),
  armchair: () => upholstered(1, ARMCHAIR),
  'meeting-table': meetingTable,
  'coffee-table': coffeeTable,
  'reception-desk': receptionDesk,
  bookshelf,
  plant,
  lamp,
  'coffee-machine': coffeeMachine,
  whiteboard,
  'tv-screen': tvScreen,
  rug,
};

/** Modelo de caixas de um móvel (espaço da rotação 0). */
export function furnitureModel(kind: FurnitureKind): Model {
  return MODELS[kind]();
}

/** Arte de um móvel numa rotação, sem cache. */
export function buildFurnitureArt(kind: FurnitureKind, rotation: Rotation): RenderedArt {
  return renderModel(MODELS[kind](), rotation);
}

const cache = new Map<string, RenderedArt>();

export function renderFurniture(kind: FurnitureKind, rotation: Rotation): RenderedArt {
  const key = `${kind}:${rotation}`;
  let art = cache.get(key);
  if (!art) {
    art = buildFurnitureArt(kind, rotation);
    cache.set(key, art);
  }
  return art;
}

/** Peça plana desenhada no chão, embaixo de tudo (tapete). */
export function isDecal(kind: FurnitureKind): boolean {
  return kind === 'rug';
}

const TALL: ReadonlySet<FurnitureKind> = new Set<FurnitureKind>([
  'bookshelf',
  'whiteboard',
  'tv-screen',
  'lamp',
  'plant',
  'coffee-machine',
]);

/** Móvel alto, que fica translúcido quando esconde o próprio avatar. */
export function isTallFurniture(kind: FurnitureKind): boolean {
  return TALL.has(kind);
}

const SEAT_FACING: readonly Direction[] = ['NE', 'NW', 'SW', 'SE'];

/** Para onde olha quem senta no móvel, ou `null` se não é assento. */
export function seatFacing(kind: FurnitureKind, rotation: number): Direction | null {
  if (!FURNITURE_CATALOG[kind].seat) return null;
  return SEAT_FACING[((rotation % 4) + 4) % 4]!;
}
