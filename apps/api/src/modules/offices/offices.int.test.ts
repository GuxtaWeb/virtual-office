import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import {
  createDefaultOfficeMap,
  officeMapSchema,
  REFRESH_COOKIE_NAME,
  type AuthResponse,
  type OfficeDetailDto,
  type OfficeDto,
} from '@vo/shared';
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
const NOT_FOUND_BODY = {
  statusCode: 404,
  code: 'NOT_FOUND',
  message: 'Escritório não encontrado.',
};

/** Valor do `vo_refresh` gravado na resposta, ou `undefined` se não houver. */
function refreshTokenOf(res: request.Response): string | undefined {
  const header = res.headers['set-cookie'] as string | string[] | undefined;
  const cookies = header === undefined ? [] : Array.isArray(header) ? header : [header];
  const cookie = cookies.find((value) => value.startsWith(`${REFRESH_COOKIE_NAME}=`));
  if (!cookie) return undefined;
  const value = cookie.slice(REFRESH_COOKIE_NAME.length + 1, cookie.indexOf(';'));
  return value === '' ? undefined : decodeURIComponent(value);
}

describe('Escritórios (/api/offices) contra Postgres e Redis reais', () => {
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

  async function register(displayName = 'Pessoa Escritório') {
    const email = `be-offices-${randomUUID()}@teste.local`;
    emails.push(email);
    const res = await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({ email, password: PASSWORD, displayName })
      .expect(201);
    const body = res.body as AuthResponse;
    return { email, user: body.user, bearer: `Bearer ${body.accessToken}` };
  }

  function listOffices(bearer: string) {
    return request(app.getHttpServer()).get('/api/offices').set('Authorization', bearer);
  }

  function getOffice(bearer: string, officeId: string) {
    return request(app.getHttpServer())
      .get(`/api/offices/${officeId}`)
      .set('Authorization', bearer);
  }

  async function personalOfficeOf(bearer: string): Promise<OfficeDto> {
    const offices = (await listOffices(bearer).expect(200)).body as OfficeDto[];
    expect(offices).toHaveLength(1);
    return offices[0]!;
  }

  it('fluxo completo: register → login → refresh → /me → /offices → /offices/:id', async () => {
    const server = app.getHttpServer();
    const email = `be-offices-${randomUUID()}@teste.local`;
    emails.push(email);

    // 1. Cadastro.
    const registered = await request(server)
      .post('/api/auth/register')
      .send({ email, password: PASSWORD, displayName: 'Ana Fluxo' })
      .expect(201);
    const { user } = registered.body as AuthResponse;
    expect(refreshTokenOf(registered)).toBeDefined();

    // 2. Login (outro aparelho: família nova de refresh).
    const loggedIn = await request(server)
      .post('/api/auth/login')
      .send({ email: email.toUpperCase(), password: PASSWORD })
      .expect(200);
    const loginToken = refreshTokenOf(loggedIn);
    expect(loginToken).toBeDefined();
    expect((loggedIn.body as AuthResponse).user).toEqual(user);

    // 3. Refresh com o cookie do login: gira o token e devolve um access token novo.
    const refreshed = await request(server)
      .post('/api/auth/refresh')
      .set('Cookie', `${REFRESH_COOKIE_NAME}=${loginToken}`)
      .expect(200);
    const rotated = refreshTokenOf(refreshed);
    expect(rotated).toBeDefined();
    expect(rotated).not.toBe(loginToken);
    const bearer = `Bearer ${(refreshed.body as AuthResponse).accessToken}`;

    // 4. /me com o access token do refresh.
    expect(
      (await request(server).get('/api/me').set('Authorization', bearer).expect(200)).body,
    ).toEqual(user);

    // 5. /offices: só o escritório pessoal, com quem cadastrou como OWNER.
    const offices = (await listOffices(bearer).expect(200)).body as OfficeDto[];
    expect(offices).toEqual([
      {
        id: expect.any(String),
        name: 'Escritório de Ana Fluxo',
        role: 'OWNER',
        memberCount: 1,
        createdAt: expect.any(String),
      },
    ]);
    expect(new Date(offices[0]!.createdAt).toISOString()).toBe(offices[0]!.createdAt);

    // 6. /offices/:id: o mesmo OfficeDto + o mapa padrão na versão 1.
    const detail = (await getOffice(bearer, offices[0]!.id).expect(200)).body as OfficeDetailDto;
    expect(detail).toEqual({ ...offices[0], mapVersion: 1, map: createDefaultOfficeMap() });
    expect(officeMapSchema.safeParse(detail.map).success).toBe(true);
  });

  it('POST /offices cria com o mapa padrão v1 e quem cria como OWNER; a lista põe o pessoal primeiro', async () => {
    const { user, bearer } = await register('Bia Cria');
    const personal = await personalOfficeOf(bearer);

    const res = await request(app.getHttpServer())
      .post('/api/offices')
      .set('Authorization', bearer)
      .send({ name: '  Sala de Projetos  ' })
      .expect(201);
    const created = res.body as OfficeDto;

    expect(created).toEqual({
      id: expect.any(String),
      name: 'Sala de Projetos',
      role: 'OWNER',
      memberCount: 1,
      createdAt: expect.any(String),
    });
    expect((await listOffices(bearer).expect(200)).body).toEqual([personal, created]);
    expect((await getOffice(bearer, created.id).expect(200)).body).toEqual({
      ...created,
      mapVersion: 1,
      map: createDefaultOfficeMap(),
    });

    const stored = await prisma.office.findUniqueOrThrow({
      where: { id: created.id },
      select: {
        currentMapVersion: true,
        maps: { select: { version: true, createdById: true } },
        members: { select: { userId: true, role: true } },
      },
    });
    expect(stored).toEqual({
      currentMapVersion: 1,
      maps: [{ version: 1, createdById: user.id }],
      members: [{ userId: user.id, role: 'OWNER' }],
    });
  });

  it('POST /offices com nome inválido → 400 VALIDATION_FAILED e nada é criado', async () => {
    const { bearer } = await register();
    const personal = await personalOfficeOf(bearer);

    const res = await request(app.getHttpServer())
      .post('/api/offices')
      .set('Authorization', bearer)
      .send({ name: 'x' })
      .expect(400);

    expect(res.body).toMatchObject({ statusCode: 400, code: 'VALIDATION_FAILED' });
    expect((await listOffices(bearer).expect(200)).body).toEqual([personal]);
  });

  it('membro de outro escritório o vê como MEMBER, e memberCount conta todos os membros', async () => {
    const owner = await register('Dona Carla');
    const guest = await register('Convidado Davi');
    const ownerOffice = await personalOfficeOf(owner.bearer);
    const guestOffice = await personalOfficeOf(guest.bearer);
    // Convites são da Fase 4: a entrada no escritório vai direto pelo banco.
    await prisma.officeMember.create({
      data: { officeId: ownerOffice.id, userId: guest.user.id, role: 'MEMBER' },
    });

    expect((await listOffices(guest.bearer).expect(200)).body).toEqual([
      guestOffice,
      { ...ownerOffice, role: 'MEMBER', memberCount: 2 },
    ]);
    expect((await listOffices(owner.bearer).expect(200)).body).toEqual([
      { ...ownerOffice, memberCount: 2 },
    ]);
    expect((await getOffice(guest.bearer, ownerOffice.id).expect(200)).body).toMatchObject({
      id: ownerOffice.id,
      role: 'MEMBER',
      memberCount: 2,
      mapVersion: 1,
    });
  });

  it('quem não é membro e id inexistente recebem o mesmo 404, sem revelar se o escritório existe', async () => {
    const owner = await register('Dono Edu');
    const stranger = await register('Estranha Fátima');
    const ownerOffice = await personalOfficeOf(owner.bearer);

    const notMember = await getOffice(stranger.bearer, ownerOffice.id).expect(404);
    const missing = await getOffice(stranger.bearer, `nao-existe-${randomUUID()}`).expect(404);

    expect(notMember.body).toEqual(NOT_FOUND_BODY);
    expect(missing.body).toEqual(NOT_FOUND_BODY);
  });

  it('GET /offices/:id devolve a versão atual do mapa (Office.currentMapVersion)', async () => {
    const { user, bearer } = await register('Gil Versão');
    const office = await personalOfficeOf(bearer);
    expect(
      ((await getOffice(bearer, office.id).expect(200)).body as OfficeDetailDto).mapVersion,
    ).toBe(1);

    const v2 = officeMapSchema.parse({ ...createDefaultOfficeMap(), furniture: [] });
    await prisma.$transaction([
      prisma.officeMap.create({
        data: { officeId: office.id, version: 2, data: v2, createdById: user.id },
      }),
      prisma.office.update({ where: { id: office.id }, data: { currentMapVersion: 2 } }),
    ]);

    const detail = (await getOffice(bearer, office.id).expect(200)).body as OfficeDetailDto;
    expect(detail.mapVersion).toBe(2);
    expect(detail.map).toEqual(v2);
  });

  it('sem Bearer → 401 UNAUTHORIZED nas três rotas', async () => {
    const server = app.getHttpServer();
    for (const res of [
      await request(server).get('/api/offices'),
      await request(server).post('/api/offices').send({ name: 'Sem Token' }),
      await request(server).get('/api/offices/qualquer'),
    ]) {
      expect(res.status).toBe(401);
      expect(res.body).toMatchObject({ statusCode: 401, code: 'UNAUTHORIZED' });
    }
  });
});

/** Apaga os usuários do teste e os escritórios de que eram donos (sessões e membros em cascata). */
async function deleteTestUsers(prisma: PrismaService, emails: string[]): Promise<void> {
  const users = await prisma.user.findMany({
    where: { email: { in: emails } },
    select: { id: true, memberships: { where: { role: 'OWNER' }, select: { officeId: true } } },
  });
  const officeIds = users.flatMap((user) => user.memberships.map((member) => member.officeId));
  await prisma.office.deleteMany({ where: { id: { in: officeIds } } });
  await prisma.user.deleteMany({ where: { id: { in: users.map((user) => user.id) } } });
}
