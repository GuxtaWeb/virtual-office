import { Injectable, Logger } from '@nestjs/common';
import type {
  ClientToServerEvents,
  InterServerEvents,
  ServerToClientEvents,
  SocketData,
} from '@vo/shared';
import type { Server, Socket } from 'socket.io';
import { rooms } from './rooms.js';

/** Servidor e socket Socket.IO tipados com o catálogo de eventos de `@vo/shared`. */
export type TypedServer = Server<
  ClientToServerEvents,
  ServerToClientEvents,
  InterServerEvents,
  SocketData
>;
export type TypedSocket = Socket<
  ClientToServerEvents,
  ServerToClientEvents,
  InterServerEvents,
  SocketData
>;
/** Alvo de transmissão tipado (`emit`, `fetchSockets`, `disconnectSockets`...). */
export type TypedBroadcast = ReturnType<TypedServer['to']>;

/** Sala que ninguém ocupa. `io.to([])` transmitiria para todos os sockets. */
const NOBODY = 'realtime:nobody';

/**
 * Emite eventos do servidor para os clientes a partir de qualquer serviço
 * (REST ou gateway). O `AppIoAdapter` entrega o servidor com `attach` quando o
 * Nest cria o Socket.IO, o que acontece se houver algum `@WebSocketGateway`.
 */
@Injectable()
export class RealtimeEmitter {
  private readonly logger = new Logger(RealtimeEmitter.name);
  private server: TypedServer | null = null;

  /**
   * O primeiro servidor fica. O Nest cria outro só se um gateway declarar outra
   * porta ou outro `path`; os sockets dele não seriam alcançados pelo emitter.
   */
  attach(server: TypedServer): void {
    if (this.server === server) return;
    if (this.server) {
      this.logger.warn(
        'Um segundo servidor Socket.IO foi criado (gateway com outra porta ou outro path) e foi ' +
          'ignorado: o RealtimeEmitter só alcança os sockets do primeiro. Use a porta e o path padrão.',
      );
      return;
    }
    this.server = server;
  }

  get attached(): boolean {
    return this.server !== null;
  }

  toOffice(officeId: string): TypedBroadcast {
    return this.io().to(rooms.office(officeId));
  }

  toUser(userId: string): TypedBroadcast {
    return this.io().to(rooms.user(userId));
  }

  /** Todos os sockets desses usuários. Lista vazia não alcança ninguém. */
  toUsers(userIds: Iterable<string>): TypedBroadcast {
    const targets = [...new Set(userIds)].map((userId) => rooms.user(userId));
    return this.io().to(targets.length > 0 ? targets : NOBODY);
  }

  private io(): TypedServer {
    if (!this.server) {
      throw new Error(
        'RealtimeEmitter: o servidor Socket.IO ainda não existe. Ele é criado quando há um ' +
          '@WebSocketGateway e o AppIoAdapter está em uso (app.useWebSocketAdapter).',
      );
    }
    return this.server;
  }
}
