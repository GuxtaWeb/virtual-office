import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import type { AvatarAppearance, UserDto } from '@vo/shared';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppModule } from '../../app.module.js';
import { configureApp } from '../../app.setup.js';
import { TokenService } from '../../common/auth/token.service.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { RedisService } from '../../infra/redis/redis.service.js';
import { testEnv } from '../../testing/test-env.js';
import { UsersService } from './users.service.js';

const AVATAR: AvatarAppearance = {
  skin: 'skin-7',
  hair: { style: 'buzz', color: 'black' },
  shirt: { style: 'hoodie', color: 'purple' },
  pants: { style: 'shorts', color: 'olive' },
  shoes: { style: 'sandals', color: 'yellow' },
  accessory: { style: 'cap', color: 'red' },
};

const USER: UserDto = {
  id: 'user_1',
  email: 'ana@demo.local',
  displayName: 'Ana',
  avatar: AVATAR,
  createdAt: '2026-12-21T15:00:00.000Z',
};

describe('UsersController (HTTP, serviço mockado)', () => {
  const env = testEnv();
  const users = { getMe: vi.fn(), updateMe: vi.fn(), updateAvatar: vi.fn() };
  let app: NestExpressApplication;
  let bearer: string;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule.forRoot(env)] })
      .overrideProvider(PrismaService)
      .useValue({})
      .overrideProvider(RedisService)
      .useValue({})
      .overrideProvider(UsersService)
      .useValue(users)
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
    for (const mock of Object.values(users)) mock.mockReset().mockResolvedValue(USER);
  });

  describe('sem access token válido → 401 UNAUTHORIZED', () => {
    it.each([
      ['GET', '/api/me'],
      ['PATCH', '/api/me'],
      ['PUT', '/api/me/avatar'],
    ] as const)('%s %s', async (method, path) => {
      const server = app.getHttpServer();
      const call = () =>
        method === 'GET'
          ? request(server).get(path)
          : method === 'PATCH'
            ? request(server).patch(path).send({ displayName: 'Ana' })
            : request(server).put(path).send(AVATAR);

      const missing = await call().expect(401);
      const invalid = await call().set('Authorization', 'Bearer nao.e.um.jwt').expect(401);

      for (const res of [missing, invalid]) {
        expect(res.body).toMatchObject({ statusCode: 401, code: 'UNAUTHORIZED' });
      }
      expect(Object.values(users).every((mock) => mock.mock.calls.length === 0)).toBe(true);
    });
  });

  it('GET /api/me devolve o UserDto do dono do token, sem cache', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/me')
      .set('Authorization', bearer)
      .expect(200);

    expect(users.getMe).toHaveBeenCalledWith('user_1');
    expect(res.body).toEqual(USER);
    expect(res.headers['cache-control']).toContain('no-store');
  });

  describe('PATCH /api/me', () => {
    it('muda o displayName (aparado pelo schema) e devolve o UserDto', async () => {
      const res = await request(app.getHttpServer())
        .patch('/api/me')
        .set('Authorization', bearer)
        .send({ displayName: '  Ana Paula  ' })
        .expect(200);

      expect(users.updateMe).toHaveBeenCalledWith('user_1', { displayName: 'Ana Paula' });
      expect(res.body).toEqual(USER);
    });

    it('ignora o que não é displayName: o e-mail não muda por aqui', async () => {
      await request(app.getHttpServer())
        .patch('/api/me')
        .set('Authorization', bearer)
        .send({ displayName: 'Ana', email: 'outra@demo.local', passwordHash: 'x' })
        .expect(200);

      expect(users.updateMe).toHaveBeenCalledWith('user_1', { displayName: 'Ana' });
    });

    it.each([
      ['curto demais', { displayName: 'A' }],
      ['longo demais', { displayName: 'x'.repeat(33) }],
      ['só espaços', { displayName: '    ' }],
      ['sem displayName', {}],
    ])('displayName %s → 400 VALIDATION_FAILED, sem chamar o serviço', async (_label, body) => {
      const res = await request(app.getHttpServer())
        .patch('/api/me')
        .set('Authorization', bearer)
        .send(body)
        .expect(400);

      expect(res.body).toMatchObject({ statusCode: 400, code: 'VALIDATION_FAILED' });
      expect(res.body.details).toEqual(
        expect.arrayContaining([expect.objectContaining({ path: ['displayName'] })]),
      );
      expect(users.updateMe).not.toHaveBeenCalled();
    });
  });

  describe('PUT /api/me/avatar', () => {
    it('recebe a AvatarAppearance inteira e devolve o UserDto', async () => {
      const res = await request(app.getHttpServer())
        .put('/api/me/avatar')
        .set('Authorization', bearer)
        .send(AVATAR)
        .expect(200);

      expect(users.updateAvatar).toHaveBeenCalledWith('user_1', AVATAR);
      expect(res.body).toEqual(USER);
    });

    it('descarta campos fora do schema antes de salvar', async () => {
      await request(app.getHttpServer())
        .put('/api/me/avatar')
        .set('Authorization', bearer)
        .send({ ...AVATAR, hat: { style: 'coroa' } })
        .expect(200);

      expect(users.updateAvatar).toHaveBeenCalledWith('user_1', AVATAR);
    });

    it.each([
      ['estilo fora do catálogo', { ...AVATAR, hair: { style: 'moicano', color: 'black' } }],
      ['cor fora da paleta', { ...AVATAR, shirt: { style: 'polo', color: 'dourado' } }],
      ['camada faltando', { skin: 'skin-1' }],
      ['corpo vazio', {}],
    ])('%s → 400 VALIDATION_FAILED, sem salvar', async (_label, body) => {
      const res = await request(app.getHttpServer())
        .put('/api/me/avatar')
        .set('Authorization', bearer)
        .send(body)
        .expect(400);

      expect(res.body).toMatchObject({ statusCode: 400, code: 'VALIDATION_FAILED' });
      expect(users.updateAvatar).not.toHaveBeenCalled();
    });
  });
});
