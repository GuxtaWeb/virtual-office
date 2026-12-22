import { Module } from '@nestjs/common';
import { InvitesController, OfficeInvitesController } from './invites.controller.js';
import { InvitesService } from './invites.service.js';

/** Fase 4 · agente Administração (F4-AD-01): convites por link. */
@Module({
  controllers: [OfficeInvitesController, InvitesController],
  providers: [InvitesService],
})
export class InvitesModule {}
