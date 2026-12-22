import type { INestApplicationContext } from '@nestjs/common';
import { IoAdapter } from '@nestjs/platform-socket.io';
import { createAdapter } from '@socket.io/redis-adapter';
import { SOCKET_AUTH_ERROR } from '@vo/shared';
import type { IncomingMessage } from 'node:http';
import { Namespace, type Server, type ServerOptions } from 'socket.io';
import { TokenService } from '../../common/auth/token.service.js';
import {
  RealtimeEmitter,
  type TypedServer,
  type TypedSocket,
} from '../../common/realtime/realtime-emitter.service.js';
import { rooms } from '../../common/realtime/rooms.js';
import { ENV, type Env } from '../../config/env.js';
import { RedisService } from '../redis/redis.service.js';

export interface AppIoAdapterOptions {
  /**
   * Usa o `@socket.io/redis-adapter`, para que um evento emitido numa instância da
   * API chegue aos sockets conectados nas outras. Padrão `true`; `false` em testes sem Redis.
   */
  redisAdapter?: boolean;
  /**
   * Prefixo dos canais pub/sub do adapter. Padrão: `socketIoRedisKey(REDIS_URL)`. O pub/sub do Redis
   * ignora o índice do banco: sem um prefixo por índice, instâncias de worktrees diferentes (cada
   * uma no seu índice) trocariam eventos e desconexões entre si.
   */
  redisKey?: string;
}

/** Prefixo dos canais do Redis adapter: `socket.io:db<índice do REDIS_URL>` (padrão 0). */
export function socketIoRedisKey(redisUrl: string): string {
  const db = Number.parseInt(new URL(redisUrl).pathname.slice(1) || '0', 10);
  return `socket.io:db${Number.isNaN(db) ? 0 : db}`;
}

/**
 * Rede que cai sem fechar a conexão (Wi-Fi, tampa do notebook) só aparece pela falta de resposta ao
 * ping, em até `PING_INTERVAL_MS + PING_TIMEOUT_MS`. Com o padrão do Socket.IO (25 s + 20 s), quem
 * caiu pareceria presente por até 45 s.
 */
const PING_INTERVAL_MS = 10_000;
const PING_TIMEOUT_MS = 10_000;

/** Maior atraso aceito por `setTimeout` (~24,8 dias). */
const MAX_TIMER_MS = 2 ** 31 - 1;

/**
 * Socket.IO da API, na mesma porta do HTTP. Vale para todo gateway e namespace:
 * - CORS e checagem de `Origin` só para `WEB_ORIGIN` (clientes sem `Origin`, como
 *   Node e testes, passam);
 * - autenticação no handshake: `auth.token` (access token) → `socket.data = { user, officeId: null }`,
 *   ou `connect_error` com a mensagem `UNAUTHORIZED` (`SOCKET_AUTH_ERROR`);
 * - na conexão, o socket entra em `rooms.user(userId)`;
 * - quando o access token expira, a conexão é fechada e o socket.io-client reconecta
 *   sozinho, mandando o token novo (PROJECT.md §7.1);
 * - o servidor é entregue ao `RealtimeEmitter`.
 *
 * Uso: `app.useWebSocketAdapter(new AppIoAdapter(app))`.
 */
export class AppIoAdapter extends IoAdapter {
  private readonly env: Env;
  private readonly tokens: TokenService;
  private readonly emitter: RealtimeEmitter;
  private readonly redisAdapter: ReturnType<typeof createAdapter> | null;
  private readonly secured = new WeakSet<Namespace>();
  /** Expiração do access token de cada socket, guardada no handshake e usada na conexão. */
  private readonly expiries = new WeakMap<TypedSocket, number>();

  constructor(app: INestApplicationContext, options: AppIoAdapterOptions = {}) {
    super(app);
    this.env = app.get<Env>(ENV);
    this.tokens = app.get(TokenService);
    this.emitter = app.get(RealtimeEmitter);
    if (options.redisAdapter ?? true) {
      // Uma conexão em modo pub/sub não aceita outros comandos: duas conexões dedicadas.
      const redis = app.get(RedisService);
      this.redisAdapter = createAdapter(
        redis.duplicate('socket.io pub'),
        redis.duplicate('socket.io sub'),
        { key: options.redisKey ?? socketIoRedisKey(this.env.REDIS_URL) },
      );
    } else {
      this.redisAdapter = null;
    }
  }

  override createIOServer(port: number | undefined, options?: ServerOptions): Server {
    const serverOptions: Partial<ServerOptions> = {
      ...options,
      // A política da API substitui qualquer `cors`/`allowRequest` declarado num gateway.
      cors: { origin: [this.env.WEB_ORIGIN], credentials: true },
      allowRequest: (request, callback) => callback(null, this.isAllowedOrigin(request)),
      serveClient: false,
      pingInterval: PING_INTERVAL_MS,
      pingTimeout: PING_TIMEOUT_MS,
      ...(this.redisAdapter ? { adapter: this.redisAdapter } : {}),
    };
    const server = super.createIOServer(port, serverOptions as ServerOptions);
    this.secure(server.of('/'));
    this.emitter.attach(server as unknown as TypedServer);
    this.logger.log(
      `Socket.IO pronto (Redis adapter ${this.redisAdapter ? 'ligado' : 'desligado'}).`,
    );
    return server;
  }

  /** Gateways com `namespace` ganham um `Namespace` novo, que também precisa de autenticação. */
  override create(
    port: number,
    options?: ServerOptions & { namespace?: string; server?: Server },
  ): Server | Namespace {
    const created = super.create(port, options);
    if (created instanceof Namespace) this.secure(created);
    return created;
  }

  private secure(namespace: Namespace): void {
    if (this.secured.has(namespace)) return;
    this.secured.add(namespace);
    namespace.use((socket, next) => this.authenticate(socket as unknown as TypedSocket, next));
    namespace.on('connection', (socket) => this.onConnection(socket as unknown as TypedSocket));
  }

  private isAllowedOrigin(request: IncomingMessage): boolean {
    const origin = request.headers.origin;
    return origin === undefined || origin === this.env.WEB_ORIGIN;
  }

  private authenticate(socket: TypedSocket, next: (error?: Error) => void): void {
    const token: unknown = socket.handshake.auth['token'];
    if (typeof token !== 'string' || token === '') {
      next(new Error(SOCKET_AUTH_ERROR));
      return;
    }
    try {
      const { user, expiresAt } = this.tokens.verifyAccessTokenWithExpiry(token);
      socket.data = { user, officeId: null };
      this.expiries.set(socket, expiresAt);
      next();
    } catch {
      next(new Error(SOCKET_AUTH_ERROR));
    }
  }

  private onConnection(socket: TypedSocket): void {
    void socket.join(rooms.user(socket.data.user.userId));

    const expiresAt = this.expiries.get(socket);
    if (expiresAt === undefined) return;
    const delay = Math.min(Math.max(expiresAt - Date.now(), 0), MAX_TIMER_MS);
    // Fechar o transporte (e não `socket.disconnect()`) deixa o cliente reconectar sozinho.
    const timer = setTimeout(() => socket.conn.close(), delay);
    timer.unref();
    socket.once('disconnect', () => clearTimeout(timer));
  }
}
