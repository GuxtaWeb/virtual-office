import { Module } from '@nestjs/common';
import { RealtimeModule } from '../realtime/realtime.module.js';
import { LiveKitAdmin, RoomServiceLiveKitAdmin } from './livekit-admin.js';
import { MEDIA_SWEEP_DELAY, MediaGuard, randomSweepDelay } from './media-guard.js';
import { MediaController } from './media.controller.js';
import { MediaService } from './media.service.js';
import { RoomEpochs } from './room-epochs.js';

/**
 * Fase 3 · agente Voz (F3-VO-01): `POST /media/token` e a guarda das salas do LiveKit.
 * O `PresenceReader` vem do `RealtimeModule`.
 */
@Module({
  imports: [RealtimeModule],
  controllers: [MediaController],
  providers: [
    MediaService,
    MediaGuard,
    { provide: MEDIA_SWEEP_DELAY, useValue: randomSweepDelay },
    RoomEpochs,
    { provide: LiveKitAdmin, useClass: RoomServiceLiveKitAdmin },
  ],
})
export class MediaModule {}
