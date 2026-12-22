import {
  MAX_PATH_TILES,
  buildWalkGrid,
  composeMove,
  createZoneLookup,
  currentTile,
  findPath,
  nextAnchor,
  type MoveState,
  type OfficeMapData,
  type OfficeRole,
  type TilePos,
} from '@vo/shared';

/** Entrada de `planMove`: o estado atual do jogador e o destino pedido. */
export interface MovePlanInput {
  map: OfficeMapData;
  /** `MoveState` atual do jogador, lido da presença. */
  move: MoveState;
  role: OfficeRole;
  to: TilePos;
  /** Salas trancadas agora (`zonelock:{officeId}`). */
  lockedZoneIds: Iterable<string>;
  /** Relógio do servidor. */
  now: number;
}

export type MovePlan =
  { ok: true; move: MoveState } | { ok: false; code: 'PATH_NOT_FOUND' | 'ZONE_LOCKED' };

/** `OWNER` e `ADMIN` sempre entram nas salas trancadas (docs/EVENTS.md §5). */
export function canBypassLocks(role: OfficeRole): boolean {
  return role === 'OWNER' || role === 'ADMIN';
}

/**
 * A rota de `player:move` (docs/EVENTS.md §4.2, passos 3 a 7), sem efeitos: o serviço lê o estado,
 * chama esta função e grava o resultado.
 *
 * - As salas trancadas bloqueiam a grade, menos a zona onde o jogador está agora; para `OWNER` e
 *   `ADMIN` nada bloqueia. Destino dentro de uma sala bloqueada → `ZONE_LOCKED`.
 * - A rota parte de `nextAnchor` e entra no estado por `composeMove`: o passo em andamento é
 *   mantido, então o avatar nunca volta nem teleporta.
 * - Sem caminho, ou com mais de `MAX_PATH_TILES` passos → `PATH_NOT_FOUND` (a rota nunca é cortada).
 */
export function planMove({ map, move, role, to, lockedZoneIds, now }: MovePlanInput): MovePlan {
  const zoneOf = createZoneLookup(map);
  const currentZoneId = zoneOf(currentTile(move, now))?.id ?? null;
  const blocked = canBypassLocks(role)
    ? new Set<string>()
    : new Set([...lockedZoneIds].filter((zoneId) => zoneId !== currentZoneId));

  const target = zoneOf(to);
  if (target && blocked.has(target.id)) return { ok: false, code: 'ZONE_LOCKED' };

  const anchor = nextAnchor(move, now);
  const grid = buildWalkGrid(map, { blockedZoneIds: blocked });
  const path = findPath(grid, anchor.tile, to);
  if (path === null || path.length > MAX_PATH_TILES) return { ok: false, code: 'PATH_NOT_FOUND' };
  return { ok: true, move: composeMove(move, now, path) };
}

/** Zonas com alguém dentro em `now`, pelo `currentTile` de cada jogador (docs/EVENTS.md §4.1). */
export function occupiedZoneIds(
  map: OfficeMapData,
  players: Iterable<{ move: MoveState }>,
  now: number,
): Set<string> {
  const zoneOf = createZoneLookup(map);
  const occupied = new Set<string>();
  for (const { move } of players) {
    const zone = zoneOf(currentTile(move, now));
    if (zone) occupied.add(zone.id);
  }
  return occupied;
}
