import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import {
  DEFAULT_AVATAR,
  createDefaultOfficeMap,
  moveDurationMs,
  type Ack,
  type MoveState,
  type OfficeSnapshot,
  type ServerToClientEvents,
} from '@vo/shared';
import { createPrismaClient, type PrismaClient } from '@vo/db';
import { Redis } from 'ioredis';
import { randomUUID } from 'node:crypto';
import { io, type Socket as ClientSocket } from 'socket.io-client';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../../app.module.js';
import { configureApp } from '../../app.setup.js';
import { TokenService } from '../../common/auth/token.service.js';
import { AppIoAdapter } from '../../infra/socket/app-io.adapter.js';
import { loadIntegrationEnv } from '../../testing/integration-env.js';
import { PresenceReader } from './presence.reader.js';
import { realtimeKeys } from './realtime.constants.js';

// Postgres (DATABASE_URL_TEST) e Redis (REDIS_URL_TEST) reais, com o Redis adapter ligado.
const env = loadIntegrationEnv();
const run = randomUUID().slice(0, 8);
const OFFICE = `int-office-${run}`;
/** Escritório com o spawn em (22,4), do lado de fora da porta da Sala Aurora. */
const LOCK_OFFICE = `int-lock-office-${run}`;
const ANA = `int-ana-${run}`;
const BRUNO = `int-bruno-${run}`;

type EventName = keyof ServerToClientEvents;

describe('tempo real contra Postgres e Redis reais (AppModule inteiro)', () => {
  let prisma: PrismaClient;
  let redis: Redis;
  let app: NestExpressApplication;
  let url: string;
  let tokens: TokenService;
  const clients: ClientSocket[] = [];

  async function connect(userId: string): Promise<ClientSocket> {
    const client = io(url, {
      auth: { token: tokens.signAccessToken({ userId, email: `${userId}@demo.local` }) },
      transports: ['websocket'],
      reconnection: false,
      forceNew: true,
    });
    clients.push(client);
    await new Promise<void>((resolve, reject) => {
      client.once('connect', resolve);
      client.once('connect_error', reject);
    });
    return client;
  }

  function ack<T>(client: ClientSocket, event: string, payload: unknown): Promise<Ack<T>> {
    return new Promise((resolve) => client.emit(event, payload, resolve));
  }

  function next<E extends EventName>(client: ClientSocket, event: E): Promise<unknown> {
    return new Promise((resolve) => client.once(event, resolve as never));
  }

  beforeAll(async () => {
    prisma = createPrismaClient(env.DATABASE_URL);
    redis = new Redis(env.REDIS_URL);
    await prisma.office.create({
      data: {
        id: OFFICE,
        name: 'Escritório de Integração',
        maps: { create: { version: 1, data: createDefaultOfficeMap() } },
      },
    });
    await prisma.office.create({
      data: {
        id: LOCK_OFFICE,
        name: 'Escritório da Tranca',
        maps: {
          create: { version: 1, data: { ...createDefaultOfficeMap(), spawn: { x: 22, y: 4 } } },
        },
      },
    });
    for (const [id, displayName, role] of [
      [ANA, 'Ana Int', 'OWNER'],
      [BRUNO, 'Bruno Int', 'MEMBER'],
    ] as const) {
      await prisma.user.create({
        data: {
          id,
          email: `${id}@demo.local`,
          passwordHash: 'nao-usado-nestes-testes',
          displayName,
          avatar: DEFAULT_AVATAR,
          memberships: {
            create: [
              { officeId: OFFICE, role },
              { officeId: LOCK_OFFICE, role },
            ],
          },
        },
      });
    }

    app = await NestFactory.create<NestExpressApplication>(AppModule.forRoot(env), {
      logger: ['error', 'warn'],
    });
    configureApp(app, env);
    app.useWebSocketAdapter(new AppIoAdapter(app));
    await app.listen(0, '127.0.0.1');
    url = await app.getUrl();
    tokens = app.get(TokenService);
  });

  afterEach(() => {
    for (const client of clients.splice(0)) client.disconnect();
  });

  afterAll(async () => {
    await app?.close();
    await redis?.del(
      ...[OFFICE, LOCK_OFFICE].flatMap((id) => [
        realtimeKeys.presence(id),
        realtimeKeys.zoneLocks(id),
      ]),
    );
    await redis?.quit();
    await prisma?.user.deleteMany({ where: { id: { in: [ANA, BRUNO] } } });
    await prisma?.office.deleteMany({ where: { id: { in: [OFFICE, LOCK_OFFICE] } } });
    await prisma?.$disconnect();
  });

  it('dois membros entram, se veem e a presença fica no Redis', async () => {
    const ana = await connect(ANA);
    const first = await ack<OfficeSnapshot>(ana, 'office:join', { officeId: OFFICE });
    expect(first).toMatchObject({
      ok: true,
      data: { office: { id: OFFICE, name: 'Escritório de Integração' }, mapVersion: 1 },
    });

    const bruno = await connect(BRUNO);
    const joined = next(ana, 'player:joined');
    const second = await ack<OfficeSnapshot>(bruno, 'office:join', { officeId: OFFICE });
    expect(second.ok && second.data.players.map((p) => p.userId).sort()).toEqual(
      [ANA, BRUNO].sort(),
    );
    await expect(joined).resolves.toMatchObject({ userId: BRUNO, displayName: 'Bruno Int' });

    expect(Object.keys(await redis.hgetall(realtimeKeys.presence(OFFICE))).sort()).toEqual(
      [ANA, BRUNO].sort(),
    );
    const reader = app.get(PresenceReader);
    expect(await reader.getCurrentZoneId(OFFICE, ANA)).toBe('reception');
    expect((await reader.listUsersInZone(OFFICE, 'reception')).sort()).toEqual([ANA, BRUNO].sort());

    const left = next(ana, 'player:left');
    await expect(ack(bruno, 'office:leave', {})).resolves.toEqual({ ok: true, data: null });
    await expect(left).resolves.toEqual({ userId: BRUNO });
    expect(await redis.hexists(realtimeKeys.presence(OFFICE), BRUNO)).toBe(0);
  });

  it('movimento, limite de taxa e tranca de sala gravados no Redis', async () => {
    const ana = await connect(ANA);
    expect((await ack(ana, 'office:join', { officeId: LOCK_OFFICE })).ok).toBe(true);
    const bruno = await connect(BRUNO);
    expect((await ack(bruno, 'office:join', { officeId: LOCK_OFFICE })).ok).toBe(true);

    const moved = next(bruno, 'player:moved');
    const entering = await ack<{ move: MoveState }>(ana, 'player:move', { to: { x: 24, y: 4 } });
    if (!entering.ok) throw new Error(`player:move falhou: ${entering.error.code}`);
    expect(entering.data.move.path).toEqual([
      { x: 23, y: 4 },
      { x: 24, y: 4 },
    ]);
    await expect(moved).resolves.toEqual({ userId: ANA, move: entering.data.move });
    expect(await redis.exists(realtimeKeys.rateLimit('move', ana.id!))).toBe(1);
    await new Promise((resolve) => setTimeout(resolve, moveDurationMs(entering.data.move) + 50));

    const locked = next(bruno, 'zone:locked');
    await expect(ack(ana, 'zone:lock', { zoneId: 'meeting-a', locked: true })).resolves.toEqual({
      ok: true,
      data: { zoneId: 'meeting-a', locked: true },
    });
    await expect(locked).resolves.toEqual({ zoneId: 'meeting-a', locked: true, byUserId: ANA });
    expect(await redis.hget(realtimeKeys.zoneLocks(LOCK_OFFICE), 'meeting-a')).toBe(ANA);

    await expect(ack(bruno, 'player:move', { to: { x: 25, y: 2 } })).resolves.toMatchObject({
      ok: false,
      error: { code: 'ZONE_LOCKED' },
    });

    const released = next(bruno, 'zone:locked');
    await expect(ack(ana, 'office:leave', {})).resolves.toEqual({ ok: true, data: null });
    await expect(released).resolves.toEqual({
      zoneId: 'meeting-a',
      locked: false,
      byUserId: null,
    });
    expect(await redis.exists(realtimeKeys.zoneLocks(LOCK_OFFICE))).toBe(0);
  });

  it('quem não é membro recebe NOT_FOUND', async () => {
    const stranger = await connect(`int-estranho-${run}`);
    await expect(ack(stranger, 'office:join', { officeId: OFFICE })).resolves.toMatchObject({
      ok: false,
      error: { code: 'NOT_FOUND' },
    });
  });
});
