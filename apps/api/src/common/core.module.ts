import { Global, Module } from '@nestjs/common';
import { OfficeAccessService } from './access/office-access.service.js';
import { AuthCoreModule } from './auth/auth-core.module.js';
import { DomainEvents } from './events/domain-events.js';
import { OfficeMapService } from './maps/office-map.service.js';
import { RealtimeEmitter } from './realtime/realtime-emitter.service.js';

/**
 * Serviços comuns, visíveis em todos os módulos sem importar nada:
 * `TokenService`, `JwtAuthGuard`, `OfficeAccessService`, `OfficeMapService`, `RealtimeEmitter`
 * e `DomainEvents` (barramento de eventos entre módulos).
 * Depende de `ConfigModule`, `PrismaModule` e `RedisModule` (globais, no `AppModule`).
 */
@Global()
@Module({
  imports: [AuthCoreModule],
  providers: [OfficeAccessService, OfficeMapService, RealtimeEmitter, DomainEvents],
  exports: [AuthCoreModule, OfficeAccessService, OfficeMapService, RealtimeEmitter, DomainEvents],
})
export class CoreModule {}
