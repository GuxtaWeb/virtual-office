import { describe, expect, it } from 'vitest';
import { findPath, isWalkable, type WalkGrid } from './pathfinding.js';
import type { TilePos } from './iso.js';

/** '.' = livre, '#' = bloqueado. Linha = y, coluna = x. */
function gridFrom(rows: string[]): WalkGrid {
  const height = rows.length;
  const width = rows[0]!.length;
  const walkable = new Uint8Array(width * height);
  rows.forEach((row, y) => {
    [...row].forEach((c, x) => {
      walkable[y * width + x] = c === '#' ? 0 : 1;
    });
  });
  return { width, height, walkable };
}

function expectValidPath(g: WalkGrid, from: TilePos, path: TilePos[]) {
  let prev = from;
  for (const step of path) {
    expect(Math.abs(step.x - prev.x) + Math.abs(step.y - prev.y)).toBe(1);
    expect(isWalkable(g, step)).toBe(true);
    prev = step;
  }
}

describe('findPath', () => {
  const corridor = gridFrom(['.....', '####.', '.....']);

  it('acha o caminho mínimo num corredor em L, sem incluir a origem', () => {
    const from = { x: 0, y: 0 };
    const to = { x: 0, y: 2 };
    const path = findPath(corridor, from, to);
    expect(path).not.toBeNull();
    expect(path!).toHaveLength(10);
    expect(path![0]).not.toEqual(from);
    expect(path![path!.length - 1]).toEqual(to);
    expectValidPath(corridor, from, path!);
  });

  it('devolve [] quando origem e destino são o mesmo tile', () => {
    expect(findPath(corridor, { x: 1, y: 0 }, { x: 1, y: 0 })).toEqual([]);
  });

  it('devolve null para destino em parede, fora do mapa ou isolado', () => {
    expect(findPath(corridor, { x: 0, y: 0 }, { x: 1, y: 1 })).toBeNull();
    expect(findPath(corridor, { x: 0, y: 0 }, { x: 9, y: 0 })).toBeNull();
    expect(findPath(corridor, { x: 0, y: 0 }, { x: -1, y: 0 })).toBeNull();
    const island = gridFrom(['..#..', '..#..', '..#..']);
    expect(findPath(island, { x: 0, y: 0 }, { x: 4, y: 2 })).toBeNull();
  });

  it('é determinístico: entradas iguais geram rotas iguais', () => {
    const open = gridFrom(['......', '......', '......', '......']);
    const first = findPath(open, { x: 0, y: 0 }, { x: 5, y: 3 });
    for (let i = 0; i < 100; i++) {
      expect(findPath(open, { x: 0, y: 0 }, { x: 5, y: 3 })).toEqual(first);
    }
  });

  it('acha rota mesmo quando a origem está bloqueada', () => {
    const g = gridFrom(['#...']);
    const path = findPath(g, { x: 0, y: 0 }, { x: 3, y: 0 });
    expect(path).toEqual([
      { x: 1, y: 0 },
      { x: 2, y: 0 },
      { x: 3, y: 0 },
    ]);
  });

  it('desiste ao passar de maxExpanded', () => {
    const open = gridFrom(Array.from({ length: 20 }, () => '.'.repeat(20)));
    expect(findPath(open, { x: 0, y: 0 }, { x: 19, y: 19 }, { maxExpanded: 5 })).toBeNull();
  });

  it('resolve uma grade 64×64 vazia em menos de 50 ms', () => {
    const big = gridFrom(Array.from({ length: 64 }, () => '.'.repeat(64)));
    const t0 = performance.now();
    const path = findPath(big, { x: 0, y: 0 }, { x: 63, y: 63 });
    const elapsed = performance.now() - t0;
    expect(path).toHaveLength(126);
    expect(elapsed).toBeLessThan(50);
  });
});

describe('isWalkable', () => {
  it('trata coordenadas fora do mapa como bloqueadas', () => {
    const g = gridFrom(['..']);
    expect(isWalkable(g, { x: 0, y: 0 })).toBe(true);
    expect(isWalkable(g, { x: 2, y: 0 })).toBe(false);
    expect(isWalkable(g, { x: 0, y: -1 })).toBe(false);
    expect(isWalkable(g, { x: 0.5, y: 0 })).toBe(false);
  });
});
