import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  UseGuards,
} from '@nestjs/common';
import {
  updateMemberInputSchema,
  updateOfficeInputSchema,
  type MemberDto,
  type OfficeDto,
  type UpdateMemberInput,
  type UpdateOfficeInput,
} from '@vo/shared';
import { CurrentUser } from '../../common/auth/current-user.decorator.js';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard.js';
import type { AuthUser } from '../../common/auth/token.service.js';
import { ZodPipe } from '../../common/validation/zod.js';
import { AdminService } from './admin.service.js';

/** Nome e membros do escritório (docs/API.md §2.1, rotas 12 a 15). */
@Controller('offices/:id')
@UseGuards(JwtAuthGuard)
export class AdminController {
  constructor(private readonly admin: AdminService) {}

  /** Corpo `updateOfficeInputSchema` → 200 `OfficeDto`. `OWNER` e `ADMIN`. */
  @Patch()
  rename(
    @CurrentUser() user: AuthUser,
    @Param('id') officeId: string,
    @Body(new ZodPipe(updateOfficeInputSchema)) input: UpdateOfficeInput,
  ): Promise<OfficeDto> {
    return this.admin.renameOffice(officeId, user.userId, input);
  }

  /** 200 `MemberDto[]`, para qualquer membro. */
  @Get('members')
  @Header('Cache-Control', 'no-store')
  members(@CurrentUser() user: AuthUser, @Param('id') officeId: string): Promise<MemberDto[]> {
    return this.admin.listMembers(officeId, user.userId);
  }

  /** Corpo `updateMemberInputSchema` → 200 `MemberDto`. Só o `OWNER`. */
  @Patch('members/:userId')
  updateRole(
    @CurrentUser() user: AuthUser,
    @Param('id') officeId: string,
    @Param('userId') memberId: string,
    @Body(new ZodPipe(updateMemberInputSchema)) input: UpdateMemberInput,
  ): Promise<MemberDto> {
    return this.admin.updateRole(officeId, user.userId, memberId, input);
  }

  /** 204. `OWNER` e `ADMIN` removem; qualquer um, menos o dono, sai com o próprio id. */
  @Delete('members/:userId')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(
    @CurrentUser() user: AuthUser,
    @Param('id') officeId: string,
    @Param('userId') memberId: string,
  ): Promise<void> {
    return this.admin.removeMember(officeId, user.userId, memberId);
  }
}
