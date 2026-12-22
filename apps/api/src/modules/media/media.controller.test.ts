import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import type { MediaTokenResponse } from '@vo/shared';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppModule } from '../../app.module.js';
import { configureApp } from '../../app.setup.js';
import { TokenService } from '../../common/auth/token.service.js';
import { AppException } from '../../common/errors/app-exception.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { RedisService } from '../../infra/redis/redis.service.js';
import { testEnv } from '../../testing/test-env.js';
import { MEDIA_SWEEP_DELAY, randomSweepDelay } from './media-guard.js';
import { MediaService } from './media.service.js';

const TOKEN: MediaTokenResponse = {
  url: 'ws://localhost:7880',
  token: 'jwt.do.livekit',
  roomName: 'office:office_1:zone:meeting-a',
};
const BODY = { officeId: 'office_1', room: { type: 'zone', zoneId: 'meeting-a' } };

describe('POST /api/media/token (HTTP, serviço mockado)', () => {
  const env = testEnv();
  const media = { issueToken: vi.fn() };
  let app: NestExpressApplication;
  let bearer: string;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule.forRoot(env)] })
      .overrideProvider(PrismaService)
      .useValue({})
      .overrideProvider(RedisService)
      .useValue({})
      .overrideProvider(MediaService)
      .useValue(media)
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
    media.issueToken.mockReset().mockResolvedValue(TOKEN);
  });

  const post = (body: object, authorization = bearer) =>
    request(app.getHttpServer())
      .post('/api/media/token')
      .set('Authorization', authorization)
      .send(body);

  it('responde 200 com o MediaTokenResponse de quem pediu, sem cache', async () => {
    const res = await post(BODY).expect(200);

    expect(media.issueToken).toHaveBeenCalledWith('user_1', BODY);
    expect(res.body).toEqual(TOKEN);
    expect(res.headers['cache-control']).toBe('no-store');
  });

  it('na API, o intervalo da guarda das salas é o aleatório', () => {
    expect(app.get(MEDIA_SWEEP_DELAY)).toBe(randomSweepDelay);
  });

  it('sem access token válido → 401 UNAUTHORIZED', async () => {
    const res = await post(BODY, 'Bearer nao.e.um.jwt').expect(401);
    expect(res.body).toMatchObject({ statusCode: 401, code: 'UNAUTHORIZED' });
    expect(media.issueToken).not.toHaveBeenCalled();
  });

  it.each([
    ['sem a sala', { officeId: 'office_1' }],
    ['sem o escritório', { room: { type: 'open' } }],
    ['com um tipo de sala desconhecido', { officeId: 'office_1', room: { type: 'secreta' } }],
    ['com a sala privada sem a zona', { officeId: 'office_1', room: { type: 'zone' } }],
    ['com uma zona impossível', { officeId: 'office_1', room: { type: 'zone', zoneId: '../x' } }],
  ])('%s → 400 VALIDATION_FAILED, sem chamar o serviço', async (_label, body) => {
    const res = await post(body).expect(400);
    expect(res.body).toMatchObject({ statusCode: 400, code: 'VALIDATION_FAILED' });
    expect(media.issueToken).not.toHaveBeenCalled();
  });

  it.each([
    ['NOT_FOUND', 404],
    ['FORBIDDEN', 403],
    ['NOT_IN_OFFICE', 409],
    ['NOT_IN_ZONE', 409],
  ] as const)('%s do serviço → %i no formato ApiErrorBody', async (code, status) => {
    media.issueToken.mockRejectedValue(new AppException(code));
    const res = await post(BODY).expect(status);
    expect(res.body).toMatchObject({ statusCode: status, code });
  });
});
