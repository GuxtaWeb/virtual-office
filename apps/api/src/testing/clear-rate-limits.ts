import { Redis } from 'ioredis';
import { loadIntegrationEnv } from './integration-env.js';

/** Antes dos testes de integração: rodar a suíte várias vezes seguidas não esbarra nos limites. */
export default async function clearRateLimits(): Promise<void> {
  const redis = new Redis(loadIntegrationEnv().REDIS_URL);
  try {
    for await (const keys of redis.scanStream({ match: 'ratelimit:*', count: 500 })) {
      if ((keys as string[]).length > 0) await redis.del(keys as string[]);
    }
  } finally {
    redis.disconnect();
  }
}
