// Prepara o banco e o Redis do E2E: recria o banco, aplica as migrations, roda o seed e limpa o
// índice do Redis. Assim toda rodada começa igual. Usa DATABASE_URL e REDIS_URL do ambiente
// (`support/env.ts`) e só aceita o banco `*_e2e` e o índice 9.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Redis } from 'ioredis';
import pg from 'pg';

const root = fileURLToPath(new URL('../..', import.meta.url));

function fail(message) {
  console.error(`[e2e] ${message}`);
  process.exit(1);
}

const databaseUrl = new URL(process.env.DATABASE_URL ?? 'postgresql://localhost/');
const database = databaseUrl.pathname.slice(1);
const redisUrl = new URL(process.env.REDIS_URL ?? 'redis://localhost/');
if (!/^\w+_e2e$/.test(database)) fail(`"${database}" não é um banco de E2E (*_e2e).`);
if (redisUrl.pathname !== '/9') fail('O E2E usa o índice 9 do Redis.');

const adminUrl = new URL(databaseUrl);
adminUrl.pathname = '/postgres';
const admin = new pg.Client({ connectionString: adminUrl.href });
try {
  await admin.connect();
} catch (error) {
  fail(`Postgres fora do ar (${error.message}). Rode antes: npm run services:up`);
}
await admin.query(`DROP DATABASE IF EXISTS "${database}" WITH (FORCE)`);
await admin.end();

const redis = new Redis(redisUrl.href, { lazyConnect: true, retryStrategy: () => null });
redis.on('error', () => {}); // o erro sai no `connect`, abaixo
try {
  await redis.connect();
  await redis.flushdb();
} catch (error) {
  fail(`Redis fora do ar (${error.message}). Rode antes: npm run services:up`);
}
redis.disconnect();

// `migrate deploy` cria o banco se ele não existe.
for (const script of ['migrate:deploy', 'seed']) {
  const run = spawnSync(`npm run ${script} -w @vo/db`, {
    cwd: root,
    shell: true,
    encoding: 'utf8',
  });
  if (run.status !== 0) fail(`${script} falhou:\n${run.stdout}\n${run.stderr}`);
}
