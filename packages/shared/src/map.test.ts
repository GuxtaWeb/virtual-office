import { describe, expect, it } from 'vitest';
import { FURNITURE_CATALOG, FURNITURE_KINDS, type FurnitureKind } from './catalog.js';
import { MAX_PLAYERS_PER_OFFICE } from './constants.js';
import type { Direction, TilePos } from './iso.js';
import {
  buildWalkGrid,
  createZoneLookup,
  entryTile,
  furnitureFootprint,
  officeMapSchema,
  seatFacing,
  tileIndex,
  type FurnitureInstance,
  type OfficeMapData,
} from './map.js';
import { findPath, isWalkable } from './pathfinding.js';
import { createDefaultOfficeMap } from './templates/default-office.js';

function issuePaths(map: unknown): string[] {
  const result = officeMapSchema.safeParse(map);
  if (result.success) return [];
  return result.error.issues.map((i) => i.path.join('.'));
}

describe('createDefaultOfficeMap', () => {
  const map = createDefaultOfficeMap();

  it('gera um mapa 32×24 válido', () => {
    expect(map.width).toBe(32);
    expect(map.height).toBe(24);
    expect(officeMapSchema.safeParse(map).success).toBe(true);
  });

  it('tem recepção, área de trabalho, lounge e duas salas privadas', () => {
    const zones = Object.fromEntries(map.zones.map((z) => [z.id, z]));
    expect(zones['reception']?.kind).toBe('OPEN');
    expect(zones['workspace']?.kind).toBe('OPEN');
    expect(zones['lounge']?.kind).toBe('OPEN');
    expect(zones['meeting-a']).toMatchObject({ kind: 'PRIVATE', name: 'Sala Aurora' });
    expect(zones['meeting-b']).toMatchObject({ kind: 'PRIVATE', name: 'Sala Boreal' });
  });

  it('o spawn fica na recepção', () => {
    expect(createZoneLookup(map)(map.spawn)?.id).toBe('reception');
  });

  it('dá para andar do spawn até dentro de cada sala privada', () => {
    const grid = buildWalkGrid(map);
    for (const id of ['meeting-a', 'meeting-b']) {
      const zone = map.zones.find((z) => z.id === id)!;
      const target = zone.tiles
        .map((i) => ({ x: i % map.width, y: Math.floor(i / map.width) }))
        .find((p) => isWalkable(grid, p))!;
      expect(findPath(grid, map.spawn, target)).not.toBeNull();
    }
  });

  it('usa só móveis do catálogo', () => {
    for (const f of map.furniture) expect(FURNITURE_CATALOG[f.kind]).toBeDefined();
  });

  it('quem senta olha para a mesa ou o balcão mais próximo', () => {
    const tables: FurnitureKind[] = [
      'desk',
      'desk-pc',
      'meeting-table',
      'coffee-table',
      'reception-desk',
    ];
    const step: Record<Direction, [number, number]> = {
      NE: [0, -1],
      SE: [1, 0],
      SW: [0, 1],
      NW: [-1, 0],
    };
    const tableTiles = new Set(
      map.furniture
        .filter((f) => tables.includes(f.kind))
        .flatMap(furnitureFootprint)
        .map((t) => `${t.x},${t.y}`),
    );
    /** Lados do assento com uma mesa a exatos `reach` tiles. */
    const sidesWithTable = (seat: FurnitureInstance, reach: number) =>
      (Object.keys(step) as Direction[]).filter((side) =>
        furnitureFootprint(seat).some((t) =>
          tableTiles.has(`${t.x + step[side][0] * reach},${t.y + step[side][1] * reach}`),
        ),
      );

    const seats = map.furniture.filter((f) => FURNITURE_CATALOG[f.kind].seat);
    const wrong: string[] = [];
    let alone = 0;
    for (const seat of seats) {
      const near = sidesWithTable(seat, 1);
      const sides = near.length > 0 ? near : sidesWithTable(seat, 2);
      if (sides.length === 0) alone++;
      else if (!sides.includes(seatFacing(seat.kind, seat.rotation)!)) {
        wrong.push(`${seat.kind} em (${seat.x}, ${seat.y}): deveria olhar para ${sides.join('/')}`);
      }
    }
    expect(wrong).toEqual([]);
    expect(seats.length).toBeGreaterThan(50);
    expect(alone).toBe(1); // o segundo sofá da recepção
  });
});

describe('officeMapSchema rejeita mapas inválidos', () => {
  const base = (): OfficeMapData => structuredClone(createDefaultOfficeMap());

  it('spawn sobre parede', () => {
    const map = base();
    map.walls[tileIndex(map, map.spawn)] = 'plaster';
    expect(issuePaths(map)).toContain('spawn');
  });

  it('móvel fora do mapa', () => {
    const map = base();
    map.furniture.push({ id: 'fora', kind: 'desk', x: 31, y: 0, rotation: 0 });
    expect(issuePaths(map).some((p) => p.startsWith('furniture'))).toBe(true);
  });

  it('zonas com tile em comum', () => {
    const map = base();
    const shared = map.zones[0]!.tiles[0]!;
    map.zones[1]!.tiles.push(shared);
    expect(issuePaths(map).some((p) => p.startsWith('zones'))).toBe(true);
  });

  it('tile repetido dentro da mesma zona', () => {
    const map = base();
    const zone = map.zones[0]!;
    zone.tiles.push(zone.tiles[0]!);
    expect(issuePaths(map)).toContain(`zones.0.tiles.${zone.tiles.length - 1}`);
  });

  it('arrays de piso com tamanho errado', () => {
    const map = base();
    map.floor.pop();
    expect(issuePaths(map)).toContain('floor');
  });

  it('ids de móveis repetidos', () => {
    const map = base();
    map.furniture.push({ ...map.furniture[0]! });
    expect(issuePaths(map).some((p) => p.startsWith('furniture'))).toBe(true);
  });
});

describe('buildWalkGrid', () => {
  const map = createDefaultOfficeMap();

  it('bloqueia paredes e móveis que bloqueiam, mas não cadeiras', () => {
    const grid = buildWalkGrid(map);
    const wallIdx = map.walls.findIndex((w) => w !== null);
    expect(grid.walkable[wallIdx]).toBe(0);
    const desk = map.furniture.find((f) => FURNITURE_CATALOG[f.kind].blocking)!;
    for (const t of furnitureFootprint(desk)) expect(isWalkable(grid, t)).toBe(false);
    const chair = map.furniture.find((f) => f.kind === 'office-chair')!;
    expect(isWalkable(grid, { x: chair.x, y: chair.y })).toBe(true);
  });

  it('bloqueia todos os tiles de uma zona trancada', () => {
    const grid = buildWalkGrid(map, { blockedZoneIds: ['meeting-a'] });
    const zone = map.zones.find((z) => z.id === 'meeting-a')!;
    for (const i of zone.tiles) expect(grid.walkable[i]).toBe(0);
  });
});

describe('seatFacing', () => {
  it('o assento gira de 90 em 90 graus a partir de NE', () => {
    expect([0, 1, 2, 3].map((r) => seatFacing('chair', r))).toEqual(['NE', 'NW', 'SW', 'SE']);
  });

  it('só vale para móveis em que se senta', () => {
    for (const kind of FURNITURE_KINDS) {
      expect(seatFacing(kind, 0), kind).toBe(FURNITURE_CATALOG[kind].seat ? 'NE' : null);
    }
  });
});

describe('furnitureFootprint', () => {
  it('troca largura e altura nas rotações 1 e 3', () => {
    expect(furnitureFootprint({ id: 'a', kind: 'desk', x: 2, y: 3, rotation: 0 })).toEqual([
      { x: 2, y: 3 },
      { x: 3, y: 3 },
    ]);
    expect(furnitureFootprint({ id: 'b', kind: 'desk', x: 2, y: 3, rotation: 1 })).toEqual([
      { x: 2, y: 3 },
      { x: 2, y: 4 },
    ]);
  });
});

describe('entryTile', () => {
  const map = createDefaultOfficeMap();
  const { spawn } = map;
  const beside = { x: spawn.x + 1, y: spawn.y };

  it('com o spawn livre, é o spawn', () => {
    expect(entryTile(map, [])).toEqual(spawn);
    expect(entryTile(map, [beside])).toEqual(spawn);
  });

  it('com o spawn ocupado, é um tile livre ao lado', () => {
    expect(entryTile(map, [spawn])).toEqual(beside);
  });

  it('o escritório lotado entra sem ninguém em cima de ninguém, todos na zona do spawn', () => {
    const grid = buildWalkGrid(map);
    const zoneOf = createZoneLookup(map);
    const taken: TilePos[] = [];
    for (let i = 0; i < MAX_PLAYERS_PER_OFFICE; i++) taken.push(entryTile(map, taken));
    expect(new Set(taken.map((t) => tileIndex(map, t))).size).toBe(MAX_PLAYERS_PER_OFFICE);
    for (const tile of taken) {
      expect(isWalkable(grid, tile)).toBe(true);
      expect(zoneOf(tile)?.id).toBe('reception');
    }
  });

  it('sem tile livre na zona do spawn, é o spawn: ninguém entra direto em outra sala', () => {
    const small = structuredClone(map);
    const reception = small.zones.find((zone) => zone.id === 'reception')!;
    reception.tiles = [tileIndex(small, spawn), tileIndex(small, beside)];
    expect(entryTile(small, [spawn])).toEqual(beside);
    expect(entryTile(small, [spawn, beside])).toEqual(spawn);
  });
});
