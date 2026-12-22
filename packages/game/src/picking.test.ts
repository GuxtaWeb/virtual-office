import { createDefaultOfficeMap, tileToScreen, type OfficeMapData } from '@vo/shared';
import { describe, expect, it, vi } from 'vitest';
import { playerDepth } from './depth';
import { SpritePicker, pickAt, routeClick, type PlayerHitBox } from './picking';
import { buildScenePlan } from './scene-plan';

function smallMap(): OfficeMapData {
  const W = 5;
  const H = 5;
  const walls = new Array(W * H).fill(null);
  walls[2 * W + 3] = 'brick';
  return {
    schemaVersion: 1,
    width: W,
    height: H,
    floor: new Array(W * H).fill('concrete'),
    walls,
    furniture: [{ id: 'est', kind: 'bookshelf', x: 1, y: 3, rotation: 0 }],
    zones: [],
    spawn: { x: 0, y: 0 },
  };
}

function setup(map = smallMap()) {
  const plan = buildScenePlan(map);
  const picker = new SpritePicker(plan.sprites, plan.frames);
  return { map, plan, picker };
}

const at = (x: number, y: number, z = 0) => {
  const p = tileToScreen({ x, y });
  return { x: p.x, y: p.y - z };
};

describe('pickAt', () => {
  it('chão: o tile sob o ponto (hit test do losango)', () => {
    const { map, picker } = setup();
    expect(pickAt({ picker, map, world: at(0, 0), players: [] })).toEqual({
      kind: 'tile',
      tile: { x: 0, y: 0 },
    });
    expect(pickAt({ picker, map, world: at(4, 4), players: [] })).toEqual({
      kind: 'tile',
      tile: { x: 4, y: 4 },
    });
    // Perto da borda do losango, ainda dentro do tile (4, 0).
    expect(pickAt({ picker, map, world: { x: 4 * 32 + 28, y: 4 * 16 }, players: [] })).toEqual({
      kind: 'tile',
      tile: { x: 4, y: 0 },
    });
  });

  it('fora do mapa: nada', () => {
    const { map, picker } = setup();
    expect(pickAt({ picker, map, world: at(-2, 1), players: [] })).toBeNull();
    expect(pickAt({ picker, map, world: at(7, 7), players: [] })).toBeNull();
  });

  it('parede alta: vale o tile da parede, não o chão atrás dela', () => {
    const { map, picker } = setup();
    // 40 px acima do centro da parede (3, 2): no chão seria o tile (2, 1).
    expect(pickAt({ picker, map, world: at(3, 2, 40), players: [] })).toEqual({
      kind: 'tile',
      tile: { x: 3, y: 2 },
    });
  });

  it('recorte translúcido (esmaecido) deixa o clique passar', () => {
    const { map, picker, plan } = setup();
    const wall = plan.sprites.findIndex((s) => s.layer === 'wall');
    const hit = pickAt({
      picker,
      map,
      world: at(3, 2, 40),
      players: [],
      isFaded: (i) => i === wall,
    });
    expect(hit).toEqual({ kind: 'tile', tile: { x: 2, y: 1 } });
  });

  it('avatar na frente ganha do móvel; sem onPlayerClick o avatar é ignorado', () => {
    const { map, picker } = setup();
    const feet = at(2, 4);
    const player: PlayerHitBox = {
      userId: 'u1',
      x: feet.x,
      y: feet.y,
      depth: playerDepth({ x: 2, y: 4 }),
    };
    const point = { x: feet.x, y: feet.y - 30 };
    expect(pickAt({ picker, map, world: point, players: [player] })).toEqual({
      kind: 'player',
      userId: 'u1',
    });
    const behind = { ...player, depth: playerDepth({ x: 0, y: 3 }) };
    const r = pickAt({
      picker,
      map,
      world: { x: at(1, 3).x, y: at(1, 3).y - 30 },
      players: [{ ...behind, x: at(1, 3).x, y: at(1, 3).y + 10 }],
    });
    expect(r).toEqual({ kind: 'tile', tile: { x: 1, y: 3 } });
  });
});

describe('routeClick', () => {
  it('clique em parede não lança erro e chega ao onTileClick com o tile da parede', () => {
    const map = createDefaultOfficeMap();
    const plan = buildScenePlan(map);
    const picker = new SpritePicker(plan.sprites, plan.frames);
    const onTileClick = vi.fn();
    // Meio da face da frente da parede (5, 0), 30 px acima do chão.
    const face = at(5, 0.5, 30);
    const pick = pickAt({ picker, map, world: { x: face.x - 4, y: face.y }, players: [] });
    expect(pick).toEqual({ kind: 'tile', tile: { x: 5, y: 0 } });
    expect(() => routeClick(pick, { onTileClick })).not.toThrow();
    expect(onTileClick).toHaveBeenCalledWith({ x: 5, y: 0 });
  });

  it('erro no callback é registrado, não propagado', () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const boom = () => {
      throw new Error('falhou');
    };
    expect(() =>
      routeClick({ kind: 'tile', tile: { x: 1, y: 1 } }, { onTileClick: boom }),
    ).not.toThrow();
    expect(() =>
      routeClick({ kind: 'player', userId: 'x' }, { onPlayerClick: boom }),
    ).not.toThrow();
    expect(err).toHaveBeenCalledTimes(2);
    err.mockRestore();
  });

  it('sem callbacks ou sem alvo: nada acontece', () => {
    expect(() => routeClick(null, {})).not.toThrow();
    expect(() => routeClick({ kind: 'tile', tile: { x: 0, y: 0 } }, {})).not.toThrow();
  });
});
