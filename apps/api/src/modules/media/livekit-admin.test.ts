import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { testEnv } from '../../testing/test-env.js';
import { RoomServiceLiveKitAdmin } from './livekit-admin.js';

let server: Server | undefined;

afterEach(async () => {
  await new Promise((resolve) => (server ? server.close(resolve) : resolve(undefined)));
  server = undefined;
});

describe('RoomServiceLiveKitAdmin', () => {
  it('fala com o LiveKit pelo endereço interno, e não pelo que o navegador usa', async () => {
    const asked: string[] = [];
    server = createServer((request, response) => {
      asked.push(request.url ?? '');
      response.setHeader('content-type', 'application/json');
      response.end(JSON.stringify({ rooms: [{ name: 'voice:abc' }] }));
    });
    await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as AddressInfo;

    const admin = new RoomServiceLiveKitAdmin(
      testEnv({
        // Porta reservada: ninguém responde.
        LIVEKIT_URL: 'ws://127.0.0.1:1',
        LIVEKIT_INTERNAL_URL: `http://127.0.0.1:${port}`,
      }),
    );

    expect(await admin.listRooms()).toEqual(['voice:abc']);
    expect(asked).toEqual(['/twirp/livekit.RoomService/ListRooms']);
  });
});
