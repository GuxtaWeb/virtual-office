import { Module, type DynamicModule } from '@nestjs/common';
import { CoreModule } from './common/core.module.js';
import { ConfigModule } from './config/config.module.js';
import type { Env } from './config/env.js';
import { PrismaModule } from './infra/prisma/prisma.module.js';
import { RedisModule } from './infra/redis/redis.module.js';
import { AdminModule } from './modules/admin/admin.module.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { ChatModule } from './modules/chat/chat.module.js';
import { HealthModule } from './modules/health/health.module.js';
import { InvitesModule } from './modules/invites/invites.module.js';
import { MapsModule } from './modules/maps/maps.module.js';
import { MediaModule } from './modules/media/media.module.js';
import { OfficesModule } from './modules/offices/offices.module.js';
import { RealtimeModule } from './modules/realtime/realtime.module.js';
import { UsersModule } from './modules/users/users.module.js';

/**
 * Módulo raiz. Recebe o ambiente já validado (`loadEnv()` no `main.ts`).
 * Ponto de integração do Coordenador: cada agente preenche o próprio módulo e
 * não altera esta lista.
 */
@Module({})
export class AppModule {
  static forRoot(env: Env): DynamicModule {
    return {
      module: AppModule,
      imports: [
        ConfigModule.forRoot(env),
        PrismaModule,
        RedisModule,
        CoreModule,
        HealthModule,
        AuthModule,
        UsersModule,
        OfficesModule,
        RealtimeModule,
        ChatModule,
        MediaModule,
        AdminModule,
        InvitesModule,
        MapsModule,
      ],
    };
  }
}
