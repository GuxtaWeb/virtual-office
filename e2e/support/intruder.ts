import type { APIResponse } from '@playwright/test';
import type { MediaTokenResponse } from '@vo/shared';
import { API_URL } from './env';
import type { OfficeScreen } from './office-screen';

/**
 * O que faria alguém com um cliente modificado: falar com a API e com o LiveKit sem passar pelo
 * app. Serve para provar que a privacidade da sala privada não depende do cliente.
 */

/** Pede à API o token da conversa de uma sala, com a conta de `person`. */
export function askForRoomToken(
  person: OfficeScreen,
  officeId: string,
  zoneId: string,
): Promise<APIResponse> {
  return person.page.context().request.post(`${API_URL}/api/media/token`, {
    headers: { Authorization: `Bearer ${person.account!.accessToken}` },
    data: { officeId, room: { type: 'zone', zoneId } },
  });
}

/** Entra direto no LiveKit com um token e olha quem já está na sala. */
export async function enterWithToken({ url, token }: MediaTokenResponse) {
  const socket = new WebSocket(
    `${url}/rtc?access_token=${token}&auto_subscribe=1&sdk=js&protocol=15`,
  );
  socket.binaryType = 'arraybuffer';
  const removed = new Promise<void>((resolve) => {
    socket.addEventListener('close', () => resolve(), { once: true });
  });
  // A primeira mensagem traz a lista de participantes. É protobuf, mas os ids vão como texto.
  const welcome = await new Promise<string>((resolve, reject) => {
    socket.addEventListener(
      'message',
      ({ data }) => resolve(Buffer.from(data as ArrayBuffer).toString('latin1')),
      { once: true },
    );
    socket.addEventListener('error', () => reject(new Error('O LiveKit recusou a conexão.')), {
      once: true,
    });
  });
  return {
    sees: (other: OfficeScreen) => welcome.includes(other.account!.userId),
    /** Cumpre-se quando o servidor encerra a conexão. */
    removed,
    leave: () => socket.close(),
  };
}
