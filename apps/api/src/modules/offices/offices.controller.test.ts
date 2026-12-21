import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { createDefaultOfficeMap, type OfficeDetailDto, type OfficeDto } from '@vo/shared';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppModule } from '../../app.module.js';
import { configureApp } from '../../app.setup.js';
import { TokenService } from '../../common/auth/token.service.js';
import { AppException } from '../../common/errors/app-exception.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { RedisService } from '../../infra/redis/redis.service.js';
import { testEnv } from '../../testing/test-env.js';
import { OfficesService } from './offices.service.js';

const OFFICE: OfficeDto = {
  id: 'office_1',
  name: 'Escritório de Ana',
  role: 'OWNER',
  memberCount: 1,
  createdAt: '2026-12-21T15:00:00.000Z',
};

const DETAIL: OfficeDetailDto = { ...OFFICE, mapVersion: 1, map: createDefaultOfficeMap() };

describe('OfficesController (HTTP, serviço mockado)', () => {
  const env = testEnv();
  const offices = { listForUser: vi.fn(), create: vi.fn(), getDetail: vi.fn() };
  let app: NestExpressApplication;
  let bearer: string;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule.forRoot(env)] })
      .overrideProvider(PrismaService)
      .useValue({})
      .overrideProvider(RedisService)
      .useValue({})
      .overrideProvider(OfficesService)
      .useValue(offices)
      .compile();
    app = moduleRef.createNestApplication<NestExpressApplication>({ logger: false });
    configureApp(app, env);
    await app.init();
    bearer = `Bearer ${app.get(TokenService).signAccessToken({ userId: 'user_1', email: 'ana@demo.local' })}`;
  });

  afterAll(async () => {
    await app?.close();
  });

  beforeEach(() => {
    for (const mock of Object.values(offices)) mock.mockReset();
    offices.listForUser.mockResolvedValue([OFFICE]);
    offices.create.mockResolvedValue(OFFICE);
    offices.getDetail.mockResolvedValue(DETAIL);
  });

  describe('sem access token válido → 401 UNAUTHORIZED', () => {
    it.each([
      ['GET', '/api/offices'],
      ['POST', '/api/offices'],
      ['GET', '/api/offices/office_1'],
    ] as const)('%s %s', async (method, path) => {
      const server = app.getHttpServer();
      const call = () =>
        method === 'GET'
          ? request(server).get(path)
          : request(server).post(path).send({ name: 'Escritório Novo' });

      const missing = await call().expect(401);
      const invalid = await call().set('Authorization', 'Bearer nao.e.um.jwt').expect(401);

      for (const res of [missing, invalid]) {
        expect(res.body).toMatchObject({ statusCode: 401, code: 'UNAUTHORIZED' });
      }
      expect(Object.values(offices).every((mock) => mock.mock.calls.length === 0)).toBe(true);
    });
  });

  it('GET /api/offices lista os escritórios do dono do token, sem cache', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/offices')
      .set('Authorization', bearer)
      .expect(200);

    expect(offices.listForUser).toHaveBeenCalledWith('user_1');
    expect(res.body).toEqual([OFFICE]);
    expect(res.headers['cache-control']).toContain('no-store');
  });

  describe('POST /api/offices', () => {
    it('cria com o nome aparado pelo schema e responde 201 com o OfficeDto', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/offices')
        .set('Authorization', bearer)
        .send({ name: '  Escritório de Ana  ' })
        .expect(201);

      expect(offices.create).toHaveBeenCalledWith('user_1', { name: 'Escritório de Ana' });
      expect(res.body).toEqual(OFFICE);
    });

    it.each([
      ['curto demais', { name: 'A' }],
      ['longo demais', { name: 'x'.repeat(49) }],
      ['só espaços', { name: '     ' }],
      ['sem nome', {}],
    ])('nome %s → 400 VALIDATION_FAILED, sem chamar o serviço', async (_label, body) => {
      const res = await request(app.getHttpServer())
        .post('/api/offices')
        .set('Authorization', bearer)
        .send(body)
        .expect(400);

      expect(res.body).toMatchObject({ statusCode: 400, code: 'VALIDATION_FAILED' });
      expect(res.body.details).toEqual(
        expect.arrayContaining([expect.objectContaining({ path: ['name'] })]),
      );
      expect(offices.create).not.toHaveBeenCalled();
    });
  });

  describe('GET /api/offices/:id', () => {
    it('devolve o OfficeDetailDto (com mapVersion e map), sem cache', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/offices/office_1')
        .set('Authorization', bearer)
        .expect(200);

      expect(offices.getDetail).toHaveBeenCalledWith('office_1', 'user_1');
      expect(res.body).toEqual(DETAIL);
      expect(res.headers['cache-control']).toContain('no-store');
    });

    it('quem não é membro → 404 NOT_FOUND no formato ApiErrorBody', async () => {
      offices.getDetail.mockRejectedValue(
        new AppException('NOT_FOUND', 'Escritório não encontrado.'),
      );

      const res = await request(app.getHttpServer())
        .get('/api/offices/office_de_outro')
        .set('Authorization', bearer)
        .expect(404);

      expect(res.body).toEqual({
        statusCode: 404,
        code: 'NOT_FOUND',
        message: 'Escritório não encontrado.',
      });
    });
  });
});
