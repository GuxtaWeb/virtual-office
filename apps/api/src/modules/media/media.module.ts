import { Module } from '@nestjs/common';
import { RealtimeModule } from '../realtime/realtime.module.js';

/**
 * Fase 3 · agente Voz (F3-VO-01): `POST /media/token` e a guarda das salas do LiveKit.
 * O `PresenceReader` vem do `RealtimeModule`.
 */
@Module({ imports: [RealtimeModule] })
export class MediaModule {}
