import { createDefaultOfficeMap, type WallKind } from '@vo/shared';
import { describe, expect, it } from 'vitest';
import { alphaAt, rgbAt, type Pixels } from './pixels';
import { WALL_HEIGHT, renderWall, wallArtKey, wallNeighbors, type WallNeighbors } from './wall-art';

const NONE: WallNeighbors = { SE: null, SW: null, NW: null, NE: null };

function alphas(p: Pixels): number[] {
  const out: number[] = [];
  for (let y = 0; y < p.height; y++) for (let x = 0; x < p.width; x++) out.push(alphaAt(p, x, y));
  return out;
}

const filled = (p: Pixels) => alphas(p).filter((a) => a > 0).length;

describe('renderWall', () => {
  it.each(['plaster', 'brick'] as WallKind[])(
    '%s: bloco opaco de um tile com a altura da parede',
    (kind) => {
      const art = renderWall(kind, NONE);
      expect(art.pixels.width).toBe(64);
      expect(art.pixels.height).toBe(32 + WALL_HEIGHT);
      expect(art.offsetX).toBe(-32);
      expect(art.offsetY).toBe(-WALL_HEIGHT);
      for (const a of alphas(art.pixels)) expect(a === 0 || a === 255).toBe(true);
      expect(art.slices).toHaveLength(1);
      expect(art.slices[0]!.front).toBe(false);
    },
  );

  it('esconde a face encostada numa parede opaca (sem costura entre blocos)', () => {
    const alone = filled(renderWall('plaster', NONE).pixels);
    const withSw = filled(renderWall('plaster', { ...NONE, SW: 'brick' }).pixels);
    const withSe = filled(renderWall('plaster', { ...NONE, SE: 'plaster' }).pixels);
    expect(alone - withSw).toBe(32 * WALL_HEIGHT);
    expect(alone - withSe).toBe(32 * WALL_HEIGHT);
    // Vidro é transparente: a face atrás dele continua desenhada.
    expect(filled(renderWall('plaster', { ...NONE, SW: 'glass' }).pixels)).toBe(alone);
  });

  it('vidro: painel fino translúcido com caixilho opaco', () => {
    const art = renderWall('glass', { ...NONE, SE: 'glass', NW: 'glass' });
    const a = alphas(art.pixels);
    expect(a.some((v) => v > 0 && v < 200)).toBe(true);
    expect(a.some((v) => v === 255)).toBe(true);
    // Mais fino que o bloco opaco.
    expect(filled(art.pixels)).toBeLessThan(filled(renderWall('plaster', NONE).pixels) / 2);
  });

  it('vidro estende braços só na direção das paredes vizinhas', () => {
    const post = filled(renderWall('glass', NONE).pixels);
    const oneArm = filled(renderWall('glass', { ...NONE, SE: 'plaster' }).pixels);
    const straight = filled(renderWall('glass', { ...NONE, SE: 'glass', NW: 'glass' }).pixels);
    expect(oneArm).toBeGreaterThan(post);
    expect(straight).toBeGreaterThan(oneArm);
    const alongX = renderWall('glass', { ...NONE, SE: 'glass', NW: 'glass' });
    const alongY = renderWall('glass', { ...NONE, SW: 'glass', NE: 'glass' });
    expect(alongX.pixels.data).not.toEqual(alongY.pixels.data);
  });

  it('tijolo e reboco têm cores diferentes; a arte é determinística', () => {
    const brick = renderWall('brick', NONE);
    const plaster = renderWall('plaster', NONE);
    const px = (p: Pixels) => rgbAt(p, 20, 70);
    expect(px(brick.pixels)).not.toEqual(px(plaster.pixels));
    expect(renderWall('brick', NONE).pixels.data).toEqual(brick.pixels.data);
  });
});

describe('wallArtKey', () => {
  it('só muda quando o desenho muda', () => {
    expect(wallArtKey('plaster', NONE)).toBe(wallArtKey('plaster', { ...NONE }));
    // Vizinho de vidro em +x não esconde a face nem é do mesmo tipo: mesmo desenho.
    expect(wallArtKey('plaster', { ...NONE, SE: 'glass' })).toBe(wallArtKey('plaster', NONE));
    expect(wallArtKey('plaster', { ...NONE, SE: 'brick' })).not.toBe(wallArtKey('plaster', NONE));
    expect(wallArtKey('glass', { ...NONE, NE: 'plaster' })).not.toBe(wallArtKey('glass', NONE));
    expect(wallArtKey('glass', { ...NONE, NE: 'plaster' })).toBe(
      wallArtKey('glass', { ...NONE, NE: 'glass' }),
    );
  });
});

describe('wallNeighbors', () => {
  it('lê as paredes nos quatro lados (fora do mapa = sem parede)', () => {
    const map = createDefaultOfficeMap();
    // (0,0): canto de trás; +x e +y têm parede, −x e −y estão fora do mapa.
    expect(wallNeighbors(map, 0, 0)).toEqual({ SE: 'plaster', SW: 'plaster', NW: null, NE: null });
    // (23, 6): vidro entre a área de trabalho e a Sala Aurora; vizinhos de vidro em −y e +y.
    expect(wallNeighbors(map, 23, 6)).toEqual({ SE: null, SW: 'glass', NW: null, NE: 'glass' });
    // (23, 5): logo abaixo da porta (23, 4).
    expect(wallNeighbors(map, 23, 5).NE).toBeNull();
  });
});
