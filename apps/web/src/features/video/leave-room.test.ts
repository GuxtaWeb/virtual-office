import {
  buildWalkGrid,
  createDefaultOfficeMap,
  createZoneLookup,
  findPath,
  isWalkable,
  tileIndex,
  type OfficeMapData,
  type TilePos,
} from '@vo/shared';
import { describe, expect, it } from 'vitest';
import { tileOutsideRoom } from './leave-room';

const map = createDefaultOfficeMap();
const grid = buildWalkGrid(map);

/** Todos os tiles da sala onde alguém pode estar. */
function placesIn(zoneId: string): TilePos[] {
  const zone = map.zones.find((z) => z.id === zoneId)!;
  return zone.tiles
    .map((i) => ({ x: i % map.width, y: Math.floor(i / map.width) }))
    .filter((tile) => isWalkable(grid, tile));
}

/** Sala de paredes à volta, com uma porta em (4,2), e a zona `room` por dentro. */
function smallMap(edit: (map: OfficeMapData) => void = () => {}): OfficeMapData {
  const [width, height] = [10, 8];
  const small: OfficeMapData = {
    schemaVersion: 1,
    width,
    height,
    floor: new Array(width * height).fill('concrete'),
    walls: new Array(width * height).fill(null),
    furniture: [],
    zones: [{ id: 'room', name: 'Sala', kind: 'PRIVATE', tiles: [] }],
    spawn: { x: 9, y: 7 },
  };
  for (let y = 0; y < 5; y++) small.walls[tileIndex(small, { x: 4, y })] = 'plaster';
  for (let x = 0; x < 5; x++) small.walls[tileIndex(small, { x, y: 4 })] = 'plaster';
  small.walls[tileIndex(small, { x: 4, y: 2 })] = null;
  for (let y = 0; y < 4; y++) {
    for (let x = 0; x < 4; x++) small.zones[0]!.tiles.push(tileIndex(small, { x, y }));
  }
  edit(small);
  return small;
}

describe('tileOutsideRoom no mapa padrão', () => {
  it.each([
    ['Sala Aurora', 'meeting-a', { x: 23, y: 4 }],
    ['Sala Boreal', 'meeting-b', { x: 23, y: 11 }],
  ])('%s: de qualquer lugar da sala, a saída é a porta', (_name, zoneId, door) => {
    const places = placesIn(zoneId);
    expect(places.length).toBeGreaterThan(20);
    for (const from of places) expect(tileOutsideRoom(map, zoneId, from)).toEqual(door);
  });

  it('é o primeiro tile fora da sala no caminho a pé: até ele, só se pisa dentro', () => {
    const zoneOf = createZoneLookup(map);
    const from = { x: 31, y: 5 };
    const path = findPath(grid, from, tileOutsideRoom(map, 'meeting-a', from)!)!;
    expect(path.slice(0, -1).every((tile) => zoneOf(tile)?.id === 'meeting-a')).toBe(true);
    expect(zoneOf(path.at(-1)!)).toBeNull();
  });

  it('quem já está fora fica onde está', () => {
    expect(tileOutsideRoom(map, 'meeting-a', { x: 23, y: 4 })).toEqual({ x: 23, y: 4 });
  });
});

describe('tileOutsideRoom em outros mapas', () => {
  const inside = { x: 1, y: 1 };

  it('anda pela porta, e não através da parede', () => {
    // Em linha reta, o lado de fora mais perto de (3,3) seria (5,3), atrás da parede.
    expect(tileOutsideRoom(smallMap(), 'room', { x: 3, y: 3 })).toEqual({ x: 4, y: 2 });
  });

  it('uma zona aberta do lado de fora serve', () => {
    const open = smallMap((m) => {
      m.zones.push({
        id: 'hall',
        name: 'Hall',
        kind: 'OPEN',
        tiles: [tileIndex(m, { x: 4, y: 2 })],
      });
    });
    expect(tileOutsideRoom(open, 'room', inside)).toEqual({ x: 4, y: 2 });
  });

  it('não leva para dentro de outra sala privada: passa por ela até sair', () => {
    const chained = smallMap((m) => {
      const tiles = [4, 5, 6].map((x) => tileIndex(m, { x, y: 2 }));
      m.zones.push({ id: 'other', name: 'Outra', kind: 'PRIVATE', tiles });
      for (const x of [5, 6]) {
        for (const y of [1, 3]) m.walls[tileIndex(m, { x, y })] = 'plaster';
      }
    });
    expect(tileOutsideRoom(chained, 'room', inside)).toEqual({ x: 7, y: 2 });
  });

  it('sala sem saída: null', () => {
    const closed = smallMap((m) => {
      m.walls[tileIndex(m, { x: 4, y: 2 })] = 'plaster';
    });
    expect(tileOutsideRoom(closed, 'room', inside)).toBeNull();
  });
});
