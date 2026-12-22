import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { REFRESH_COOKIE_NAME, type AuthResponse } from '@vo/shared';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppModule } from '../../app.module.js';
import { API_PREFIX, configureApp } from '../../app.setup.js';
import { AppException } from '../../common/errors/app-exception.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { RedisService } from '../../infra/redis/redis.service.js';
import { testEnv } from '../../testing/test-env.js';
import { AuthService } from './auth.service.js';
import { AuthRateLimiter } from './auth-rate-limiter.js';
import { REFRESH_COOKIE_PATH } from './refresh-cookie.js';

const AUTH_RESPONSE: AuthResponse = {
  accessToken: 'eyJhbGciOiJIUzI1NiJ9.payload.assinatura',
  expiresIn: 900,
  user: {
    id: 'user_1',
    email: 'carla@exemplo.com',
    displayName: 'Carla',
    avatar: {
      skin: 'skin-2',
      hair: { style: 'bun', color: 'auburn' },
      shirt: { style: 'polo', color: 'green' },
      pants: { style: 'joggers', color: 'charcoal' },
      shoes: { style: 'boots', color: 'black' },
      accessory: { style: 'none', color: 'white' },
    },
    createdAt: '2026-12-21T15:04:05.000Z',
  },
};
const ISSUED_TOKEN = 'novoTokenOpaco_0123456789abcdefghijklmnopq';
const OLD_TOKEN = 'tokenAntigoOpaco_0123456789abcdefghijklmno';

function cookieHeaders(res: request.Response): string[] {
  const header = res.headers['set-cookie'] as string | string[] | undefined;
  if (header === undefined) return [];
  return Array.isArray(header) ? header : [header];
}

function refreshCookie(res: request.Response): string | undefined {
  return cookieHeaders(res).find((cookie) => cookie.startsWith(`${REFRESH_COOKIE_NAME}=`));
}

/** Atributos do Set-Cookie, sem o par nome=valor. */
function attributes(cookie: string): string[] {
  return cookie
    .split(';')
    .slice(1)
    .map((part) => part.trim());
}

function expectRefreshCookieSet(res: request.Response, token: string): void {
  const cookie = refreshCookie(res);
  expect(cookie).toBeDefined();
  expect(cookie!.startsWith(`${REFRESH_COOKIE_NAME}=${token};`)).toBe(true);
  expect(attributes(cookie!)).toEqual(
    expect.arrayContaining(['Max-Age=2592000', 'Path=/api/auth', 'HttpOnly', 'SameSite=Lax']),
  );
}

function expectRefreshCookieCleared(res: request.Response): void {
  const cookie = refreshCookie(res);
  expect(cookie).toBeDefined();
  expect(cookie!.startsWith(`${REFRESH_COOKIE_NAME}=;`)).toBe(true);
  expect(attributes(cookie!)).toEqual(
    expect.arrayContaining([
      'Path=/api/auth',
      'Expires=Thu, 01 Jan 1970 00:00:00 GMT',
      'HttpOnly',
      'SameSite=Lax',
    ]),
  );
}

describe('AuthController (HTTP, serviços mockados)', () => {
  const auth = { register: vi.fn(), login: vi.fn(), refresh: vi.fn(), logout: vi.fn() };
  const limiter = { login: vi.fn(), register: vi.fn() };
  let app: NestExpressApplication;

  async function createApp(env = testEnv()): Promise<NestExpressApplication> {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule.forRoot(env)] })
      .overrideProvider(PrismaService)
      .useValue({})
      .overrideProvider(RedisService)
      .useValue({})
      .overrideProvider(AuthService)
      .useValue(auth)
      .overrideProvider(AuthRateLimiter)
      .useValue(limiter)
      .compile();
    const created = moduleRef.createNestApplication<NestExpressApplication>({ logger: false });
    configureApp(created, env);
    return created.init();
  }

  beforeAll(async () => {
    app = await createApp();
  });

  afterAll(async () => {
    await app?.close();
  });

  beforeEach(() => {
    for (const mock of [...Object.values(auth), ...Object.values(limiter)]) mock.mockReset();
    auth.register.mockResolvedValue({ auth: AUTH_RESPONSE, refreshToken: ISSUED_TOKEN });
    auth.login.mockResolvedValue({ auth: AUTH_RESPONSE, refreshToken: ISSUED_TOKEN });
    auth.refresh.mockResolvedValue({ auth: AUTH_RESPONSE, refreshToken: ISSUED_TOKEN });
    auth.logout.mockResolvedValue(undefined);
    limiter.login.mockResolvedValue({ allowed: true });
    limiter.register.mockResolvedValue({ allowed: true });
  });

  it('o caminho do cookie acompanha o prefixo global da API', () => {
    expect(REFRESH_COOKIE_PATH).toBe(`/${API_PREFIX}/auth`);
  });

  describe('POST /api/auth/register', () => {
    it('responde 201 com o AuthResponse e grava o cookie vo_refresh (HttpOnly, SameSite=Lax, Path=/api/auth, 30 dias)', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/auth/register')
        .send({ email: 'carla@exemplo.com', password: 'segredo-forte-1', displayName: 'Carla' })
        .expect(201);

      expect(res.body).toEqual(AUTH_RESPONSE);
      expectRefreshCookieSet(res, ISSUED_TOKEN);
      expect(res.headers['cache-control']).toContain('no-store');
    });

    it('com a web em http (desenvolvimento), o cookie não é Secure', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/auth/register')
        .send({ email: 'carla@exemplo.com', password: 'segredo-forte-1', displayName: 'Carla' })
        .expect(201);

      expect(attributes(refreshCookie(res)!)).not.toContain('Secure');
    });

    it('normaliza o corpo pelo schema antes de chamar o serviço (e-mail aparado e minúsculo)', async () => {
      await request(app.getHttpServer())
        .post('/api/auth/register')
        .set('User-Agent', 'Navegador de teste')
        .send({ email: ' Carla@Exemplo.com ', password: 'segredo-forte-1', displayName: ' Carla ' })
        .expect(201);

      expect(auth.register).toHaveBeenCalledWith(
        { email: 'carla@exemplo.com', password: 'segredo-forte-1', displayName: 'Carla' },
        { userAgent: 'Navegador de teste' },
      );
    });

    it('corpo inválido → 400 VALIDATION_FAILED com as issues, sem chamar o serviço', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/auth/register')
        .send({ email: 'carla@exemplo.com', password: 'curta', displayName: 'Carla' })
        .expect(400);

      expect(res.body).toMatchObject({ statusCode: 400, code: 'VALIDATION_FAILED' });
      expect(res.body.details).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            path: ['password'],
            message: 'a senha precisa de pelo menos 8 caracteres',
          }),
        ]),
      );
      expect(auth.register).not.toHaveBeenCalled();
      expect(refreshCookie(res)).toBeUndefined();
    });

    it('acima do limite do endereço → 429 RATE_LIMITED com Retry-After, sem criar a conta', async () => {
      limiter.register.mockResolvedValue({ allowed: false, retryAfterSec: 540 });

      const res = await request(app.getHttpServer())
        .post('/api/auth/register')
        .send({ email: 'carla@exemplo.com', password: 'segredo-forte-1', displayName: 'Carla' })
        .expect(429);

      expect(res.body).toMatchObject({ code: 'RATE_LIMITED' });
      expect(res.headers['retry-after']).toBe('540');
      expect(limiter.register).toHaveBeenCalledWith(expect.stringMatching(/127\.0\.0\.1|::1/));
      expect(auth.register).not.toHaveBeenCalled();
      expect(refreshCookie(res)).toBeUndefined();
    });

    it('e-mail já cadastrado → 409 EMAIL_TAKEN, sem cookie', async () => {
      auth.register.mockRejectedValue(new AppException('EMAIL_TAKEN'));

      const res = await request(app.getHttpServer())
        .post('/api/auth/register')
        .send({ email: 'carla@exemplo.com', password: 'segredo-forte-1', displayName: 'Carla' })
        .expect(409);

      expect(res.body).toEqual({
        statusCode: 409,
        code: 'EMAIL_TAKEN',
        message: 'Este e-mail já está cadastrado.',
      });
      expect(refreshCookie(res)).toBeUndefined();
    });
  });

  describe('POST /api/auth/login', () => {
    it('responde 200 com o AuthResponse e grava o cookie', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/auth/login')
        .send({ email: 'ana@demo.local', password: 'demo12345' })
        .expect(200);

      expect(res.body).toEqual(AUTH_RESPONSE);
      expectRefreshCookieSet(res, ISSUED_TOKEN);
      expect(res.headers['cache-control']).toContain('no-store');
    });

    it('conta a tentativa por IP + e-mail (já normalizado) antes de conferir a senha', async () => {
      await request(app.getHttpServer())
        .post('/api/auth/login')
        .send({ email: ' Ana@Demo.Local ', password: 'demo12345' })
        .expect(200);

      expect(limiter.login).toHaveBeenCalledWith(expect.any(String), 'ana@demo.local');
      const [ip] = limiter.login.mock.calls[0]! as [string, string];
      expect(ip).toMatch(/127\.0\.0\.1|::1/);
      expect(limiter.login.mock.invocationCallOrder[0]).toBeLessThan(
        auth.login.mock.invocationCallOrder[0]!,
      );
    });

    it('acima do limite → 429 RATE_LIMITED com Retry-After, sem conferir a senha', async () => {
      limiter.login.mockResolvedValue({ allowed: false, retryAfterSec: 42 });

      const res = await request(app.getHttpServer())
        .post('/api/auth/login')
        .send({ email: 'ana@demo.local', password: 'demo12345' })
        .expect(429);

      expect(res.body).toEqual({
        statusCode: 429,
        code: 'RATE_LIMITED',
        message: 'Muitas tentativas. Aguarde um pouco e tente de novo.',
      });
      expect(res.headers['retry-after']).toBe('42');
      expect(auth.login).not.toHaveBeenCalled();
      expect(refreshCookie(res)).toBeUndefined();
    });

    it('credenciais erradas → 401 INVALID_CREDENTIALS, sem cookie', async () => {
      auth.login.mockRejectedValue(new AppException('INVALID_CREDENTIALS'));

      const res = await request(app.getHttpServer())
        .post('/api/auth/login')
        .send({ email: 'ana@demo.local', password: 'errada' })
        .expect(401);

      expect(res.body).toEqual({
        statusCode: 401,
        code: 'INVALID_CREDENTIALS',
        message: 'E-mail ou senha incorretos.',
      });
      expect(refreshCookie(res)).toBeUndefined();
    });

    it('corpo inválido → 400, sem contar tentativa', async () => {
      await request(app.getHttpServer())
        .post('/api/auth/login')
        .send({ email: 'nao-e-email', password: '' })
        .expect(400);

      expect(limiter.login).not.toHaveBeenCalled();
      expect(auth.login).not.toHaveBeenCalled();
    });
  });

  describe('POST /api/auth/refresh', () => {
    it('lê o cookie vo_refresh, gira e grava o cookie novo', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/auth/refresh')
        .set('Cookie', `${REFRESH_COOKIE_NAME}=${OLD_TOKEN}`)
        .expect(200);

      expect(auth.refresh).toHaveBeenCalledWith(OLD_TOKEN, { userAgent: null });
      expect(res.body).toEqual(AUTH_RESPONSE);
      expectRefreshCookieSet(res, ISSUED_TOKEN);
      expect(res.headers['cache-control']).toContain('no-store');
    });

    it('sem cookie → 401 UNAUTHORIZED e apaga o cookie', async () => {
      auth.refresh.mockRejectedValue(new AppException('UNAUTHORIZED'));

      const res = await request(app.getHttpServer()).post('/api/auth/refresh').expect(401);

      expect(auth.refresh).toHaveBeenCalledWith(undefined, { userAgent: null });
      expect(res.body).toMatchObject({ statusCode: 401, code: 'UNAUTHORIZED' });
      expectRefreshCookieCleared(res);
    });

    it('token recusado (inválido, vencido ou reusado) → 401 e apaga o cookie', async () => {
      auth.refresh.mockRejectedValue(new AppException('UNAUTHORIZED'));

      const res = await request(app.getHttpServer())
        .post('/api/auth/refresh')
        .set('Cookie', `${REFRESH_COOKIE_NAME}=${OLD_TOKEN}`)
        .expect(401);

      expectRefreshCookieCleared(res);
    });

    it('falha inesperada → 500 sem apagar o cookie (o token pode continuar válido)', async () => {
      auth.refresh.mockRejectedValue(new Error('connection terminated'));

      const res = await request(app.getHttpServer())
        .post('/api/auth/refresh')
        .set('Cookie', `${REFRESH_COOKIE_NAME}=${OLD_TOKEN}`)
        .expect(500);

      expect(res.body).toMatchObject({ statusCode: 500, code: 'INTERNAL' });
      expect(refreshCookie(res)).toBeUndefined();
    });

    it('ignora cookies que não são texto (cookie-parser transforma "j:{...}" em objeto)', async () => {
      auth.refresh.mockRejectedValue(new AppException('UNAUTHORIZED'));

      await request(app.getHttpServer())
        .post('/api/auth/refresh')
        .set('Cookie', `${REFRESH_COOKIE_NAME}=${encodeURIComponent('j:{"a":1}')}`)
        .expect(401);

      expect(auth.refresh).toHaveBeenCalledWith(undefined, { userAgent: null });
    });
  });

  describe('POST /api/auth/logout', () => {
    it('revoga a sessão do cookie, apaga o cookie e responde 204', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/auth/logout')
        .set('Cookie', `${REFRESH_COOKIE_NAME}=${OLD_TOKEN}`)
        .expect(204);

      expect(auth.logout).toHaveBeenCalledWith(OLD_TOKEN);
      expect(res.text).toBe('');
      expectRefreshCookieCleared(res);
    });

    it('sem cookie também responde 204', async () => {
      const res = await request(app.getHttpServer()).post('/api/auth/logout').expect(204);

      expect(auth.logout).toHaveBeenCalledWith(undefined);
      expectRefreshCookieCleared(res);
    });

    it('se a revogação falhar, o cookie sai do navegador mesmo assim', async () => {
      auth.logout.mockRejectedValue(new Error('connection terminated'));

      const res = await request(app.getHttpServer())
        .post('/api/auth/logout')
        .set('Cookie', `${REFRESH_COOKIE_NAME}=${OLD_TOKEN}`)
        .expect(500);

      expectRefreshCookieCleared(res);
    });
  });

  describe('em produção, com HTTPS num proxy', () => {
    const login = { email: 'carla@exemplo.com', password: 'segredo-forte-1' };
    let behindProxy: NestExpressApplication;

    beforeAll(async () => {
      behindProxy = await createApp(
        testEnv({ WEB_ORIGIN: 'https://escritorio.exemplo', TRUST_PROXY: 1 }),
      );
    });

    afterAll(async () => {
      await behindProxy?.close();
    });

    it('o cookie é Secure, tanto ao gravar quanto ao apagar', async () => {
      const server = behindProxy.getHttpServer();
      const loggedIn = await request(server).post('/api/auth/login').send(login).expect(200);
      expect(attributes(refreshCookie(loggedIn)!)).toContain('Secure');
      const loggedOut = await request(server).post('/api/auth/logout').expect(204);
      expectRefreshCookieCleared(loggedOut);
      expect(attributes(refreshCookie(loggedOut)!)).toContain('Secure');
    });

    it('o limite de login conta pelo IP que o proxy viu, não pelo que o cliente inventar', async () => {
      await request(behindProxy.getHttpServer())
        .post('/api/auth/login')
        .set('X-Forwarded-For', '198.51.100.1, 203.0.113.7')
        .send(login)
        .expect(200);
      expect(limiter.login).toHaveBeenLastCalledWith('203.0.113.7', login.email);
    });

    it('sem proxy na frente, o cabeçalho não vale nada', async () => {
      await request(app.getHttpServer())
        .post('/api/auth/login')
        .set('X-Forwarded-For', '203.0.113.7')
        .send(login)
        .expect(200);
      expect(limiter.login.mock.lastCall?.[0]).toContain('127.0.0.1');
    });
  });
});
