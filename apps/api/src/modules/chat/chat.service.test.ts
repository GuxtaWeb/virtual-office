import { CHAT_PAGE_SIZE, type ChatHistoryQuery } from '@vo/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { OfficeAccessService } from '../../common/access/office-access.service.js';
import type { RealtimeEmitter } from '../../common/realtime/realtime-emitter.service.js';
import type { PrismaService } from '../../infra/prisma/prisma.service.js';
import { PresenceReader } from '../realtime/presence.reader.js';
import type { ChatRateLimiter } from './chat-rate-limiter.js';
import { ChatService, type ChatSender } from './chat.service.js';

const OFFICE = 'demo-office';
const ANA: ChatSender = { socketId: 'sock-ana', userId: 'demo-ana', officeId: OFFICE };
const CREATED_AT = new Date('2026-12-21T15:10:30.000Z');

/** Zona de cada usuário; quem não está no mapa está fora de zona. */
class FakePresence extends PresenceReader {
  readonly zones = new Map<string, string>();
  async getPlayer() {
    return null;
  }
  async listPlayers() {
    return [];
  }
  async getCurrentZoneId(_officeId: string, userId: string) {
    return this.zones.get(userId) ?? null;
  }
  async listUsersInZone(_officeId: string, zoneId: string) {
    return [...this.zones].filter(([, zone]) => zone === zoneId).map(([userId]) => userId);
  }
}

interface Sent {
  to: string | string[];
  event: string;
  payload: unknown;
}

function row(data: Record<string, unknown>) {
  return {
    id: 'msg-1',
    zoneId: null,
    recipientId: null,
    dmKey: null,
    createdAt: CREATED_AT,
    sender: { displayName: 'Ana' },
    ...data,
  };
}

let presence: FakePresence;
let sent: Sent[];
let roles: Map<string, 'OWNER' | 'ADMIN' | 'MEMBER'>;
let create: ReturnType<typeof vi.fn>;
let findMany: ReturnType<typeof vi.fn>;
let consume: ReturnType<typeof vi.fn>;
let service: ChatService;

beforeEach(() => {
  presence = new FakePresence();
  sent = [];
  roles = new Map([
    ['demo-ana', 'MEMBER'],
    ['demo-bruno', 'MEMBER'],
    ['demo-dona', 'OWNER'],
  ]);
  create = vi.fn(async ({ data }: { data: Record<string, unknown> }) => row(data));
  findMany = vi.fn(async () => []);
  consume = vi.fn(async () => true);
  const prisma = {
    chatMessage: { create, findMany },
    officeMember: {
      findUnique: vi.fn(
        async ({ where }: { where: { officeId_userId: { userId: string; officeId: string } } }) => {
          const role = roles.get(where.officeId_userId.userId);
          return where.officeId_userId.officeId === OFFICE && role ? { role } : null;
        },
      ),
    },
  } as unknown as PrismaService;
  const target = (to: string | string[]) => ({
    emit: (event: string, payload: unknown) => sent.push({ to, event, payload }),
  });
  const emitter = {
    toOffice: (officeId: string) => target(`office:${officeId}`),
    toUsers: (ids: Iterable<string>) => target([...ids]),
  } as unknown as RealtimeEmitter;
  service = new ChatService(prisma, new OfficeAccessService(prisma), presence, emitter, {
    consume,
  } as unknown as ChatRateLimiter);
});

describe('ChatService.send', () => {
  it('OFFICE: persiste, entrega ao escritório e devolve o ChatMessageDto', async () => {
    const dto = await service.send(ANA, { channel: 'OFFICE', text: '  oi  ' });

    expect(dto).toEqual({
      id: 'msg-1',
      officeId: OFFICE,
      channel: 'OFFICE',
      zoneId: null,
      recipientId: null,
      senderId: 'demo-ana',
      senderName: 'Ana',
      text: 'oi',
      createdAt: '2026-12-21T15:10:30.000Z',
    });
    expect(create.mock.calls[0]![0].data).toEqual({
      officeId: OFFICE,
      senderId: 'demo-ana',
      channel: 'OFFICE',
      text: 'oi',
    });
    expect(sent).toEqual([{ to: `office:${OFFICE}`, event: 'chat:message', payload: dto }]);
    expect(consume).toHaveBeenCalledWith('sock-ana');
  });

  it('HTML é guardado e entregue como veio, sem interpretar', async () => {
    const text = '<img src=x onerror=alert(1)>';
    const dto = await service.send(ANA, { channel: 'OFFICE', text });
    expect(dto.text).toBe(text);
  });

  it('ZONE: usa a zona atual e entrega só a quem está nela', async () => {
    presence.zones.set('demo-ana', 'meeting-a');
    presence.zones.set('demo-bruno', 'meeting-a');
    presence.zones.set('demo-dona', 'lounge');

    const dto = await service.send(ANA, { channel: 'ZONE', text: 'oi sala' });

    expect(dto).toMatchObject({ channel: 'ZONE', zoneId: 'meeting-a', recipientId: null });
    expect(create.mock.calls[0]![0].data).toMatchObject({ zoneId: 'meeting-a' });
    expect(sent).toEqual([{ to: ['demo-ana', 'demo-bruno'], event: 'chat:message', payload: dto }]);
  });

  it('ZONE fora de qualquer zona → NOT_IN_ZONE, sem gravar nem entregar', async () => {
    await expect(service.send(ANA, { channel: 'ZONE', text: 'oi' })).rejects.toMatchObject({
      code: 'NOT_IN_ZONE',
    });
    expect(create).not.toHaveBeenCalled();
    expect(sent).toEqual([]);
  });

  it('DM: grava dmKey e entrega ao remetente e ao destinatário', async () => {
    const dto = await service.send(ANA, { channel: 'DM', toUserId: 'demo-bruno', text: 'psiu' });

    expect(dto).toMatchObject({ channel: 'DM', recipientId: 'demo-bruno', zoneId: null });
    expect(create.mock.calls[0]![0].data).toMatchObject({
      recipientId: 'demo-bruno',
      dmKey: 'demo-ana:demo-bruno',
    });
    expect(sent).toEqual([{ to: ['demo-ana', 'demo-bruno'], event: 'chat:message', payload: dto }]);
  });

  it('DM para quem não é membro → NOT_FOUND, sem gravar nem entregar', async () => {
    await expect(
      service.send(ANA, { channel: 'DM', toUserId: 'estranho', text: 'oi' }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(create).not.toHaveBeenCalled();
    expect(sent).toEqual([]);
  });

  it('sem office:join → NOT_IN_OFFICE', async () => {
    await expect(
      service.send({ ...ANA, officeId: null }, { channel: 'OFFICE', text: 'oi' }),
    ).rejects.toMatchObject({ code: 'NOT_IN_OFFICE' });
    expect(create).not.toHaveBeenCalled();
  });

  it('acima do limite de taxa → RATE_LIMITED, sem gravar nem entregar', async () => {
    consume.mockResolvedValue(false);
    await expect(service.send(ANA, { channel: 'OFFICE', text: 'oi' })).rejects.toMatchObject({
      code: 'RATE_LIMITED',
    });
    expect(create).not.toHaveBeenCalled();
    expect(sent).toEqual([]);
  });

  it.each([
    ['texto vazio', { channel: 'OFFICE', text: '   ' }],
    ['texto longo demais', { channel: 'OFFICE', text: 'a'.repeat(501) }],
    ['canal inexistente', { channel: 'TODOS', text: 'oi' }],
    ['DM sem destinatário', { channel: 'DM', text: 'oi' }],
    ['payload ausente', undefined],
  ])('payload inválido (%s) → ZodError', async (_name, payload) => {
    await expect(service.send(ANA, payload)).rejects.toMatchObject({ name: 'ZodError' });
    expect(create).not.toHaveBeenCalled();
  });
});

describe('ChatService.history', () => {
  const query = (over: Partial<ChatHistoryQuery>): ChatHistoryQuery => ({
    channel: 'OFFICE',
    limit: CHAT_PAGE_SIZE,
    ...over,
  });

  it('quem não é membro → NOT_FOUND', async () => {
    await expect(service.history(OFFICE, 'estranho', query({}))).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    expect(findMany).not.toHaveBeenCalled();
  });

  it('OFFICE: mais novas primeiro, com before e limit', async () => {
    findMany.mockResolvedValue([
      row({ officeId: OFFICE, channel: 'OFFICE', senderId: 'demo-ana', text: 'oi' }),
    ]);
    const list = await service.history(
      OFFICE,
      'demo-ana',
      query({ before: '2026-12-21T16:00:00.000Z', limit: 2 }),
    );

    expect(list).toEqual([expect.objectContaining({ id: 'msg-1', senderName: 'Ana', text: 'oi' })]);
    expect(findMany.mock.calls[0]![0]).toMatchObject({
      where: {
        officeId: OFFICE,
        channel: 'OFFICE',
        createdAt: { lt: new Date('2026-12-21T16:00:00.000Z') },
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 2,
    });
  });

  it('ZONE: MEMBER fora da zona → NOT_IN_ZONE', async () => {
    presence.zones.set('demo-ana', 'lounge');
    await expect(
      service.history(OFFICE, 'demo-ana', query({ channel: 'ZONE', zoneId: 'meeting-a' })),
    ).rejects.toMatchObject({ code: 'NOT_IN_ZONE' });
    expect(findMany).not.toHaveBeenCalled();
  });

  it('ZONE: quem está na zona, ou é OWNER/ADMIN, lê', async () => {
    presence.zones.set('demo-ana', 'meeting-a');
    const zone = query({ channel: 'ZONE', zoneId: 'meeting-a' });
    await service.history(OFFICE, 'demo-ana', zone);
    await service.history(OFFICE, 'demo-dona', zone);
    expect(findMany).toHaveBeenCalledTimes(2);
    expect(findMany.mock.calls[0]![0].where).toEqual({
      officeId: OFFICE,
      channel: 'ZONE',
      zoneId: 'meeting-a',
    });
  });

  it('DM: busca pela dmKey dos dois ids, então só a conversa de quem pede', async () => {
    await service.history(OFFICE, 'demo-bruno', query({ channel: 'DM', userId: 'demo-ana' }));
    expect(findMany.mock.calls[0]![0].where).toEqual({
      officeId: OFFICE,
      channel: 'DM',
      dmKey: 'demo-ana:demo-bruno',
    });
  });
});
