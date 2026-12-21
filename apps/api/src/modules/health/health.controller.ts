import { Controller, Get, Header, HttpStatus, Res } from '@nestjs/common';
import type { Response } from 'express';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { RedisService } from '../../infra/redis/redis.service.js';

export type ServiceState = 'up' | 'down';

export interface HealthResponse {
  status: 'ok' | 'degraded';
  db: ServiceState;
  redis: ServiceState;
}

/** Quanto cada verificação pode demorar antes de contar como fora do ar. */
const CHECK_TIMEOUT_MS = 1_000;

@Controller('health')
export class HealthController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
  ) {}

  /** `GET /api/health` → 200 `{ status: 'ok', db: 'up', redis: 'up' }`, ou 503 `degraded`. */
  @Get()
  @Header('Cache-Control', 'no-store')
  async check(@Res({ passthrough: true }) res: Response): Promise<HealthResponse> {
    const [db, redis] = await Promise.all([
      probe(async () => {
        await this.prisma.$queryRaw`SELECT 1`;
        return true;
      }),
      probe(() => this.redis.ping()),
    ]);
    const health: HealthResponse = {
      status: db && redis ? 'ok' : 'degraded',
      db: db ? 'up' : 'down',
      redis: redis ? 'up' : 'down',
    };
    res.status(health.status === 'ok' ? HttpStatus.OK : HttpStatus.SERVICE_UNAVAILABLE);
    return health;
  }
}

/** `true` só se a verificação responder `true` a tempo; erro ou demora contam como `false`. */
async function probe(check: () => Promise<boolean>): Promise<boolean> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<boolean>((resolve) => {
    timer = setTimeout(resolve, CHECK_TIMEOUT_MS, false);
  });
  try {
    return await Promise.race([check(), timeout]);
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}
