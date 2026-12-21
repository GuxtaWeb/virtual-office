import { Controller, Get, UseGuards, type INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { configureApp } from '../../app.setup.js';
import { ConfigModule } from '../../config/config.module.js';
import { testEnv } from '../../testing/test-env.js';
import { AuthCoreModule } from './auth-core.module.js';
import { CurrentUser } from './current-user.decorator.js';
import { JwtAuthGuard } from './jwt-auth.guard.js';
import { TokenService, type AuthUser } from './token.service.js';

@Controller('probe')
class ProbeController {
  @UseGuards(JwtAuthGuard)
  @Get('me')
  me(@CurrentUser() user: AuthUser): AuthUser {
    return user;
  }

  /** Sem guard: `@CurrentUser()` não pode devolver `undefined` em silêncio. */
  @Get('forgot-guard')
  forgotGuard(@CurrentUser() user: AuthUser): AuthUser {
    return user;
  }
}

describe('JwtAuthGuard + @CurrentUser', () => {
  const env = testEnv();
  const user: AuthUser = { userId: 'user_bruno', email: 'bruno@demo.local' };
  let app: INestApplication;
  let token: string;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [ConfigModule.forRoot(env), AuthCoreModule],
      controllers: [ProbeController],
    }).compile();
    const nestApp = moduleRef.createNestApplication<NestExpressApplication>({ logger: false });
    configureApp(nestApp, env);
    await nestApp.init();
    app = nestApp;
    token = moduleRef.get(TokenService).signAccessToken(user);
  });

  afterAll(async () => {
    await app?.close();
  });

  it('sem Authorization responde 401 UNAUTHORIZED no formato ApiErrorBody', async () => {
    const res = await request(app.getHttpServer()).get('/api/probe/me').expect(401);
    expect(res.body).toEqual({
      statusCode: 401,
      code: 'UNAUTHORIZED',
      message: expect.any(String),
    });
  });

  it('com Bearer válido, entrega o usuário em req.user e @CurrentUser()', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/probe/me')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(res.body).toEqual(user);
  });

  it('aceita o esquema "bearer" em minúsculas', async () => {
    await request(app.getHttpServer())
      .get('/api/probe/me')
      .set('Authorization', `bearer ${token}`)
      .expect(200);
  });

  it('recusa outro esquema, token vazio e token inválido', async () => {
    for (const header of [`Basic ${token}`, 'Bearer ', 'Bearer abc.def.ghi', token]) {
      const res = await request(app.getHttpServer())
        .get('/api/probe/me')
        .set('Authorization', header)
        .expect(401);
      expect(res.body.code).toBe('UNAUTHORIZED');
    }
  });

  it('@CurrentUser() numa rota sem guard responde 401 em vez de devolver undefined', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/probe/forgot-guard')
      .set('Authorization', `Bearer ${token}`)
      .expect(401);
    expect(res.body.code).toBe('UNAUTHORIZED');
  });
});
