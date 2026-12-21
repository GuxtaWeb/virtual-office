import { Global, Module } from '@nestjs/common';
import { OfficeAccessService } from './access/office-access.service.js';
import { AuthCoreModule } from './auth/auth-core.module.js';
import { OfficeMapService } from './maps/office-map.service.js';
import { RealtimeEmitter } from './realtime/realtime-emitter.service.js';

/**
 * Serviços comuns, visíveis em todos os módulos sem importar nada:
 * `TokenService`, `JwtAuthGuard`, `OfficeAccessService`, `OfficeMapService` e `RealtimeEmitter`.
 * Depende de `ConfigModule`, `PrismaModule` e `RedisModule` (globais, no `AppModule`).
 */
@Global()
@Module({
  imports: [AuthCoreModule],
  providers: [OfficeAccessService, OfficeMapService, RealtimeEmitter],
  exports: [AuthCoreModule, OfficeAccessService, OfficeMapService, RealtimeEmitter],
})
export class CoreModule {}
