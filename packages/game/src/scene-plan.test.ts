import {
  createDefaultOfficeMap,
  furnitureFootprint,
  isoDepth,
  type OfficeMapData,
} from '@vo/shared';
import { describe, expect, it } from 'vitest';
import { packAtlas } from './atlas';
import { DEPTH, playerDepth } from './depth';
import { buildScenePlan } from './scene-plan';

function tinyMap(): OfficeMapData {
  const W = 6;
  const H = 6;
  const floor = new Array(W * H).fill('wood');
  const walls = new Array(W * H).fill(null);
  for (let x = 0; x < W; x++) walls[x] = 'plaster';
  return {
    schemaVersion: 1,
    width: W,
    height: H,
    floor,
    walls,
    furniture: [
      { id: 'mesa', kind: 'meeting-table', x: 1, y: 2, rotation: 0 },
      { id: 'cad', kind: 'chair', x: 1, y: 4, rotation: 0 },
      { id: 'tap', kind: 'rug', x: 2, y: 3, rotation: 0 },
    ],
    zones: [],
    spawn: { x: 5, y: 5 },
  };
}

describe('buildScenePlan', () => {
  it('um quadro de piso por tile com piso, no canto do losango', () => {
    const map = createDefaultOfficeMap();
    const plan = buildScenePlan(map);
    expect(plan.floor).toHaveLength(map.floor.filter((f) => f != null).length);
    const first = plan.floor.find((b) => b.tile.x === 3 && b.tile.y === 2)!;
    expect(first.x).toBe((3 - 2) * 32 - 32);
    expect(first.y).toBe((3 + 2) * 16 - 16);
    for (const b of plan.floor) expect(b.frame).toMatch(/^[a-z-]+:[0-3]$/);
  });

  it('paredes: um recorte por tile, na profundidade do tile', () => {
    const map = createDefaultOfficeMap();
    const plan = buildScenePlan(map);
    const walls = plan.sprites.filter((s) => s.layer === 'wall');
    expect(walls).toHaveLength(map.walls.filter((w) => w != null).length);
    for (const s of walls) {
      expect(s.depth).toBe(isoDepth(s.tile) * 10);
      expect(s.fadeable).toBe(true);
      expect(plan.frames.has(s.frame)).toBe(true);
    }
  });

  it('móvel de vários tiles: um recorte por tile, cada um na sua profundidade', () => {
    const plan = buildScenePlan(tinyMap());
    const table = plan.sprites.filter((s) => s.owner === 'mesa');
    const tiles = new Set(table.map((s) => `${s.tile.x},${s.tile.y}`));
    const footprint = furnitureFootprint({
      id: 'mesa',
      kind: 'meeting-table',
      x: 1,
      y: 2,
      rotation: 0,
    });
    expect(tiles).toEqual(new Set(footprint.map((t) => `${t.x},${t.y}`)));
    for (const s of table) expect(s.depth).toBe(isoDepth(s.tile) * 10);
  });

  it('ordem de desenho: encosto à frente de quem senta, assento atrás; tapete no chão', () => {
    const plan = buildScenePlan(tinyMap());
    const chair = plan.sprites.filter((s) => s.owner === 'cad');
    const seat = { x: 1, y: 4 };
    const back = chair.filter((s) => !s.front);
    const front = chair.filter((s) => s.front);
    expect(back.length).toBeGreaterThan(0);
    expect(front.length).toBeGreaterThan(0);
    for (const s of back) expect(s.depth).toBeLessThan(playerDepth(seat));
    for (const s of front) expect(s.depth).toBeGreaterThan(playerDepth(seat));
    // Quem está no tile da frente (x + y maior) fica à frente da cadeira inteira.
    for (const s of chair) expect(s.depth).toBeLessThan(playerDepth({ x: 2, y: 4 }));
    const rug = plan.sprites.filter((s) => s.owner === 'tap');
    expect(rug).toHaveLength(1);
    expect(rug[0]!.depth).toBe(DEPTH.decal);
    expect(rug[0]!.pickable).toBe(false);
  });

  it('assentos e grade estática', () => {
    const plan = buildScenePlan(tinyMap());
    expect(plan.seats.get(4 * 6 + 1)).toBe('NE');
    expect(plan.walkable[0]).toBe(0); // parede
    expect(plan.walkable[2 * 6 + 1]).toBe(0); // mesa
    expect(plan.walkable[4 * 6 + 1]).toBe(1); // cadeira
  });

  it('móvel fora do mapa não quebra o plano', () => {
    const map = tinyMap();
    map.furniture.push({ id: 'fora', kind: 'sofa', x: 5, y: 5, rotation: 0 });
    expect(() => buildScenePlan(map)).not.toThrow();
  });

  it('limites cobrem o mapa inteiro, com a altura das paredes', () => {
    const plan = buildScenePlan(createDefaultOfficeMap());
    expect(plan.bounds.minX).toBeLessThanOrEqual(-23 * 32 - 32);
    expect(plan.bounds.maxX).toBeGreaterThanOrEqual(31 * 32 + 32);
    expect(plan.bounds.minY).toBeLessThan(-16 - 60);
    expect(plan.bounds.maxY).toBeGreaterThanOrEqual((31 + 23) * 16 + 16);
  });
});

describe('packAtlas', () => {
  it('posiciona sem sobrepor e dentro da página', () => {
    const items = Array.from({ length: 60 }, (_, i) => ({
      key: `k${i}`,
      width: 10 + ((i * 37) % 70),
      height: 8 + ((i * 53) % 90),
    }));
    const atlas = packAtlas(items, 512);
    expect(atlas.placements.size).toBe(items.length);
    const rects = [...atlas.placements.entries()].map(([key, p]) => {
      const it = items.find((i) => i.key === key)!;
      expect(p.page).toBeLessThan(atlas.pages.length);
      const page = atlas.pages[p.page]!;
      expect(p.x + it.width).toBeLessThanOrEqual(page.width);
      expect(p.y + it.height).toBeLessThanOrEqual(page.height);
      return { ...p, w: it.width, h: it.height };
    });
    for (let i = 0; i < rects.length; i++) {
      for (let j = i + 1; j < rects.length; j++) {
        const a = rects[i]!;
        const b = rects[j]!;
        if (a.page !== b.page) continue;
        const overlap = a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
        expect(overlap).toBe(false);
      }
    }
  });

  it('abre outra página quando não cabe', () => {
    const items = Array.from({ length: 10 }, (_, i) => ({ key: `k${i}`, width: 100, height: 100 }));
    const atlas = packAtlas(items, 256);
    expect(atlas.pages.length).toBeGreaterThan(1);
  });
});
