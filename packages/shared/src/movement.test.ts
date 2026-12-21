import { describe, expect, it } from 'vitest';
import { MS_PER_TILE } from './constants.js';
import {
  composeMove,
  currentTile,
  idleMove,
  moveDurationMs,
  nextAnchor,
  sampleMove,
  type MoveState,
} from './movement.js';

const T0 = 1_000_000;

describe('sampleMove', () => {
  const m: MoveState = {
    from: { x: 0, y: 0 },
    path: [{ x: 1, y: 0 }],
    startedAt: T0,
    direction: 'SE',
  };

  it('interpola no meio do passo', () => {
    expect(sampleMove(m, T0 + 125)).toEqual({
      position: { x: 0.5, y: 0 },
      direction: 'SE',
      moving: true,
    });
  });

  it('para no último tile ao fim da rota', () => {
    expect(sampleMove(m, T0 + moveDurationMs(m))).toEqual({
      position: { x: 1, y: 0 },
      direction: 'SE',
      moving: false,
    });
  });

  it('fica na origem antes de começar', () => {
    expect(sampleMove(m, T0 - 50).position).toEqual({ x: 0, y: 0 });
  });

  it('parado olha para a direção guardada', () => {
    expect(sampleMove(idleMove({ x: 3, y: 4 }, T0, 'NW'), T0 + 10)).toEqual({
      position: { x: 3, y: 4 },
      direction: 'NW',
      moving: false,
    });
  });
});

describe('moveDurationMs e currentTile', () => {
  const m: MoveState = {
    from: { x: 0, y: 0 },
    path: [
      { x: 1, y: 0 },
      { x: 2, y: 0 },
      { x: 2, y: 1 },
    ],
    startedAt: T0,
    direction: 'SW',
  };

  it('leva 250 ms por tile', () => {
    expect(MS_PER_TILE).toBe(250);
    expect(moveDurationMs(m)).toBe(750);
  });

  it('arredonda a posição para o tile mais próximo', () => {
    expect(currentTile(m, T0 + 100)).toEqual({ x: 0, y: 0 });
    expect(currentTile(m, T0 + 400)).toEqual({ x: 2, y: 0 });
    expect(currentTile(m, T0 + 10_000)).toEqual({ x: 2, y: 1 });
  });
});

describe('nextAnchor', () => {
  const m: MoveState = {
    from: { x: 0, y: 0 },
    path: [
      { x: 1, y: 0 },
      { x: 2, y: 0 },
      { x: 3, y: 0 },
    ],
    startedAt: T0,
    direction: 'SE',
  };

  it('no meio do caminho devolve o próximo tile e quando chega nele', () => {
    expect(nextAnchor(m, T0 + 260)).toEqual({ tile: { x: 2, y: 0 }, at: T0 + 500 });
  });

  it('parado devolve o tile atual e o instante atual', () => {
    expect(nextAnchor(m, T0 + 5_000)).toEqual({ tile: { x: 3, y: 0 }, at: T0 + 5_000 });
  });

  it('exatamente sobre um tile devolve esse tile', () => {
    expect(nextAnchor(m, T0 + 250)).toEqual({ tile: { x: 1, y: 0 }, at: T0 + 250 });
  });
});

describe('composeMove (mudar de rota sem voltar nem teleportar)', () => {
  const m: MoveState = {
    from: { x: 0, y: 0 },
    path: [
      { x: 1, y: 0 },
      { x: 2, y: 0 },
      { x: 3, y: 0 },
    ],
    startedAt: T0,
    direction: 'SE',
  };

  it('mantém a posição contínua no instante da troca', () => {
    const now = T0 + 260;
    const anchor = nextAnchor(m, now).tile; // (2,0)
    const redirected = composeMove(m, now, [
      { x: 2, y: 1 },
      { x: 2, y: 2 },
    ]);
    expect(anchor).toEqual({ x: 2, y: 0 });
    expect(redirected.from).toEqual({ x: 1, y: 0 });
    expect(redirected.path).toEqual([
      { x: 2, y: 0 },
      { x: 2, y: 1 },
      { x: 2, y: 2 },
    ]);
    expect(redirected.startedAt).toBe(T0 + 250);
    expect(redirected.direction).toBe('SW');
    expect(sampleMove(redirected, now).position).toEqual(sampleMove(m, now).position);
  });

  it('parado começa do tile atual, agora', () => {
    const now = T0 + 9_000;
    const redirected = composeMove(m, now, [{ x: 3, y: 1 }]);
    expect(redirected).toEqual({
      from: { x: 3, y: 0 },
      path: [{ x: 3, y: 1 }],
      startedAt: now,
      direction: 'SW',
    });
  });

  it('rota vazia a partir da âncora termina no próximo tile', () => {
    const now = T0 + 260;
    const redirected = composeMove(m, now, []);
    expect(redirected.path).toEqual([{ x: 2, y: 0 }]);
    expect(sampleMove(redirected, T0 + 10_000).position).toEqual({ x: 2, y: 0 });
  });
});
