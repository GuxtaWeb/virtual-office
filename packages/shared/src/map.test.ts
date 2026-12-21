import { describe, expect, it } from 'vitest';
import { FURNITURE_CATALOG } from './catalog.js';
import {
  buildWalkGrid,
  createZoneLookup,
  furnitureFootprint,
  officeMapSchema,
  tileIndex,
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
