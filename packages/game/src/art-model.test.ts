import { describe, expect, it } from 'vitest';
import {
  modelToWorld,
  renderModel,
  rotatedSize,
  worldFaceToModel,
  worldToModel,
  type Model,
  type Rotation,
} from './art-model';
import { alphaAt, rgbAt, type Pixels } from './pixels';

const ROTATIONS: Rotation[] = [0, 1, 2, 3];
const RED = [220, 30, 30] as const;

function count(p: Pixels, pred: (x: number, y: number) => boolean): number {
  let n = 0;
  for (let y = 0; y < p.height; y++) for (let x = 0; x < p.width; x++) if (pred(x, y)) n++;
  return n;
}

/** Bloco 2×1 com a face +v (frente) pintada de vermelho. */
const frontPainted: Model = {
  w: 2,
  h: 1,
  boxes: [
    {
      u0: 0.125,
      v0: 0.25,
      z0: 0,
      u1: 1.875,
      v1: 0.75,
      z1: 20,
      color: [120, 120, 120],
      paint: (f) => (f.face === '+v' ? { c: RED, a: 255 } : null),
    },
  ],
};

describe('rotação do modelo', () => {
  it('rotações ímpares trocam largura e altura', () => {
    expect(rotatedSize(3, 2, 0)).toEqual({ w: 3, h: 2 });
    expect(rotatedSize(3, 2, 1)).toEqual({ w: 2, h: 3 });
    expect(rotatedSize(3, 2, 2)).toEqual({ w: 3, h: 2 });
    expect(rotatedSize(3, 2, 3)).toEqual({ w: 2, h: 3 });
  });

  it('modelo → mundo → modelo volta ao mesmo ponto, dentro da área girada', () => {
    for (const r of ROTATIONS) {
      const { w, h } = rotatedSize(3, 2, r);
      for (const [u, v] of [
        [0, 0],
        [3, 2],
        [1.25, 0.5],
        [2.75, 1.875],
      ] as const) {
        const [x, y] = modelToWorld(u, v, r, 3, 2);
        expect(x).toBeGreaterThanOrEqual(0);
        expect(x).toBeLessThanOrEqual(w);
        expect(y).toBeGreaterThanOrEqual(0);
        expect(y).toBeLessThanOrEqual(h);
        expect(worldToModel(x, y, r, 3, 2)).toEqual([u, v]);
      }
    }
  });

  it('a frente (+v) gira no sentido SW → SE → NE → NW', () => {
    expect(worldFaceToModel('left', 0)).toBe('+v');
    expect(worldFaceToModel('right', 1)).toBe('+v');
    expect(worldFaceToModel('left', 2)).toBe('-v');
    expect(worldFaceToModel('right', 3)).toBe('-v');
    for (const r of ROTATIONS) expect(worldFaceToModel('top', r)).toBe('top');
  });
});

describe('renderModel', () => {
  it('a frente pintada aparece à esquerda (r0), à direita (r1) e some de costas (r2, r3)', () => {
    const red = (r: Rotation) => {
      const art = renderModel(frontPainted, r);
      return count(art.pixels, (x, y) => {
        const [r, g] = rgbAt(art.pixels, x, y);
        return alphaAt(art.pixels, x, y) > 0 && r > 150 && g < 100;
      });
    };
    expect(red(0)).toBeGreaterThan(100);
    expect(red(1)).toBeGreaterThan(30);
    expect(red(2)).toBe(0);
    expect(red(3)).toBe(0);
  });

  it('as faces recebem luz diferente: topo mais claro que a esquerda', () => {
    const art = renderModel(
      {
        w: 1,
        h: 1,
        boxes: [{ u0: 0, v0: 0, z0: 0, u1: 1, v1: 1, z1: 16, color: [150, 150, 150] }],
      },
      0,
    );
    const center = { x: -art.offsetX, y: 16 - 16 - art.offsetY }; // ponto (0.5, 0.5, 16)
    const leftFace = { x: -16 - art.offsetX, y: 24 - 8 - art.offsetY }; // ponto (0.5, 1, 8)
    const top = rgbAt(art.pixels, center.x, center.y)[0];
    const left = rgbAt(art.pixels, leftFace.x, leftFace.y)[0];
    expect(top).toBeGreaterThan(left);
  });

  it('fatia por tile da área: recortes disjuntos que somam a arte inteira', () => {
    const model: Model = {
      w: 3,
      h: 2,
      outline: [20, 20, 30],
      boxes: [
        { u0: 0.0625, v0: 0.0625, z0: 0, u1: 2.9375, v1: 1.9375, z1: 18, color: [140, 100, 60] },
      ],
    };
    for (const r of ROTATIONS) {
      const art = renderModel(model, r);
      const { w, h } = rotatedSize(3, 2, r);
      expect(art.w).toBe(w);
      expect(art.h).toBe(h);
      expect(art.slices.length).toBe(w * h);
      const seen = new Map<string, number>();
      for (const s of art.slices) {
        expect(s.dx).toBeGreaterThanOrEqual(0);
        expect(s.dx).toBeLessThan(w);
        expect(s.dy).toBeGreaterThanOrEqual(0);
        expect(s.dy).toBeLessThan(h);
        expect(s.front).toBe(false);
        for (let y = 0; y < s.pixels.height; y++) {
          for (let x = 0; x < s.pixels.width; x++) {
            if (!alphaAt(s.pixels, x, y)) continue;
            const key = `${x + s.offsetX},${y + s.offsetY}`;
            seen.set(key, (seen.get(key) ?? 0) + 1);
          }
        }
      }
      const total = count(art.pixels, (x, y) => alphaAt(art.pixels, x, y) > 0);
      expect(seen.size).toBe(total);
      for (const n of seen.values()) expect(n).toBe(1);
    }
  });

  it('peça "frente" só vira camada da frente quando fica na metade da frente do tile', () => {
    // Assento com encosto em +v: de costas para a câmera em r0 (encosto na frente de quem senta).
    const seat: Model = {
      w: 1,
      h: 1,
      boxes: [
        { u0: 0.25, v0: 0.25, z0: 0, u1: 0.75, v1: 0.75, z1: 10, color: [90, 60, 40] },
        {
          u0: 0.25,
          v0: 0.6875,
          z0: 10,
          u1: 0.75,
          v1: 0.75,
          z1: 26,
          color: [90, 60, 40],
          front: true,
        },
      ],
    };
    const fronts = (r: Rotation) => renderModel(seat, r).slices.filter((s) => s.front).length;
    expect(fronts(0)).toBe(1);
    expect(fronts(1)).toBe(1);
    expect(fronts(2)).toBe(0);
    expect(fronts(3)).toBe(0);
  });

  it('contorno escuro de 1 px por fora da silhueta', () => {
    const plain: Model = {
      w: 1,
      h: 1,
      boxes: [{ u0: 0.25, v0: 0.25, z0: 0, u1: 0.75, v1: 0.75, z1: 8, color: [200, 200, 200] }],
    };
    const a = renderModel(plain, 0);
    const b = renderModel({ ...plain, outline: [10, 10, 20] }, 0);
    const filled = (p: Pixels) => count(p, (x, y) => alphaAt(p, x, y) > 0);
    expect(filled(b.pixels)).toBeGreaterThan(filled(a.pixels));
  });
});
