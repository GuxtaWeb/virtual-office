import { Module } from '@nestjs/common';
import { EmptyPresenceReader } from './empty-presence.reader.js';
import { PresenceReader } from './presence.reader.js';

/**
 * Fase 2 · agente Multiplayer (F2-MP-01..03): gateway (`office:join`/`leave`,
 * `player:move`, `zone:lock`), `PresenceService` e `ZoneLockService` no Redis.
 *
 * Contrato fixo: este módulo **exporta `PresenceReader`** (Chat e Voz injetam).
 * Hoje ele aponta para `EmptyPresenceReader`; o Multiplayer troca por
 * `{ provide: PresenceReader, useExisting: PresenceService }`.
 */
@Module({
  providers: [{ provide: PresenceReader, useClass: EmptyPresenceReader }],
  exports: [PresenceReader],
})
export class RealtimeModule {}
