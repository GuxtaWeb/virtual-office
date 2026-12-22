import type { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { WebSocketGateway } from '@nestjs/websockets';
import { SOCKET_AUTH_ERROR } from '@vo/shared';
import {
  io,
  type Socket as ClientSocket,
  type SocketOptions,
  type ManagerOptions,
} from 'socket.io-client';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { AuthCoreModule } from '../../common/auth/auth-core.module.js';
import { TokenService, type AuthUser } from '../../common/auth/token.service.js';
import { RealtimeEmitter } from '../../common/realtime/realtime-emitter.service.js';
import { ConfigModule } from '../../config/config.module.js';
import { testEnv } from '../../testing/test-env.js';
import { AppIoAdapter, socketIoRedisKey } from './app-io.adapter.js';

/** Gateways vazios: só existem para o Nest criar o servidor Socket.IO. */
@WebSocketGateway()
class ProbeGateway {}

@WebSocketGateway({ namespace: 'probe' })
class NamespacedProbeGateway {}

function once<T = unknown>(socket: ClientSocket, event: string, timeoutMs = 3_000): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timeout esperando "${event}"`)), timeoutMs);
    socket.once(event, (value: T) => {
      clearTimeout(timer);
      resolve(value);
    });
  });
}

describe('AppIoAdapter (servidor real, Redis adapter desligado)', () => {
  const env = testEnv();
  const user: AuthUser = { userId: 'user_ana', email: 'ana@demo.local' };
  const clients: ClientSocket[] = [];
  let app: INestApplication;
  let url: string;
  let tokens: TokenService;
  let emitter: RealtimeEmitter;

  function connect(
    options: { path?: string; token?: string } & Partial<ManagerOptions & SocketOptions> = {},
  ): ClientSocket {
    const { path = '', token, ...rest } = options;
    const client = io(`${url}${path}`, {
      auth: token === undefined ? {} : { token },
      transports: ['websocket'],
      reconnection: false,
      forceNew: true,
      ...rest,
    });
    clients.push(client);
    return client;
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [ConfigModule.forRoot(env), AuthCoreModule],
      providers: [RealtimeEmitter, ProbeGateway, NamespacedProbeGateway],
    }).compile();
    app = moduleRef.createNestApplication({ logger: false });
    app.useWebSocketAdapter(new AppIoAdapter(app, { redisAdapter: false }));
    await app.listen(0, '127.0.0.1');
    url = await app.getUrl();
    tokens = app.get(TokenService);
    emitter = app.get(RealtimeEmitter);
  });

  afterEach(() => {
    for (const client of clients.splice(0)) client.disconnect();
  });

  afterAll(async () => {
    await app?.close();
  });

  it('sem token, o cliente recebe connect_error com message "UNAUTHORIZED"', async () => {
    const error = await once<Error>(connect(), 'connect_error');
    expect(error.message).toBe('UNAUTHORIZED');
    expect(error.message).toBe(SOCKET_AUTH_ERROR);
  });

  it('com token inválido ou de outro segredo, também recebe UNAUTHORIZED', async () => {
    const forged = new JwtService({ secret: 'segredo-de-outra-api-com-32-caracteres!!' }).sign(
      { sub: user.userId, email: user.email },
      { algorithm: 'HS256', expiresIn: 60 },
    );
    for (const token of ['nao-e-um-jwt', forged]) {
      const error = await once<Error>(connect({ token }), 'connect_error');
      expect(error.message).toBe('UNAUTHORIZED');
    }
  });

  it('com token válido conecta, preenche socket.data e entra na sala do usuário', async () => {
    const client = connect({ token: tokens.signAccessToken(user) });
    await once(client, 'connect');

    const sockets = await emitter.toUser(user.userId).fetchSockets();
    expect(sockets).toHaveLength(1);
    expect(sockets[0]?.data).toEqual({ user, officeId: null });
    expect(sockets[0]?.rooms.has(`user:${user.userId}`)).toBe(true);
  });

  it('o RealtimeEmitter recebe o servidor e entrega eventos ao usuário', async () => {
    const client = connect({ token: tokens.signAccessToken(user) });
    await once(client, 'connect');

    const received = once(client, 'player:presence');
    emitter.toUser(user.userId).emit('player:presence', { userId: user.userId, connected: true });
    await expect(received).resolves.toEqual({ userId: user.userId, connected: true });
  });

  it('toUsers([]) não entrega nada a ninguém', async () => {
    const client = connect({ token: tokens.signAccessToken(user) });
    await once(client, 'connect');
    let count = 0;
    client.on('player:left', () => count++);

    emitter.toUsers([]).emit('player:left', { userId: 'x' });
    emitter.toUsers([user.userId]).emit('player:left', { userId: 'y' });
    await new Promise((resolve) => setTimeout(resolve, 200));

    expect(count).toBe(1);
  });

  it('gateways com namespace também exigem token', async () => {
    const error = await once<Error>(connect({ path: '/probe' }), 'connect_error');
    expect(error.message).toBe('UNAUTHORIZED');

    const client = connect({ path: '/probe', token: tokens.signAccessToken(user) });
    await once(client, 'connect');
    expect(client.connected).toBe(true);
  });

  it('recusa handshake vindo de outra origem e aceita a origem da web', async () => {
    const token = tokens.signAccessToken(user);
    const foreign = connect({ token, extraHeaders: { origin: 'http://evil.test' } });
    const error = await once<Error>(foreign, 'connect_error');
    // Recusado no transporte (handshake HTTP 403), antes da autenticação, mesmo com token válido.
    expect(error.message).toBe('websocket error');
    expect(foreign.connected).toBe(false);

    const web = connect({ token, extraHeaders: { origin: env.WEB_ORIGIN } });
    await once(web, 'connect');
    expect(web.connected).toBe(true);
  });

  it('percebe em até 20 s quem perdeu a rede sem fechar a conexão', async () => {
    const client = connect({ token: tokens.signAccessToken(user) });
    const { pingInterval, pingTimeout } = await new Promise<{
      pingInterval: number;
      pingTimeout: number;
    }>((resolve) => client.io.engine.once('handshake', resolve));
    expect(pingInterval + pingTimeout).toBe(20_000);
  });

  it('derruba a conexão quando o access token expira, para o cliente reconectar com outro', async () => {
    const shortLived = new JwtService({ secret: env.JWT_SECRET }).sign(
      { sub: user.userId, email: user.email },
      { algorithm: 'HS256', expiresIn: 2 },
    );
    const client = connect({ token: shortLived });
    await once(client, 'connect');

    const reason = await once<string>(client, 'disconnect', 4_000);
    // "transport close" (e não "io server disconnect") faz o socket.io-client reconectar sozinho.
    expect(reason).toBe('transport close');
  }, 8_000);
});

describe('socketIoRedisKey', () => {
  it('usa o índice do banco do REDIS_URL no prefixo dos canais do adapter', () => {
    expect(socketIoRedisKey('redis://localhost:6379')).toBe('socket.io:db0');
    expect(socketIoRedisKey('redis://localhost:6379/')).toBe('socket.io:db0');
    expect(socketIoRedisKey('redis://localhost:6379/3')).toBe('socket.io:db3');
    expect(socketIoRedisKey('rediss://usuario:senha@redis.interno:6380/12')).toBe('socket.io:db12');
  });

  it('índices diferentes dão prefixos diferentes (o pub/sub do Redis ignora o índice)', () => {
    expect(socketIoRedisKey('redis://localhost:6379/4')).not.toBe(
      socketIoRedisKey('redis://localhost:6379/5'),
    );
  });
});
