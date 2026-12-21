import { Inject, Injectable, Logger, type OnApplicationShutdown } from '@nestjs/common';
import { Redis } from 'ioredis';
import { ENV, type Env } from '../../config/env.js';

const PING_TIMEOUT_MS = 1_000;

/**
 * Conexões Redis da API (ioredis). Com `lazyConnect`, nada conecta ao criar o
 * serviço: a conexão abre no primeiro comando. Todas as conexões, inclusive as
 * de `duplicate()`, fecham no shutdown, depois do HTTP e do Socket.IO.
 */
@Injectable()
export class RedisService implements OnApplicationShutdown {
  private readonly logger = new Logger(RedisService.name);
  private readonly connections = new Set<Redis>();

  /** Conexão para comandos (presença, posições, rate limit). */
  readonly client: Redis;

  constructor(@Inject(ENV) env: Env) {
    this.client = this.track(new Redis(env.REDIS_URL, { lazyConnect: true }), 'principal');
  }

  /**
   * Nova conexão com as mesmas opções. Uma conexão em modo pub/sub não aceita
   * outros comandos, então o adapter do Socket.IO usa duas dedicadas.
   */
  duplicate(name = 'duplicada'): Redis {
    return this.track(this.client.duplicate(), name);
  }

  /** `true` se o Redis responder PONG em até `timeoutMs` (padrão ~1 s). Nunca lança. */
  async ping(timeoutMs = PING_TIMEOUT_MS): Promise<boolean> {
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<boolean>((resolve) => {
      timer = setTimeout(resolve, timeoutMs, false);
    });
    try {
      return await Promise.race([this.client.ping().then((reply) => reply === 'PONG'), timeout]);
    } catch {
      return false;
    } finally {
      clearTimeout(timer);
    }
  }

  async onApplicationShutdown(): Promise<void> {
    const connections = [...this.connections];
    this.connections.clear();
    await Promise.all(connections.map((connection) => close(connection)));
  }

  /** Registra a conexão para o shutdown e loga a queda uma vez (não a cada nova tentativa). */
  private track(connection: Redis, name: string): Redis {
    this.connections.add(connection);
    let failing = false;
    connection.on('error', (error: Error) => {
      if (failing) return;
      failing = true;
      this.logger.error(`Redis (${name}) indisponível: ${error.message}`);
    });
    connection.on('ready', () => {
      if (failing) this.logger.log(`Redis (${name}) reconectado.`);
      failing = false;
    });
    return connection;
  }
}

async function close(connection: Redis): Promise<void> {
  if (connection.status === 'end') return;
  if (connection.status !== 'ready') {
    connection.disconnect();
    return;
  }
  try {
    await connection.quit();
  } catch {
    connection.disconnect();
  }
}
