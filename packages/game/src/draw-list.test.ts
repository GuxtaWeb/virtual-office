import {
  createDefaultOfficeMap,
  tileToScreen,
  type FloorKind,
  type FurnitureInstance,
  type OfficeMapData,
  type WallKind,
} from '@vo/shared';
import { describe, expect, it } from 'vitest';
import { DEPTH, objectDepth, overlayDepth, playerDepth } from './depth';
import { buildMapDrawList, tileMarkerShapes, zoneOverlayShapes } from './draw-list';

function smallMap(
  furniture: FurnitureInstance[],
  walls: Array<[number, number, WallKind]> = [],
): OfficeMapData {
  const width = 8;
  const height = 8;
  const floor: (FloorKind | null)[] = new Array<FloorKind | null>(width * height).fill('wood');
  floor[7] = null; // (7,0) sem piso
  const wallList: (WallKind | null)[] = new Array<WallKind | null>(width * height).fill(null);
  for (const [x, y, kind] of walls) wallList[y * width + x] = kind;
  return {
    schemaVersion: 1,
    width,
    height,
    floor,
    walls: wallList,
    furniture,
    zones: [{ id: 'sala', name: 'Sala', kind: 'PRIVATE', tiles: [9, 10, 17, 18] }],
    spawn: { x: 4, y: 4 },
  };
}

describe('depth', () => {
  it('avatar no mesmo tile de um móvel fica na frente; um tile atrás fica atrás', () => {
    const front = { x: 3, y: 4 };
    expect(playerDepth(front)).toBeGreaterThan(objectDepth(front));
    expect(playerDepth({ x: 2, y: 4 })).toBeLessThan(objectDepth(front));
    expect(playerDepth({ x: 3, y: 5 })).toBeGreaterThan(objectDepth(front));
  });

  it('camadas do chão ficam abaixo de qualquer objeto, e rótulos acima de tudo', () => {
    const lowest = objectDepth({ x: 0, y: 0 });
    for (const d of [DEPTH.floor, DEPTH.decal, DEPTH.zoneOverlay, DEPTH.marker])
      expect(d).toBeLessThan(lowest);
    expect(overlayDepth({ x: 0, y: 0 })).toBeGreaterThan(playerDepth({ x: 63, y: 63 }));
  });
});

describe('buildMapDrawList', () => {
  it('desenha um losango de piso por tile com piso', () => {
    const map = createDefaultOfficeMap();
    const { floor } = buildMapDrawList(map);
    const withFloor = map.floor.filter((f) => f !== null).length;
    expect(floor).toHaveLength(withFloor);
    expect(buildMapDrawList(smallMap([])).floor).toHaveLength(63);
  });

  it('pisos dividem textura por tipo e paridade (nunca uma textura gigante do mapa inteiro)', () => {
    const { floor } = buildMapDrawList(smallMap([]));
    const a = floor.find((f) => f.id === 'floor:0,0')!;
    const b = floor.find((f) => f.id === 'floor:2,0')!;
    const c = floor.find((f) => f.id === 'floor:1,0')!;
    expect(a.layer).toBe('floor');
    expect(a.depth).toBe(DEPTH.floor);
    expect(a.origin).toEqual(tileToScreen({ x: 0, y: 0 }));
    expect(b.origin).toEqual(tileToScreen({ x: 2, y: 0 }));
    expect(a.textureKey).toBe(b.textureKey);
    expect(a.textureKey).not.toBe(c.textureKey);
    expect(new Set(floor.map((f) => f.textureKey)).size).toBe(2);
    for (const s of a.shapes) {
      for (const pt of s.points) {
        expect(Math.abs(pt.x)).toBeLessThanOrEqual(32);
        expect(Math.abs(pt.y)).toBeLessThanOrEqual(16);
      }
    }
  });

  it('gera um item por parede e por móvel do mapa padrão', () => {
    const map = createDefaultOfficeMap();
    const { items } = buildMapDrawList(map);
    const walls = map.walls.filter((w) => w !== null).length;
    expect(items.filter((i) => i.id.startsWith('wall:'))).toHaveLength(walls);
    expect(items.filter((i) => i.id.startsWith('furniture:'))).toHaveLength(map.furniture.length);
    expect(items).toHaveLength(walls + map.furniture.length);
  });

  it('paredes são blocos com profundidade do próprio tile', () => {
    const { items } = buildMapDrawList(smallMap([], [[2, 3, 'brick']]));
    const wall = items.find((i) => i.id === 'wall:2,3')!;
    expect(wall.layer).toBe('object');
    expect(wall.textureKey).toBe('wall:brick');
    expect(wall.depth).toBe(objectDepth({ x: 2, y: 3 }));
    expect(wall.origin).toEqual(tileToScreen({ x: 2, y: 3 }));
    expect(wall.shapes.length).toBeGreaterThanOrEqual(3);
  });

  it('móvel de vários tiles usa o tile mais à frente para a profundidade', () => {
    const table: FurnitureInstance = { id: 'm', kind: 'meeting-table', x: 2, y: 3, rotation: 0 };
    const { items } = buildMapDrawList(smallMap([table]));
    const item = items.find((i) => i.id === 'furniture:m')!;
    expect(item.depth).toBe(objectDepth({ x: 4, y: 4 }));
    expect(item.textureKey).toBe('furniture:meeting-table:3x2');
    expect(item.origin).toEqual(tileToScreen({ x: 2, y: 3 }));
  });

  it('rotação 1 troca largura e altura', () => {
    const tv: FurnitureInstance = { id: 'tv', kind: 'tv-screen', x: 1, y: 2, rotation: 1 };
    const { items } = buildMapDrawList(smallMap([tv]));
    const item = items.find((i) => i.id === 'furniture:tv')!;
    expect(item.textureKey).toBe('furniture:tv-screen:1x2');
    expect(item.depth).toBe(objectDepth({ x: 1, y: 3 }));
  });

  it('tapete é decalque no chão, abaixo de tudo que fica em pé', () => {
    const rug: FurnitureInstance = { id: 'r', kind: 'rug', x: 1, y: 1, rotation: 0 };
    const { items } = buildMapDrawList(smallMap([rug]));
    const item = items.find((i) => i.id === 'furniture:r')!;
    expect(item.layer).toBe('decal');
    expect(item.depth).toBe(DEPTH.decal);
  });

  it('móveis iguais compartilham textura e formas (relativas à origem)', () => {
    const a: FurnitureInstance = { id: 'a', kind: 'desk-pc', x: 1, y: 1, rotation: 0 };
    const b: FurnitureInstance = { id: 'b', kind: 'desk-pc', x: 4, y: 5, rotation: 0 };
    const { items } = buildMapDrawList(smallMap([a, b]));
    const ia = items.find((i) => i.id === 'furniture:a')!;
    const ib = items.find((i) => i.id === 'furniture:b')!;
    expect(ia.textureKey).toBe(ib.textureKey);
    expect(ia.shapes).toEqual(ib.shapes);
    expect(ia.origin).not.toEqual(ib.origin);
  });

  it('todos os tipos de móvel geram formas com pontos finitos', () => {
    const map = createDefaultOfficeMap();
    for (const item of buildMapDrawList(map).items) {
      expect(item.shapes.length).toBeGreaterThan(0);
      for (const s of item.shapes) {
        expect(s.points.length).toBeGreaterThanOrEqual(3);
        for (const p of s.points) expect(Number.isFinite(p.x) && Number.isFinite(p.y)).toBe(true);
      }
    }
  });
});

describe('zoneOverlayShapes', () => {
  it('pinta os tiles das zonas pedidas e ignora ids desconhecidos', () => {
    const map = createDefaultOfficeMap();
    const zoneA = map.zones.find((z) => z.id === 'meeting-a')!;
    expect(zoneOverlayShapes(map, ['meeting-a'])).toHaveLength(zoneA.tiles.length);
    expect(zoneOverlayShapes(map, ['nao-existe'])).toEqual([]);
    expect(zoneOverlayShapes(map, [])).toEqual([]);
  });
});

describe('tileMarkerShapes', () => {
  it('desenha o marcador de hover e o do próprio jogador em volta da origem', () => {
    for (const kind of ['hover', 'self'] as const) {
      const shapes = tileMarkerShapes(kind);
      expect(shapes.length).toBeGreaterThan(0);
      for (const s of shapes) {
        for (const p of s.points) {
          expect(Math.abs(p.x)).toBeLessThanOrEqual(32);
          expect(Math.abs(p.y)).toBeLessThanOrEqual(16);
        }
      }
    }
  });
});
