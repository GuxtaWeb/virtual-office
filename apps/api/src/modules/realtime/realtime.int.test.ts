import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import {
  DEFAULT_AVATAR,
  buildWalkGrid,
  createDefaultOfficeMap,
  currentTile,
  finalTile,
  isWalkable,
  moveDurationMs,
  officeMapSchema,
  tileIndex,
  type Ack,
  type MoveState,
  type OfficeMapData,
  type OfficeRole,
  type OfficeSnapshot,
  type ServerToClientEvents,
  type TilePos,
} from '@vo/shared';
import { createPrismaClient, type PrismaClient } from '@vo/db';
import { Redis } from 'ioredis';
import { randomUUID } from 'node:crypto';
import { io, type Socket as ClientSocket } from 'socket.io-client';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../../app.module.js';
import { configureApp } from '../../app.setup.js';
import { TokenService } from '../../common/auth/token.service.js';
import { DomainEvents } from '../../common/events/domain-events.js';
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
/** Escritório que muda ao vivo: mapa, membros e papéis (F4-MP-01). */
const LIVE_OFFICE = `int-live-office-${run}`;
const ANA = `int-ana-${run}`;
const BRUNO = `int-bruno-${run}`;

type EventName = keyof ServerToClientEvents;

describe('tempo real contra Postgres e Redis reais (AppModule inteiro)', () => {
  let prisma: PrismaClient;
  let redis: Redis;
  let app: NestExpressApplication;
  /** Outra instância da API, com o mesmo Postgres e o mesmo Redis. */
  let peer: NestExpressApplication;
  let url: string;
  let tokens: TokenService;
  const clients: ClientSocket[] = [];

  async function startApi(): Promise<NestExpressApplication> {
    const api = await NestFactory.create<NestExpressApplication>(AppModule.forRoot(env), {
      logger: ['error', 'warn'],
    });
    configureApp(api, env);
    api.useWebSocketAdapter(new AppIoAdapter(api));
    await api.listen(0, '127.0.0.1');
    return api;
  }

  async function connect(userId: string, api = app): Promise<ClientSocket> {
    const client = io(api === app ? url : await api.getUrl(), {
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
    await prisma.office.create({
      data: {
        id: LIVE_OFFICE,
        name: 'Escritório ao Vivo',
        maps: { create: { version: 1, data: createDefaultOfficeMap() } },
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
              { officeId: LIVE_OFFICE, role },
            ],
          },
        },
      });
    }

    app = await startApi();
    peer = await startApi();
    url = await app.getUrl();
    tokens = app.get(TokenService);
  });

  afterEach(() => {
    for (const client of clients.splice(0)) client.disconnect();
  });

  afterAll(async () => {
    await app?.close();
    await peer?.close();
    await redis?.del(
      ...[OFFICE, LOCK_OFFICE, LIVE_OFFICE].flatMap((id) => [
        realtimeKeys.presence(id),
        realtimeKeys.zoneLocks(id),
      ]),
    );
    await redis?.quit();
    await prisma?.user.deleteMany({ where: { id: { in: [ANA, BRUNO] } } });
    await prisma?.office.deleteMany({ where: { id: { in: [OFFICE, LOCK_OFFICE, LIVE_OFFICE] } } });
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

  describe('mudanças ao vivo, com cada pessoa numa instância da API', () => {
    const base = createDefaultOfficeMap();

    /** Mapa padrão com paredes nos tiles pedidos (que saem das zonas). */
    function withWalls(...tiles: TilePos[]): OfficeMapData {
      const map = createDefaultOfficeMap();
      const closed = new Set(tiles.map((tile) => tileIndex(map, tile)));
      for (const index of closed) map.walls[index] = 'plaster';
      for (const zone of map.zones) zone.tiles = zone.tiles.filter((i) => !closed.has(i));
      return officeMapSchema.parse(map);
    }

    /** Grava a versão nova e a torna a atual, como o `PUT /offices/:id/map`, e publica o evento. */
    async function saveMap(api: NestExpressApplication, map: OfficeMapData): Promise<number> {
      const mapVersion = await prisma.$transaction(async (tx) => {
        const { currentMapVersion } = await tx.office.update({
          where: { id: LIVE_OFFICE },
          data: { currentMapVersion: { increment: 1 } },
        });
        await tx.officeMap.create({
          data: { officeId: LIVE_OFFICE, version: currentMapVersion, data: map },
        });
        return currentMapVersion;
      });
      await api.get(DomainEvents).emit('office.map-updated', { officeId: LIVE_OFFICE, mapVersion });
      return mapVersion;
    }

    async function setRole(userId: string, role: OfficeRole): Promise<void> {
      await prisma.officeMember.update({
        where: { officeId_userId: { officeId: LIVE_OFFICE, userId } },
        data: { role },
      });
      await app
        .get(DomainEvents)
        .emit('office.member-updated', { officeId: LIVE_OFFICE, userId, role });
    }

    async function enter(userId: string, api: NestExpressApplication): Promise<ClientSocket> {
      const client = await connect(userId, api);
      const joined = await ack<OfficeSnapshot>(client, 'office:join', { officeId: LIVE_OFFICE });
      if (!joined.ok) throw new Error(joined.error.code);
      return client;
    }

    async function moveTo(client: ClientSocket, to: TilePos): Promise<MoveState> {
      const response = await ack<{ move: MoveState }>(client, 'player:move', { to });
      if (!response.ok) throw new Error(response.error.code);
      return response.data.move;
    }

    const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

    afterEach(async () => {
      await sleep(50);
      await redis.del(realtimeKeys.presence(LIVE_OFFICE), realtimeKeys.zoneLocks(LIVE_OFFICE));
    });

    it('mapa salvo: o mapa chega antes do player:moved de quem estava no bloqueio', async () => {
      const ana = await enter(ANA, app);
      const bruno = await enter(BRUNO, peer);
      const { x, y } = base.spawn;
      await sleep(moveDurationMs(await moveTo(bruno, { x: x - 2, y })) + 50);

      const events = new Map<ClientSocket, unknown[]>([
        [ana, []],
        [bruno, []],
      ]);
      for (const [client, seen] of events) {
        client.on('office:map-updated', (e: { mapVersion: number }) => seen.push(e.mapVersion));
        client.on('player:moved', (e: { userId: string; move: MoveState }) =>
          seen.push([e.userId, finalTile(e.move)]),
        );
      }
      const map = withWalls({ x: x - 2, y });
      const version = await saveMap(app, map);
      await sleep(200);
      const expected = [version, [BRUNO, { x: x - 1, y }]];
      expect([...events.values()]).toEqual([expected, expected]);

      // E o servidor já não deixa atravessar a parede nova.
      const around = await moveTo(bruno, { x: x - 4, y });
      expect(around.path).not.toContainEqual({ x: x - 2, y });
    });

    it('mapas salvos nas duas instâncias enquanto a pessoa anda: ninguém termina na parede', async () => {
      const ana = await enter(ANA, app);
      const bruno = await enter(BRUNO, peer);
      const { x, y } = base.spawn;
      const versions: number[] = [];
      let last: OfficeMapData = base;
      ana.on('office:map-updated', (e: { mapVersion: number; map: OfficeMapData }) => {
        versions.push(e.mapVersion);
        if (e.mapVersion >= Math.max(...versions)) last = e.map;
      });

      for (let round = 0; round < 12; round++) {
        const column = x - 1 - (round % 5);
        const map = withWalls(
          ...[14, 15, 16, 17, 18, 19, 20, 21, 22, 23].flatMap((row) =>
            row === y + 2 ? [] : [{ x: column, y: row }],
          ),
        );
        const [to, back] = round % 2 ? [x - 8, x] : [x, x - 8];
        await Promise.all([
          ack(bruno, 'player:move', { to: { x: to, y } }),
          saveMap(round % 2 ? app : peer, map),
          ack(bruno, 'player:move', { to: { x: back, y } }),
        ]);
        const now = Date.now();
        const player = await app.get(PresenceReader).getPlayer(LIVE_OFFICE, BRUNO);
        const grid = buildWalkGrid(map);
        const done = Math.max(0, Math.floor((now - player!.move.startedAt) / 250));
        const rest = [...player!.move.path.slice(done), finalTile(player!.move)];
        expect(rest.filter((tile) => !isWalkable(grid, tile))).toEqual([]);
        await sleep(130);
      }
      await sleep(200);
      const current = await prisma.office.findUniqueOrThrow({ where: { id: LIVE_OFFICE } });
      expect(Math.max(...versions)).toBe(current.currentMapVersion);
      const stored = await app.get(PresenceReader).getPlayer(LIVE_OFFICE, BRUNO);
      expect(isWalkable(buildWalkGrid(last), currentTile(stored!.move, Date.now() + 60_000))).toBe(
        true,
      );
    });

    it('papel novo: todos recebem player:updated', async () => {
      const ana = await enter(ANA, app);
      const bruno = await enter(BRUNO, peer);
      const seen = Promise.all([next(ana, 'player:updated'), next(bruno, 'player:updated')]);
      await setRole(BRUNO, 'ADMIN');
      for (const event of await seen) {
        expect(event).toMatchObject({ userId: BRUNO, role: 'ADMIN' });
      }
      await setRole(BRUNO, 'MEMBER');
    });

    it.each([
      ['na mesma instância', () => app],
      ['em outra instância', () => peer],
    ])('membro removido, conectado %s: sai na hora e não volta', async (_, api) => {
      const ana = await enter(ANA, app);
      const bruno = await enter(BRUNO, api());
      const left = next(ana, 'player:left');
      const removed = next(bruno, 'office:removed');
      const heard: unknown[] = [];
      bruno.on('chat:message', (message) => heard.push(message));

      await prisma.officeMember.delete({
        where: { officeId_userId: { officeId: LIVE_OFFICE, userId: BRUNO } },
      });
      await app
        .get(DomainEvents)
        .emit('office.member-removed', { officeId: LIVE_OFFICE, userId: BRUNO });

      await expect(left).resolves.toEqual({ userId: BRUNO });
      await expect(removed).resolves.toEqual({});
      for (const [event, payload] of [
        ['chat:send', { channel: 'OFFICE', text: 'ainda estou aqui?' }],
        ['player:move', { to: base.spawn }],
        ['media:state', { mic: true, camera: false, screen: false }],
        ['zone:lock', { zoneId: 'meeting-a', locked: true }],
      ] as const) {
        await expect(ack(bruno, event, payload)).resolves.toMatchObject({
          ok: false,
          error: { code: 'NOT_IN_OFFICE' },
        });
      }
      await ack(ana, 'chat:send', { channel: 'OFFICE', text: 'só para quem ficou' });
      await sleep(100);
      expect(heard).toEqual([]);
      expect(bruno.connected).toBe(true);
      expect(await redis.hexists(realtimeKeys.presence(LIVE_OFFICE), BRUNO)).toBe(0);
      await expect(ack(bruno, 'office:join', { officeId: LIVE_OFFICE })).resolves.toMatchObject({
        ok: false,
        error: { code: 'NOT_FOUND' },
      });
      await prisma.officeMember.create({
        data: { officeId: LIVE_OFFICE, userId: BRUNO, role: 'MEMBER' },
      });
    });
  });

  it('quem não é membro recebe NOT_FOUND', async () => {
    const stranger = await connect(`int-estranho-${run}`);
    await expect(ack(stranger, 'office:join', { officeId: OFFICE })).resolves.toMatchObject({
      ok: false,
      error: { code: 'NOT_FOUND' },
    });
  });
});
