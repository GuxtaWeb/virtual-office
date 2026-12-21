import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  createOfficeInputSchema,
  type CreateOfficeInput,
  type OfficeDetailDto,
  type OfficeDto,
} from '@vo/shared';
import { CurrentUser } from '../../common/auth/current-user.decorator.js';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard.js';
import type { AuthUser } from '../../common/auth/token.service.js';
import { ZodPipe } from '../../common/validation/zod.js';
import { OfficesService } from './offices.service.js';

/** `/api/offices` (docs/API.md §2.1, rotas 8 a 10). Todas exigem `Authorization: Bearer`. */
@Controller('offices')
@UseGuards(JwtAuthGuard)
export class OfficesController {
  constructor(private readonly offices: OfficesService) {}

  /** 200 `OfficeDto[]`: os escritórios de que o usuário é membro. */
  @Get()
  @Header('Cache-Control', 'no-store')
  list(@CurrentUser() user: AuthUser): Promise<OfficeDto[]> {
    return this.offices.listForUser(user.userId);
  }

  /** Corpo `createOfficeInputSchema` → 201 `OfficeDto`, com quem cria como OWNER. */
  @Post()
  @HttpCode(HttpStatus.CREATED)
  create(
    @CurrentUser() user: AuthUser,
    @Body(new ZodPipe(createOfficeInputSchema)) input: CreateOfficeInput,
  ): Promise<OfficeDto> {
    return this.offices.create(user.userId, input);
  }

  /** 200 `OfficeDetailDto`. Quem não é membro recebe 404 `NOT_FOUND`. */
  @Get(':id')
  @Header('Cache-Control', 'no-store')
  getDetail(
    @CurrentUser() user: AuthUser,
    @Param('id') officeId: string,
  ): Promise<OfficeDetailDto> {
    return this.offices.getDetail(officeId, user.userId);
  }
}
