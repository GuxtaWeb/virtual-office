import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import {
  createDefaultOfficeMap,
  type AuthResponse,
  type OfficeDetailDto,
  type OfficeDto,
  type OfficeMapData,
  type OfficeRole,
} from '@vo/shared';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../../app.module.js';
import { configureApp } from '../../app.setup.js';
import { DomainEvents, type DomainEventMap } from '../../common/events/domain-events.js';
import { OfficeMapService } from '../../common/maps/office-map.service.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { loadIntegrationEnv } from '../../testing/integration-env.js';

// Postgres e Redis reais, sempre no banco de teste (DATABASE_URL_TEST e REDIS_URL_TEST).
const env = loadIntegrationEnv();

/** O mapa padrão com o piso do tile (1, 1) trocado: dá para saber de quem é a versão gravada. */
function mapWithFloor(kind: 'wood' | 'concrete' | 'tile-white' | 'carpet-gray'): OfficeMapData {
  const map = createDefaultOfficeMap();
  map.floor[map.width + 1] = kind;
  return map;
}

describe('Mapa (PUT /api/offices/:id/map) contra Postgres e Redis reais', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  const emails: string[] = [];
  const published: DomainEventMap['office.map-updated'][] = [];

  beforeAll(async () => {
    app = await NestFactory.create<NestExpressApplication>(AppModule.forRoot(env), {
      logger: ['error'],
    });
    configureApp(app, env);
    await app.init();
    prisma = app.get(PrismaService);
    app.get(DomainEvents).on('office.map-updated', (event) => void published.push(event));
  });

  afterAll(async () => {
    if (prisma) await deleteTestUsers(prisma, emails);
    await app?.close();
  });

  async function register(displayName: string) {
    const email = `me-maps-${randomUUID()}@teste.local`;
    emails.push(email);
    const res = await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({ email, password: 'senha-de-teste-1', displayName })
      .expect(201);
    const body = res.body as AuthResponse;
    return { user: body.user, bearer: `Bearer ${body.accessToken}` };
  }

  /** Dono com o escritório pessoal dele, na versão 1 do mapa. */
  async function ownerWithOffice() {
    const owner = await register('Dona do Mapa');
    const res = await request(app.getHttpServer())
      .get('/api/offices')
      .set('Authorization', owner.bearer)
      .expect(200);
    return { ...owner, officeId: (res.body as OfficeDto[])[0]!.id };
  }

  async function member(officeId: string, role: OfficeRole) {
    const person = await register(`Pessoa ${role}`);
    await prisma.officeMember.create({ data: { officeId, userId: person.user.id, role } });
    return person;
  }

  function save(bearer: string, officeId: string, body: object) {
    return request(app.getHttpServer())
      .put(`/api/offices/${officeId}/map`)
      .set('Authorization', bearer)
      .send(body);
  }

  async function detail(bearer: string, officeId: string): Promise<OfficeDetailDto> {
    const res = await request(app.getHttpServer())
      .get(`/api/offices/${officeId}`)
      .set('Authorization', bearer)
      .expect(200);
    return res.body as OfficeDetailDto;
  }

  const eventsOf = (officeId: string) => published.filter((event) => event.officeId === officeId);

  it.each(['OWNER', 'ADMIN'] as const)('%s salva: versão nova, atual e publicada', async (role) => {
    const owner = await ownerWithOffice();
    const { officeId } = owner;
    const person = role === 'OWNER' ? owner : await member(officeId, role);
    // Com o mapa antigo já no cache, a leitura seguinte tem de trazer o novo.
    expect((await detail(owner.bearer, officeId)).mapVersion).toBe(1);

    const map = mapWithFloor('tile-white');
    const res = await save(person.bearer, officeId, { baseVersion: 1, map }).expect(200);
    expect(res.body).toEqual({ mapVersion: 2 });

    const current = await detail(owner.bearer, officeId);
    expect(current.mapVersion).toBe(2);
    expect(current.map).toEqual(map);
    const rows = await prisma.officeMap.findMany({
      where: { officeId },
      orderBy: { version: 'asc' },
      select: { version: true, createdById: true, data: true },
    });
    expect(rows.map((row) => row.version)).toEqual([1, 2]);
    expect(rows[0]!.data).toEqual(createDefaultOfficeMap()); // a versão antiga fica guardada
    expect(rows[1]!.createdById).toBe(person.user.id);
    expect(eventsOf(officeId)).toEqual([{ officeId, mapVersion: 2 }]);
  });

  it('quem ouve o evento já lê o mapa novo', async () => {
    const { bearer, officeId } = await ownerWithOffice();
    const seen: number[] = [];
    const stop = app.get(DomainEvents).on('office.map-updated', async (event) => {
      if (event.officeId !== officeId) return;
      seen.push((await app.get(OfficeMapService).getCurrent(officeId)).version);
    });
    await save(bearer, officeId, { baseVersion: 1, map: mapWithFloor('wood') }).expect(200);
    stop();
    expect(seen).toEqual([2]);
  });

  it('dois salvamentos ao mesmo tempo com a mesma base: um vale, o outro recebe 409', async () => {
    const { bearer, officeId } = await ownerWithOffice();
    // Repete a corrida: uma rodada só poderia dar certo por sorte.
    for (let base = 1; base <= 10; base++) {
      const maps = [mapWithFloor('wood'), mapWithFloor('concrete')];
      const results = await Promise.all(
        maps.map((map) => save(bearer, officeId, { baseVersion: base, map })),
      );
      expect(results.map((res) => res.status).sort()).toEqual([200, 409]);
      const winner = results.findIndex((res) => res.status === 200);
      expect(results[winner]!.body).toEqual({ mapVersion: base + 1 });
      expect(results[1 - winner]!.body).toMatchObject({ statusCode: 409, code: 'CONFLICT' });

      const current = await detail(bearer, officeId);
      expect(current.mapVersion).toBe(base + 1);
      expect(current.map).toEqual(maps[winner]);
    }
    expect(await prisma.officeMap.count({ where: { officeId } })).toBe(11);
    expect(eventsOf(officeId).map((event) => event.mapVersion)).toEqual(
      Array.from({ length: 10 }, (_, i) => i + 2),
    );
  });

  it.each([
    ['velha', 1],
    ['do futuro', 3],
    ['que nem cabe no banco', Number.MAX_SAFE_INTEGER],
  ])('base %s → 409 CONFLICT, sem gravar nem publicar', async (_name, baseVersion) => {
    const { bearer, officeId } = await ownerWithOffice();
    await save(bearer, officeId, { baseVersion: 1, map: mapWithFloor('wood') }).expect(200);

    const map = mapWithFloor('concrete');
    const res = await save(bearer, officeId, { baseVersion, map }).expect(409);
    expect(res.body).toEqual({
      statusCode: 409,
      code: 'CONFLICT',
      message: 'Alguém salvou outra versão do mapa.',
    });
    expect((await detail(bearer, officeId)).map).toEqual(mapWithFloor('wood'));
    expect(await prisma.officeMap.count({ where: { officeId } })).toBe(2);
    expect(eventsOf(officeId)).toHaveLength(1);
  });

  it('MEMBER → 403; quem não é membro → 404; nada muda', async () => {
    const owner = await ownerWithOffice();
    const { officeId } = owner;
    const colleague = await member(officeId, 'MEMBER');
    const stranger = await register('Pessoa de Fora');
    const body = { baseVersion: 1, map: mapWithFloor('wood') };

    const forbidden = await save(colleague.bearer, officeId, body).expect(403);
    expect(forbidden.body).toMatchObject({ code: 'FORBIDDEN' });
    const unknown = await save(stranger.bearer, officeId, body).expect(404);
    expect(unknown.body).toMatchObject({ code: 'NOT_FOUND' });
    expect((await detail(owner.bearer, officeId)).mapVersion).toBe(1);
    expect(eventsOf(officeId)).toEqual([]);
  });

  it('mapa inválido → 400 com o caminho do problema, sem gravar', async () => {
    const { bearer, officeId } = await ownerWithOffice();
    const map = createDefaultOfficeMap();
    map.walls[map.spawn.y * map.width + map.spawn.x] = 'brick';
    map.zones[0]!.tiles = []; // o tile da parede não é de nenhuma sala: sobra só o erro do spawn
    const res = await save(bearer, officeId, { baseVersion: 1, map }).expect(400);
    expect(res.body).toMatchObject({
      code: 'VALIDATION_FAILED',
      details: [{ path: ['map', 'spawn'], message: 'spawn precisa ser um tile caminhável' }],
    });
    expect((await detail(bearer, officeId)).mapVersion).toBe(1);
  });

  it('aceita o maior mapa possível (64 × 64, com 2.000 móveis)', async () => {
    const { bearer, officeId } = await ownerWithOffice();
    const total = 64 * 64;
    const map: OfficeMapData = {
      schemaVersion: 1,
      width: 64,
      height: 64,
      floor: new Array(total).fill('carpet-blue'),
      walls: new Array(total).fill(null),
      furniture: Array.from({ length: 2_000 }, (_, i) => ({
        id: `f${i + 1}`,
        kind: 'coffee-machine' as const,
        x: i % 64,
        y: Math.floor(i / 64),
        rotation: 0 as const,
      })),
      zones: [
        {
          id: 'tudo',
          name: 'Tudo',
          kind: 'PRIVATE',
          tiles: Array.from({ length: total }, (_, i) => i),
        },
      ],
      spawn: { x: 63, y: 63 },
    };
    await save(bearer, officeId, { baseVersion: 1, map }).expect(200);
    expect((await detail(bearer, officeId)).map).toEqual(map);
  });

  it('sem Bearer → 401 UNAUTHORIZED', async () => {
    const res = await request(app.getHttpServer())
      .put('/api/offices/qualquer/map')
      .send({ baseVersion: 1, map: createDefaultOfficeMap() })
      .expect(401);
    expect(res.body).toMatchObject({ code: 'UNAUTHORIZED' });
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
