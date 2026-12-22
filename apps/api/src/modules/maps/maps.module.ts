import { Module } from '@nestjs/common';
import { MapsController } from './maps.controller.js';
import { MapsService } from './maps.service.js';

/** Fase 4 · agente Editor de mapas (F4-ME-01): `PUT /offices/:id/map`. */
@Module({ controllers: [MapsController], providers: [MapsService] })
export class MapsModule {}
