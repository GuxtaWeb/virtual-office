import {
  MS_PER_TILE,
  buildWalkGrid,
  createDefaultOfficeMap,
  finalTile,
  idleMove,
  sampleMove,
  type WalkGrid,
} from '@vo/shared';
import { describe, expect, it } from 'vitest';
import { moveEndsAt, nearestWalkable, patrolStep, planMoveTo } from './local-move';

/** Grade 6×4 com uma coluna bloqueada em x = 2 (só passa por y = 3). */
function gridWithWall(): WalkGrid {
  const width = 6;
  const height = 4;
  const walkable = new Uint8Array(width * height).fill(1);
  for (let y = 0; y < 3; y++) walkable[y * width + 2] = 0;
  return { width, height, walkable };
}

describe('planMoveTo', () => {
  it('parado: cria a rota até o alvo começando agora', () => {
    const grid = gridWithWall();
    const move = planMoveTo(grid, idleMove({ x: 0, y: 0 }, 0), { x: 4, y: 0 }, 1000)!;
    expect(move.from).toEqual({ x: 0, y: 0 });
    expect(move.startedAt).toBe(1000);
    expect(finalTile(move)).toEqual({ x: 4, y: 0 });
    // Contorna a parede por baixo: 4 + 3 + 3 passos.
    expect(move.path).toHaveLength(10);
  });

  it('no meio do caminho: muda de rota sem teleportar', () => {
    const grid = gridWithWall();
    const first = planMoveTo(grid, idleMove({ x: 0, y: 0 }, 0), { x: 0, y: 3 }, 0)!;
    const now = MS_PER_TILE * 1.5;
    const second = planMoveTo(grid, first, { x: 1, y: 0 }, now)!;
    expect(sampleMove(second, now).position).toEqual(sampleMove(first, now).position);
    expect(finalTile(second)).toEqual({ x: 1, y: 0 });
  });

  it('devolve null para tile bloqueado ou fora do mapa', () => {
    const grid = gridWithWall();
    const start = idleMove({ x: 0, y: 0 }, 0);
    expect(planMoveTo(grid, start, { x: 2, y: 0 }, 0)).toBeNull();
    expect(planMoveTo(grid, start, { x: 9, y: 9 }, 0)).toBeNull();
  });

  it('devolve null quando já está parado no alvo', () => {
    const grid = gridWithWall();
    expect(planMoveTo(grid, idleMove({ x: 1, y: 1 }, 0), { x: 1, y: 1 }, 500)).toBeNull();
  });
});

describe('moveEndsAt', () => {
  it('soma a duração da rota ao início', () => {
    const grid = gridWithWall();
    const move = planMoveTo(grid, idleMove({ x: 0, y: 0 }, 0), { x: 1, y: 0 }, 100)!;
    expect(moveEndsAt(move)).toBe(100 + MS_PER_TILE);
    expect(moveEndsAt(idleMove({ x: 0, y: 0 }, 42))).toBe(42);
  });
});

describe('nearestWalkable', () => {
  it('devolve o próprio tile quando dá para pisar', () => {
    expect(nearestWalkable(gridWithWall(), { x: 1, y: 1 })).toEqual({ x: 1, y: 1 });
  });

  it('procura o tile livre mais próximo', () => {
    const near = nearestWalkable(gridWithWall(), { x: 2, y: 1 })!;
    expect(Math.abs(near.x - 2) + Math.abs(near.y - 1)).toBe(1);
  });

  it('aceita pontos fora do mapa', () => {
    expect(nearestWalkable(gridWithWall(), { x: -3, y: 10 })).toEqual({ x: 0, y: 3 });
  });

  it('devolve null se nada for caminhável', () => {
    const grid = { width: 2, height: 2, walkable: new Uint8Array(4) };
    expect(nearestWalkable(grid, { x: 0, y: 0 })).toBeNull();
  });

  it('acha tiles livres no mapa padrão', () => {
    const map = createDefaultOfficeMap();
    const grid = buildWalkGrid(map);
    const tile = nearestWalkable(grid, { x: 0, y: 0 })!;
    expect(grid.walkable[tile.y * grid.width + tile.x]).toBe(1);
  });
});

describe('patrolStep', () => {
  const waypoints = [
    { x: 0, y: 0 },
    { x: 4, y: 0 },
    { x: 5, y: 3 },
  ];

  it('vai para o próximo ponto da ronda', () => {
    const step = patrolStep(gridWithWall(), idleMove({ x: 0, y: 0 }, 0), waypoints, 0, 0)!;
    expect(step.index).toBe(1);
    expect(finalTile(step.move)).toEqual({ x: 4, y: 0 });
    expect(step.arrivesAt).toBe(moveEndsAt(step.move));
  });

  it('volta ao começo depois do último ponto', () => {
    const step = patrolStep(gridWithWall(), idleMove({ x: 5, y: 3 }, 0), waypoints, 2, 0)!;
    expect(step.index).toBe(0);
  });

  it('pula pontos inalcançáveis', () => {
    const blocked = [
      { x: 0, y: 0 },
      { x: 2, y: 0 },
      { x: 5, y: 3 },
    ];
    const step = patrolStep(gridWithWall(), idleMove({ x: 0, y: 0 }, 0), blocked, 0, 0)!;
    expect(step.index).toBe(2);
  });

  it('devolve null se nenhum ponto for alcançável', () => {
    expect(
      patrolStep(gridWithWall(), idleMove({ x: 0, y: 0 }, 0), [{ x: 0, y: 0 }], 0, 0),
    ).toBeNull();
  });
});
