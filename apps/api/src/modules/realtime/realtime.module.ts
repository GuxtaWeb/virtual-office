import { Module } from '@nestjs/common';
import { RedisService } from '../../infra/redis/redis.service.js';
import { PlayerDirectory } from './player-directory.js';
import { PresenceReader } from './presence.reader.js';
import { PresenceService } from './presence.service.js';
import {
  DEFAULT_REALTIME_OPTIONS,
  REALTIME_OPTIONS,
  REALTIME_STORE,
} from './realtime.constants.js';
import { RealtimeGateway } from './realtime.gateway.js';
import { RealtimeService } from './realtime.service.js';
import { RedisRealtimeStore } from './realtime-store.js';

/**
 * Fase 2 · agente Multiplayer (F2-MP-01..03): gateway Socket.IO (`office:join`/`leave`,
 * `player:move`, `zone:lock`, `media:state`), presença (`PresenceService`) e trancas de sala
 * (`ZoneLockService`) no Redis.
 *
 * Contrato fixo: este módulo **exporta `PresenceReader`** (Chat e Voz injetam), implementado
 * pelo `PresenceService`.
 */
@Module({
  providers: [
    { provide: REALTIME_OPTIONS, useValue: DEFAULT_REALTIME_OPTIONS },
    {
      provide: REALTIME_STORE,
      inject: [RedisService],
      useFactory: (redis: RedisService) => new RedisRealtimeStore(redis.client),
    },
    PresenceService,
    { provide: PresenceReader, useExisting: PresenceService },
    PlayerDirectory,
    RealtimeService,
    RealtimeGateway,
  ],
  exports: [PresenceReader],
})
export class RealtimeModule {}
