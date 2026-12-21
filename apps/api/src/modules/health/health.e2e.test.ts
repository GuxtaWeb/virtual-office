import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppModule } from '../../app.module.js';
import { configureApp } from '../../app.setup.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { RedisService } from '../../infra/redis/redis.service.js';
import { testEnv } from '../../testing/test-env.js';

describe('GET /api/health (AppModule com Prisma e Redis mockados)', () => {
  const env = testEnv();
  const prisma = { $queryRaw: vi.fn() };
  const redis = { ping: vi.fn() };
  let app: NestExpressApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule.forRoot(env)] })
      .overrideProvider(PrismaService)
      .useValue(prisma)
      .overrideProvider(RedisService)
      .useValue(redis)
      .compile();
    app = moduleRef.createNestApplication<NestExpressApplication>({ logger: false });
    configureApp(app, env);
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
  });

  beforeEach(() => {
    prisma.$queryRaw.mockReset().mockResolvedValue([{ '?column?': 1 }]);
    redis.ping.mockReset().mockResolvedValue(true);
  });

  it('com banco e Redis no ar responde 200 {status:"ok"}', async () => {
    const res = await request(app.getHttpServer()).get('/api/health').expect(200);
    expect(res.body).toEqual({ status: 'ok', db: 'up', redis: 'up' });
    expect(res.headers['cache-control']).toContain('no-store');
  });

  it('consulta o banco com SELECT 1', async () => {
    await request(app.getHttpServer()).get('/api/health').expect(200);
    const [strings] = prisma.$queryRaw.mock.calls[0] as [TemplateStringsArray];
    expect(strings.join('?')).toBe('SELECT 1');
  });

  it('com o Redis respondendo false responde 503 com redis:"down"', async () => {
    redis.ping.mockResolvedValue(false);
    const res = await request(app.getHttpServer()).get('/api/health').expect(503);
    expect(res.body).toEqual({ status: 'degraded', db: 'up', redis: 'down' });
  });

  it('com o banco falhando responde 503 com db:"down"', async () => {
    prisma.$queryRaw.mockRejectedValue(new Error('connect ECONNREFUSED 127.0.0.1:5432'));
    const res = await request(app.getHttpServer()).get('/api/health').expect(503);
    expect(res.body).toEqual({ status: 'degraded', db: 'down', redis: 'up' });
  });

  it('com o banco sem responder, desiste em cerca de 1 s e responde 503', async () => {
    prisma.$queryRaw.mockReturnValue(new Promise(() => undefined));
    const started = Date.now();
    const res = await request(app.getHttpServer()).get('/api/health').expect(503);
    expect(res.body.db).toBe('down');
    expect(Date.now() - started).toBeLessThan(3_000);
  });

  it('rota desconhecida responde 404 no formato ApiErrorBody', async () => {
    const res = await request(app.getHttpServer()).get('/api/nao-existe').expect(404);
    expect(res.body).toEqual({ statusCode: 404, code: 'NOT_FOUND', message: expect.any(String) });
  });

  it('JSON malformado responde 400 VALIDATION_FAILED', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/health')
      .set('Content-Type', 'application/json')
      .send('{"a":')
      .expect(400);
    expect(res.body).toMatchObject({ statusCode: 400, code: 'VALIDATION_FAILED' });
  });

  it('aceita corpo JSON acima dos 100 kB padrão (mapa 64×64) e recusa acima de 1 MB', async () => {
    const mapSized = JSON.stringify({ floor: 'x'.repeat(400_000) });
    await request(app.getHttpServer())
      .post('/api/health')
      .set('Content-Type', 'application/json')
      .send(mapSized)
      .expect(404);

    const huge = JSON.stringify({ floor: 'x'.repeat(1_100_000) });
    const res = await request(app.getHttpServer())
      .post('/api/health')
      .set('Content-Type', 'application/json')
      .send(huge)
      .expect(413);
    expect(res.body).toMatchObject({ statusCode: 413, code: 'VALIDATION_FAILED' });
  });

  it('CORS libera só a origem da web, com credenciais', async () => {
    const allowed = await request(app.getHttpServer())
      .get('/api/health')
      .set('Origin', env.WEB_ORIGIN);
    expect(allowed.headers['access-control-allow-origin']).toBe(env.WEB_ORIGIN);
    expect(allowed.headers['access-control-allow-credentials']).toBe('true');

    const foreign = await request(app.getHttpServer())
      .get('/api/health')
      .set('Origin', 'http://evil.test');
    expect(foreign.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('não expõe o header X-Powered-By', async () => {
    const res = await request(app.getHttpServer()).get('/api/health');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });
});
