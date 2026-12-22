/**
 * Buffer de pixels RGBA puro (sem DOM): toda a arte do escritório é desenhada
 * aqui e só no fim vira `<canvas>` (ver `canvas.ts`). Assim as texturas são
 * determinísticas e testáveis no Vitest.
 */

/** Pixels RGBA sem pré-multiplicação, linha a linha, prontos para virar `ImageData`. */
export interface Pixels {
  width: number;
  height: number;
  data: Uint8ClampedArray<ArrayBuffer>;
}

export type Rgb = readonly [number, number, number];

const clamp255 = (v: number) => Math.max(0, Math.min(255, Math.round(v)));

export function createPixels(width: number, height: number): Pixels {
  const w = Math.max(0, Math.floor(width));
  const h = Math.max(0, Math.floor(height));
  return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) };
}

export function hexRgb(hex: number): Rgb {
  return [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255];
}

/** Escurece (`f < 1`) ou clareia por multiplicação (`f > 1`). */
export function shade(c: Rgb, f: number): Rgb {
  return [clamp255(c[0] * f), clamp255(c[1] * f), clamp255(c[2] * f)];
}

/** Clareia, misturando com branco na proporção `f`. */
export function tint(c: Rgb, f: number): Rgb {
  return [
    clamp255(c[0] + (255 - c[0]) * f),
    clamp255(c[1] + (255 - c[1]) * f),
    clamp255(c[2] + (255 - c[2]) * f),
  ];
}

/** Interpola de `a` (t = 0) para `b` (t = 1). */
export function mix(a: Rgb, b: Rgb, t: number): Rgb {
  return [
    clamp255(a[0] + (b[0] - a[0]) * t),
    clamp255(a[1] + (b[1] - a[1]) * t),
    clamp255(a[2] + (b[2] - a[2]) * t),
  ];
}

function inside(p: Pixels, x: number, y: number): boolean {
  return x >= 0 && y >= 0 && x < p.width && y < p.height;
}

/** Pinta um pixel por cima do que já existe (src-over). `alpha` de 0 a 255. */
export function blendPixel(p: Pixels, x: number, y: number, c: Rgb, alpha = 255): void {
  if (!inside(p, x, y) || alpha <= 0) return;
  const d = p.data;
  const i = (y * p.width + x) * 4;
  const da = d[i + 3]! / 255;
  if (alpha >= 255 || da === 0) {
    d[i] = c[0];
    d[i + 1] = c[1];
    d[i + 2] = c[2];
    d[i + 3] = Math.min(255, alpha);
    return;
  }
  const sa = alpha / 255;
  const keep = da * (1 - sa);
  const oa = sa + keep;
  d[i] = (c[0] * sa + d[i]! * keep) / oa;
  d[i + 1] = (c[1] * sa + d[i + 1]! * keep) / oa;
  d[i + 2] = (c[2] * sa + d[i + 2]! * keep) / oa;
  d[i + 3] = oa * 255;
}

export function alphaAt(p: Pixels, x: number, y: number): number {
  if (!inside(p, x, y)) return 0;
  return p.data[(y * p.width + x) * 4 + 3]!;
}

export function rgbAt(p: Pixels, x: number, y: number): Rgb {
  if (!inside(p, x, y)) return [0, 0, 0];
  const i = (y * p.width + x) * 4;
  return [p.data[i]!, p.data[i + 1]!, p.data[i + 2]!];
}

/** Copia `src` para `dst` com o canto em (x, y), byte a byte (sem misturar). */
export function copyPixels(dst: Pixels, src: Pixels, x: number, y: number): void {
  for (let row = 0; row < src.height; row++) {
    const dy = y + row;
    if (dy < 0 || dy >= dst.height) continue;
    for (let col = 0; col < src.width; col++) {
      const dx = x + col;
      if (dx < 0 || dx >= dst.width) continue;
      const si = (row * src.width + col) * 4;
      const di = (dy * dst.width + dx) * 4;
      dst.data[di] = src.data[si]!;
      dst.data[di + 1] = src.data[si + 1]!;
      dst.data[di + 2] = src.data[si + 2]!;
      dst.data[di + 3] = src.data[si + 3]!;
    }
  }
}

/** Cópia de um retângulo do buffer (o que cair fora fica transparente). */
export function cropPixels(p: Pixels, x: number, y: number, width: number, height: number): Pixels {
  const out = createPixels(width, height);
  for (let row = 0; row < out.height; row++) {
    const sy = y + row;
    if (sy < 0 || sy >= p.height) continue;
    for (let col = 0; col < out.width; col++) {
      const sx = x + col;
      if (sx < 0 || sx >= p.width) continue;
      const si = (sy * p.width + sx) * 4;
      const di = (row * out.width + col) * 4;
      out.data[di] = p.data[si]!;
      out.data[di + 1] = p.data[si + 1]!;
      out.data[di + 2] = p.data[si + 2]!;
      out.data[di + 3] = p.data[si + 3]!;
    }
  }
  return out;
}

/** Hash inteiro de duas coordenadas e uma semente, em [0, 1). O mesmo em qualquer máquina. */
export function hash2(x: number, y: number, seed: number): number {
  let h =
    Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1) ^ Math.imul(seed | 0, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

const smooth = (t: number) => t * t * (3 - 2 * t);

/** Ruído de valor suave (interpolação entre os nós inteiros), em [0, 1). */
export function valueNoise(x: number, y: number, seed: number): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const tx = smooth(x - x0);
  const ty = smooth(y - y0);
  const a = hash2(x0, y0, seed);
  const b = hash2(x0 + 1, y0, seed);
  const c = hash2(x0, y0 + 1, seed);
  const d = hash2(x0 + 1, y0 + 1, seed);
  const top = a + (b - a) * tx;
  const bottom = c + (d - c) * tx;
  return top + (bottom - top) * ty;
}
