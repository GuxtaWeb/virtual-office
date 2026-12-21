import { Module } from '@nestjs/common';
import { OfficesModule } from '../offices/offices.module.js';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { LoginRateLimiter } from './login-rate-limiter.js';
import { SessionsService } from './sessions.service.js';

/**
 * Fase 2 · agente Backend (F2-BE-01): register, login, refresh com rotação e
 * detecção de reuso, logout e o limite de tentativas de login no Redis.
 * `TokenService`, `PrismaService` e `RedisService` vêm dos módulos globais.
 */
@Module({
  imports: [OfficesModule],
  controllers: [AuthController],
  providers: [AuthService, SessionsService, LoginRateLimiter],
})
export class AuthModule {}
