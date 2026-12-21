import { Body, Controller, Get, Header, Patch, Put, UseGuards } from '@nestjs/common';
import {
  avatarAppearanceSchema,
  updateMeInputSchema,
  type AvatarAppearance,
  type UpdateMeInput,
  type UserDto,
} from '@vo/shared';
import { CurrentUser } from '../../common/auth/current-user.decorator.js';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard.js';
import type { AuthUser } from '../../common/auth/token.service.js';
import { ZodPipe } from '../../common/validation/zod.js';
import { UsersService } from './users.service.js';

/** `/api/me` (docs/API.md §2.1, rotas 5 a 7). Todas exigem `Authorization: Bearer`. */
@Controller('me')
@UseGuards(JwtAuthGuard)
export class UsersController {
  constructor(private readonly users: UsersService) {}

  /** 200 `UserDto`. */
  @Get()
  @Header('Cache-Control', 'no-store')
  getMe(@CurrentUser() user: AuthUser): Promise<UserDto> {
    return this.users.getMe(user.userId);
  }

  /** Corpo `updateMeInputSchema` (só `displayName`) → 200 `UserDto`. */
  @Patch()
  updateMe(
    @CurrentUser() user: AuthUser,
    @Body(new ZodPipe(updateMeInputSchema)) input: UpdateMeInput,
  ): Promise<UserDto> {
    return this.users.updateMe(user.userId, input);
  }

  /** Corpo `avatarAppearanceSchema` (a aparência inteira) → 200 `UserDto`. */
  @Put('avatar')
  updateAvatar(
    @CurrentUser() user: AuthUser,
    @Body(new ZodPipe(avatarAppearanceSchema)) avatar: AvatarAppearance,
  ): Promise<UserDto> {
    return this.users.updateAvatar(user.userId, avatar);
  }
}
