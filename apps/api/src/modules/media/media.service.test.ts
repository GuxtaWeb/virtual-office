import { createDefaultOfficeMap, type MediaRoom, type OfficeMapData } from '@vo/shared';
import { TokenVerifier } from 'livekit-server-sdk';
import { beforeEach, describe, expect, it } from 'vitest';
import type { OfficeAccessService } from '../../common/access/office-access.service.js';
import { AppException } from '../../common/errors/app-exception.js';
import type { OfficeMapService } from '../../common/maps/office-map.service.js';
import { testEnv } from '../../testing/test-env.js';
import type { PresenceReader } from '../realtime/presence.reader.js';
import { MediaService } from './media.service.js';
import type { RoomEpochs } from './room-epochs.js';

const OFFICE = 'demo-office';
const ANA = 'demo-ana';
const OPEN: MediaRoom = { type: 'open' };
const AURORA: MediaRoom = { type: 'zone', zoneId: 'meeting-a' };

const env = testEnv({
  LIVEKIT_URL: 'wss://livekit.exemplo',
  LIVEKIT_API_KEY: 'chave',
  LIVEKIT_API_SECRET: 'segredo-de-teste-com-mais-de-32-letras',
  LIVEKIT_ROOM_PREFIX: 'test:',
});
const verifier = new TokenVerifier(env.LIVEKIT_API_KEY, env.LIVEKIT_API_SECRET);

/** Quem está no escritório agora → a zona em que está (`null` = fora de zona). */
let inside: Map<string, string | null>;
let members: Set<string>;
let map: OfficeMapData;
let epochs: Map<string, number>;
let service: MediaService;

beforeEach(() => {
  inside = new Map();
  members = new Set([ANA]);
  map = createDefaultOfficeMap();
  epochs = new Map();
  const access = {
    requireRole: async (officeId: string, userId: string) => {
      if (officeId !== OFFICE || !members.has(userId)) throw new AppException('NOT_FOUND');
      return 'MEMBER' as const;
    },
  };
  service = new MediaService(
    env,
    access as unknown as OfficeAccessService,
    { getCurrent: async () => ({ version: 1, map }) } as unknown as OfficeMapService,
    {
      getPlayer: async (_officeId: string, userId: string) => (inside.has(userId) ? {} : null),
      getCurrentZoneId: async (_officeId: string, userId: string) => inside.get(userId) ?? null,
    } as unknown as PresenceReader,
    {
      current: async (_officeId: string, room: MediaRoom) =>
        epochs.get(room.type === 'open' ? 'open' : room.zoneId) ?? 0,
    } as unknown as RoomEpochs,
  );
});

const issue = (room: MediaRoom, userId = ANA, officeId = OFFICE) =>
  service.issueToken(userId, { officeId, room });

describe('quem recebe um token', () => {
  it('quem não é membro → NOT_FOUND, mesmo que o escritório exista', async () => {
    inside.set('intruso', 'meeting-a');
    await expect(issue(OPEN, 'intruso')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(issue(AURORA, 'intruso')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(issue(OPEN, ANA, 'outro-escritorio')).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('área aberta: só quem está no escritório agora (senão NOT_IN_OFFICE)', async () => {
    await expect(issue(OPEN)).rejects.toMatchObject({ code: 'NOT_IN_OFFICE' });

    inside.set(ANA, null);
    await expect(issue(OPEN)).resolves.toMatchObject({ roomName: 'test:office:demo-office:open' });
  });

  it('sala privada: só quem está dentro dela agora (senão NOT_IN_ZONE)', async () => {
    await expect(issue(AURORA)).rejects.toMatchObject({ code: 'NOT_IN_ZONE' });
    inside.set(ANA, 'meeting-b');
    await expect(issue(AURORA)).rejects.toMatchObject({ code: 'NOT_IN_ZONE' });

    inside.set(ANA, 'meeting-a');
    await expect(issue(AURORA)).resolves.toMatchObject({
      roomName: 'test:office:demo-office:zone:meeting-a',
    });
  });

  it('zona que o mapa não tem → NOT_IN_ZONE, mesmo que a presença diga que ela está lá', async () => {
    inside.set(ANA, 'sala-apagada');
    await expect(issue({ type: 'zone', zoneId: 'sala-apagada' })).rejects.toMatchObject({
      code: 'NOT_IN_ZONE',
    });
  });

  it('zona aberta não tem sala própria → FORBIDDEN, de dentro ou de fora dela', async () => {
    const reception: MediaRoom = { type: 'zone', zoneId: 'reception' };
    await expect(issue(reception)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    inside.set(ANA, 'reception');
    await expect(issue(reception)).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
});

describe('o que o token permite', () => {
  beforeEach(() => {
    inside.set(ANA, 'meeting-a');
  });

  it('área aberta: entrar só nesta sala, como o próprio usuário, com microfone e câmera', async () => {
    const { token, roomName, url } = await issue(OPEN);
    const claims = await verifier.verify(token);

    expect(url).toBe('wss://livekit.exemplo');
    expect(claims.sub).toBe(ANA);
    expect(claims.video).toEqual({
      roomJoin: true,
      room: roomName,
      canPublish: true,
      canSubscribe: true,
      canPublishData: false,
      canPublishSources: ['microphone', 'camera'],
    });
  });

  it('sala privada: também a tela e o som da tela', async () => {
    const claims = await verifier.verify((await issue(AURORA)).token);
    expect(claims.video).toMatchObject({
      room: 'test:office:demo-office:zone:meeting-a',
      canPublishData: false,
      canPublishSources: ['microphone', 'camera', 'screen_share', 'screen_share_audio'],
    });
  });

  it('vale 60 s', async () => {
    const before = Math.floor(Date.now() / 1000);
    const claims = (await verifier.verify((await issue(OPEN)).token)) as { exp?: number };
    const after = Math.floor(Date.now() / 1000);

    expect(claims.exp).toBeGreaterThanOrEqual(before + 60);
    expect(claims.exp).toBeLessThanOrEqual(after + 60);
  });

  it('depois de uma troca de nome, o token é da sala nova', async () => {
    epochs.set('meeting-a', 2);
    const { token, roomName } = await issue(AURORA);

    expect(roomName).toBe('test:office:demo-office:zone:meeting-a#2');
    expect((await verifier.verify(token)).video?.room).toBe(roomName);
    await expect(issue(OPEN)).resolves.toMatchObject({ roomName: 'test:office:demo-office:open' });
  });
});
