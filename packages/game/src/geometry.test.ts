import { tileToScreen } from '@vo/shared';
import { describe, expect, it } from 'vitest';
import {
  boundsCenter,
  boundsOf,
  boxFaces,
  clampPoint,
  mapFloorBounds,
  pickTile,
  tileDiamond,
} from './geometry';

describe('tileDiamond', () => {
  it('devolve topo, direita, baixo e esquerda do losango 64×32', () => {
    expect(tileDiamond({ x: 0, y: 0 })).toEqual([
      { x: 0, y: -16 },
      { x: 32, y: 0 },
      { x: 0, y: 16 },
      { x: -32, y: 0 },
    ]);
    expect(tileDiamond({ x: 1, y: 0 })).toEqual([
      { x: 32, y: 0 },
      { x: 64, y: 16 },
      { x: 32, y: 32 },
      { x: 0, y: 16 },
    ]);
  });

  it('encolhe com inset (em tiles)', () => {
    const [top, right, bottom, left] = tileDiamond({ x: 0, y: 0 }, 0.25);
    expect(top).toEqual({ x: 0, y: -8 });
    expect(right).toEqual({ x: 16, y: 0 });
    expect(bottom).toEqual({ x: 0, y: 8 });
    expect(left).toEqual({ x: -16, y: 0 });
  });
});

describe('boxFaces', () => {
  it('extruda um tile para cima com faces esquerda (SW) e direita (SE)', () => {
    const faces = boxFaces({ x: 0, y: 0, w: 1, h: 1 }, { height: 10 });
    expect(faces.top).toEqual([
      { x: 0, y: -26 },
      { x: 32, y: -10 },
      { x: 0, y: 6 },
      { x: -32, y: -10 },
    ]);
    expect(faces.right).toEqual([
      { x: 32, y: -10 },
      { x: 0, y: 6 },
      { x: 0, y: 16 },
      { x: 32, y: 0 },
    ]);
    expect(faces.left).toEqual([
      { x: -32, y: -10 },
      { x: 0, y: 6 },
      { x: 0, y: 16 },
      { x: -32, y: 0 },
    ]);
  });

  it('cobre áreas de vários tiles e respeita lift', () => {
    const faces = boxFaces({ x: 2, y: 1, w: 2, h: 1 }, { height: 0, lift: 4 });
    // Canto da frente = (x + w − ½, y + h − ½) = (3.5, 1.5).
    const front = tileToScreen({ x: 3.5, y: 1.5 });
    expect(faces.top[2]).toEqual({ x: front.x, y: front.y - 4 });
  });

  it('insetX e insetY afinam a caixa em cada eixo', () => {
    const faces = boxFaces({ x: 0, y: 0, w: 2, h: 1 }, { height: 0, insetX: 0, insetY: 0.5 });
    // Com insetY 0.5 a caixa vira uma linha: o canto de trás e o da esquerda coincidem na direção y.
    expect(faces.top[0]).toEqual(tileToScreen({ x: -0.5, y: 0 }));
    expect(faces.top[3]).toEqual(tileToScreen({ x: -0.5, y: 0 }));
  });
});

describe('bounds', () => {
  it('boundsOf e boundsCenter', () => {
    const b = boundsOf([
      { x: -3, y: 4 },
      { x: 5, y: -2 },
      { x: 1, y: 10 },
    ]);
    expect(b).toEqual({ minX: -3, minY: -2, maxX: 5, maxY: 10 });
    expect(boundsCenter(b)).toEqual({ x: 1, y: 4 });
    expect(boundsOf([])).toEqual({ minX: 0, minY: 0, maxX: 0, maxY: 0 });
  });

  it('mapFloorBounds cobre o piso inteiro do mapa 32×24', () => {
    expect(mapFloorBounds({ width: 32, height: 24 })).toEqual({
      minX: -768,
      minY: -16,
      maxX: 1024,
      maxY: 880,
    });
  });

  it('clampPoint prende o ponto dentro dos limites', () => {
    const b = { minX: 0, minY: 0, maxX: 10, maxY: 20 };
    expect(clampPoint({ x: -5, y: 30 }, b)).toEqual({ x: 0, y: 20 });
    expect(clampPoint({ x: 4, y: 5 }, b)).toEqual({ x: 4, y: 5 });
  });
});

describe('pickTile', () => {
  const map = { width: 32, height: 24 };

  it('acha o tile pelo centro do losango em todo o mapa', () => {
    for (let y = 0; y < map.height; y++) {
      for (let x = 0; x < map.width; x++) {
        expect(pickTile(map, tileToScreen({ x, y }))).toEqual({ x, y });
      }
    }
  });

  it('acha o tile perto das bordas do losango', () => {
    const c = tileToScreen({ x: 5, y: 7 });
    expect(pickTile(map, { x: c.x + 30, y: c.y })).toEqual({ x: 5, y: 7 });
    expect(pickTile(map, { x: c.x, y: c.y - 15 })).toEqual({ x: 5, y: 7 });
  });

  it('devolve null fora do mapa', () => {
    expect(pickTile(map, { x: 0, y: -20 })).toBeNull();
    expect(pickTile(map, tileToScreen({ x: 32, y: 0 }))).toBeNull();
    expect(pickTile(map, tileToScreen({ x: 0, y: 24 }))).toBeNull();
    expect(pickTile(map, tileToScreen({ x: -1, y: 5 }))).toBeNull();
  });
});
