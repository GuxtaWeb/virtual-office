import { Body, Controller, Header, HttpCode, HttpStatus, Post, UseGuards } from '@nestjs/common';
import { mediaTokenInputSchema, type MediaTokenInput, type MediaTokenResponse } from '@vo/shared';
import { CurrentUser } from '../../common/auth/current-user.decorator.js';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard.js';
import type { AuthUser } from '../../common/auth/token.service.js';
import { ZodPipe } from '../../common/validation/zod.js';
import { MediaService } from './media.service.js';

/** `POST /api/media/token` (docs/API.md §2, rota 22). */
@Controller('media')
@UseGuards(JwtAuthGuard)
export class MediaController {
  constructor(private readonly media: MediaService) {}

  /** 200 `MediaTokenResponse`, sem cache: o token vale 60 s e só para quem pediu. */
  @Post('token')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  token(
    @CurrentUser() user: AuthUser,
    @Body(new ZodPipe(mediaTokenInputSchema)) input: MediaTokenInput,
  ): Promise<MediaTokenResponse> {
    return this.media.issueToken(user.userId, input);
  }
}
