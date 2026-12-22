import { Inject, Injectable } from '@nestjs/common';
import type { MoveState, OfficeMapData } from '@vo/shared';
import { occupiedZoneIds } from './movement-rules.js';
import { REALTIME_STORE, realtimeKeys } from './realtime.constants.js';
import type { RealtimeStore } from './realtime-store.js';

/** Resultado de `releaseEmpty`. */
export interface LockRelease {
  /** Salas cuja tranca caiu agora (quem soltou emite `zone:locked` com `byUserId: null`). */
  released: string[];
  /** Salas que continuam trancadas. */
  locked: string[];
}

/**
 * Tranca das salas privadas (docs/EVENTS.md §5), no Redis: `zonelock:{officeId}` é um hash
 * zoneId → userId de quem trancou. Só guarda o estado; as regras de quem pode trancar e os avisos
 * ficam no `RealtimeService`.
 */
@Injectable()
export class ZoneLockService {
  constructor(@Inject(REALTIME_STORE) private readonly store: RealtimeStore) {}

  /** zoneId → userId de quem trancou. */
  list(officeId: string): Promise<Map<string, string>> {
    return this.store.hgetall(realtimeKeys.zoneLocks(officeId));
  }

  /** Tranca a sala (ou passa a tranca para `userId`). `true` se algo mudou. */
  async lock(officeId: string, zoneId: string, userId: string): Promise<boolean> {
    const key = realtimeKeys.zoneLocks(officeId);
    if ((await this.store.hget(key, zoneId)) === userId) return false;
    await this.store.hset(key, zoneId, userId);
    return true;
  }

  /** Destranca a sala. `true` se ela estava trancada. */
  unlock(officeId: string, zoneId: string): Promise<boolean> {
    return this.store.hdel(realtimeKeys.zoneLocks(officeId), zoneId);
  }

  /**
   * Solta as trancas das salas que esvaziaram (ninguém com o tile atual dentro em `now`) e das que
   * não são mais salas privadas do mapa. `locks` é a leitura de `list`: a liberação é uma troca
   * atômica contra o dono lido ali, então uma tranca renovada no meio continua, e duas varreduras
   * ao mesmo tempo soltam cada sala uma vez só.
   */
  async releaseEmpty(
    officeId: string,
    locks: ReadonlyMap<string, string>,
    map: OfficeMapData,
    players: Iterable<{ move: MoveState }>,
    now: number,
  ): Promise<LockRelease> {
    const result: LockRelease = { released: [], locked: [] };
    if (locks.size === 0) return result;

    const key = realtimeKeys.zoneLocks(officeId);
    const occupied = occupiedZoneIds(map, players, now);
    for (const [zoneId, holder] of locks) {
      const zone = map.zones.find((candidate) => candidate.id === zoneId);
      const keep = zone?.kind === 'PRIVATE' && occupied.has(zoneId);
      if (!keep && (await this.store.hcas(key, zoneId, holder, null)) === 'ok') {
        result.released.push(zoneId);
      } else if (keep || (await this.store.hget(key, zoneId)) !== null) {
        result.locked.push(zoneId);
      }
    }
    return result;
  }
}
