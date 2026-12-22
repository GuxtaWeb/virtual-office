import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Redis } from 'ioredis';
import { loadIntegrationEnv } from './integration-env.js';

const ROOT = fileURLToPath(new URL('../../../..', import.meta.url));

/** Antes dos testes de integração: o banco de teste em dia e o Redis sem limites já gastos. */
export default async function prepareServices(): Promise<void> {
  const env = loadIntegrationEnv();
  migrate(env.DATABASE_URL);
  await clearRateLimits(env.REDIS_URL);
}

/** `db:migrate` só cuida do banco de desenvolvimento. */
function migrate(databaseUrl: string): void {
  const run = spawnSync('npm run migrate:deploy -w @vo/db', {
    cwd: ROOT,
    shell: true,
    encoding: 'utf8',
    env: { ...process.env, DATABASE_URL: databaseUrl },
  });
  if (run.status !== 0) {
    throw new Error(
      `Não deu para preparar o banco de teste. Rode antes: npm run services:up\n${run.stdout}\n${run.stderr}`,
    );
  }
}

/** Rodar a suíte várias vezes seguidas não esbarra nos limites. */
async function clearRateLimits(redisUrl: string): Promise<void> {
  const redis = new Redis(redisUrl);
  try {
    for await (const keys of redis.scanStream({ match: 'ratelimit:*', count: 500 })) {
      if ((keys as string[]).length > 0) await redis.del(keys as string[]);
    }
  } finally {
    redis.disconnect();
  }
}
