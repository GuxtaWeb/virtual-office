import { describe, expect, it } from 'vitest';
import {
  alphaAt,
  blendPixel,
  copyPixels,
  createPixels,
  cropPixels,
  hash2,
  hexRgb,
  mix,
  rgbAt,
  shade,
  tint,
  valueNoise,
} from './pixels';

describe('cores', () => {
  it('hexRgb separa os canais', () => {
    expect(hexRgb(0x12ab3c)).toEqual([0x12, 0xab, 0x3c]);
  });

  it('shade escurece, tint clareia e mix interpola', () => {
    expect(shade([100, 200, 50], 0.5)).toEqual([50, 100, 25]);
    expect(tint([100, 200, 0], 0.5)).toEqual([178, 228, 128]);
    expect(mix([0, 0, 0], [200, 100, 50], 0.25)).toEqual([50, 25, 13]);
    expect(shade([250, 250, 250], 2)).toEqual([255, 255, 255]);
  });
});

describe('buffer de pixels', () => {
  it('começa transparente e ignora escrita fora dos limites', () => {
    const p = createPixels(3, 2);
    expect(p.data).toHaveLength(3 * 2 * 4);
    expect(alphaAt(p, 0, 0)).toBe(0);
    blendPixel(p, -1, 0, [255, 0, 0]);
    blendPixel(p, 3, 1, [255, 0, 0]);
    blendPixel(p, 0, 2, [255, 0, 0]);
    expect([...p.data].every((v) => v === 0)).toBe(true);
    expect(alphaAt(p, 5, 5)).toBe(0);
  });

  it('pixel opaco substitui; translúcido mistura por cima (src-over)', () => {
    const p = createPixels(2, 1);
    blendPixel(p, 0, 0, [200, 100, 0]);
    expect(rgbAt(p, 0, 0)).toEqual([200, 100, 0]);
    expect(alphaAt(p, 0, 0)).toBe(255);

    blendPixel(p, 0, 0, [0, 100, 200], 128);
    const [r, g, b] = rgbAt(p, 0, 0);
    expect(alphaAt(p, 0, 0)).toBe(255);
    expect(r).toBeGreaterThan(90);
    expect(r).toBeLessThan(110);
    expect(g).toBe(100);
    expect(b).toBeGreaterThan(90);

    // Sobre um pixel vazio, a cor fica como veio e o alfa é o da tinta.
    blendPixel(p, 1, 0, [10, 20, 30], 90);
    expect(rgbAt(p, 1, 0)).toEqual([10, 20, 30]);
    expect(alphaAt(p, 1, 0)).toBe(90);
  });

  it('copyPixels copia os bytes (sem misturar) e corta o que sai do destino', () => {
    const src = createPixels(2, 2);
    blendPixel(src, 0, 0, [1, 2, 3], 40);
    blendPixel(src, 1, 1, [4, 5, 6]);
    const dst = createPixels(3, 3);
    blendPixel(dst, 1, 1, [9, 9, 9]);
    copyPixels(dst, src, 1, 1);
    expect(rgbAt(dst, 1, 1)).toEqual([1, 2, 3]);
    expect(alphaAt(dst, 1, 1)).toBe(40);
    expect(rgbAt(dst, 2, 2)).toEqual([4, 5, 6]);
    copyPixels(dst, src, 2, 2);
    expect(alphaAt(dst, 2, 2)).toBe(40);
  });

  it('cropPixels recorta um retângulo', () => {
    const p = createPixels(4, 4);
    blendPixel(p, 2, 1, [9, 8, 7]);
    const c = cropPixels(p, 1, 1, 2, 2);
    expect(c.width).toBe(2);
    expect(c.height).toBe(2);
    expect(rgbAt(c, 1, 0)).toEqual([9, 8, 7]);
    expect(alphaAt(c, 0, 0)).toBe(0);
  });
});

describe('ruído determinístico', () => {
  it('hash2 é estável, fica em [0, 1) e muda com a semente', () => {
    const a = hash2(3, 7, 1);
    expect(hash2(3, 7, 1)).toBe(a);
    expect(a).toBeGreaterThanOrEqual(0);
    expect(a).toBeLessThan(1);
    expect(hash2(3, 7, 2)).not.toBe(a);
    expect(hash2(7, 3, 1)).not.toBe(a);
  });

  it('hash2 se espalha bem (média perto de 0,5)', () => {
    let sum = 0;
    for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) sum += hash2(x, y, 11);
    expect(sum / 4096).toBeGreaterThan(0.45);
    expect(sum / 4096).toBeLessThan(0.55);
  });

  it('valueNoise é contínuo: pontos vizinhos têm valores próximos', () => {
    for (let i = 0; i < 50; i++) {
      const x = i * 0.37;
      const y = i * 0.21;
      const d = Math.abs(valueNoise(x, y, 5) - valueNoise(x + 0.01, y, 5));
      expect(d).toBeLessThan(0.05);
      expect(valueNoise(x, y, 5)).toBeGreaterThanOrEqual(0);
      expect(valueNoise(x, y, 5)).toBeLessThan(1);
    }
  });
});
