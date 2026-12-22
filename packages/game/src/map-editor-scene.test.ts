import {
  createDefaultOfficeMap,
  FLOOR_KINDS,
  FURNITURE_KINDS,
  WALL_KINDS,
  type FurnitureInstance,
  type OfficeMapData,
  type WallKind,
} from '@vo/shared';
import { describe, expect, it } from 'vitest';
import { EditorScenePlan, editorFrames, labelTile, zoneCells } from './map-editor-scene';
import { hash2 } from './pixels';
import { buildScenePlan, type PlanSprite } from './scene-plan';

const map = createDefaultOfficeMap();
const byOwner = (a: PlanSprite, b: PlanSprite) =>
  a.owner.localeCompare(b.owner) || a.frame.localeCompare(b.frame);
const sorted = (sprites: Iterable<PlanSprite>) => [...sprites].sort(byOwner);

describe('EditorScenePlan', () => {
  it('na primeira vez, entrega o mapa inteiro, igual ao desenho do jogo', () => {
    const scene = new EditorScenePlan();
    const changes = scene.update(map);
    expect(changes.floor).toHaveLength(map.width * map.height);
    expect(changes.added).toHaveLength(map.furniture.length);
    expect(sorted(scene.sprites())).toEqual(sorted(buildScenePlan(map).sprites));
  });

  it('depois, só o que mudou: a parede nova e as vizinhas, que mudam de desenho', () => {
    const scene = new EditorScenePlan();
    scene.update(map);
    const walls = [...map.walls];
    const i = 15 * map.width + 1; // encostado na parede de tijolo em x = 0
    walls[i] = 'brick';
    expect(scene.update({ ...map, walls })).toEqual({
      resized: false,
      floor: [],
      walls: [i - 1, i],
      removed: [],
      added: [],
    });
    expect(scene.wallAt(i)?.owner).toBe('wall:1,15');
    expect(scene.update({ ...map, walls }).walls).toEqual([]);
  });

  it('móvel movido sai e entra de novo; o resto fica', () => {
    const scene = new EditorScenePlan();
    scene.update(map);
    const furniture = map.furniture.map((f) => (f.id === 'f1' ? { ...f, x: 3 } : { ...f }));
    const changes = scene.update({ ...map, furniture });
    expect(changes.removed).toEqual(['f1']);
    expect(changes.added.map((f) => f.id)).toEqual(['f1']);
    expect(scene.update({ ...map, furniture: furniture.slice(1) }).removed).toEqual(['f1']);
  });

  it('mapa de outro tamanho recomeça do zero', () => {
    const scene = new EditorScenePlan();
    scene.update(map);
    const small: OfficeMapData = {
      schemaVersion: 1,
      width: 8,
      height: 8,
      floor: new Array(64).fill('wood'),
      walls: new Array(64).fill(null),
      furniture: [],
      zones: [],
      spawn: { x: 0, y: 0 },
    };
    const changes = scene.update(small);
    expect(changes.resized).toBe(true);
    expect(changes.floor).toHaveLength(64);
    expect([...scene.sprites()]).toEqual([]);
  });

  it('muitas mudanças em sequência dão o mesmo que desenhar o mapa final de uma vez', () => {
    const scene = new EditorScenePlan();
    let current = map;
    scene.update(current);
    for (let step = 0; step < 150; step++) {
      const r = (n: number, seed: number) => Math.floor(hash2(step, seed, 77) * n);
      const i = r(map.width * map.height, 1);
      if (step % 3 === 0) {
        const floor = [...current.floor];
        floor[i] = [null, ...FLOOR_KINDS][r(6, 2)]!;
        current = { ...current, floor };
      } else if (step % 3 === 1) {
        const walls = [...current.walls];
        walls[i] = ([null, ...WALL_KINDS] as (WallKind | null)[])[r(4, 3)]!;
        current = { ...current, walls };
      } else {
        const item: FurnitureInstance = {
          id: `f${1 + r(130, 4)}`,
          kind: FURNITURE_KINDS[r(FURNITURE_KINDS.length, 5)]!,
          x: r(20, 6),
          y: r(20, 7),
          rotation: r(4, 8) as 0 | 1 | 2 | 3,
        };
        const others = current.furniture.filter((f) => f.id !== item.id);
        current = { ...current, furniture: step % 2 ? others : [...others, item] };
      }
      scene.update(current);
    }
    expect(sorted(scene.sprites())).toEqual(sorted(buildScenePlan(current).sprites));
  });
});

describe('editorFrames', () => {
  it('tem todo desenho de parede e de móvel que uma edição pode pedir', () => {
    const frames = editorFrames();
    // 200 tiles de cada tipo de parede com vizinhos sorteados, e todo móvel em toda rotação.
    const walls = map.walls.map(
      (_, i) => ([null, ...WALL_KINDS] as (WallKind | null)[])[Math.floor(hash2(i, 1, 3) * 4)]!,
    );
    const furniture = FURNITURE_KINDS.flatMap((kind, k) =>
      ([0, 1, 2, 3] as const).map((rotation) => ({
        id: `${kind}-${rotation}`,
        kind,
        x: k,
        y: rotation,
        rotation,
      })),
    );
    for (const sprite of buildScenePlan({ ...map, walls, furniture }).sprites) {
      expect(frames.has(sprite.frame), sprite.frame).toBe(true);
    }
  });
});

describe('zoneCells', () => {
  it('marca só os lados que dão para fora da sala', () => {
    // Uma fileira de três: as pontas fecham, o meio só tem os lados de cima e de baixo.
    const cells = zoneCells(8, [9, 10, 11]);
    expect(cells.map((c) => c.tile)).toEqual([
      { x: 1, y: 1 },
      { x: 2, y: 1 },
      { x: 3, y: 1 },
    ]);
    expect(cells.map((c) => c.sides)).toEqual(['NE SW NW', 'NE SW', 'NE SE SW']);
  });

  it('não confunde o fim de uma linha com o começo da seguinte', () => {
    expect(zoneCells(8, [7, 8]).map((c) => c.sides)).toEqual(['NE SE SW NW', 'NE SE SW NW']);
  });
});

describe('labelTile', () => {
  it('é um tile da própria sala, perto do meio dela', () => {
    expect(labelTile(8, [])).toBeNull();
    expect(labelTile(8, [0, 1, 2, 8, 9, 10, 16, 17, 18])).toEqual({ x: 1, y: 1 });
    // Em forma de L, o meio cai fora da sala.
    const el = [0, 8, 16, 24, 32, 33, 34, 35, 36];
    const tile = labelTile(8, el)!;
    expect(el).toContain(tile.y * 8 + tile.x);
  });
});
