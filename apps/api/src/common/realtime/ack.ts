import { Logger } from '@nestjs/common';
import type { Ack } from '@vo/shared';
import { toApiErrorBody } from '../errors/app-exception.js';

const logger = new Logger('Ack');

/**
 * Executa o handler de um evento Socket.IO e devolve o `Ack<T>` do contrato:
 * sucesso vira `{ ok: true, data }`; `AppException` e `ZodError` viram
 * `{ ok: false, error: { code, message } }`; qualquer outro erro vira `INTERNAL`
 * (registrado no log, sem repassar a mensagem ao cliente).
 *
 * ```ts
 * @SubscribeMessage('office:join')
 * join(@ConnectedSocket() socket: TypedSocket, @MessageBody() payload: unknown) {
 *   return toAck(() => this.presence.join(socket, parseOrThrow(clientEventSchemas['office:join'], payload)));
 * }
 * ```
 */
export async function toAck<T>(fn: () => T | Promise<T>): Promise<Ack<T>> {
  try {
    return { ok: true, data: await fn() };
  } catch (error) {
    const { code, message } = toApiErrorBody(error);
    if (code === 'INTERNAL') {
      logger.error(
        error instanceof Error ? `${error.name}: ${error.message}` : String(error),
        error instanceof Error ? error.stack : undefined,
      );
    }
    return { ok: false, error: { code, message } };
  }
}
