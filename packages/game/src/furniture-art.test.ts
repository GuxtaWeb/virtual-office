import { FURNITURE_CATALOG, FURNITURE_KINDS, furnitureSize, type FurnitureKind } from '@vo/shared';
import { describe, expect, it } from 'vitest';
import { modelToWorld, type Rotation } from './art-model';
import {
  buildFurnitureArt,
  furnitureModel,
  isDecal,
  isTallFurniture,
  renderFurniture,
  seatFacing,
} from './furniture-art';
import { paintOrder } from './iso-raster';
import { alphaAt, rgbAt, type Pixels } from './pixels';

const ROTATIONS: Rotation[] = [0, 1, 2, 3];

function countPixels(p: Pixels, pred: (r: number, g: number, b: number) => boolean): number {
  let n = 0;
  for (let y = 0; y < p.height; y++) {
    for (let x = 0; x < p.width; x++) {
      if (alphaAt(p, x, y) === 0) continue;
      const [r, g, b] = rgbAt(p, x, y);
      if (pred(r, g, b)) n++;
    }
  }
  return n;
}

describe('arte dos móveis', () => {
  it.each(FURNITURE_KINDS)('%s: as 4 rotações têm arte com o tamanho girado', (kind) => {
    for (const r of ROTATIONS) {
      const art = renderFurniture(kind, r);
      const size = furnitureSize(kind, r);
      expect(art.w).toBe(size.w);
      expect(art.h).toBe(size.h);
      expect(art.slices.length).toBeGreaterThan(0);
      for (const s of art.slices) {
        expect(s.dx).toBeLessThan(size.w);
        expect(s.dy).toBeLessThan(size.h);
      }
      if (!isDecal(kind)) {
        // Todo tile da área tem um recorte próprio: a profundidade é por tile.
        const owned = new Set(art.slices.map((s) => `${s.dx},${s.dy}`));
        expect(owned.size).toBe(size.w * size.h);
      }
    }
  });

  it('a arte é determinística', () => {
    for (const kind of ['bookshelf', 'plant', 'desk-pc'] as FurnitureKind[]) {
      expect(buildFurnitureArt(kind, 0).pixels.data).toEqual(
        buildFurnitureArt(kind, 0).pixels.data,
      );
    }
  });

  it('rotações diferentes dão desenhos diferentes', () => {
    const a = renderFurniture('desk-pc', 0).pixels.data;
    const b = renderFurniture('desk-pc', 2).pixels.data;
    expect(a).not.toEqual(b);
  });

  it('a tela da TV acesa só aparece de frente (r0, r1)', () => {
    const glowing = (r: Rotation) =>
      countPixels(
        renderFurniture('tv-screen', r).pixels,
        (rr, g, b) => b > 120 && b > rr + 40 && g > 70,
      );
    expect(glowing(0)).toBeGreaterThan(50);
    expect(glowing(1)).toBeGreaterThan(50);
    expect(glowing(2)).toBe(0);
    expect(glowing(3)).toBe(0);
  });

  it('encosto da cadeira vai à frente do avatar só quando fica entre ele e a câmera', () => {
    const fronts = (r: Rotation) =>
      renderFurniture('chair', r).slices.filter((s) => s.front).length;
    expect(fronts(0)).toBeGreaterThan(0);
    expect(fronts(1)).toBeGreaterThan(0);
    expect(fronts(2)).toBe(0);
    expect(fronts(3)).toBe(0);
    // Móvel que não é assento não tem camada da frente.
    for (const r of ROTATIONS) {
      expect(renderFurniture('meeting-table', r).slices.some((s) => s.front)).toBe(false);
    }
  });

  it('assentos olham para −v: NE, NW, SW, SE nas rotações 0–3', () => {
    expect([0, 1, 2, 3].map((r) => seatFacing('chair', r))).toEqual(['NE', 'NW', 'SW', 'SE']);
    for (const kind of FURNITURE_KINDS) {
      if (FURNITURE_CATALOG[kind].seat) expect(seatFacing(kind, 0)).toBe('NE');
      else expect(seatFacing(kind, 0)).toBeNull();
    }
  });

  it('tapete é plano; estante e quadro são altos', () => {
    expect(isDecal('rug')).toBe(true);
    const rug = renderFurniture('rug', 0);
    expect(rug.pixels.height).toBeLessThanOrEqual((3 + 2) * 16 + 4);
    expect(isTallFurniture('bookshelf')).toBe(true);
    expect(isTallFurniture('whiteboard')).toBe(true);
    expect(isTallFurniture('chair')).toBe(false);
    expect(isTallFurniture('rug')).toBe(false);
  });

  it('estante de costas: o painel do fundo é pintado depois de todos os livros', () => {
    const m = furnitureModel('bookshelf');
    for (const r of [2, 3] as Rotation[]) {
      const boxes = m.boxes.map((b) => {
        const [ax, ay] = modelToWorld(b.u0, b.v0, r, m.w, m.h);
        const [bx, by] = modelToWorld(b.u1, b.v1, r, m.w, m.h);
        return {
          x0: Math.min(ax, bx),
          y0: Math.min(ay, by),
          z0: b.z0,
          x1: Math.max(ax, bx),
          y1: Math.max(ay, by),
          z1: b.z1,
        };
      });
      const order = paintOrder(boxes);
      const panel = order.indexOf(0);
      // Caixas 7 em diante são livros.
      for (let i = 7; i < boxes.length; i++) expect(order.indexOf(i)).toBeLessThan(panel);
    }
  });
});
