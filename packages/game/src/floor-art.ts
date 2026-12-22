import { FLOOR_KINDS, TILE_HEIGHT, TILE_WIDTH, type FloorKind } from '@vo/shared';
import {
  copyPixels,
  createPixels,
  hash2,
  hexRgb,
  shade,
  tint,
  valueNoise,
  type Pixels,
  type Rgb,
} from './pixels';

/**
 * Texturas procedurais do chão, em buffer (sem DOM): um losango 64×32 por
 * tipo de piso e variante. O motor desenha um quadro por tile com piso, nunca
 * uma textura do mapa inteiro (um mapa 64×64 passaria de 4096 px).
 *
 * Coordenadas dentro do tile: `fx`, `fy` em tiles, de −0,5 a 0,5, com o centro
 * em (0, 0). Descer 1 px na tela soma 1/32 em `fx` e em `fy`, então uma faixa
 * de largura 1/32 numa dessas coordenadas vira uma linha de 1 px na escada 2:1.
 * As linhas que caem na borda são desenhadas só pelo tile do lado de dentro
 * da borda −x/−y, para não dobrar de espessura entre vizinhos.
 */

export const FLOOR_VARIANTS = 4;

const W = TILE_WIDTH;
const H = TILE_HEIGHT;
const HW = W / 2;
const HH = H / 2;
const LINE = 1 / 32;

const frac = (v: number) => v - Math.floor(v);

/** O centro do pixel (px, py) do quadro cai dentro do losango (encolhido por `scale`)? */
export function insideDiamond(px: number, py: number, scale = 1): boolean {
  return Math.abs(px + 0.5 - HW) / HW + Math.abs(py + 0.5 - HH) / HH < scale;
}

/** Coordenadas (fx, fy) do centro do pixel dentro do tile. */
export function tileLocal(px: number, py: number): { fx: number; fy: number } {
  const a = (py + 0.5 - HH) / HH; // fx + fy
  const b = (px + 0.5 - HW) / HW; // fx − fy
  return { fx: (a + b) / 2, fy: (a - b) / 2 };
}

type FloorPainter = (fx: number, fy: number, px: number, py: number, variant: number) => Rgb;

// ------------------------------------------------------------------ madeira

const WOOD = hexRgb(0xc08d5b);
const WOOD_SEAM = hexRgb(0x7a5233);

/**
 * Tábuas ao longo de x, quatro por tile. O tom e o veio das pontas da tábua
 * não dependem da variante (continuam no vizinho em x); a tábua do meio,
 * entre duas juntas de topo, tem tom e veio próprios.
 */
const paintWood: FloorPainter = (fx, fy, px, py, v) => {
  const rowF = (fy + 0.5) * 4;
  const plank = Math.min(3, Math.floor(rowF));
  const within = rowF - plank;
  if (within < LINE * 4) return WOOD_SEAM;

  let tone = 0.95 + 0.08 * hash2(plank, 0, 3);
  let phaseShift = plank * 1.7;
  if (hash2(plank, v, 17) < 0.6) {
    const j1 = -0.42 + 0.38 * hash2(plank, v, 13);
    const j2 = Math.min(0.44, j1 + 0.3 + 0.3 * hash2(plank, v, 19));
    if ((fx >= j1 && fx < j1 + LINE) || (fx >= j2 && fx < j2 + LINE)) return WOOD_SEAM;
    if (fx >= j1 && fx < j2) {
      tone = 0.9 + 0.14 * hash2(plank, v, 7);
      phaseShift += 2.1 + v;
      if (hash2(px, py, 50 + v) < 0.006) tone *= 0.8;
    }
  }
  // Veio: faixas onduladas, periódicas em x (período de 1 tile).
  const phase = (fx + 0.5) * Math.PI * 2;
  const wobble =
    0.22 * Math.sin(phase + phaseShift) + 0.08 * Math.sin(phase * 3 + phaseShift * 1.3);
  let f = tone * (0.985 + 0.03 * hash2(px, py, 61));
  if (frac(within * 3.2 + wobble) < 0.2) f *= 0.93;
  let c = shade(WOOD, f);
  if (within < LINE * 8) c = tint(c, 0.07);
  return c;
};

// ------------------------------------------------------------------ carpete

const CARPET_BLUE = hexRgb(0x4a699b);
const CARPET_GRAY = hexRgb(0x7c828b);

/** Placas de carpete: a trama de 1 px muda de direção conforme a variante. */
function carpetPainter(base: Rgb, seed: number): FloorPainter {
  return (fx, fy, px, py, v) => {
    let f = 0.93 + 0.1 * hash2(px, py, seed + v * 101);
    const along = (v & 1) === 0 ? fx : fy;
    if (Math.floor((along + 0.5) * 32) % 2 === 0) f *= 0.965;
    let c = shade(base, f);
    if (hash2(px, py, seed + 7 + v) < 0.016) c = tint(c, 0.12);
    return c;
  };
}

// ------------------------------------------------------------------ piso branco

const CERAMIC = hexRgb(0xece8df);
const GROUT = hexRgb(0xc8c3b7);

/** Quatro peças de cerâmica por tile, com rejunte de 1 px e um brilho no canto de trás. */
const paintCeramic: FloorPainter = (fx, fy, px, py, v) => {
  const gx = (fx + 0.5) * 2;
  const gy = (fy + 0.5) * 2;
  const ux = frac(gx);
  const uy = frac(gy);
  if (ux < LINE * 2 || uy < LINE * 2) return GROUT;
  let c = shade(CERAMIC, 0.975 + 0.04 * hash2(Math.floor(gx) + v * 3, Math.floor(gy) + v * 5, 31));
  if (ux + uy < 0.45) c = tint(c, 0.22);
  if (hash2(px, py, 37 + v) < 0.02) c = shade(c, 0.95);
  return c;
};

// ------------------------------------------------------------------ cimento

const CONCRETE = hexRgb(0x9a9993);

const paintConcrete: FloorPainter = (_fx, _fy, px, py, v) => {
  const m = valueNoise(px / 9 + v * 13.7, py / 5 + v * 7.1, 41);
  let c = shade(CONCRETE, 0.92 + 0.12 * m);
  const s = hash2(px, py, 43 + v);
  if (s < 0.035) c = shade(c, 0.84);
  else if (s > 0.975) c = tint(c, 0.15);
  return c;
};

const PAINTERS: Record<FloorKind, FloorPainter> = {
  wood: paintWood,
  'carpet-blue': carpetPainter(CARPET_BLUE, 71),
  'carpet-gray': carpetPainter(CARPET_GRAY, 83),
  'tile-white': paintCeramic,
  concrete: paintConcrete,
};

/** Textura de um tile de piso (64×32, losango opaco, resto transparente). */
export function renderFloorTile(kind: FloorKind, variant: number): Pixels {
  const out = createPixels(W, H);
  const paint = PAINTERS[kind];
  const v = ((Math.floor(variant) % FLOOR_VARIANTS) + FLOOR_VARIANTS) % FLOOR_VARIANTS;
  for (let py = 0; py < H; py++) {
    for (let px = 0; px < W; px++) {
      if (!insideDiamond(px, py)) continue;
      const { fx, fy } = tileLocal(px, py);
      const c = paint(fx, fy, px, py, v);
      const i = (py * W + px) * 4;
      out.data[i] = c[0];
      out.data[i + 1] = c[1];
      out.data[i + 2] = c[2];
      out.data[i + 3] = 255;
    }
  }
  return out;
}

/** Variante do piso de um tile: estável por posição, para o chão não parecer repetido. */
export function floorVariant(x: number, y: number): number {
  return Math.floor(hash2(x, y, 0x5f) * FLOOR_VARIANTS);
}

export function floorFrameName(kind: FloorKind, variant: number): string {
  return `${kind}:${variant}`;
}

// ------------------------------------------------------------------ sobreposições

const LOCKED = hexRgb(0xff5d5d);

/** Hachura da sala trancada: listras ao longo de y, contínuas entre tiles vizinhos. */
export function renderZoneOverlay(): Pixels {
  const out = createPixels(W, H);
  for (let py = 0; py < H; py++) {
    for (let px = 0; px < W; px++) {
      if (!insideDiamond(px, py)) continue;
      const { fx } = tileLocal(px, py);
      const stripe = frac((fx + 0.5) * 3) < 0.35;
      const i = (py * W + px) * 4;
      out.data[i] = LOCKED[0];
      out.data[i + 1] = LOCKED[1];
      out.data[i + 2] = LOCKED[2];
      out.data[i + 3] = stripe ? 92 : 30;
    }
  }
  return out;
}

export type TileMarkerKind = 'hover' | 'self' | 'blocked';

const MARKERS: Record<TileMarkerKind, { color: Rgb; scale: number; fill: number }> = {
  hover: { color: hexRgb(0x5eead4), scale: 1, fill: 46 },
  self: { color: hexRgb(0xffffff), scale: 0.62, fill: 28 },
  blocked: { color: hexRgb(0xff6b6b), scale: 1, fill: 40 },
};

/** Marcador de tile: contorno de 1 px na escada 2:1 e um preenchimento leve. */
export function renderTileMarker(kind: TileMarkerKind): Pixels {
  const { color, scale, fill } = MARKERS[kind];
  const out = createPixels(W, H);
  const inside = (x: number, y: number) =>
    x >= 0 && y >= 0 && x < W && y < H && insideDiamond(x, y, scale);
  for (let py = 0; py < H; py++) {
    for (let px = 0; px < W; px++) {
      if (!inside(px, py)) continue;
      const edge =
        !inside(px - 1, py) || !inside(px + 1, py) || !inside(px, py - 1) || !inside(px, py + 1);
      const i = (py * W + px) * 4;
      out.data[i] = color[0];
      out.data[i + 1] = color[1];
      out.data[i + 2] = color[2];
      out.data[i + 3] = edge ? 235 : fill;
    }
  }
  return out;
}

// ------------------------------------------------------------------ atlas

export interface AtlasFrame {
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface FloorAtlas {
  pixels: Pixels;
  frames: AtlasFrame[];
}

export const ZONE_LOCKED_FRAME = 'zone-locked';
const PAD = 2;

let atlasCache: FloorAtlas | null = null;

/**
 * Todos os pisos numa textura só (uma linha por tipo, uma coluna por
 * variante) mais o quadro da sala trancada: o chão inteiro sai num lote.
 */
export function buildFloorAtlas(): FloorAtlas {
  if (atlasCache) return atlasCache;
  const cellW = W + PAD;
  const cellH = H + PAD;
  const pixels = createPixels(FLOOR_VARIANTS * cellW, (FLOOR_KINDS.length + 1) * cellH);
  const frames: AtlasFrame[] = [];
  const put = (name: string, art: Pixels, col: number, row: number) => {
    const x = col * cellW + PAD / 2;
    const y = row * cellH + PAD / 2;
    copyPixels(pixels, art, x, y);
    frames.push({ name, x, y, w: W, h: H });
  };
  FLOOR_KINDS.forEach((kind, row) => {
    for (let v = 0; v < FLOOR_VARIANTS; v++)
      put(floorFrameName(kind, v), renderFloorTile(kind, v), v, row);
  });
  put(ZONE_LOCKED_FRAME, renderZoneOverlay(), 0, FLOOR_KINDS.length);
  atlasCache = { pixels, frames };
  return atlasCache;
}
