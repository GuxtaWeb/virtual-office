import { Controller, Get, Header, Param, Query, UseGuards } from '@nestjs/common';
import { chatHistoryQuerySchema, type ChatHistoryQuery, type ChatMessageDto } from '@vo/shared';
import { CurrentUser } from '../../common/auth/current-user.decorator.js';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard.js';
import type { AuthUser } from '../../common/auth/token.service.js';
import { ZodPipe } from '../../common/validation/zod.js';
import { ChatService } from './chat.service.js';

/** `GET /api/offices/:id/messages` (docs/API.md §2.1, rota 11). */
@Controller('offices/:id/messages')
@UseGuards(JwtAuthGuard)
export class ChatController {
  constructor(private readonly chat: ChatService) {}

  /** 200 `ChatMessageDto[]`, mais novas primeiro. */
  @Get()
  @Header('Cache-Control', 'no-store')
  history(
    @CurrentUser() user: AuthUser,
    @Param('id') officeId: string,
    @Query(new ZodPipe(chatHistoryQuerySchema)) query: ChatHistoryQuery,
  ): Promise<ChatMessageDto[]> {
    return this.chat.history(officeId, user.userId, query);
  }
}
