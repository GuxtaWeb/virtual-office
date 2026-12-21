import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { AuthResponse, AvatarAppearance, UserDto } from '@vo/shared';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AppModule } from '../../app.module.js';
import { configureApp } from '../../app.setup.js';
import { DomainEvents, type DomainEventMap } from '../../common/events/domain-events.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { loadIntegrationEnv } from '../../testing/integration-env.js';

// Postgres e Redis reais, sempre no banco de teste (DATABASE_URL_TEST e REDIS_URL_TEST).
const env = loadIntegrationEnv();

const NEW_AVATAR: AvatarAppearance = {
  skin: 'skin-7',
  hair: { style: 'buzz', color: 'black' },
  shirt: { style: 'hoodie', color: 'purple' },
  pants: { style: 'shorts', color: 'olive' },
  shoes: { style: 'sandals', color: 'yellow' },
  accessory: { style: 'cap', color: 'red' },
};

describe('Perfil (/api/me) contra Postgres real', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let unsubscribe: (() => void) | undefined;
  const emails: string[] = [];
  const published: DomainEventMap['user.profile-updated'][] = [];

  beforeAll(async () => {
    app = await NestFactory.create<NestExpressApplication>(AppModule.forRoot(env), {
      logger: ['error'],
    });
    configureApp(app, env);
    await app.init();
    prisma = app.get(PrismaService);
    unsubscribe = app.get(DomainEvents).on('user.profile-updated', (payload) => {
      published.push(payload);
    });
  });

  afterAll(async () => {
    unsubscribe?.();
    if (prisma) await deleteTestUsers(prisma, emails);
    await app?.close();
  });

  beforeEach(() => {
    published.length = 0;
  });

  async function register(displayName = 'Pessoa Perfil') {
    const email = `be-users-${randomUUID()}@teste.local`;
    emails.push(email);
    const res = await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({ email, password: 'senha-de-teste-1', displayName })
      .expect(201);
    const body = res.body as AuthResponse;
    return { email, user: body.user, bearer: `Bearer ${body.accessToken}` };
  }

  function getMe(bearer: string) {
    return request(app.getHttpServer()).get('/api/me').set('Authorization', bearer);
  }

  it('GET /me devolve o UserDto de quem está logado, igual ao do cadastro e sem o hash', async () => {
    const { user, bearer } = await register();

    const res = await getMe(bearer).expect(200);

    expect(res.body).toEqual(user);
    expect(res.text).not.toMatch(/passwordHash|argon2id/);
  });

  it('PATCH /me muda o displayName (aparado), publica user.profile-updated e o GET /me já mostra', async () => {
    const { user, bearer } = await register('Nome Antigo');

    const res = await request(app.getHttpServer())
      .patch('/api/me')
      .set('Authorization', bearer)
      .send({ displayName: '  Nome Novo  ' })
      .expect(200);

    expect((res.body as UserDto).displayName).toBe('Nome Novo');
    expect(published).toEqual([{ userId: user.id, displayName: 'Nome Novo', avatar: user.avatar }]);
    expect(((await getMe(bearer).expect(200)).body as UserDto).displayName).toBe('Nome Novo');
  });

  it('PATCH /me com o mesmo nome não publica nada', async () => {
    const { bearer } = await register('Mesmo Nome');

    await request(app.getHttpServer())
      .patch('/api/me')
      .set('Authorization', bearer)
      .send({ displayName: 'Mesmo Nome' })
      .expect(200);

    expect(published).toEqual([]);
  });

  it('PUT /me/avatar valida, salva e publica user.profile-updated { userId, displayName, avatar }', async () => {
    const { user, bearer } = await register('Com Avatar');

    const res = await request(app.getHttpServer())
      .put('/api/me/avatar')
      .set('Authorization', bearer)
      .send(NEW_AVATAR)
      .expect(200);

    expect(res.body).toEqual({ ...user, avatar: NEW_AVATAR });
    expect(published).toEqual([{ userId: user.id, displayName: 'Com Avatar', avatar: NEW_AVATAR }]);
    expect((await getMe(bearer).expect(200)).body).toEqual({ ...user, avatar: NEW_AVATAR });
    const stored = await prisma.user.findUniqueOrThrow({
      where: { id: user.id },
      select: { avatar: true },
    });
    expect(stored.avatar).toEqual(NEW_AVATAR);
  });

  it('PUT /me/avatar inválido → 400 VALIDATION_FAILED, nada muda e nada é publicado', async () => {
    const { user, bearer } = await register();

    const res = await request(app.getHttpServer())
      .put('/api/me/avatar')
      .set('Authorization', bearer)
      .send({ ...NEW_AVATAR, hair: { style: 'moicano', color: 'black' } })
      .expect(400);

    expect(res.body).toMatchObject({ statusCode: 400, code: 'VALIDATION_FAILED' });
    expect(published).toEqual([]);
    expect((await getMe(bearer).expect(200)).body).toEqual(user);
  });

  it('sem Bearer → 401 UNAUTHORIZED', async () => {
    const res = await request(app.getHttpServer()).get('/api/me').expect(401);
    expect(res.body).toMatchObject({ statusCode: 401, code: 'UNAUTHORIZED' });
  });

  it('access token ainda válido de um usuário que foi apagado → 401 UNAUTHORIZED', async () => {
    const { user, bearer } = await register();
    await deleteTestUsers(prisma, [user.email]);

    const res = await getMe(bearer).expect(401);

    expect(res.body).toMatchObject({ statusCode: 401, code: 'UNAUTHORIZED' });
    await request(app.getHttpServer())
      .put('/api/me/avatar')
      .set('Authorization', bearer)
      .send(NEW_AVATAR)
      .expect(401);
    expect(published).toEqual([]);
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
