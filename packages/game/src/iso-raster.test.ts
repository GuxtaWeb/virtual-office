import { describe, expect, it } from 'vitest';
import {
  addOutline,
  paintOrder,
  project,
  rasterizeBoxes,
  shadeFragments,
  type FragmentBuffer,
  type RasterBox,
} from './iso-raster';
import { alphaAt, rgbAt } from './pixels';

/** Conjunto de pixels cobertos, em coordenadas de tela relativas à origem local. */
function coverage(buf: FragmentBuffer): Set<string> {
  const out = new Set<string>();
  for (let y = 0; y < buf.height; y++) {
    for (let x = 0; x < buf.width; x++) {
      if (buf.box[y * buf.width + x]! >= 0) out.add(`${x + buf.offsetX},${y + buf.offsetY}`);
    }
  }
  return out;
}

function boxAtScreen(buf: FragmentBuffer, sx: number, sy: number): number {
  const x = Math.floor(sx) - buf.offsetX;
  const y = Math.floor(sy) - buf.offsetY;
  return buf.box[y * buf.width + x]!;
}

const tileBox = (x0: number, y0: number, z1: number, z0 = 0): RasterBox => ({
  x0,
  y0,
  z0,
  x1: x0 + 1,
  y1: y0 + 1,
  z1,
});

describe('project', () => {
  it('converte pontos locais (tiles, tiles, pixels) para a tela isométrica 64×32', () => {
    expect(project(0, 0, 0)).toEqual({ x: 0, y: 0 });
    expect(project(1, 0, 0)).toEqual({ x: 32, y: 16 });
    expect(project(0, 1, 0)).toEqual({ x: -32, y: 16 });
    expect(project(1, 1, 10)).toEqual({ x: 0, y: 22 });
  });
});

describe('rasterizeBoxes', () => {
  it('um tile plano cobre exatamente o losango de 1024 pixels', () => {
    const buf = rasterizeBoxes([{ x0: -0.5, y0: -0.5, z0: 0, x1: 0.5, y1: 0.5, z1: 0 }], 0);
    const cov = coverage(buf);
    expect(cov.size).toBe(1024);
    // Centro e as pontas do losango (pixels cujo centro cai dentro).
    expect(cov.has('0,0')).toBe(true);
    expect(cov.has('-1,-16')).toBe(true);
    expect(cov.has('30,0')).toBe(true);
    expect(cov.has('31,0')).toBe(false);
    expect(cov.has('30,-1')).toBe(true);
    expect(cov.has('0,16')).toBe(false);
  });

  it('tiles vizinhos não se sobrepõem nem deixam buraco', () => {
    const a = coverage(rasterizeBoxes([tileBox(0, 0, 0)], 0));
    const b = coverage(rasterizeBoxes([tileBox(1, 0, 0)], 0));
    const c = coverage(rasterizeBoxes([tileBox(0, 1, 0)], 0));
    for (const k of b) expect(a.has(k)).toBe(false);
    for (const k of c) expect(a.has(k)).toBe(false);
    const union = coverage(rasterizeBoxes([{ x0: 0, y0: 0, z0: 0, x1: 2, y1: 1, z1: 0 }], 0));
    expect(union.size).toBe(a.size + b.size);
    for (const k of union) expect(a.has(k) || b.has(k)).toBe(true);
  });

  it('duas caixas encostadas têm a mesma silhueta de uma caixa só', () => {
    const two = coverage(rasterizeBoxes([tileBox(0, 0, 20), tileBox(1, 0, 20)]));
    const one = coverage(rasterizeBoxes([{ x0: 0, y0: 0, z0: 0, x1: 2, y1: 1, z1: 20 }]));
    expect(two).toEqual(one);
  });

  it('a altura sobe na tela: uma caixa de 20 px tem 20 linhas a mais que o piso', () => {
    const flat = rasterizeBoxes([tileBox(0, 0, 0)], 0);
    const tall = rasterizeBoxes([tileBox(0, 0, 20)], 0);
    expect(tall.height).toBe(flat.height + 20);
    expect(tall.offsetY).toBe(flat.offsetY - 20);
  });

  it('pinta de trás para a frente, seja qual for a ordem de entrada', () => {
    const back = tileBox(0, 0, 30);
    const front = tileBox(1, 0, 30);
    const p = project(1, 0.5, 15); // na face direita da caixa de trás, coberta pela da frente
    const ab = rasterizeBoxes([back, front]);
    const ba = rasterizeBoxes([front, back]);
    expect(boxAtScreen(ab, p.x, p.y)).toBe(1);
    expect(boxAtScreen(ba, p.x, p.y)).toBe(0);
    expect(coverage(ab)).toEqual(coverage(ba));
  });

  it('caixa em cima de outra aparece por cima', () => {
    const base = tileBox(0, 0, 10);
    const top: RasterBox = { x0: 0.25, y0: 0.25, z0: 10, x1: 0.75, y1: 0.75, z1: 20 };
    const buf = rasterizeBoxes([top, base]);
    const p = project(0.5, 0.5, 20);
    expect(boxAtScreen(buf, p.x, p.y + 0.5)).toBe(0);
  });

  it('guarda o ponto 3D visível de cada pixel', () => {
    const buf = rasterizeBoxes([tileBox(0, 0, 12)]);
    const p = project(0.5, 0.5, 12);
    const i = (Math.floor(p.y) - buf.offsetY) * buf.width + (Math.floor(p.x) - buf.offsetX);
    expect(buf.face[i]).toBe(0);
    expect(buf.z[i]).toBe(12);
    expect(Math.abs(buf.x[i]! - 0.5)).toBeLessThan(0.05);
    expect(Math.abs(buf.y[i]! - 0.5)).toBeLessThan(0.05);
  });

  it('respeita faces desligadas', () => {
    const all = coverage(rasterizeBoxes([tileBox(0, 0, 20)]));
    const noLeft = coverage(rasterizeBoxes([{ ...tileBox(0, 0, 20), faces: { left: false } }]));
    expect(noLeft.size).toBeLessThan(all.size);
    expect(all.size - noLeft.size).toBe(20 * 32);
  });
});

describe('paintOrder', () => {
  it('caixas separadas em eixos opostos não criam ciclo (fundo de estante atrás dos livros)', () => {
    const box = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) => ({
      x0,
      y0,
      z0,
      x1,
      y1,
      z1,
    });
    // Painel do fundo (menor y), lateral (menor x) e livros encostados.
    const back = box(0, 0, 0, 2, 0.1, 40);
    const side = box(0, 0.1, 0, 0.1, 1, 40);
    const books = [0, 1, 2, 3].map((i) =>
      box(0.1 + i * 0.1, 0.2, 0, 0.2 + i * 0.1, 0.9 - i * 0.2, 12 + i),
    );
    const all = [...books, side, back];
    const order = paintOrder(all);
    const pos = (b: object) => order.indexOf(all.indexOf(b as never));
    for (const b of books) {
      expect(pos(back)).toBeLessThan(pos(b));
      expect(pos(side)).toBeLessThan(pos(b));
    }
  });

  it('ordena por eixo separador: −x, −y e baixo vêm antes', () => {
    const a = tileBox(0, 0, 10);
    const b = tileBox(1, 0, 10);
    const c = tileBox(0, 1, 10);
    const d: RasterBox = { x0: 0, y0: 0, z0: 10, x1: 1, y1: 1, z1: 20 };
    const order = paintOrder([d, c, b, a]);
    expect(order.indexOf(3)).toBeLessThan(order.indexOf(2));
    expect(order.indexOf(3)).toBeLessThan(order.indexOf(1));
    expect(order.indexOf(3)).toBeLessThan(order.indexOf(0));
    expect(order).toHaveLength(4);
  });
});

describe('shadeFragments e addOutline', () => {
  it('colore só os pixels cobertos e contorna a silhueta por fora', () => {
    const buf = rasterizeBoxes([tileBox(0, 0, 8)]);
    const px = shadeFragments(buf, () => ({ c: [200, 10, 10], a: 255 }));
    let filled = 0;
    for (let y = 0; y < px.height; y++) {
      for (let x = 0; x < px.width; x++) {
        const covered = buf.box[y * buf.width + x]! >= 0;
        expect(alphaAt(px, x, y) > 0).toBe(covered);
        if (covered) {
          filled++;
          expect(rgbAt(px, x, y)).toEqual([200, 10, 10]);
        }
      }
    }
    const added = addOutline(px, [10, 10, 30], 255);
    expect(added.length).toBeGreaterThan(0);
    for (const i of added) {
      const x = i % px.width;
      const y = Math.floor(i / px.width);
      expect(buf.box[i]).toBe(-1);
      expect(rgbAt(px, x, y)).toEqual([10, 10, 30]);
    }
    let after = 0;
    for (let i = 0; i < px.width * px.height; i++) if (px.data[i * 4 + 3]! > 0) after++;
    expect(after).toBe(filled + added.length);
  });
});
