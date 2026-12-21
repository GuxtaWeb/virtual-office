import { Inject, Injectable, type OnApplicationShutdown } from '@nestjs/common';
import { PrismaClient, createPrismaAdapter } from '@vo/db';
import { ENV, type Env } from '../../config/env.js';

/**
 * Cliente Prisma 7 da API (adapter `pg`). Não conecta ao ser criado: o pool abre
 * na primeira query, então a API sobe mesmo com o banco fora do ar e o
 * `/api/health` informa `db: 'down'`.
 */
@Injectable()
export class PrismaService extends PrismaClient implements OnApplicationShutdown {
  constructor(@Inject(ENV) env: Env) {
    super({ adapter: createPrismaAdapter(env.DATABASE_URL) });
  }

  /** Roda depois de fechar HTTP e Socket.IO, para nenhuma requisição ficar sem banco. */
  async onApplicationShutdown(): Promise<void> {
    await this.$disconnect();
  }
}
