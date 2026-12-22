import { Inject, Injectable, Logger } from '@nestjs/common';
import { createZoneLookup, currentTile, type PlayerState } from '@vo/shared';
import { OfficeMapService } from '../../common/maps/office-map.service.js';
import { decodeRecord, encodeRecord, isExpired, type PresenceRecord } from './presence-record.js';
import { PresenceReader } from './presence.reader.js';
import {
  REALTIME_CLOCK,
  REALTIME_OPTIONS,
  REALTIME_STORE,
  SYSTEM_CLOCK,
  realtimeKeys,
  type RealtimeClock,
  type RealtimeOptions,
} from './realtime.constants.js';
import type { RealtimeStore } from './realtime-store.js';

/** Devolvido pela função de `update` para não gravar nada. */
export const KEEP: unique symbol = Symbol('KEEP');

export interface PresenceUpdate {
  /** `updated`: gravou (criou, trocou ou apagou); `unchanged`: KEEP; `full`: escritório cheio. */
  outcome: 'updated' | 'unchanged' | 'full';
  previous: PresenceRecord | null;
  next: PresenceRecord | null;
}

export interface PresenceUpdateOptions {
  /** Limite de presenças ao criar uma nova (`MAX_PLAYERS_PER_OFFICE`). */
  maxPlayers?: number;
}

/** Tentativas de `update` quando outra instância grava o mesmo jogador ao mesmo tempo. */
const MAX_CAS_ATTEMPTS = 10;

/**
 * Presença dos jogadores no Redis (`presence:{officeId}`, docs/EVENTS.md §9).
 *
 * Implementa o `PresenceReader` que Chat e Voz injetam: as leituras devolvem só o `PlayerState`
 * de quem está presente (conectado ou dentro da tolerância de reconexão). As escritas são do
 * próprio Multiplayer, sempre por `update` (troca atômica do campo do jogador).
 */
@Injectable()
export class PresenceService extends PresenceReader {
  private readonly logger = new Logger(PresenceService.name);

  constructor(
    @Inject(REALTIME_STORE) private readonly store: RealtimeStore,
    private readonly maps: OfficeMapService,
    @Inject(REALTIME_OPTIONS) private readonly options: RealtimeOptions,
    @Inject(REALTIME_CLOCK) private readonly clock: RealtimeClock = SYSTEM_CLOCK,
  ) {
    super();
  }

  // ------------------------------------------------------------------ PresenceReader

  async getPlayer(officeId: string, userId: string): Promise<PlayerState | null> {
    const record = await this.getRecord(officeId, userId);
    return record && !isExpired(record, this.clock.now(), this.options.graceMs)
      ? record.player
      : null;
  }

  async listPlayers(officeId: string): Promise<PlayerState[]> {
    return this.livePlayers(await this.listRecords(officeId), this.clock.now());
  }

  async getCurrentZoneId(
    officeId: string,
    userId: string,
    now: number = this.clock.now(),
  ): Promise<string | null> {
    const player = await this.getPlayer(officeId, userId);
    if (!player) return null;
    const { map } = await this.maps.getCurrent(officeId);
    return createZoneLookup(map)(currentTile(player.move, now))?.id ?? null;
  }

  async listUsersInZone(
    officeId: string,
    zoneId: string,
    now: number = this.clock.now(),
  ): Promise<string[]> {
    const players = await this.listPlayers(officeId);
    if (players.length === 0) return [];
    const { map } = await this.maps.getCurrent(officeId);
    const zoneOf = createZoneLookup(map);
    return players
      .filter((player) => zoneOf(currentTile(player.move, now))?.id === zoneId)
      .map((player) => player.userId);
  }

  // ------------------------------------------------------------------ registros (Multiplayer)

  /** Registro cru do jogador, inclusive se a tolerância já acabou (veja `isExpired`). */
  async getRecord(officeId: string, userId: string): Promise<PresenceRecord | null> {
    const raw = await this.store.hget(realtimeKeys.presence(officeId), userId);
    return raw === null ? null : this.decode(officeId, userId, raw);
  }

  /** Todos os registros do escritório, por userId (crus, como `getRecord`). */
  async listRecords(officeId: string): Promise<Map<string, PresenceRecord>> {
    const records = new Map<string, PresenceRecord>();
    for (const [userId, raw] of await this.store.hgetall(realtimeKeys.presence(officeId))) {
      const record = this.decode(officeId, userId, raw);
      if (record) records.set(userId, record);
    }
    return records;
  }

  /** `PlayerState` de quem ainda conta como presente em `now`. */
  livePlayers(records: Map<string, PresenceRecord>, now: number): PlayerState[] {
    return [...records.values()]
      .filter((record) => !isExpired(record, now, this.options.graceMs))
      .map((record) => record.player);
  }

  /**
   * Lê o registro, aplica `mutate` e grava com troca atômica. Se outra instância gravou o mesmo
   * jogador no meio, refaz a conta em cima do valor novo. `mutate` devolve o registro novo, `null`
   * para apagar ou `KEEP` para não mexer; pode lançar (o erro sai daqui sem nada gravado).
   */
  async update(
    officeId: string,
    userId: string,
    mutate: (current: PresenceRecord | null) => PresenceRecord | null | typeof KEEP,
    { maxPlayers = 0 }: PresenceUpdateOptions = {},
  ): Promise<PresenceUpdate> {
    const key = realtimeKeys.presence(officeId);
    for (let attempt = 0; attempt < MAX_CAS_ATTEMPTS; attempt++) {
      const raw = await this.store.hget(key, userId);
      const previous = raw === null ? null : this.decode(officeId, userId, raw);
      const next = mutate(previous);
      if (next === KEEP) return { outcome: 'unchanged', previous, next: previous };
      if (raw === null && next === null) return { outcome: 'unchanged', previous, next };

      const result = await this.store.hcas(
        key,
        userId,
        raw,
        next === null ? null : encodeRecord(next),
        maxPlayers,
      );
      if (result === 'ok') return { outcome: 'updated', previous, next };
      if (result === 'full') return { outcome: 'full', previous, next: previous };
    }
    throw new Error(
      `Presença de ${userId} em ${officeId}: gravação concorrente não convergiu em ${MAX_CAS_ATTEMPTS} tentativas.`,
    );
  }

  private decode(officeId: string, userId: string, raw: string): PresenceRecord | null {
    const record = decodeRecord(raw);
    if (!record) this.logger.warn(`Presença inválida ignorada (${officeId}/${userId}).`);
    return record;
  }
}
