import { Module } from '@nestjs/common';
import { OfficesController } from './offices.controller.js';
import { OfficesService } from './offices.service.js';

/**
 * Fase 2 · agente Backend (F2-BE-03): `GET /offices`, `POST /offices` e
 * `GET /offices/:id`. Exporta `OfficesService`, que o cadastro usa para criar o
 * escritório pessoal na mesma transação do usuário.
 */
@Module({
  controllers: [OfficesController],
  providers: [OfficesService],
  exports: [OfficesService],
})
export class OfficesModule {}
