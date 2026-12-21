import { Module, type DynamicModule } from '@nestjs/common';
import { CoreModule } from './common/core.module.js';
import { ConfigModule } from './config/config.module.js';
import type { Env } from './config/env.js';
import { PrismaModule } from './infra/prisma/prisma.module.js';
import { RedisModule } from './infra/redis/redis.module.js';
import { HealthModule } from './modules/health/health.module.js';

/**
 * Módulo raiz. Recebe o ambiente já validado (`loadEnv()` no `main.ts`).
 * Os módulos de feature (auth, users, offices, realtime, chat, media, admin...) entram em `imports`.
 */
@Module({})
export class AppModule {
  static forRoot(env: Env): DynamicModule {
    return {
      module: AppModule,
      imports: [ConfigModule.forRoot(env), PrismaModule, RedisModule, CoreModule, HealthModule],
    };
  }
}
