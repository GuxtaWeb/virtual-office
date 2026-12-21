import { Global, Module, type DynamicModule, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  DEFAULT_AVATAR,
  MEDIA_OFF,
  createDefaultOfficeMap,
  randomAvatar,
  type Ack,
  type OfficeMapData,
  type OfficeRole,
  type OfficeSnapshot,
  type PlayerState,
  type ServerToClientEvents,
} from '@vo/shared';
import { io, type Socket as ClientSocket } from 'socket.io-client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TokenService } from '../../common/auth/token.service.js';
import { CoreModule } from '../../common/core.module.js';
import { DomainEvents } from '../../common/events/domain-events.js';
import { ConfigModule } from '../../config/config.module.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { AppIoAdapter } from '../../infra/socket/app-io.adapter.js';
import { testEnv } from '../../testing/test-env.js';
import { MemoryRealtimeStore } from './memory-realtime-store.js';
import { PresenceReader } from './presence.reader.js';
import {
  DEFAULT_REALTIME_OPTIONS,
  REALTIME_OPTIONS,
  REALTIME_STORE,
  type RealtimeOptions,
} from './realtime.constants.js';
import { RealtimeModule } from './realtime.module.js';

// ---------------------------------------------------------------- fixtures

const OFFICE = 'office-1';
const OTHER_OFFICE = 'office-2';

/** Prisma falso com só o que OfficeAccessService, OfficeMapService e PlayerDirectory consultam. */
class FakePrisma {
  readonly offices = new Map<string, { name: string; version: number; map: OfficeMapData }>();
  readonly users = new Map<string, { displayName: string; avatar: unknown }>();
  readonly members = new Map<string, OfficeRole>();

  readonly office = {
    findUnique: async ({ where }: { where: { id: string } }) => {
      const office = this.offices.get(where.id);
      return office ? { name: office.name, currentMapVersion: office.version } : null;
    },
  };

  readonly officeMap = {
    findUnique: async ({
      where,
    }: {
      where: { officeId_version: { officeId: string; version: number } };
    }) => {
      const office = this.offices.get(where.officeId_version.officeId);
      return office && office.version === where.officeId_version.version
        ? { data: office.map }
        : null;
    },
  };

  readonly officeMember = {
    findUnique: async ({
      where,
    }: {
      where: { officeId_userId: { officeId: string; userId: string } };
    }) => {
      const role = this.members.get(
        `${where.officeId_userId.officeId}|${where.officeId_userId.userId}`,
      );
      return role ? { role } : null;
    },
    findMany: async ({ where }: { where: { userId: string } }) =>
      [...this.members.keys()]
        .map((key) => key.split('|') as [string, string])
        .filter(([, userId]) => userId === where.userId)
        .map(([officeId]) => ({ officeId })),
  };

  readonly user = {
    findUnique: async ({ where }: { where: { id: string } }) => this.users.get(where.id) ?? null,
  };

  addUser(userId: string, displayName: string, roles: Record<string, OfficeRole>): void {
    this.users.set(userId, { displayName, avatar: DEFAULT_AVATAR });
    for (const [officeId, role] of Object.entries(roles)) {
      this.members.set(`${officeId}|${userId}`, role);
    }
  }
}

@Global()
@Module({})
class FakePrismaModule {
  static with(prisma: FakePrisma): DynamicModule {
    return {
      module: FakePrismaModule,
      providers: [{ provide: PrismaService, useValue: prisma }],
      exports: [PrismaService],
    };
  }
}

interface Harness {
  app: INestApplication;
  url: string;
  prisma: FakePrisma;
  store: MemoryRealtimeStore;
  tokens: TokenService;
  map: OfficeMapData;
}

const clients: ClientSocket[] = [];
let harness: Harness | null = null;

async function startHarness(options: Partial<RealtimeOptions> = {}): Promise<Harness> {
  const env = testEnv();
  const map = createDefaultOfficeMap();
  const prisma = new FakePrisma();
  prisma.offices.set(OFFICE, { name: 'Escritório Demo', version: 1, map });
  prisma.offices.set(OTHER_OFFICE, { name: 'Outro Escritório', version: 1, map });
  prisma.addUser('ana', 'Ana', { [OFFICE]: 'OWNER', [OTHER_OFFICE]: 'MEMBER' });
  prisma.addUser('bruno', 'Bruno', { [OFFICE]: 'MEMBER', [OTHER_OFFICE]: 'MEMBER' });
  prisma.addUser('carla', 'Carla', { [OFFICE]: 'ADMIN' });
  prisma.addUser('dani', 'Dani', { [OFFICE]: 'MEMBER' });
  prisma.addUser('estranho', 'Estranho', {});
  const store = new MemoryRealtimeStore();

  const moduleRef = await Test.createTestingModule({
    imports: [ConfigModule.forRoot(env), FakePrismaModule.with(prisma), CoreModule, RealtimeModule],
  })
    .overrideProvider(REALTIME_STORE)
    .useValue(store)
    .overrideProvider(REALTIME_OPTIONS)
    .useValue({ ...DEFAULT_REALTIME_OPTIONS, ...options })
    .compile();
  const app = moduleRef.createNestApplication({ logger: false });
  app.useWebSocketAdapter(new AppIoAdapter(app, { redisAdapter: false }));
  await app.listen(0, '127.0.0.1');
  harness = { app, url: await app.getUrl(), prisma, store, tokens: app.get(TokenService), map };
  return harness;
}

afterEach(async () => {
  for (const client of clients.splice(0)) client.disconnect();
  await harness?.app.close();
  harness = null;
});

// ---------------------------------------------------------------- cliente

type EventName = keyof ServerToClientEvents;
type EventPayload<E extends EventName> = Parameters<ServerToClientEvents[E]>[0];

async function connect(h: Harness, userId: string): Promise<ClientSocket> {
  const client = io(h.url, {
    auth: { token: h.tokens.signAccessToken({ userId, email: `${userId}@demo.local` }) },
    transports: ['websocket'],
    reconnection: false,
    forceNew: true,
  });
  clients.push(client);
  await new Promise<void>((resolve, reject) => {
    client.once('connect', resolve);
    client.once('connect_error', reject);
  });
  return client;
}

function ack<T>(client: ClientSocket, event: string, payload?: unknown): Promise<Ack<T>> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`sem ack para "${event}"`)), 3_000);
    client.emit(event, payload, (response: Ack<T>) => {
      clearTimeout(timer);
      resolve(response);
    });
  });
}

async function ok<T>(client: ClientSocket, event: string, payload?: unknown): Promise<T> {
  const response = await ack<T>(client, event, payload);
  if (!response.ok)
    throw new Error(`${event} falhou: ${response.error.code} ${response.error.message}`);
  return response.data;
}

function join(client: ClientSocket, officeId = OFFICE): Promise<OfficeSnapshot> {
  return ok<OfficeSnapshot>(client, 'office:join', { officeId });
}

/** Próximo evento (que passe no filtro), ou erro depois de `timeoutMs`. */
function next<E extends EventName>(
  client: ClientSocket,
  event: E,
  filter: (payload: EventPayload<E>) => boolean = () => true,
  timeoutMs = 3_000,
): Promise<EventPayload<E>> {
  // O cliente dos testes não é tipado: o nome do evento vai como string.
  const name: string = event;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      client.off(name, listener);
      reject(new Error(`timeout esperando "${event}"`));
    }, timeoutMs);
    const listener = (payload: EventPayload<E>) => {
      if (!filter(payload)) return;
      clearTimeout(timer);
      client.off(name, listener);
      resolve(payload);
    };
    client.on(name, listener);
  });
}

/** Guarda tudo o que chega de um evento, para conferir depois (inclusive que nada chegou). */
function record<E extends EventName>(client: ClientSocket, event: E): EventPayload<E>[] {
  const seen: EventPayload<E>[] = [];
  const name: string = event;
  client.on(name, (payload: EventPayload<E>) => seen.push(payload));
  return seen;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const ids = (players: PlayerState[]) => players.map((player) => player.userId).sort();

// ---------------------------------------------------------------- F2-MP-01

describe('office:join', () => {
  beforeEach(async () => {
    await startHarness();
  });

  it('responde o snapshot: escritório, mapa, o próprio jogador no spawn e o relógio', async () => {
    const h = harness!;
    const ana = await connect(h, 'ana');
    const before = Date.now();
    const snapshot = await join(ana);

    expect(snapshot.office).toEqual({ id: OFFICE, name: 'Escritório Demo' });
    expect(snapshot.mapVersion).toBe(1);
    expect(snapshot.map).toEqual(h.map);
    expect(snapshot.selfUserId).toBe('ana');
    expect(snapshot.lockedZoneIds).toEqual([]);
    expect(snapshot.serverTime).toBeGreaterThanOrEqual(before);
    expect(snapshot.serverTime).toBeLessThanOrEqual(Date.now());
    expect(snapshot.players).toEqual([
      {
        userId: 'ana',
        displayName: 'Ana',
        avatar: DEFAULT_AVATAR,
        role: 'OWNER',
        move: { from: h.map.spawn, path: [], startedAt: expect.any(Number), direction: 'SE' },
        connected: true,
        media: MEDIA_OFF,
      },
    ]);
  });

  it('quem não é membro recebe NOT_FOUND, e payload inválido VALIDATION_FAILED', async () => {
    const h = harness!;
    const stranger = await connect(h, 'estranho');
    await expect(ack(stranger, 'office:join', { officeId: OFFICE })).resolves.toMatchObject({
      ok: false,
      error: { code: 'NOT_FOUND' },
    });
    await expect(ack(stranger, 'office:join', { officeId: 'nao-existe' })).resolves.toMatchObject({
      ok: false,
      error: { code: 'NOT_FOUND' },
    });
    await expect(ack(stranger, 'office:join', { officeId: '' })).resolves.toMatchObject({
      ok: false,
      error: { code: 'VALIDATION_FAILED' },
    });
    expect(await h.app.get(PresenceReader).listPlayers(OFFICE)).toEqual([]);
  });

  it('dois clientes se veem: quem estava recebe player:joined e quem chega vê os dois', async () => {
    const h = harness!;
    const ana = await connect(h, 'ana');
    await join(ana);
    const bruno = await connect(h, 'bruno');
    const joined = next(ana, 'player:joined');
    const snapshot = await join(bruno);

    expect(ids(snapshot.players)).toEqual(['ana', 'bruno']);
    await expect(joined).resolves.toMatchObject({
      userId: 'bruno',
      displayName: 'Bruno',
      role: 'MEMBER',
      connected: true,
    });
  });

  it('segunda aba da mesma conta: a antiga recebe session:replaced e cai, e só há um avatar', async () => {
    const h = harness!;
    const bruno = await connect(h, 'bruno');
    await join(bruno);
    const firstTab = await connect(h, 'ana');
    const first = await join(firstTab);
    const brunoJoined = record(bruno, 'player:joined');

    const replaced = next(firstTab, 'session:replaced');
    const kicked = new Promise<string>((resolve) => firstTab.once('disconnect', resolve));
    const secondTab = await connect(h, 'ana');
    const second = await join(secondTab);

    await expect(replaced).resolves.toEqual({});
    await expect(kicked).resolves.toBe('io server disconnect');
    expect(ids(second.players)).toEqual(['ana', 'bruno']);
    // O avatar continua onde estava (mesmo MoveState) e ninguém o vê entrar de novo.
    expect(second.players.find((p) => p.userId === 'ana')?.move).toEqual(
      first.players.find((p) => p.userId === 'ana')?.move,
    );
    await sleep(100);
    expect(brunoJoined).toEqual([]);
    expect(ids(await h.app.get(PresenceReader).listPlayers(OFFICE))).toEqual(['ana', 'bruno']);
  });

  it('join num socket que já está em outro escritório sai antes do primeiro', async () => {
    const h = harness!;
    const bruno = await connect(h, 'bruno');
    await join(bruno, OTHER_OFFICE);
    const ana = await connect(h, 'ana');
    await join(ana, OTHER_OFFICE);

    const left = next(bruno, 'player:left');
    const snapshot = await join(ana, OFFICE);

    await expect(left).resolves.toEqual({ userId: 'ana' });
    expect(ids(snapshot.players)).toEqual(['ana']);
    const reader = h.app.get(PresenceReader);
    expect(ids(await reader.listPlayers(OTHER_OFFICE))).toEqual(['bruno']);
    expect(ids(await reader.listPlayers(OFFICE))).toEqual(['ana']);
  });

  it('escritório lotado responde OFFICE_FULL', async () => {
    await harness!.app.close();
    const h = await startHarness({ maxPlayers: 2 });
    await join(await connect(h, 'ana'));
    await join(await connect(h, 'bruno'));
    const carla = await connect(h, 'carla');
    await expect(ack(carla, 'office:join', { officeId: OFFICE })).resolves.toMatchObject({
      ok: false,
      error: { code: 'OFFICE_FULL' },
    });
    expect(ids(await h.app.get(PresenceReader).listPlayers(OFFICE))).toEqual(['ana', 'bruno']);
  });
});

describe('office:leave', () => {
  beforeEach(async () => {
    await startHarness();
  });

  it('sai na hora: a sala recebe player:left e a presença some', async () => {
    const h = harness!;
    const ana = await connect(h, 'ana');
    await join(ana);
    const bruno = await connect(h, 'bruno');
    await join(bruno);

    const left = next(ana, 'player:left');
    await expect(ack(bruno, 'office:leave', {})).resolves.toEqual({ ok: true, data: null });
    await expect(left).resolves.toEqual({ userId: 'bruno' });
    expect(ids(await h.app.get(PresenceReader).listPlayers(OFFICE))).toEqual(['ana']);
    // Sair de novo (ou sem ter entrado) não é erro.
    await expect(ack(bruno, 'office:leave', {})).resolves.toEqual({ ok: true, data: null });
  });

  it('a queda do socket tira o jogador do escritório', async () => {
    const h = harness!;
    const ana = await connect(h, 'ana');
    await join(ana);
    const bruno = await connect(h, 'bruno');
    await join(bruno);

    const left = next(ana, 'player:left');
    bruno.disconnect();
    await expect(left).resolves.toEqual({ userId: 'bruno' });
    expect(ids(await h.app.get(PresenceReader).listPlayers(OFFICE))).toEqual(['ana']);
  });

  it('depois de sair, o socket não recebe mais os eventos do escritório', async () => {
    const h = harness!;
    const ana = await connect(h, 'ana');
    await join(ana);
    const bruno = await connect(h, 'bruno');
    await join(bruno);
    await ok(bruno, 'office:leave', {});
    const seen = record(bruno, 'player:media');

    await ok(ana, 'media:state', { mic: true, camera: false, screen: false });
    await sleep(100);
    expect(seen).toEqual([]);
  });
});

describe('media:state', () => {
  beforeEach(async () => {
    await startHarness();
  });

  it('grava em PlayerState.media e transmite player:media', async () => {
    const h = harness!;
    const ana = await connect(h, 'ana');
    await join(ana);
    const bruno = await connect(h, 'bruno');
    await join(bruno);

    const media = next(bruno, 'player:media');
    await expect(
      ack(ana, 'media:state', { mic: true, camera: true, screen: false }),
    ).resolves.toEqual({ ok: true, data: null });
    await expect(media).resolves.toEqual({ userId: 'ana', mic: true, camera: true, screen: false });

    const late = await connect(h, 'carla');
    const snapshot = await join(late);
    expect(snapshot.players.find((p) => p.userId === 'ana')?.media).toEqual({
      mic: true,
      camera: true,
      screen: false,
    });
  });

  it('sem office:join responde NOT_IN_OFFICE; payload inválido, VALIDATION_FAILED', async () => {
    const h = harness!;
    const ana = await connect(h, 'ana');
    await expect(
      ack(ana, 'media:state', { mic: true, camera: false, screen: false }),
    ).resolves.toMatchObject({ ok: false, error: { code: 'NOT_IN_OFFICE' } });
    await join(ana);
    await expect(ack(ana, 'media:state', { mic: 'sim' })).resolves.toMatchObject({
      ok: false,
      error: { code: 'VALIDATION_FAILED' },
    });
  });
});

describe('user.profile-updated', () => {
  beforeEach(async () => {
    await startHarness();
  });

  it('vira player:updated nos escritórios onde a pessoa está, e o snapshot já traz o novo', async () => {
    const h = harness!;
    const ana = await connect(h, 'ana');
    await join(ana);
    const bruno = await connect(h, 'bruno');
    await join(bruno);
    const avatar = randomAvatar(() => 0.3);

    const updated = next(bruno, 'player:updated');
    await h.app
      .get(DomainEvents)
      .emit('user.profile-updated', { userId: 'ana', displayName: 'Ana Maria', avatar });

    await expect(updated).resolves.toEqual({ userId: 'ana', displayName: 'Ana Maria', avatar });
    const player = await h.app.get(PresenceReader).getPlayer(OFFICE, 'ana');
    expect(player).toMatchObject({ displayName: 'Ana Maria', avatar });
  });

  it('quem não está em nenhum escritório não gera evento', async () => {
    const h = harness!;
    const bruno = await connect(h, 'bruno');
    await join(bruno);
    const seen = record(bruno, 'player:updated');
    await h.app.get(DomainEvents).emit('user.profile-updated', {
      userId: 'dani',
      displayName: 'Dani',
      avatar: DEFAULT_AVATAR,
    });
    await sleep(100);
    expect(seen).toEqual([]);
  });
});
