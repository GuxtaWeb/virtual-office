import { Module } from '@nestjs/common';
import { AdminController } from './admin.controller.js';
import { AdminService } from './admin.service.js';

/** Fase 4 · agente Administração (F4-AD-01): renomear o escritório, membros e papéis. */
@Module({
  controllers: [AdminController],
  providers: [AdminService],
})
export class AdminModule {}
