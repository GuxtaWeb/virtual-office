import { z } from 'zod';
import {
  FLOOR_KINDS,
  FURNITURE_CATALOG,
  FURNITURE_KINDS,
  WALL_KINDS,
  type FurnitureKind,
} from './catalog.js';
import { MAP_MAX_SIZE, MAP_MIN_SIZE } from './constants.js';
import type { Direction, TilePos } from './iso.js';
import { findNearestTile, type WalkGrid } from './pathfinding.js';
import { nameSchema } from './schemas/text.js';

export const tilePosSchema = z.object({
  x: z
    .int()
    .min(0)
    .max(MAP_MAX_SIZE - 1),
  y: z
    .int()
    .min(0)
    .max(MAP_MAX_SIZE - 1),
});

export const furnitureInstanceSchema = z.object({
  id: z.string().min(1).max(64),
  kind: z.enum(FURNITURE_KINDS),
  /** Canto de menor x e y da área ocupada. */
  x: z.int().min(0),
  y: z.int().min(0),
  /**
   * Giro em passos de 90°. A frente do móvel (tela, gaveta, porta) olha para SW, SE, NE e NW
   * nas rotações 0, 1, 2 e 3. No assento, o encosto é que fica desse lado: quem senta olha para
   * o lado oposto (`seatFacing`). Assim, a cadeira na frente de uma mesa tem a rotação da mesa.
   */
  rotation: z.literal([0, 1, 2, 3]),
});
export type FurnitureInstance = z.infer<typeof furnitureInstanceSchema>;

export const ZONE_KINDS = ['OPEN', 'PRIVATE'] as const;
export type ZoneKind = (typeof ZONE_KINDS)[number];

export const zoneIdSchema = z
  .string()
  .regex(/^[a-z0-9][a-z0-9-]{0,63}$/, 'id de zona: minúsculas, números e hífen');

export const zoneDefSchema = z.object({
  id: zoneIdSchema,
  name: nameSchema(1, 40),
  kind: z.enum(ZONE_KINDS),
  /** Índices de tile (`y * width + x`). */
  tiles: z.array(z.int().min(0)).max(MAP_MAX_SIZE * MAP_MAX_SIZE),
});
export type ZoneDef = z.infer<typeof zoneDefSchema>;

const officeMapShape = z.object({
  schemaVersion: z.literal(1),
  width: z.int().min(MAP_MIN_SIZE).max(MAP_MAX_SIZE),
  height: z.int().min(MAP_MIN_SIZE).max(MAP_MAX_SIZE),
  /** Piso por tile (`y * width + x`); `null` = vazio, ninguém pisa. */
  floor: z.array(z.enum(FLOOR_KINDS).nullable()),
  /** Parede por tile; `null` = sem parede. Parede sempre bloqueia. */
  walls: z.array(z.enum(WALL_KINDS).nullable()),
  furniture: z.array(furnitureInstanceSchema).max(2_000),
  zones: z.array(zoneDefSchema).max(64),
  spawn: tilePosSchema,
});
export type OfficeMapData = z.infer<typeof officeMapShape>;

export function tileIndex(map: { width: number }, p: TilePos): number {
  return p.y * map.width + p.x;
}

export function furnitureSize(kind: FurnitureKind, rotation: number): { w: number; h: number } {
  const { w, h } = FURNITURE_CATALOG[kind].size;
  return rotation % 2 === 1 ? { w: h, h: w } : { w, h };
}

const SEAT_FACING: readonly Direction[] = ['NE', 'NW', 'SW', 'SE'];

/** Para onde olha quem senta no móvel, ou `null` se ele não é assento. */
export function seatFacing(kind: FurnitureKind, rotation: number): Direction | null {
  if (!FURNITURE_CATALOG[kind].seat) return null;
  return SEAT_FACING[((rotation % 4) + 4) % 4]!;
}

/** Tiles ocupados por um móvel, em ordem de linha (y) e coluna (x). */
export function furnitureFootprint(f: FurnitureInstance): TilePos[] {
  const { w, h } = furnitureSize(f.kind, f.rotation);
  const tiles: TilePos[] = [];
  for (let dy = 0; dy < h; dy++) {
    for (let dx = 0; dx < w; dx++) tiles.push({ x: f.x + dx, y: f.y + dy });
  }
  return tiles;
}

export interface BuildWalkGridOptions {
  /** Zonas tratadas como bloqueadas (ex.: salas trancadas para este jogador). */
  blockedZoneIds?: Iterable<string>;
}

/** Caminhável = tem piso, não tem parede, sem móvel que bloqueia e fora de zona bloqueada. */
export function buildWalkGrid(map: OfficeMapData, opts: BuildWalkGridOptions = {}): WalkGrid {
  const { width, height } = map;
  const total = width * height;
  const walkable = new Uint8Array(total);
  for (let i = 0; i < total; i++) {
    walkable[i] = map.floor[i] != null && map.walls[i] == null ? 1 : 0;
  }
  for (const f of map.furniture) {
    if (!FURNITURE_CATALOG[f.kind].blocking) continue;
    for (const t of furnitureFootprint(f)) {
      if (t.x < width && t.y < height) walkable[t.y * width + t.x] = 0;
    }
  }
  const blocked = new Set(opts.blockedZoneIds ?? []);
  if (blocked.size > 0) {
    for (const zone of map.zones) {
      if (!blocked.has(zone.id)) continue;
      for (const i of zone.tiles) if (i < total) walkable[i] = 0;
    }
  }
  return { width, height, walkable };
}

/** Função rápida tile → zona (ou `null`). */
export function createZoneLookup(map: OfficeMapData): (p: TilePos) => ZoneDef | null {
  const total = map.width * map.height;
  const owner = new Int32Array(total).fill(-1);
  map.zones.forEach((zone, zi) => {
    for (const i of zone.tiles) if (i < total && owner[i] === -1) owner[i] = zi;
  });
  return (p) => {
    if (!Number.isInteger(p.x) || !Number.isInteger(p.y)) return null;
    if (p.x < 0 || p.y < 0 || p.x >= map.width || p.y >= map.height) return null;
    const zi = owner[p.y * map.width + p.x]!;
    return zi >= 0 ? map.zones[zi]! : null;
  };
}

/**
 * Onde aparece quem entra: no `spawn` ou, se já tem alguém nele, no tile livre mais perto, sem
 * sair da zona do `spawn`. Com a zona cheia, no próprio `spawn`.
 */
export function entryTile(map: OfficeMapData, occupied: readonly TilePos[]): TilePos {
  const taken = new Set(occupied.map((tile) => tileIndex(map, tile)));
  const isFree = (tile: TilePos) => !taken.has(tileIndex(map, tile));
  if (isFree(map.spawn)) return map.spawn;
  const zoneOf = createZoneLookup(map);
  const zoneId = zoneOf(map.spawn)?.id;
  const inZone = (tile: TilePos) => zoneOf(tile)?.id === zoneId;
  return findNearestTile(buildWalkGrid(map), map.spawn, isFree, inZone) ?? map.spawn;
}

/** Schema completo do mapa, com as regras de consistência entre campos. */
export const officeMapSchema = officeMapShape.superRefine((map, ctx) => {
  const { width, height } = map;
  const total = width * height;
  if (map.floor.length !== total) {
    ctx.addIssue({
      code: 'custom',
      path: ['floor'],
      message: `floor deve ter ${total} itens (width × height)`,
    });
  }
  if (map.walls.length !== total) {
    ctx.addIssue({
      code: 'custom',
      path: ['walls'],
      message: `walls deve ter ${total} itens (width × height)`,
    });
  }
  if (map.floor.length !== total || map.walls.length !== total) return;

  const inBounds = (p: TilePos) => p.x >= 0 && p.y >= 0 && p.x < width && p.y < height;

  const furnitureIds = new Set<string>();
  map.furniture.forEach((f, i) => {
    if (furnitureIds.has(f.id)) {
      ctx.addIssue({
        code: 'custom',
        path: ['furniture', i, 'id'],
        message: `id de móvel repetido: ${f.id}`,
      });
    }
    furnitureIds.add(f.id);
    for (const t of furnitureFootprint(f)) {
      if (!inBounds(t)) {
        ctx.addIssue({
          code: 'custom',
          path: ['furniture', i],
          message: `móvel ${f.id} sai do mapa`,
        });
        break;
      }
      if (map.floor[t.y * width + t.x] == null) {
        ctx.addIssue({
          code: 'custom',
          path: ['furniture', i],
          message: `móvel ${f.id} fora do piso`,
        });
        break;
      }
    }
  });

  const zoneIds = new Set<string>();
  const owner = new Int32Array(total).fill(-1);
  map.zones.forEach((zone, zi) => {
    if (zoneIds.has(zone.id)) {
      ctx.addIssue({
        code: 'custom',
        path: ['zones', zi, 'id'],
        message: `id de zona repetido: ${zone.id}`,
      });
    }
    zoneIds.add(zone.id);
    zone.tiles.forEach((t, ti) => {
      const path = ['zones', zi, 'tiles', ti];
      if (t >= total) {
        ctx.addIssue({ code: 'custom', path, message: `zona ${zone.id}: tile ${t} fora do mapa` });
        return;
      }
      if (map.floor[t] == null || map.walls[t] != null) {
        ctx.addIssue({
          code: 'custom',
          path,
          message: `zona ${zone.id}: tile ${t} precisa de piso e não pode ser parede`,
        });
      }
      const previous = owner[t]!;
      if (previous === zi) {
        ctx.addIssue({ code: 'custom', path, message: `zona ${zone.id}: tile ${t} repetido` });
      } else if (previous !== -1) {
        ctx.addIssue({
          code: 'custom',
          path,
          message: `zona ${zone.id}: tile ${t} já pertence à zona ${map.zones[previous]!.id}`,
        });
      } else {
        owner[t] = zi;
      }
    });
  });

  if (!inBounds(map.spawn)) {
    ctx.addIssue({ code: 'custom', path: ['spawn'], message: 'spawn fora do mapa' });
  } else if (buildWalkGrid(map).walkable[tileIndex(map, map.spawn)] !== 1) {
    ctx.addIssue({
      code: 'custom',
      path: ['spawn'],
      message: 'spawn precisa ser um tile caminhável',
    });
  }
});
