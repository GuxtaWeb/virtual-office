import { Module } from '@nestjs/common';
import { RealtimeModule } from '../realtime/realtime.module.js';
import { ChatRateLimiter } from './chat-rate-limiter.js';
import { ChatController } from './chat.controller.js';
import { ChatGateway } from './chat.gateway.js';
import { ChatService } from './chat.service.js';

/**
 * Fase 2 · agente Chat (F2-CH-01): `chat:send` (gateway), persistência e
 * `GET /offices/:id/messages`. O `PresenceReader` vem do `RealtimeModule`.
 */
@Module({
  imports: [RealtimeModule],
  controllers: [ChatController],
  providers: [ChatGateway, ChatService, ChatRateLimiter],
})
export class ChatModule {}
