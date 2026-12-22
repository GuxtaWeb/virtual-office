import { Body, Controller, Param, Put, UseGuards } from '@nestjs/common';
import { saveMapInputSchema, type SaveMapInput, type SaveMapResponse } from '@vo/shared';
import { CurrentUser } from '../../common/auth/current-user.decorator.js';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard.js';
import type { AuthUser } from '../../common/auth/token.service.js';
import { ZodPipe } from '../../common/validation/zod.js';
import { MapsService } from './maps.service.js';

/** `PUT /api/offices/:id/map` (docs/API.md §2.2, "Mapa"). */
@Controller('offices/:id/map')
@UseGuards(JwtAuthGuard)
export class MapsController {
  constructor(private readonly maps: MapsService) {}

  /** Corpo `saveMapInputSchema` → 200 `SaveMapResponse`. Só `OWNER` e `ADMIN`. */
  @Put()
  save(
    @CurrentUser() user: AuthUser,
    @Param('id') officeId: string,
    @Body(new ZodPipe(saveMapInputSchema)) input: SaveMapInput,
  ): Promise<SaveMapResponse> {
    return this.maps.save(officeId, user.userId, input);
  }
}
