import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { createServer } from 'node:net';
import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import { AppModule } from '../../app.module.js';
import { configureApp } from '../../app.setup.js';
import { loadEnv, type Env } from '../../config/env.js';
import { loadRootEnvFile } from '../../config/load-env.js';

// Postgres e Redis reais: variáveis do ambiente ou do .env da raiz (veja .env.example).
loadRootEnvFile();
const env = loadEnv();

async function startApp(overrides: Partial<Env> = {}): Promise<NestExpressApplication> {
  const appEnv: Env = { ...env, ...overrides };
  const app = await NestFactory.create<NestExpressApplication>(AppModule.forRoot(appEnv), {
    logger: ['error', 'warn'],
  });
  configureApp(app, appEnv);
  await app.init();
  return app;
}

/** Porta TCP local que acabou de ser liberada, então ninguém está ouvindo nela. */
async function closedPort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  await new Promise<void>((resolve) => server.close(() => resolve()));
  if (address === null || typeof address === 'string') throw new Error('porta indisponível');
  return address.port;
}

describe('GET /api/health contra Postgres e Redis reais', () => {
  let app: NestExpressApplication | undefined;

  afterEach(async () => {
    await app?.close();
    app = undefined;
  });

  it('responde 200 {status:"ok", db:"up", redis:"up"}', async () => {
    app = await startApp();
    const res = await request(app.getHttpServer()).get('/api/health').expect(200);
    expect(res.body).toEqual({ status: 'ok', db: 'up', redis: 'up' });
  });

  it('responde 503 com redis:"down" quando o Redis não está acessível', async () => {
    app = await startApp({ REDIS_URL: `redis://127.0.0.1:${await closedPort()}` });
    const res = await request(app.getHttpServer()).get('/api/health').expect(503);
    expect(res.body).toEqual({ status: 'degraded', db: 'up', redis: 'down' });
  });
});
