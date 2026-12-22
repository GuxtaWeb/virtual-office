import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  UseFilters,
  UseGuards,
} from '@nestjs/common';
import {
  createInviteInputSchema,
  type CreateInviteInput,
  type InviteDto,
  type InvitePreviewDto,
  type OfficeDto,
} from '@vo/shared';
import { CurrentUser } from '../../common/auth/current-user.decorator.js';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard.js';
import type { AuthUser } from '../../common/auth/token.service.js';
import { ZodPipe } from '../../common/validation/zod.js';
import { InviteTokenFilter } from './invite-token.filter.js';
import { InvitesService } from './invites.service.js';

/** Os convites de um escritório, para `OWNER` e `ADMIN` (docs/API.md §2.1, rotas 16 a 18). */
@Controller('offices/:id/invites')
@UseGuards(JwtAuthGuard)
export class OfficeInvitesController {
  constructor(private readonly invites: InvitesService) {}

  /** Corpo `createInviteInputSchema` → 201 `InviteDto`. `{}` usa os padrões. */
  @Post()
  @HttpCode(HttpStatus.CREATED)
  create(
    @CurrentUser() user: AuthUser,
    @Param('id') officeId: string,
    @Body(new ZodPipe(createInviteInputSchema)) input: CreateInviteInput,
  ): Promise<InviteDto> {
    return this.invites.create(officeId, user.userId, input);
  }

  /** 200 `InviteDto[]`. */
  @Get()
  @Header('Cache-Control', 'no-store')
  list(@CurrentUser() user: AuthUser, @Param('id') officeId: string): Promise<InviteDto[]> {
    return this.invites.list(officeId, user.userId);
  }

  /** 204: revoga, sem apagar a linha. */
  @Delete(':inviteId')
  @HttpCode(HttpStatus.NO_CONTENT)
  revoke(
    @CurrentUser() user: AuthUser,
    @Param('id') officeId: string,
    @Param('inviteId') inviteId: string,
  ): Promise<void> {
    return this.invites.revoke(officeId, user.userId, inviteId);
  }
}

/** O link do convite, para quem o recebeu (docs/API.md §2.1, rotas 19 e 20). */
@Controller('invites/:token')
@UseFilters(InviteTokenFilter)
export class InvitesController {
  constructor(private readonly invites: InvitesService) {}

  /** Pública: 200 `InvitePreviewDto`. */
  @Get()
  @Header('Cache-Control', 'no-store')
  preview(@Param('token') token: string): Promise<InvitePreviewDto> {
    return this.invites.preview(token);
  }

  /** 200 `OfficeDto`. Convite que não vale mais → 410 `INVITE_INVALID`. */
  @Post('accept')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  accept(@CurrentUser() user: AuthUser, @Param('token') token: string): Promise<OfficeDto> {
    return this.invites.accept(token, user.userId);
  }
}
