import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import {
  DEFAULT_AVATAR,
  createDefaultOfficeMap,
  moveDurationMs,
  type Ack,
  type MediaRoom,
  type MediaTokenResponse,
  type MoveState,
  type TilePos,
} from '@vo/shared';
import { AccessToken, RoomServiceClient } from 'livekit-server-sdk';
import { randomUUID } from 'node:crypto';
import { io, type Socket as ClientSocket } from 'socket.io-client';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { AppModule } from '../../app.module.js';
import { configureApp } from '../../app.setup.js';
import { TokenService } from '../../common/auth/token.service.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { RedisService } from '../../infra/redis/redis.service.js';
import { AppIoAdapter } from '../../infra/socket/app-io.adapter.js';
import { loadIntegrationEnv } from '../../testing/integration-env.js';
import { realtimeKeys } from '../realtime/realtime.constants.js';
import { roomEpochsKey } from './room-epochs.js';

// LiveKit, Postgres (DATABASE_URL_TEST) e Redis (REDIS_URL_TEST) reais, com a presença de verdade:
// as pessoas andam pelo Socket.IO e entram nas salas de mídia por WebSocket.
const env = loadIntegrationEnv();
const run = randomUUID().slice(0, 8);
/** O spawn fica do lado de fora da porta da Sala Aurora. */
const OFFICE = `vo-office-${run}`;
const ANA = `vo-ana-${run}`;
const BRUNO = `vo-bruno-${run}`;
const STRANGER = `vo-fora-${run}`;
const USERS = [ANA, BRUNO, STRANGER];

const OUTSIDE: TilePos = { x: 22, y: 4 };
const IN_AURORA: TilePos = { x: 24, y: 4 };
const OPEN: MediaRoom = { type: 'open' };
const AURORA: MediaRoom = { type: 'zone', zoneId: 'meeting-a' };

const livekitHttp = env.LIVEKIT_URL.replace(/^ws/, 'http');
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('Mídia contra LiveKit, Postgres e Redis reais (AppModule inteiro)', () => {
  const livekit = new RoomServiceClient(livekitHttp, env.LIVEKIT_API_KEY, env.LIVEKIT_API_SECRET);
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let tokens: TokenService;
  let url: string;
  const clients: ClientSocket[] = [];
  const participants: WebSocket[] = [];

  beforeAll(async () => {
    app = await NestFactory.create<NestExpressApplication>(AppModule.forRoot(env), {
      logger: ['error'],
    });
    configureApp(app, env);
    app.useWebSocketAdapter(new AppIoAdapter(app));
    await app.listen(0, '127.0.0.1');
    url = await app.getUrl();
    prisma = app.get(PrismaService);
    tokens = app.get(TokenService);

    await prisma.user.createMany({
      data: USERS.map((id) => ({
        id,
        email: `${id}@teste.local`,
        passwordHash: 'x',
        displayName: id,
        avatar: DEFAULT_AVATAR,
      })),
    });
    await prisma.office.create({
      data: {
        id: OFFICE,
        name: 'Escritório do teste de mídia',
        maps: {
          create: { version: 1, data: { ...createDefaultOfficeMap(), spawn: { ...OUTSIDE } } },
        },
        members: { create: [{ userId: ANA, role: 'OWNER' }, { userId: BRUNO }] },
      },
    });
  });

  afterEach(async () => {
    for (const participant of participants.splice(0)) participant.close();
    for (const client of clients.splice(0)) {
      if (client.connected) await client.timeout(2_000).emitWithAck('office:leave', {});
      client.disconnect();
    }
  });

  afterAll(async () => {
    const leftovers = (await livekit.listRooms()).filter((room) => room.name.includes(run));
    await Promise.all(
      leftovers.map((room) => livekit.deleteRoom(room.name).catch(() => undefined)),
    );
    await app
      ?.get(RedisService)
      .client.del(
        realtimeKeys.presence(OFFICE),
        realtimeKeys.zoneLocks(OFFICE),
        roomEpochsKey(OFFICE),
      );
    await prisma?.office.deleteMany({ where: { id: OFFICE } });
    await prisma?.user.deleteMany({ where: { id: { in: USERS } } });
    await app?.close();
  });

  const sign = (userId: string) =>
    tokens.signAccessToken({ userId, email: `${userId}@teste.local` });

  const askToken = (userId: string, room: MediaRoom) =>
    request(app.getHttpServer())
      .post('/api/media/token')
      .set('Authorization', `Bearer ${sign(userId)}`)
      .send({ officeId: OFFICE, room });

  async function tokenFor(userId: string, room: MediaRoom): Promise<MediaTokenResponse> {
    return (await askToken(userId, room).expect(200)).body as MediaTokenResponse;
  }

  async function enterOffice(userId: string): Promise<ClientSocket> {
    const client = io(url, {
      auth: { token: sign(userId) },
      transports: ['websocket'],
      reconnection: false,
      forceNew: true,
    });
    clients.push(client);
    await new Promise<void>((resolve, reject) => {
      client.once('connect', resolve);
      client.once('connect_error', reject);
    });
    const joined = (await client.emitWithAck('office:join', { officeId: OFFICE })) as Ack<unknown>;
    expect(joined.ok).toBe(true);
    return client;
  }

  /** Anda até o tile e espera chegar. */
  async function walk(client: ClientSocket, to: TilePos): Promise<void> {
    const ack = (await client.emitWithAck('player:move', { to })) as Ack<{ move: MoveState }>;
    if (!ack.ok) throw new Error(`player:move falhou: ${ack.error.code}`);
    await wait(moveDurationMs(ack.data.move) + 50);
  }

  /** Entra na sala do LiveKit só com o WebSocket de sinalização, como um cliente que não obedece. */
  async function joinMedia(token: string): Promise<WebSocket> {
    const socket = new WebSocket(
      `${env.LIVEKIT_URL}/rtc?access_token=${token}&auto_subscribe=1&sdk=js&version=2.26.3&protocol=15`,
    );
    participants.push(socket);
    await new Promise<void>((resolve, reject) => {
      socket.addEventListener('open', () => resolve(), { once: true });
      socket.addEventListener('error', () => reject(new Error('o LiveKit recusou')), {
        once: true,
      });
    });
    return socket;
  }

  const whoIsIn = async (room: string) =>
    (await livekit.listParticipants(room)).map((participant) => participant.identity).sort();

  const isOpen = (socket: WebSocket) => socket.readyState === WebSocket.OPEN;

  it('dá um token que o servidor aceita, com o endereço e o nome da sala', async () => {
    await enterOffice(ANA);
    const open = await tokenFor(ANA, OPEN);

    expect(open.url).toBe(env.LIVEKIT_URL);
    expect(open.roomName).toBe(`${env.LIVEKIT_ROOM_PREFIX}office:${OFFICE}:open`);
    const check = await fetch(`${livekitHttp}/rtc/validate?access_token=${open.token}`);
    expect(check.status).toBe(200);
  });

  it('recusa quem não é membro, quem não está no escritório e quem está fora da sala', async () => {
    expect((await askToken(STRANGER, OPEN).expect(404)).body.code).toBe('NOT_FOUND');
    expect((await askToken(BRUNO, OPEN).expect(409)).body.code).toBe('NOT_IN_OFFICE');

    const bruno = await enterOffice(BRUNO);
    await askToken(BRUNO, OPEN).expect(200);
    expect((await askToken(BRUNO, AURORA).expect(409)).body.code).toBe('NOT_IN_ZONE');
    const reception: MediaRoom = { type: 'zone', zoneId: 'reception' };
    expect((await askToken(BRUNO, reception).expect(403)).body.code).toBe('FORBIDDEN');

    await walk(bruno, IN_AURORA);
    expect((await tokenFor(BRUNO, AURORA)).roomName).toBe(
      `${env.LIVEKIT_ROOM_PREFIX}office:${OFFICE}:zone:meeting-a`,
    );
  });

  it('quem sai da sala privada é tirado e, se insistir, a sala troca de nome sem ele', async () => {
    const neighbor = await joinMedia(await strangerToken(`vizinho-${run}:office:${OFFICE}:open`));
    const ana = await enterOffice(ANA);
    const bruno = await enterOffice(BRUNO);
    await Promise.all([walk(ana, IN_AURORA), walk(bruno, { x: 25, y: 4 })]);
    const [anaToken, brunoToken] = await Promise.all([
      tokenFor(ANA, AURORA),
      tokenFor(BRUNO, AURORA),
    ]);
    const anaMedia = await joinMedia(anaToken.token);
    const brunoMedia = await joinMedia(brunoToken.token);
    expect(await whoIsIn(anaToken.roomName)).toEqual([ANA, BRUNO].sort());

    // Os dois no lugar: várias varreduras depois, ninguém saiu.
    await wait(2_500);
    expect([anaMedia, brunoMedia].every(isOpen)).toBe(true);

    // Bruno sai da sala, mas o cliente dele continua ligado: a guarda o tira, e só ele.
    await walk(bruno, OUTSIDE);
    await vi.waitFor(() => expect(isOpen(brunoMedia)).toBe(false), { timeout: 4_000 });
    expect(isOpen(anaMedia)).toBe(true);
    expect(await whoIsIn(anaToken.roomName)).toEqual([ANA]);

    // Ele volta com o mesmo token, que o LiveKit ainda aceita: a sala inteira troca de nome.
    const back = await joinMedia(brunoToken.token);
    await vi.waitFor(() => expect([back, anaMedia].some(isOpen)).toBe(false), { timeout: 3_000 });

    // Quem está no lugar pede outro token e segue; Bruno não recebe um novo...
    const renewed = await tokenFor(ANA, AURORA);
    expect(renewed.roomName).toBe(`${anaToken.roomName}#1`);
    const anaAgain = await joinMedia(renewed.token);
    expect((await askToken(BRUNO, AURORA).expect(409)).body.code).toBe('NOT_IN_ZONE');

    // ...e o antigo só abre a sala de nome antigo, vazia, que a guarda apaga.
    const alone = await joinMedia(brunoToken.token);
    expect(await whoIsIn(renewed.roomName)).toEqual([ANA]);
    await vi.waitFor(() => expect(isOpen(alone)).toBe(false), { timeout: 3_000 });
    expect(isOpen(anaAgain)).toBe(true);

    // A sala de outro ambiente, no mesmo servidor, passou por tudo isso sem ser tocada.
    expect(isOpen(neighbor)).toBe(true);
  }, 30_000);

  /** Token de uma sala que não é deste ambiente (outro prefixo). */
  function strangerToken(room: string): Promise<string> {
    const token = new AccessToken(env.LIVEKIT_API_KEY, env.LIVEKIT_API_SECRET, {
      identity: 'vizinho',
      ttl: 60,
    });
    token.addGrant({ roomJoin: true, room });
    return token.toJwt();
  }
});
