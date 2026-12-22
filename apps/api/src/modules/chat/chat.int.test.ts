import type { INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { ConnectedSocket, SubscribeMessage, WebSocketGateway } from '@nestjs/websockets';
import { dmKey, RATE_LIMITS, type Ack, type ChatMessageDto, type ChatSendInput } from '@vo/shared';
import { randomUUID } from 'node:crypto';
import { io, type Socket as ClientSocket } from 'socket.io-client';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../../app.module.js';
import { configureApp } from '../../app.setup.js';
import { TokenService } from '../../common/auth/token.service.js';
import type { TypedSocket } from '../../common/realtime/realtime-emitter.service.js';
import { rooms } from '../../common/realtime/rooms.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { RedisService } from '../../infra/redis/redis.service.js';
import { AppIoAdapter } from '../../infra/socket/app-io.adapter.js';
import { loadIntegrationEnv } from '../../testing/integration-env.js';
import { PresenceReader } from '../realtime/presence.reader.js';
import { chatRateLimitKey } from './chat-rate-limiter.js';

// Postgres e Redis reais, sempre no banco de teste (DATABASE_URL_TEST e REDIS_URL_TEST).
const env = loadIntegrationEnv();
const run = randomUUID().slice(0, 8);
const OFFICE = `ch-office-${run}`;
const OWNER = `ch-dona-${run}`;
const ANA = `ch-ana-${run}`;
const BRUNO = `ch-bruno-${run}`;
const CARLA = `ch-carla-${run}`;
const STRANGER = `ch-fora-${run}`;
const USERS = [OWNER, ANA, BRUNO, CARLA, STRANGER];

/** Presença falsa (o `PresenceService` é do Multiplayer): zona de cada usuário. */
const zones = new Map<string, string>();
const presence: PresenceReader = {
  getPlayer: async () => null,
  listPlayers: async () => [],
  getCurrentZoneId: async (_officeId, userId) => zones.get(userId) ?? null,
  listUsersInZone: async (_officeId, zoneId) =>
    [...zones].filter(([, zone]) => zone === zoneId).map(([userId]) => userId),
};

/** Faz no teste o que o `office:join` do Multiplayer faz no socket. */
@WebSocketGateway()
class JoinProbeGateway {
  @SubscribeMessage('test:join')
  async join(@ConnectedSocket() socket: TypedSocket) {
    socket.data.officeId = OFFICE;
    await socket.join(rooms.office(OFFICE));
    return { ok: true };
  }
}

interface Client {
  socket: ClientSocket;
  received: ChatMessageDto[];
}

describe('Chat contra Postgres, Redis e Socket.IO reais', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let tokens: TokenService;
  let url: string;
  const clients: Client[] = [];

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule.forRoot(env)],
      providers: [JoinProbeGateway],
    })
      .overrideProvider(PresenceReader)
      .useValue(presence)
      .compile();
    app = moduleRef.createNestApplication<NestExpressApplication>({ logger: ['error'] });
    configureApp(app, env);
    app.useWebSocketAdapter(new AppIoAdapter(app as INestApplication));
    await app.listen(0, '127.0.0.1');
    url = await app.getUrl();
    prisma = app.get(PrismaService);
    tokens = app.get(TokenService);

    await prisma.user.createMany({
      data: USERS.map((id) => ({
        id,
        email: `${id}@teste.local`,
        passwordHash: 'x',
        displayName: id.split('-')[1]!,
        avatar: {},
      })),
    });
    await prisma.office.create({
      data: {
        id: OFFICE,
        name: 'Escritório do teste de chat',
        members: {
          create: [
            { userId: OWNER, role: 'OWNER' },
            { userId: ANA },
            { userId: BRUNO },
            { userId: CARLA },
          ],
        },
      },
    });
  });

  afterEach(async () => {
    for (const client of clients.splice(0)) client.socket.disconnect();
    zones.clear();
    await app.get(RedisService).client.del(USERS.map(chatRateLimitKey));
    await prisma.chatMessage.deleteMany({ where: { officeId: OFFICE } });
  });

  afterAll(async () => {
    if (prisma) {
      await prisma.office.deleteMany({ where: { id: OFFICE } });
      await prisma.user.deleteMany({ where: { id: { in: USERS } } });
    }
    await app?.close();
  });

  const bearer = (userId: string) =>
    `Bearer ${tokens.signAccessToken({ userId, email: `${userId}@teste.local` })}`;

  async function connect(userId: string, join = true): Promise<Client> {
    const socket = io(url, {
      auth: { token: tokens.signAccessToken({ userId, email: `${userId}@teste.local` }) },
      transports: ['websocket'],
      reconnection: false,
      forceNew: true,
    });
    const client: Client = { socket, received: [] };
    clients.push(client);
    socket.on('chat:message', (message: ChatMessageDto) => client.received.push(message));
    await new Promise<void>((resolve, reject) => {
      socket.once('connect', resolve);
      socket.once('connect_error', reject);
    });
    if (join) await socket.timeout(5_000).emitWithAck('test:join', {});
    return client;
  }

  const send = (client: Client, input: ChatSendInput | Record<string, unknown>) =>
    client.socket.timeout(5_000).emitWithAck('chat:send', input) as Promise<Ack<ChatMessageDto>>;

  async function sendOk(client: Client, input: ChatSendInput): Promise<ChatMessageDto> {
    const ack = await send(client, input);
    if (!ack.ok) throw new Error(`${ack.error.code}: ${ack.error.message}`);
    return ack.data;
  }

  /** Tempo para um evento chegar (usado antes de afirmar que NÃO chegou). */
  const settle = () => new Promise((resolve) => setTimeout(resolve, 300));

  const history = (userId: string, query: Record<string, string>) =>
    request(app.getHttpServer())
      .get(`/api/offices/${OFFICE}/messages`)
      .query(query)
      .set('Authorization', bearer(userId));

  it('OFFICE chega a todos do escritório e fica no banco', async () => {
    const [ana, bruno] = [await connect(ANA), await connect(BRUNO)];
    const dto = await sendOk(ana, { channel: 'OFFICE', text: ' <b>oi</b> ' });
    await settle();

    expect(dto).toMatchObject({ senderId: ANA, senderName: 'ana', text: '<b>oi</b>' });
    expect(ana.received).toEqual([dto]);
    expect(bruno.received).toEqual([dto]);
    expect(await prisma.chatMessage.findUniqueOrThrow({ where: { id: dto.id } })).toMatchObject({
      officeId: OFFICE,
      channel: 'OFFICE',
      text: '<b>oi</b>',
      zoneId: null,
      dmKey: null,
    });
  });

  it('ZONE chega só a quem está na zona', async () => {
    const [ana, bruno, carla] = [await connect(ANA), await connect(BRUNO), await connect(CARLA)];
    zones.set(ANA, 'meeting-a');
    zones.set(BRUNO, 'meeting-a');
    const dto = await sendOk(ana, { channel: 'ZONE', text: 'oi sala' });
    await settle();

    expect(dto.zoneId).toBe('meeting-a');
    expect(bruno.received).toEqual([dto]);
    expect(carla.received).toEqual([]);
  });

  it('DM chega só aos dois e grava a dmKey', async () => {
    const [ana, bruno, carla] = [await connect(ANA), await connect(BRUNO), await connect(CARLA)];
    const dto = await sendOk(ana, { channel: 'DM', toUserId: BRUNO, text: 'psiu' });
    await settle();

    expect(ana.received).toEqual([dto]);
    expect(bruno.received).toEqual([dto]);
    expect(carla.received).toEqual([]);
    const row = await prisma.chatMessage.findUniqueOrThrow({ where: { id: dto.id } });
    expect(row).toMatchObject({ recipientId: BRUNO, dmKey: dmKey(ANA, BRUNO) });
  });

  it('erros no ack: NOT_IN_OFFICE, NOT_IN_ZONE, NOT_FOUND e VALIDATION_FAILED', async () => {
    const outside = await connect(BRUNO, false);
    const ana = await connect(ANA);

    await expect(send(outside, { channel: 'OFFICE', text: 'oi' })).resolves.toMatchObject({
      ok: false,
      error: { code: 'NOT_IN_OFFICE' },
    });
    await expect(send(ana, { channel: 'ZONE', text: 'oi' })).resolves.toMatchObject({
      ok: false,
      error: { code: 'NOT_IN_ZONE' },
    });
    await expect(
      send(ana, { channel: 'DM', toUserId: STRANGER, text: 'oi' }),
    ).resolves.toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
    await expect(send(ana, { channel: 'OFFICE', text: '   ' })).resolves.toMatchObject({
      ok: false,
      error: { code: 'VALIDATION_FAILED' },
    });
    expect(await prisma.chatMessage.count({ where: { officeId: OFFICE } })).toBe(0);
  });

  it('limite de taxa por pessoa → RATE_LIMITED, mesmo por outra conexão', async () => {
    const ana = await connect(ANA);
    for (let i = 0; i < RATE_LIMITS.chat.points; i++) {
      await sendOk(ana, { channel: 'OFFICE', text: `m${i}` });
    }
    await expect(send(ana, { channel: 'OFFICE', text: 'demais' })).resolves.toMatchObject({
      ok: false,
      error: { code: 'RATE_LIMITED' },
    });
    const other = await connect(ANA);
    await expect(send(other, { channel: 'OFFICE', text: 'outra conexão' })).resolves.toMatchObject({
      ok: false,
      error: { code: 'RATE_LIMITED' },
    });
    await sendOk(await connect(BRUNO), { channel: 'OFFICE', text: 'outra pessoa' });
  });

  it('histórico: mais novas primeiro, paginado por before e limit, com o nome de quem enviou', async () => {
    await prisma.chatMessage.createMany({
      data: [1, 2, 3].map((n) => ({
        officeId: OFFICE,
        senderId: ANA,
        channel: 'OFFICE' as const,
        text: `m${n}`,
        createdAt: new Date(Date.UTC(2026, 11, 21, 15, 0, n)),
      })),
    });

    const first = (await history(BRUNO, { channel: 'OFFICE', limit: '2' }).expect(200))
      .body as ChatMessageDto[];
    expect(first.map((m) => m.text)).toEqual(['m3', 'm2']);
    expect(first[0]).toMatchObject({ senderName: 'ana', createdAt: '2026-12-21T15:00:03.000Z' });

    const next = await history(BRUNO, {
      channel: 'OFFICE',
      limit: '2',
      before: first[1]!.createdAt,
    }).expect(200);
    expect((next.body as ChatMessageDto[]).map((m) => m.text)).toEqual(['m1']);
  });

  it('histórico DM: só a conversa de quem pede com userId', async () => {
    const [ana, bruno] = [await connect(ANA), await connect(BRUNO)];
    const toBruno = await sendOk(ana, { channel: 'DM', toUserId: BRUNO, text: 'para o bruno' });
    const back = await sendOk(bruno, { channel: 'DM', toUserId: ANA, text: 'para a ana' });

    const forAna = await history(ANA, { channel: 'DM', userId: BRUNO }).expect(200);
    expect(forAna.body).toEqual([back, toBruno]);
    const forCarla = await history(CARLA, { channel: 'DM', userId: BRUNO }).expect(200);
    expect(forCarla.body).toEqual([]);
  });

  it('histórico ZONE: MEMBER de fora recebe 409; quem está dentro e o OWNER leem', async () => {
    zones.set(ANA, 'meeting-a');
    const ana = await connect(ANA);
    const dto = await sendOk(ana, { channel: 'ZONE', text: 'na sala' });
    const query = { channel: 'ZONE', zoneId: 'meeting-a' };

    expect((await history(CARLA, query).expect(409)).body).toEqual({
      statusCode: 409,
      code: 'NOT_IN_ZONE',
      message: 'Você não está nesta sala.',
    });
    expect((await history(ANA, query).expect(200)).body).toEqual([dto]);
    expect((await history(OWNER, query).expect(200)).body).toEqual([dto]);
  });

  it('histórico: 401 sem token, 404 para quem não é membro e 400 com query inválida', async () => {
    await request(app.getHttpServer())
      .get(`/api/offices/${OFFICE}/messages?channel=OFFICE`)
      .expect(401);
    expect((await history(STRANGER, { channel: 'OFFICE' }).expect(404)).body).toMatchObject({
      code: 'NOT_FOUND',
    });
    for (const query of [{ channel: 'ZONE' }, { channel: 'DM' }, { channel: 'X' }]) {
      expect((await history(ANA, query).expect(400)).body).toMatchObject({
        code: 'VALIDATION_FAILED',
      });
    }
  });
});
