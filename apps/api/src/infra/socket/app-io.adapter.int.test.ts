import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { WebSocketGateway } from '@nestjs/websockets';
import { randomUUID } from 'node:crypto';
import { io, type Socket as ClientSocket } from 'socket.io-client';
import { afterEach, describe, expect, it } from 'vitest';
import { AuthCoreModule } from '../../common/auth/auth-core.module.js';
import { TokenService, type AuthUser } from '../../common/auth/token.service.js';
import { RealtimeEmitter } from '../../common/realtime/realtime-emitter.service.js';
import { ConfigModule } from '../../config/config.module.js';
import { loadIntegrationEnv } from '../../testing/integration-env.js';
import { RedisModule } from '../redis/redis.module.js';
import { AppIoAdapter, type AppIoAdapterOptions } from './app-io.adapter.js';

// Redis real (REDIS_URL_TEST ou REDIS_URL; veja .env.example).
const env = loadIntegrationEnv();

@WebSocketGateway()
class ProbeGateway {}

interface ApiNode {
  app: INestApplication;
  url: string;
  tokens: TokenService;
  emitter: RealtimeEmitter;
}

/** Uma instância da API só com o necessário para o Socket.IO, com o Redis adapter ligado. */
async function startNode(options: AppIoAdapterOptions = {}): Promise<ApiNode> {
  const moduleRef = await Test.createTestingModule({
    imports: [ConfigModule.forRoot(env), RedisModule, AuthCoreModule],
    providers: [RealtimeEmitter, ProbeGateway],
  }).compile();
  const app = moduleRef.createNestApplication({ logger: ['error', 'warn'] });
  app.useWebSocketAdapter(new AppIoAdapter(app, options));
  await app.listen(0, '127.0.0.1');
  return {
    app,
    url: await app.getUrl(),
    tokens: app.get(TokenService),
    emitter: app.get(RealtimeEmitter),
  };
}

async function connect(node: ApiNode, user: AuthUser): Promise<ClientSocket> {
  const client = io(node.url, {
    auth: { token: node.tokens.signAccessToken(user) },
    transports: ['websocket'],
    reconnection: false,
    forceNew: true,
  });
  await new Promise<void>((resolve, reject) => {
    client.once('connect', resolve);
    client.once('connect_error', reject);
  });
  return client;
}

async function eventually<T>(
  fn: () => Promise<T>,
  done: (value: T) => boolean,
  timeoutMs = 5_000,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await fn();
    if (done(value) || Date.now() > deadline) return value;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

/** Id único: o Redis é compartilhado com as outras worktrees. */
function uniqueUser(): AuthUser {
  return { userId: `int_${randomUUID()}`, email: 'int@demo.local' };
}

describe('AppIoAdapter com @socket.io/redis-adapter (Redis real, várias instâncias)', () => {
  const nodes: ApiNode[] = [];
  const clients: ClientSocket[] = [];

  afterEach(async () => {
    for (const client of clients.splice(0)) client.disconnect();
    await Promise.all(nodes.splice(0).map((node) => node.app.close()));
  });

  it('a instância B enxerga e alcança, via Redis, o socket conectado na instância A', async () => {
    const a = await startNode();
    const b = await startNode();
    nodes.push(a, b);
    const user = uniqueUser();
    const client = await connect(a, user);
    clients.push(client);

    const remote = await eventually(
      () => b.emitter.toUser(user.userId).fetchSockets(),
      (sockets) => sockets.length === 1,
    );
    expect(remote).toHaveLength(1);
    expect(remote[0]?.data).toEqual({ user, officeId: null });

    const received = new Promise((resolve) => client.once('player:presence', resolve));
    const retry = setInterval(() => {
      b.emitter
        .toUser(user.userId)
        .emit('player:presence', { userId: user.userId, connected: true });
    }, 100);
    try {
      await expect(received).resolves.toEqual({ userId: user.userId, connected: true });
    } finally {
      clearInterval(retry);
    }
  });

  it('instâncias com prefixos diferentes (outro índice do Redis, outra worktree) não se enxergam', async () => {
    const a = await startNode();
    const peer = await startNode();
    const isolated = await startNode({ redisKey: `socket.io:int-${randomUUID()}` });
    nodes.push(a, peer, isolated);
    const user = uniqueUser();
    clients.push(await connect(a, user));

    // Mesmo prefixo: a outra instância enxerga o socket (prova que a propagação já aconteceu).
    const seen = await eventually(
      () => peer.emitter.toUser(user.userId).fetchSockets(),
      (sockets) => sockets.length === 1,
    );
    expect(seen).toHaveLength(1);
    // Prefixo diferente: nada atravessa.
    expect(await isolated.emitter.toUser(user.userId).fetchSockets()).toHaveLength(0);
  });
});
