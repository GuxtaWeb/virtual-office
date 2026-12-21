import { describe, expect, it } from 'vitest';
import { directionBetween, isoDepth, screenToTile, tileDistance, tileToScreen } from './iso.js';

describe('tileToScreen', () => {
  it('projeta +x para baixo-direita e +y para baixo-esquerda', () => {
    expect(tileToScreen({ x: 0, y: 0 })).toEqual({ x: 0, y: 0 });
    expect(tileToScreen({ x: 1, y: 0 })).toEqual({ x: 32, y: 16 });
    expect(tileToScreen({ x: 0, y: 1 })).toEqual({ x: -32, y: 16 });
  });

  it('aceita posições fracionárias (avatar no meio do passo)', () => {
    expect(tileToScreen({ x: 0.5, y: 0 })).toEqual({ x: 16, y: 8 });
  });
});

describe('screenToTile', () => {
  it('é o inverso de tileToScreen para tiles inteiros', () => {
    for (let i = 0; i < 20; i++) {
      const p = { x: Math.floor(Math.random() * 64), y: Math.floor(Math.random() * 64) };
      expect(screenToTile(tileToScreen(p))).toEqual(p);
    }
  });

  it('arredonda um ponto dentro do losango para o próprio tile', () => {
    const c = tileToScreen({ x: 5, y: 3 });
    expect(screenToTile({ x: c.x + 10, y: c.y + 2 })).toEqual({ x: 5, y: 3 });
  });
});

describe('directionBetween', () => {
  it('usa as 4 diagonais isométricas', () => {
    expect(directionBetween({ x: 0, y: 0 }, { x: 1, y: 0 })).toBe('SE');
    expect(directionBetween({ x: 0, y: 0 }, { x: 0, y: 1 })).toBe('SW');
    expect(directionBetween({ x: 1, y: 0 }, { x: 0, y: 0 })).toBe('NW');
    expect(directionBetween({ x: 0, y: 1 }, { x: 0, y: 0 })).toBe('NE');
  });

  it('devolve SE quando os pontos são iguais', () => {
    expect(directionBetween({ x: 2, y: 2 }, { x: 2, y: 2 })).toBe('SE');
  });
});

describe('tileDistance e isoDepth', () => {
  it('mede distância euclidiana em tiles', () => {
    expect(tileDistance({ x: 0, y: 0 }, { x: 3, y: 4 })).toBe(5);
  });

  it('ordena profundidade por x + y', () => {
    expect(isoDepth({ x: 2, y: 3 })).toBe(5);
  });
});
