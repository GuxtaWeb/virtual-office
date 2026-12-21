import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import {
  avatarAppearanceSchema,
  createDefaultOfficeMap,
  RATE_LIMITS,
  REFRESH_COOKIE_NAME,
  type AuthResponse,
} from '@vo/shared';
import { sha256, verifyPassword } from '@vo/shared/server';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../../app.module.js';
import { configureApp } from '../../app.setup.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { loadIntegrationEnv } from '../../testing/integration-env.js';

// Postgres e Redis reais, sempre no banco de teste (DATABASE_URL_TEST e REDIS_URL_TEST).
const env = loadIntegrationEnv();
const PASSWORD = 'senha-de-teste-1';
const DAY_MS = 24 * 60 * 60 * 1000;

function cookieHeaders(res: request.Response): string[] {
  const header = res.headers['set-cookie'] as string | string[] | undefined;
  if (header === undefined) return [];
  return Array.isArray(header) ? header : [header];
}

function refreshCookie(res: request.Response): string | undefined {
  return cookieHeaders(res).find((cookie) => cookie.startsWith(`${REFRESH_COOKIE_NAME}=`));
}

/** Valor do `vo_refresh` gravado na resposta, ou `undefined` se não houver (ou se foi apagado). */
function refreshTokenOf(res: request.Response): string | undefined {
  const cookie = refreshCookie(res);
  if (!cookie) return undefined;
  const value = cookie.slice(REFRESH_COOKIE_NAME.length + 1, cookie.indexOf(';'));
  return value === '' ? undefined : decodeURIComponent(value);
}

describe('Auth contra Postgres e Redis reais', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  const emails: string[] = [];

  beforeAll(async () => {
    app = await NestFactory.create<NestExpressApplication>(AppModule.forRoot(env), {
      logger: ['error'],
    });
    configureApp(app, env);
    await app.init();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    if (prisma) await deleteTestUsers(prisma, emails);
    await app?.close();
  });

  /** E-mail único: o banco e o Redis de teste sobrevivem entre execuções. */
  function newEmail(): string {
    const email = `be-auth-${randomUUID()}@teste.local`;
    emails.push(email);
    return email;
  }

  async function register(email = newEmail(), displayName = 'Pessoa Teste') {
    const res = await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({ email, password: PASSWORD, displayName })
      .expect(201);
    return { res, email, body: res.body as AuthResponse, refreshToken: refreshTokenOf(res)! };
  }

  function login(email: string, password = PASSWORD) {
    return request(app.getHttpServer()).post('/api/auth/login').send({ email, password });
  }

  function refresh(token?: string) {
    const req = request(app.getHttpServer()).post('/api/auth/refresh');
    return token ? req.set('Cookie', `${REFRESH_COOKIE_NAME}=${token}`) : req;
  }

  it('cadastro cria o usuário, o escritório pessoal com o mapa padrão v1 (OWNER) e a sessão', async () => {
    const email = newEmail();
    const { res, body, refreshToken } = await register(email, 'Carla');

    expect(body.expiresIn).toBe(900);
    expect(body.user).toMatchObject({ email, displayName: 'Carla' });
    expect(avatarAppearanceSchema.safeParse(body.user.avatar).success).toBe(true);
    expect(refreshCookie(res)).toMatch(
      /^vo_refresh=[A-Za-z0-9_-]{43}; Max-Age=2592000; Path=\/api\/auth; Expires=[^;]+; HttpOnly; SameSite=Lax$/,
    );

    const user = await prisma.user.findUniqueOrThrow({
      where: { email },
      include: {
        memberships: { include: { office: { include: { maps: true } } } },
        sessions: true,
      },
    });
    expect(user.id).toBe(body.user.id);
    await expect(verifyPassword(user.passwordHash, PASSWORD)).resolves.toBe(true);
    expect(user.memberships).toHaveLength(1);
    const [membership] = user.memberships;
    expect(membership!.role).toBe('OWNER');
    expect(membership!.office.name).toBe('Escritório de Carla');
    expect(membership!.office.currentMapVersion).toBe(1);
    expect(membership!.office.maps).toHaveLength(1);
    expect(membership!.office.maps[0]).toMatchObject({ version: 1, createdById: user.id });
    expect(membership!.office.maps[0]!.data).toEqual(createDefaultOfficeMap());

    expect(user.sessions).toHaveLength(1);
    const [session] = user.sessions;
    expect(session!.tokenHash).toBe(sha256(refreshToken));
    expect(session!.revokedAt).toBeNull();
    expect(Math.abs(session!.expiresAt.getTime() - (Date.now() + 30 * DAY_MS))).toBeLessThan(
      60_000,
    );
  });

  it('o hash da senha nunca aparece nas respostas', async () => {
    const { res, email } = await register();
    const loggedIn = await login(email).expect(200);

    for (const response of [res, loggedIn]) {
      expect(response.text).not.toMatch(/passwordHash|argon2id/);
    }
  });

  it('e-mail já cadastrado, mesmo com maiúsculas e espaços → 409 EMAIL_TAKEN, sem cookie', async () => {
    const { email } = await register();

    const res = await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({ email: `  ${email.toUpperCase()} `, password: PASSWORD, displayName: 'Outra' })
      .expect(409);

    expect(res.body).toEqual({
      statusCode: 409,
      code: 'EMAIL_TAKEN',
      message: 'Este e-mail já está cadastrado.',
    });
    expect(refreshCookie(res)).toBeUndefined();
  });

  it('dois cadastros simultâneos com o mesmo e-mail: um 201, um 409, e um só usuário no banco', async () => {
    const email = newEmail();
    const send = () =>
      request(app.getHttpServer())
        .post('/api/auth/register')
        .send({ email, password: PASSWORD, displayName: 'Corrida' });

    const results = await Promise.all([send(), send()]);

    expect(results.map((res) => res.status).sort()).toEqual([201, 409]);
    expect(results.find((res) => res.status === 409)!.body.code).toBe('EMAIL_TAKEN');
    await expect(prisma.user.count({ where: { email } })).resolves.toBe(1);
    // Quem perdeu não deixou escritório nem sessão para trás.
    await expect(
      prisma.office.count({ where: { name: 'Escritório de Corrida', members: { none: {} } } }),
    ).resolves.toBe(0);
  });

  it('login com a senha certa abre outra família; senha errada e e-mail inexistente dão o mesmo 401', async () => {
    const { email, body } = await register();

    const ok = await login(email).expect(200);
    expect((ok.body as AuthResponse).user.id).toBe(body.user.id);
    expect(refreshTokenOf(ok)).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const families = await prisma.session.findMany({
      where: { userId: body.user.id },
      select: { family: true },
    });
    expect(new Set(families.map((session) => session.family)).size).toBe(2);

    const wrongPassword = await login(email, 'senha-errada-1').expect(401);
    const unknownEmail = await login(newEmail(), 'senha-errada-1').expect(401);
    expect(wrongPassword.body).toEqual({
      statusCode: 401,
      code: 'INVALID_CREDENTIALS',
      message: 'E-mail ou senha incorretos.',
    });
    expect(unknownEmail.body).toEqual(wrongPassword.body);
    expect(refreshCookie(wrongPassword)).toBeUndefined();
  });

  it('refresh gira: token novo na mesma família, e o anterior fica revogado apontando para o novo', async () => {
    const { refreshToken, body } = await register();

    const res = await refresh(refreshToken).expect(200);

    const next = refreshTokenOf(res)!;
    expect(next).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(next).not.toBe(refreshToken);
    expect((res.body as AuthResponse).user).toEqual(body.user);
    expect((res.body as AuthResponse).accessToken).toEqual(expect.any(String));

    const old = await prisma.session.findUniqueOrThrow({
      where: { tokenHash: sha256(refreshToken) },
    });
    const rotated = await prisma.session.findUniqueOrThrow({ where: { tokenHash: sha256(next) } });
    expect(old.revokedAt).not.toBeNull();
    expect(old.replacedById).toBe(rotated.id);
    expect(rotated.family).toBe(old.family);
    expect(rotated.revokedAt).toBeNull();
  });

  it('Review Focus 3: reapresentar um token já girado revoga a família, e as duas sessões caem no login', async () => {
    const { refreshToken: stolen } = await register();
    // O dono gira normalmente...
    const ownerToken = refreshTokenOf(await refresh(stolen).expect(200))!;

    // ...e quem roubou o token antigo tenta usá-lo.
    const attack = await refresh(stolen).expect(401);
    expect(attack.body).toMatchObject({ statusCode: 401, code: 'UNAUTHORIZED' });
    expect(refreshTokenOf(attack)).toBeUndefined();

    // A família inteira caiu: o token atual do dono também não vale mais.
    await refresh(ownerToken).expect(401);
    const family = await prisma.session.findUniqueOrThrow({
      where: { tokenHash: sha256(stolen) },
      select: { family: true },
    });
    await expect(
      prisma.session.count({ where: { family: family.family, revokedAt: null } }),
    ).resolves.toBe(0);
  });

  it('Review Focus 3, ordem inversa: quem roubou gira primeiro, o dono reapresenta e as duas caem', async () => {
    const { refreshToken: stolen } = await register();
    const attackerToken = refreshTokenOf(await refresh(stolen).expect(200))!;

    await refresh(stolen).expect(401);

    await refresh(attackerToken).expect(401);
  });

  it('dois refreshes simultâneos com o mesmo token: só um gira, e a família é revogada', async () => {
    const { refreshToken } = await register();

    const results = await Promise.all([refresh(refreshToken), refresh(refreshToken)]);

    expect(results.map((res) => res.status).sort()).toEqual([200, 401]);
    const winner = results.find((res) => res.status === 200)!;
    await refresh(refreshTokenOf(winner)).expect(401);
  });

  it('logout revoga a sessão do cookie e apaga o cookie; o refresh seguinte dá 401', async () => {
    const { refreshToken } = await register();

    const res = await request(app.getHttpServer())
      .post('/api/auth/logout')
      .set('Cookie', `${REFRESH_COOKIE_NAME}=${refreshToken}`)
      .expect(204);

    expect(refreshCookie(res)).toMatch(/^vo_refresh=; Path=\/api\/auth; Expires=Thu, 01 Jan 1970/);
    await refresh(refreshToken).expect(401);
    await request(app.getHttpServer()).post('/api/auth/logout').expect(204);
  });

  it('logout num aparelho não derruba a sessão de outro (cada login é uma família)', async () => {
    const { email, refreshToken: laptop } = await register();
    const phone = refreshTokenOf(await login(email).expect(200))!;

    await request(app.getHttpServer())
      .post('/api/auth/logout')
      .set('Cookie', `${REFRESH_COOKIE_NAME}=${laptop}`)
      .expect(204);

    await refresh(laptop).expect(401);
    await refresh(phone).expect(200);
  });

  it('refresh sem cookie ou com token desconhecido → 401 UNAUTHORIZED', async () => {
    await refresh().expect(401);
    const res = await refresh('desconhecido_0123456789abcdefghijklmnopqrstu').expect(401);
    expect(res.body).toMatchObject({ code: 'UNAUTHORIZED' });
  });

  it(`limite de login: ${RATE_LIMITS.login.points} tentativas por IP + e-mail na janela; a seguinte dá 429 com Retry-After`, async () => {
    const { email } = await register();

    for (let attempt = 1; attempt <= RATE_LIMITS.login.points; attempt++) {
      await login(email, 'senha-errada-1').expect(401);
    }
    const blocked = await login(email).expect(429);

    expect(blocked.body).toEqual({
      statusCode: 429,
      code: 'RATE_LIMITED',
      message: 'Muitas tentativas. Aguarde um pouco e tente de novo.',
    });
    const retryAfter = Number(blocked.headers['retry-after']);
    expect(retryAfter).toBeGreaterThanOrEqual(1);
    expect(retryAfter).toBeLessThanOrEqual(RATE_LIMITS.login.windowMs / 1000);
    expect(refreshCookie(blocked)).toBeUndefined();

    // Outro e-mail, no mesmo IP, segue liberado.
    await login(newEmail(), 'senha-errada-1').expect(401);
  });
});

/** Apaga os usuários do teste e os escritórios de que eram donos (as sessões vão em cascata). */
async function deleteTestUsers(prisma: PrismaService, emails: string[]): Promise<void> {
  const users = await prisma.user.findMany({
    where: { email: { in: emails } },
    select: { id: true, memberships: { where: { role: 'OWNER' }, select: { officeId: true } } },
  });
  const officeIds = users.flatMap((user) => user.memberships.map((member) => member.officeId));
  await prisma.office.deleteMany({ where: { id: { in: officeIds } } });
  await prisma.user.deleteMany({ where: { id: { in: users.map((user) => user.id) } } });
}
