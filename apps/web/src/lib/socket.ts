import {
  SOCKET_AUTH_ERROR,
  type AckData,
  type AckFn,
  type ClientToServerEvents,
  type ServerToClientEvents,
} from '@vo/shared';
import { io, type Socket } from 'socket.io-client';
import { ApiError, apiErrorFromCode, expireSession, getAccessToken, refreshSession } from './api';
import { API_URL } from './env';

export type OfficeSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

export type ClientEventName = keyof ClientToServerEvents;
export type ClientEventPayload<E extends ClientEventName> = Parameters<ClientToServerEvents[E]>[0];
/** Dados do ack de cada evento (`AckData` do `@vo/shared`; nome mantido por compatibilidade). */
export type ClientEventAck<E extends ClientEventName> = AckData<E>;

/**
 * Conecta no Socket.IO da API (namespace padrão, só websocket). O token vai no
 * handshake e é lido de novo a cada tentativa. Se o servidor recusar com
 * `UNAUTHORIZED`, renova a sessão uma vez e reconecta; se recusar de novo logo
 * em seguida, a sessão é dada como expirada.
 */
export function connectOfficeSocket(): OfficeSocket {
  const socket: OfficeSocket = io(API_URL, {
    transports: ['websocket'],
    auth: (cb) => cb({ token: getAccessToken() }),
  });

  let retriedAuth = false;
  socket.on('connect', () => {
    retriedAuth = false;
  });
  socket.on('connect_error', (err) => {
    // Erros de rede o Socket.IO tenta de novo sozinho; recusa do middleware não.
    if (err.message !== SOCKET_AUTH_ERROR) return;
    if (retriedAuth) {
      expireSession();
      return;
    }
    retriedAuth = true;
    refreshSession().then(
      (res) => {
        if (res) socket.connect();
        else expireSession();
      },
      () => {
        // Sem resposta do servidor: deixa como está; quem usa o socket mostra "reconectando".
      },
    );
  });

  return socket;
}

/**
 * Emite um evento com ack e devolve os dados. Rejeita com `ApiError` se o
 * servidor responder `{ ok: false }` ou não responder em `timeoutMs`.
 */
export function emitWithAck<E extends ClientEventName>(
  socket: OfficeSocket,
  event: E,
  payload: ClientEventPayload<E>,
  timeoutMs = 5000,
): Promise<ClientEventAck<E>> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      settled = true;
      reject(new ApiError(0, 'INTERNAL', 'O servidor não respondeu a tempo. Tente de novo.'));
    }, timeoutMs);

    const onAck: AckFn<ClientEventAck<E>> = (res) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (res.ok) resolve(res.data);
      else reject(apiErrorFromCode(res.error.code, res.error.message));
    };

    // A tipagem do Socket.IO não consegue ligar o ack genérico ao nome do evento.
    (socket.emit as (ev: string, ...args: unknown[]) => unknown)(event, payload, onAck);
  });
}
