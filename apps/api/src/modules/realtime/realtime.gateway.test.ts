import { Global, Module, type DynamicModule, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  DEFAULT_AVATAR,
  MEDIA_OFF,
  MS_PER_TILE,
  RATE_LIMITS,
  buildWalkGrid,
  createDefaultOfficeMap,
  finalTile,
  idleMove,
  isWalkable,
  moveDurationMs,
  officeMapSchema,
  randomAvatar,
  sampleMove,
  tileIndex,
  type Ack,
  type MoveState,
  type OfficeMapData,
  type OfficeRole,
  type OfficeSnapshot,
  type PlayerState,
  type ServerToClientEvents,
  type TilePos,
} from '@vo/shared';
import { io, type Socket as ClientSocket } from 'socket.io-client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TokenService } from '../../common/auth/token.service.js';
import { CoreModule } from '../../common/core.module.js';
import { DomainEvents } from '../../common/events/domain-events.js';
import { RealtimeEmitter } from '../../common/realtime/realtime-emitter.service.js';
import { ConfigModule } from '../../config/config.module.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { AppIoAdapter } from '../../infra/socket/app-io.adapter.js';
import { testEnv } from '../../testing/test-env.js';
import { MemoryRealtimeStore } from './memory-realtime-store.js';
import { PresenceReader } from './presence.reader.js';
import {
  DEFAULT_REALTIME_OPTIONS,
  REALTIME_CLOCK,
  REALTIME_OPTIONS,
  REALTIME_STORE,
  realtimeKeys,
  type RealtimeOptions,
} from './realtime.constants.js';
import { RealtimeModule } from './realtime.module.js';
import { ZoneLockService } from './zone-lock.service.js';

// ---------------------------------------------------------------- fixtures

const OFFICE = 'office-1';
const OTHER_OFFICE = 'office-2';

/** Prisma falso com só o que OfficeAccessService, OfficeMapService e PlayerDirectory consultam. */
class FakePrisma {
  readonly offices = new Map<string, { name: string; version: number; map: OfficeMapData }>();
  readonly users = new Map<string, { displayName: string; avatar: unknown }>();
  readonly members = new Map<string, OfficeRole>();
  /** Versões antigas do mapa: cada uma salva é imutável, como no banco. */
  private readonly savedMaps = new Map<string, OfficeMapData>();
  /**
   * Roda uma vez, entre a próxima leitura (versão do mapa ou papel) e a entrega do que foi lido:
   * é onde os testes de corrida mudam o banco.
   */
  readonly afterRead: { mapVersion?: () => Promise<void>; role?: () => Promise<void> } = {};

  private async pass(read: 'mapVersion' | 'role'): Promise<void> {
    const hook = this.afterRead[read];
    delete this.afterRead[read];
    await hook?.();
  }

  readonly office = {
    findUnique: async ({
      where,
      select,
    }: {
      where: { id: string };
      select: { currentMapVersion?: boolean };
    }) => {
      const office = this.offices.get(where.id);
      const row = office ? { name: office.name, currentMapVersion: office.version } : null;
      if (select.currentMapVersion) await this.pass('mapVersion');
      return row;
    },
  };

  /** Grava uma versão nova do mapa e a torna a atual; devolve o número dela. */
  saveMap(officeId: string, map: OfficeMapData): number {
    const office = this.offices.get(officeId)!;
    this.savedMaps.set(`${officeId}|${office.version}`, office.map);
    this.offices.set(officeId, { ...office, version: office.version + 1, map });
    return office.version + 1;
  }

  readonly officeMap = {
    findUnique: async ({
      where,
    }: {
      where: { officeId_version: { officeId: string; version: number } };
    }) => {
      const { officeId, version } = where.officeId_version;
      const office = this.offices.get(officeId);
      if (office?.version === version) return { data: office.map };
      const saved = this.savedMaps.get(`${officeId}|${version}`);
      return saved ? { data: saved } : null;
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
      await this.pass('role');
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

/**
 * Relógio do servidor nos testes: anda com o relógio real até `freeze`; parado, só muda com
 * `advance`. Assim um avatar "chega" ao destino sem esperar os 250 ms de cada passo.
 */
class TestClock {
  private offset = 0;
  private frozenAt: number | null = null;

  readonly now = (): number => this.frozenAt ?? Date.now() + this.offset;

  freeze(at: number = this.now()): number {
    this.frozenAt = at;
    return at;
  }

  advance(ms: number): void {
    if (this.frozenAt === null) this.offset += ms;
    else this.frozenAt += ms;
  }
}

interface Harness {
  app: INestApplication;
  url: string;
  prisma: FakePrisma;
  store: MemoryRealtimeStore;
  tokens: TokenService;
  map: OfficeMapData;
  clock: TestClock;
}

const clients: ClientSocket[] = [];
let harness: Harness | null = null;
/** Outras instâncias da API abertas pelo teste. */
const peers: INestApplication[] = [];

async function startHarness(options: Partial<RealtimeOptions> = {}): Promise<Harness> {
  const map = createDefaultOfficeMap();
  const prisma = new FakePrisma();
  prisma.offices.set(OFFICE, { name: 'Escritório Demo', version: 1, map });
  prisma.offices.set(OTHER_OFFICE, { name: 'Outro Escritório', version: 1, map });
  prisma.addUser('ana', 'Ana', { [OFFICE]: 'OWNER', [OTHER_OFFICE]: 'MEMBER' });
  prisma.addUser('bruno', 'Bruno', { [OFFICE]: 'MEMBER', [OTHER_OFFICE]: 'MEMBER' });
  prisma.addUser('carla', 'Carla', { [OFFICE]: 'ADMIN' });
  prisma.addUser('dani', 'Dani', { [OFFICE]: 'MEMBER' });
  prisma.addUser('estranho', 'Estranho', {});
  const clock = new TestClock();
  const store = new MemoryRealtimeStore(clock.now);
  const app = await startApp(prisma, store, clock, options);
  harness = {
    app,
    url: await app.getUrl(),
    prisma,
    store,
    tokens: app.get(TokenService),
    map,
    clock,
  };
  return harness;
}

/** Outra instância da API com o mesmo banco e a mesma presença (sem trocar eventos com a primeira). */
async function startPeer(h: Harness): Promise<INestApplication> {
  const app = await startApp(h.prisma, h.store, h.clock);
  peers.push(app);
  return app;
}

async function startApp(
  prisma: FakePrisma,
  store: MemoryRealtimeStore,
  clock: TestClock,
  options: Partial<RealtimeOptions> = {},
): Promise<INestApplication> {
  const env = testEnv();
  const moduleRef = await Test.createTestingModule({
    imports: [ConfigModule.forRoot(env), FakePrismaModule.with(prisma), CoreModule, RealtimeModule],
  })
    .overrideProvider(REALTIME_STORE)
    .useValue(store)
    .overrideProvider(REALTIME_OPTIONS)
    .useValue({ ...DEFAULT_REALTIME_OPTIONS, sweepIntervalMs: 20, ...options })
    .overrideProvider(REALTIME_CLOCK)
    .useValue({ now: clock.now })
    .compile();
  const app = moduleRef.createNestApplication({ logger: false });
  app.useWebSocketAdapter(new AppIoAdapter(app, { redisAdapter: false }));
  await app.listen(0, '127.0.0.1');
  return app;
}

afterEach(async () => {
  for (const client of clients.splice(0)) client.disconnect();
  await Promise.all(peers.splice(0).map((app) => app.close()));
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

  it('com o spawn ocupado, quem chega aparece num tile ao lado, e não por cima de alguém', async () => {
    const h = harness!;
    const ana = await connect(h, 'ana');
    await join(ana);
    const bruno = await connect(h, 'bruno');
    const joined = next(ana, 'player:joined');
    const { players } = await join(bruno);

    const { spawn } = h.map;
    const tileOf = (userId: string) => players.find((p) => p.userId === userId)?.move.from;
    expect(tileOf('ana')).toEqual(spawn);
    expect(tileOf('bruno')).toEqual({ x: spawn.x + 1, y: spawn.y });
    expect((await joined).move.from).toEqual(tileOf('bruno'));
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

    await expect(updated).resolves.toEqual({
      userId: 'ana',
      displayName: 'Ana Maria',
      avatar,
      role: 'OWNER',
    });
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

// ---------------------------------------------------------------- F2-MP-02

/** Pede a rota e adianta o relógio até o avatar chegar. */
async function walk(h: Harness, client: ClientSocket, to: TilePos): Promise<MoveState> {
  const { move } = await ok<{ move: MoveState }>(client, 'player:move', { to });
  h.clock.advance(moveDurationMs(move));
  return move;
}

async function moveOf(h: Harness, userId: string): Promise<MoveState | undefined> {
  return (await h.app.get(PresenceReader).getPlayer(OFFICE, userId))?.move;
}

describe('player:move', () => {
  beforeEach(async () => {
    await startHarness();
  });

  it('aceita a rota: responde o MoveState, grava na presença e transmite player:moved', async () => {
    const h = harness!;
    const T = h.clock.freeze();
    const ana = await connect(h, 'ana');
    await join(ana);
    const bruno = await connect(h, 'bruno');
    await join(bruno);
    const moved = next(bruno, 'player:moved');
    const echoed = record(ana, 'player:moved');

    const response = await ack<{ move: MoveState }>(ana, 'player:move', { to: { x: 13, y: 20 } });

    expect(response.ok).toBe(true);
    const { move } = (response as { ok: true; data: { move: MoveState } }).data;
    expect(move.from).toEqual(h.map.spawn);
    expect(move.startedAt).toBe(T);
    expect(move.path).toHaveLength(14);
    expect(finalTile(move)).toEqual({ x: 13, y: 20 });
    await expect(moved).resolves.toEqual({ userId: 'ana', move });
    expect(await moveOf(h, 'ana')).toEqual(move);
    // Quem andou já tem o MoveState no ack.
    await sleep(50);
    expect(echoed).toEqual([]);
  });

  it('rota inválida → PATH_NOT_FOUND, e o avatar não se mexe', async () => {
    const h = harness!;
    h.clock.freeze();
    const ana = await connect(h, 'ana');
    const snapshot = await join(ana);
    const bruno = await connect(h, 'bruno');
    await join(bruno);
    const seen = record(bruno, 'player:moved');

    // Parede de vidro, balcão da recepção (móvel que bloqueia) e fora do mapa de 32 × 24.
    for (const to of [
      { x: 23, y: 1 },
      { x: 25, y: 17 },
      { x: 40, y: 40 },
    ]) {
      await expect(ack(ana, 'player:move', { to })).resolves.toEqual({
        ok: false,
        error: { code: 'PATH_NOT_FOUND', message: 'Não há caminho até esse lugar.' },
      });
    }
    expect(await moveOf(h, 'ana')).toEqual(snapshot.players.find((p) => p.userId === 'ana')?.move);
    await sleep(50);
    expect(seen).toEqual([]);
  });

  it('payload fora do schema → VALIDATION_FAILED; sem office:join → NOT_IN_OFFICE', async () => {
    const h = harness!;
    const ana = await connect(h, 'ana');
    await expect(ack(ana, 'player:move', { to: { x: 1, y: 1 } })).resolves.toMatchObject({
      ok: false,
      error: { code: 'NOT_IN_OFFICE' },
    });
    await join(ana);
    for (const payload of [
      { to: { x: -1, y: 0 } },
      { to: { x: 64, y: 0 } },
      { to: { x: 1.5, y: 2 } },
      {},
    ]) {
      await expect(ack(ana, 'player:move', payload)).resolves.toMatchObject({
        ok: false,
        error: { code: 'VALIDATION_FAILED' },
      });
    }
  });

  it('mudar de rota no meio do caminho mantém a continuidade', async () => {
    const h = harness!;
    const T = h.clock.freeze();
    const ana = await connect(h, 'ana');
    await join(ana);
    const bruno = await connect(h, 'bruno');
    await join(bruno);

    const first = (await ok<{ move: MoveState }>(ana, 'player:move', { to: { x: 13, y: 20 } }))
      .move;
    h.clock.advance(MS_PER_TILE * 1.5); // no meio do 2º passo
    const moved = next(bruno, 'player:moved', (p) => p.move.startedAt !== first.startedAt);
    const second = (await ok<{ move: MoveState }>(ana, 'player:move', { to: { x: 27, y: 23 } }))
      .move;

    const now = T + MS_PER_TILE * 1.5;
    expect(sampleMove(second, now)).toEqual(sampleMove(first, now));
    expect(second.from).toEqual({ x: 26, y: 20 });
    expect(second.path[0]).toEqual({ x: 25, y: 20 });
    expect(second.startedAt).toBe(T + MS_PER_TILE);
    expect(finalTile(second)).toEqual({ x: 27, y: 23 });
    await expect(moved).resolves.toEqual({ userId: 'ana', move: second });
  });

  it(`mais de ${RATE_LIMITS.move.points} pedidos em ${RATE_LIMITS.move.windowMs} ms → RATE_LIMITED, por socket`, async () => {
    const h = harness!;
    h.clock.freeze();
    const ana = await connect(h, 'ana');
    await join(ana);
    const bruno = await connect(h, 'bruno');
    await join(bruno);
    const stay = { to: h.map.spawn };

    for (let i = 0; i < RATE_LIMITS.move.points; i++) await ok(ana, 'player:move', stay);
    await expect(ack(ana, 'player:move', stay)).resolves.toMatchObject({
      ok: false,
      error: { code: 'RATE_LIMITED' },
    });
    await expect(ok(bruno, 'player:move', stay)).resolves.toBeDefined();

    h.clock.advance(RATE_LIMITS.move.windowMs);
    await expect(ok(ana, 'player:move', stay)).resolves.toBeDefined();
  });
});

/**
 * Tranca e espera `observer` receber o `zone:locked`: o aviso vai por outra conexão e pode chegar
 * depois do ack de quem trancou.
 */
async function lockAndWait(
  client: ClientSocket,
  payload: { zoneId: string; locked: boolean },
  observer: ClientSocket,
): Promise<void> {
  const seen = next(observer, 'zone:locked', (event) => event.locked === payload.locked);
  await ok(client, 'zone:lock', payload);
  await seen;
}

describe('eventos que não são movimento nem chat', () => {
  it(`mais de ${RATE_LIMITS.state.points} em ${RATE_LIMITS.state.windowMs} ms → RATE_LIMITED, somando todos`, async () => {
    const h = await startHarness();
    h.clock.freeze();
    const ana = await connect(h, 'ana');
    await join(ana);
    const media = { mic: true, camera: false, screen: false };
    for (let i = 1; i < RATE_LIMITS.state.points; i++) await ok(ana, 'media:state', media);

    for (const [event, payload] of [
      ['media:state', media],
      ['zone:lock', { zoneId: 'meeting-a', locked: true }],
      ['office:join', { officeId: OFFICE }],
    ] as const) {
      await expect(ack(ana, event, payload)).resolves.toMatchObject({
        ok: false,
        error: { code: 'RATE_LIMITED' },
      });
    }
    // Quem já está dentro continua dentro.
    await ok(ana, 'player:move', { to: h.map.spawn });

    h.clock.advance(RATE_LIMITS.state.windowMs);
    await ok(ana, 'media:state', media);
  });
});

describe('zone:lock e salas trancadas', () => {
  /** Dentro da Sala Aurora, ao lado da porta (23,4). */
  const INSIDE: TilePos = { x: 24, y: 4 };
  /** Área de trabalho, do lado de fora da porta. */
  const OUTSIDE: TilePos = { x: 22, y: 4 };
  const lockAurora = { zoneId: 'meeting-a', locked: true };

  it('só zona PRIVATE, e só para quem está dentro: FORBIDDEN e NOT_IN_ZONE', async () => {
    const h = await startHarness();
    h.clock.freeze();
    const ana = await connect(h, 'ana');
    await expect(ack(ana, 'zone:lock', lockAurora)).resolves.toMatchObject({
      ok: false,
      error: { code: 'NOT_IN_OFFICE' },
    });
    await join(ana); // no spawn, na recepção

    await expect(
      ack(ana, 'zone:lock', { zoneId: 'reception', locked: true }),
    ).resolves.toMatchObject({ ok: false, error: { code: 'FORBIDDEN' } });
    await expect(ack(ana, 'zone:lock', lockAurora)).resolves.toMatchObject({
      ok: false,
      error: { code: 'NOT_IN_ZONE' },
    });
    await expect(
      ack(ana, 'zone:lock', { zoneId: 'nao-existe', locked: true }),
    ).resolves.toMatchObject({ ok: false, error: { code: 'NOT_IN_ZONE' } });
    for (const payload of [{ zoneId: 'Sala Aurora', locked: true }, { zoneId: 'meeting-a' }]) {
      await expect(ack(ana, 'zone:lock', payload)).resolves.toMatchObject({
        ok: false,
        error: { code: 'VALIDATION_FAILED' },
      });
    }
    expect(await h.app.get(ZoneLockService).list(OFFICE)).toEqual(new Map());
  });

  it('MEMBER de fora recebe ZONE_LOCKED, ADMIN entra, e a tranca cai quando o último sai', async () => {
    const h = await startHarness();
    h.clock.freeze();
    const ana = await connect(h, 'ana'); // OWNER
    await join(ana);
    const bruno = await connect(h, 'bruno'); // MEMBER
    await join(bruno);
    const carla = await connect(h, 'carla'); // ADMIN
    await join(carla);
    const locks = h.app.get(ZoneLockService);

    await walk(h, ana, INSIDE);
    const toBruno = next(bruno, 'zone:locked');
    const toAna = next(ana, 'zone:locked');
    await expect(ack(ana, 'zone:lock', lockAurora)).resolves.toEqual({
      ok: true,
      data: lockAurora,
    });
    const lockedEvent = { zoneId: 'meeting-a', locked: true, byUserId: 'ana' };
    await expect(toBruno).resolves.toEqual(lockedEvent);
    await expect(toAna).resolves.toEqual(lockedEvent);
    expect(await locks.list(OFFICE)).toEqual(new Map([['meeting-a', 'ana']]));

    // Quem chega vê a sala trancada no snapshot.
    expect((await join(await connect(h, 'dani'))).lockedZoneIds).toEqual(['meeting-a']);

    // Bruno (MEMBER, de fora) não entra, e não sai do lugar.
    const brunoBefore = await moveOf(h, 'bruno');
    await expect(ack(bruno, 'player:move', { to: { x: 25, y: 2 } })).resolves.toEqual({
      ok: false,
      error: { code: 'ZONE_LOCKED', message: 'A sala está trancada.' },
    });
    expect(await moveOf(h, 'bruno')).toEqual(brunoBefore);

    // Carla (ADMIN) entra.
    await walk(h, carla, { x: 25, y: 5 });
    const reader = h.app.get(PresenceReader);
    expect(await reader.getCurrentZoneId(OFFICE, 'carla', h.clock.now())).toBe('meeting-a');

    // Ana sai, mas Carla continua dentro: a sala segue trancada (várias varreduras depois).
    const unlocked = record(bruno, 'zone:locked');
    await walk(h, ana, OUTSIDE);
    await sleep(150);
    expect(unlocked).toEqual([]);
    expect(await locks.list(OFFICE)).toEqual(new Map([['meeting-a', 'ana']]));

    // Carla sai: a sala esvaziou e a tranca cai sozinha.
    const released = next(bruno, 'zone:locked');
    await walk(h, carla, { x: 21, y: 4 });
    await expect(released).resolves.toEqual({ zoneId: 'meeting-a', locked: false, byUserId: null });
    expect(await locks.list(OFFICE)).toEqual(new Map());

    // Agora Bruno entra.
    await expect(ok(bruno, 'player:move', { to: { x: 25, y: 2 } })).resolves.toBeDefined();
  });

  it('quem está dentro destranca, e todo o escritório recebe zone:locked', async () => {
    const h = await startHarness();
    h.clock.freeze();
    const ana = await connect(h, 'ana');
    await join(ana);
    const bruno = await connect(h, 'bruno');
    await join(bruno);
    await walk(h, ana, INSIDE);
    await lockAndWait(ana, lockAurora, bruno);

    const unlocked = next(bruno, 'zone:locked');
    await expect(ack(ana, 'zone:lock', { zoneId: 'meeting-a', locked: false })).resolves.toEqual({
      ok: true,
      data: { zoneId: 'meeting-a', locked: false },
    });
    await expect(unlocked).resolves.toEqual({
      zoneId: 'meeting-a',
      locked: false,
      byUserId: 'ana',
    });
    expect(await h.app.get(ZoneLockService).list(OFFICE)).toEqual(new Map());
  });

  it('a tranca cai no office:leave de quem estava sozinho dentro', async () => {
    // Sem varredura: quem solta a tranca é o próprio office:leave.
    const h = await startHarness({ sweepIntervalMs: 60_000 });
    h.clock.freeze();
    const ana = await connect(h, 'ana');
    await join(ana);
    const bruno = await connect(h, 'bruno');
    await join(bruno);
    await walk(h, ana, INSIDE);
    await lockAndWait(ana, lockAurora, bruno);

    const events: string[] = [];
    bruno.on('player:left', () => events.push('player:left'));
    const released = next(bruno, 'zone:locked');
    await ok(ana, 'office:leave', {});

    await expect(released).resolves.toEqual({ zoneId: 'meeting-a', locked: false, byUserId: null });
    expect(events).toEqual(['player:left']);
    expect(await h.app.get(ZoneLockService).list(OFFICE)).toEqual(new Map());
  });

  it('a tranca de uma sala que esvaziou cai no movimento seguinte, mesmo sem varredura', async () => {
    const h = await startHarness({ sweepIntervalMs: 60_000 });
    h.clock.freeze();
    const ana = await connect(h, 'ana');
    await join(ana);
    const bruno = await connect(h, 'bruno');
    await join(bruno);
    await walk(h, ana, INSIDE);
    await lockAndWait(ana, lockAurora, bruno);
    await walk(h, ana, OUTSIDE);
    // Ninguém varreu: a tranca ainda está gravada.
    expect(await h.app.get(ZoneLockService).list(OFFICE)).toEqual(new Map([['meeting-a', 'ana']]));

    const released = next(bruno, 'zone:locked');
    await expect(ok(bruno, 'player:move', { to: { x: 25, y: 2 } })).resolves.toBeDefined();
    await expect(released).resolves.toEqual({ zoneId: 'meeting-a', locked: false, byUserId: null });
  });
});

// ---------------------------------------------------------------- F2-MP-03

describe('queda do socket e reconexão', () => {
  const GRACE = DEFAULT_REALTIME_OPTIONS.graceMs;
  const OFFLINE = DEFAULT_REALTIME_OPTIONS.offlineDelayMs;

  /** Derruba o socket e espera o servidor registrar a queda. */
  async function drop(client: ClientSocket): Promise<void> {
    client.disconnect();
    await sleep(60);
  }

  it(`volta em menos de ${GRACE / 1000} s: player:presence false e true, nunca player:left`, async () => {
    const h = await startHarness();
    h.clock.freeze();
    const ana = await connect(h, 'ana');
    await join(ana);
    const bruno = await connect(h, 'bruno');
    const before = await join(bruno);
    const left = record(ana, 'player:left');
    const presence = record(ana, 'player:presence');

    await drop(bruno);
    h.clock.advance(OFFLINE - 100);
    await sleep(100);
    expect(presence).toEqual([]); // ainda dentro dos 3 s: ninguém vê nada

    const offline = next(ana, 'player:presence');
    h.clock.advance(200);
    await expect(offline).resolves.toEqual({ userId: 'bruno', connected: false });
    const reader = h.app.get(PresenceReader);
    expect(await reader.getPlayer(OFFICE, 'bruno')).toMatchObject({ connected: false });

    h.clock.advance(GRACE - OFFLINE - 1_000); // 29 s depois da queda
    await sleep(100);
    const online = next(ana, 'player:presence');
    const again = await join(await connect(h, 'bruno'));
    await expect(online).resolves.toEqual({ userId: 'bruno', connected: true });

    const self = again.players.find((p) => p.userId === 'bruno');
    expect(self).toMatchObject({ connected: true });
    expect(self?.move).toEqual(before.players.find((p) => p.userId === 'bruno')?.move);
    expect(ids(again.players)).toEqual(['ana', 'bruno']);
    h.clock.advance(GRACE);
    await sleep(100);
    expect(left).toEqual([]);
  });

  it('quem volta com outro papel é anunciado com player:updated', async () => {
    const h = await startHarness();
    h.clock.freeze();
    const ana = await connect(h, 'ana');
    await join(ana);
    const bruno = await connect(h, 'bruno');
    await join(bruno);
    await drop(bruno);
    h.prisma.addUser('bruno', 'Bruno', { [OFFICE]: 'ADMIN' });

    const updated = next(ana, 'player:updated');
    await join(await connect(h, 'bruno'));
    await expect(updated).resolves.toMatchObject({ userId: 'bruno', role: 'ADMIN' });
  });

  it('reconexão em menos de 3 s (troca de token) não gera evento nenhum', async () => {
    const h = await startHarness();
    h.clock.freeze();
    const ana = await connect(h, 'ana');
    await join(ana);
    const bruno = await connect(h, 'bruno');
    await join(bruno);
    const seen: string[] = [];
    for (const event of ['player:presence', 'player:left', 'player:joined'] as const) {
      ana.on(event, () => seen.push(event));
    }

    await drop(bruno);
    h.clock.advance(OFFLINE - 500);
    await sleep(60);
    await join(await connect(h, 'bruno'));
    h.clock.advance(GRACE);
    await sleep(100);
    expect(seen).toEqual([]);
  });

  it(`sem volta em ${GRACE / 1000} s: player:left, a presença some e a tranca da sala vazia cai`, async () => {
    const h = await startHarness();
    h.clock.freeze();
    const ana = await connect(h, 'ana');
    await join(ana);
    const bruno = await connect(h, 'bruno');
    await join(bruno);
    await walk(h, ana, { x: 24, y: 4 });
    const seenLock = next(bruno, 'zone:locked');
    await ok(ana, 'zone:lock', { zoneId: 'meeting-a', locked: true });
    await seenLock;

    const events: string[] = [];
    bruno.on('player:left', () => events.push('player:left'));
    bruno.on('zone:locked', (e: { locked: boolean }) => events.push(`zone:locked ${e.locked}`));
    await drop(ana);
    h.clock.advance(GRACE - 1_000);
    await sleep(100);
    // Na tolerância a Ana ainda ocupa a sala.
    expect(events).toEqual([]);

    const left = next(bruno, 'player:left');
    h.clock.advance(1_000);
    await expect(left).resolves.toEqual({ userId: 'ana' });
    await sleep(100);
    expect(events).toEqual(['player:left', 'zone:locked false']);
    expect(await h.app.get(PresenceReader).getPlayer(OFFICE, 'ana')).toBeNull();

    // Voltar depois é uma entrada nova, no spawn.
    const joined = next(bruno, 'player:joined');
    const snapshot = await join(await connect(h, 'ana'));
    await expect(joined).resolves.toMatchObject({ userId: 'ana' });
    expect(snapshot.players.find((p) => p.userId === 'ana')?.move.from).toEqual(h.map.spawn);
  });

  it('presença vencida não conta na lotação', async () => {
    // Sem varredura: o registro vencido ainda está gravado quando Carla chega.
    const h = await startHarness({ maxPlayers: 2, sweepIntervalMs: 60_000 });
    h.clock.freeze();
    const ana = await connect(h, 'ana');
    await join(ana);
    await drop(
      await (async () => {
        const bruno = await connect(h, 'bruno');
        await join(bruno);
        return bruno;
      })(),
    );
    h.clock.advance(GRACE);

    const left = next(ana, 'player:left');
    const snapshot = await join(await connect(h, 'carla'));
    expect(ids(snapshot.players)).toEqual(['ana', 'carla']);
    await expect(left).resolves.toEqual({ userId: 'bruno' });
  });

  it('a API desligando põe as presenças na tolerância, sem player:left', async () => {
    const h = await startHarness();
    await join(await connect(h, 'ana'));
    await h.app.close();
    harness = null;
    const raw = await h.store.hget(realtimeKeys.presence(OFFICE), 'ana');
    expect(raw).not.toBeNull();
    expect(JSON.parse(raw!)).toMatchObject({ disconnectedAt: expect.any(Number) });
  });
});

// ---------------------------------------------------------------- F4-MP-01

/** Cópia do mapa com paredes nos tiles pedidos (que saem das zonas) e outras mudanças. */
function editMap(
  map: OfficeMapData,
  { walls = [], ...rest }: { walls?: TilePos[] } & Partial<Omit<OfficeMapData, 'walls'>>,
): OfficeMapData {
  const next: OfficeMapData = { ...structuredClone(map), ...rest };
  const closed = new Set(walls.map((tile) => tileIndex(map, tile)));
  for (const index of closed) next.walls[index] = 'plaster';
  next.zones = next.zones.map((zone) => ({
    ...zone,
    tiles: zone.tiles.filter((index) => !closed.has(index)),
  }));
  return officeMapSchema.parse(next);
}

/** Salva o mapa e publica o evento, como o `PUT /offices/:id/map`. */
async function saveMap(
  h: Harness,
  map: OfficeMapData,
  app: INestApplication = h.app,
): Promise<void> {
  const mapVersion = h.prisma.saveMap(OFFICE, map);
  await app.get(DomainEvents).emit('office.map-updated', { officeId: OFFICE, mapVersion });
}

/** Nada do que falta do caminho atravessa uma parede ou um móvel do mapa. */
function expectWalkable(map: OfficeMapData, move: MoveState | undefined, now: number): void {
  expect(move).toBeDefined();
  const grid = buildWalkGrid(map);
  const done = Math.max(0, Math.floor((now - move!.startedAt) / MS_PER_TILE));
  const rest = [...move!.path.slice(done), finalTile(move!)];
  expect(rest.filter((tile) => !isWalkable(grid, tile))).toEqual([]);
}

/** A coluna 20 inteira, da área de trabalho à recepção: separa o spawn do resto do escritório. */
const COLUMN_20: TilePos[] = Array.from({ length: 23 }, (_, i) => ({ x: 20, y: i + 1 }));

describe('office.map-updated', () => {
  it('o mapa chega antes dos player:moved, e só se mexe quem ficou em lugar impossível', async () => {
    const h = await startHarness();
    h.clock.freeze();
    const ana = await connect(h, 'ana');
    await join(ana);
    const bruno = await connect(h, 'bruno');
    await join(bruno);
    const dani = await connect(h, 'dani');
    await join(dani);
    await walk(h, ana, { x: 22, y: 20 });
    // Dani está sentada no sofá que vai sumir.
    await walk(h, dani, { x: 18, y: 21 });
    const { move: walking } = await ok<{ move: MoveState }>(bruno, 'player:move', {
      to: { x: 22, y: 20 },
    });
    h.clock.advance(MS_PER_TILE * 1.5);
    const seated = await moveOf(h, 'dani');

    const events: string[] = [];
    const moves = record(dani, 'player:moved');
    dani.on('office:map-updated', (e) => events.push(`mapa ${e.mapVersion}`));
    dani.on('player:moved', (e) => events.push(`anda ${e.userId}`));
    const toBruno = next(bruno, 'player:moved', (e) => e.userId === 'bruno');
    const toAna = next(ana, 'office:map-updated');

    const map = editMap(h.map, {
      walls: [
        { x: 22, y: 20 },
        { x: 25, y: 20 },
      ],
      furniture: h.map.furniture.filter((f) => !(f.kind === 'sofa' && f.x === 18)),
    });
    await saveMap(h, map);

    await expect(toAna).resolves.toEqual({ mapVersion: 2, map });
    // Quem anda também recebe: não foi ele que pediu.
    await expect(toBruno).resolves.toEqual({ userId: 'bruno', move: await moveOf(h, 'bruno') });
    await sleep(50);
    expect(events[0]).toBe('mapa 2');
    expect(events.slice(1).sort()).toEqual(['anda ana', 'anda bruno']);
    expect(moves.find((e) => e.userId === 'ana')?.move).toEqual(
      idleMove({ x: 23, y: 20 }, h.clock.now(), 'NW'),
    );
    // Bruno segue sem salto até o último tile bom.
    const brunoMove = (await moveOf(h, 'bruno'))!;
    expect(sampleMove(brunoMove, h.clock.now())).toEqual(sampleMove(walking, h.clock.now()));
    expect(finalTile(brunoMove)).toEqual({ x: 26, y: 20 });
    expect(await moveOf(h, 'dani')).toEqual(seated);
  });

  it('player:move que leu o mapa antigo enquanto o novo era salvo não atravessa a parede', async () => {
    const h = await startHarness();
    h.clock.freeze();
    const ana = await connect(h, 'ana');
    await join(ana);
    const map = editMap(h.map, { walls: COLUMN_20 });
    let saved: Promise<void> | undefined;
    h.prisma.afterRead.mapVersion = async () => {
      saved = saveMap(h, map);
      await sleep(30);
    };
    await ack(ana, 'player:move', { to: { x: 13, y: 20 } });
    await saved;
    expectWalkable(map, await moveOf(h, 'ana'), h.clock.now());
  });

  it('o mesmo com o mapa salvo por outra instância: o ack e os outros já têm o caminho certo', async () => {
    const h = await startHarness();
    const peer = await startPeer(h);
    h.clock.freeze();
    const ana = await connect(h, 'ana');
    await join(ana);
    const bruno = await connect(h, 'bruno');
    await join(bruno);
    const moved = record(bruno, 'player:moved');
    const map = editMap(h.map, { walls: COLUMN_20 });
    h.prisma.afterRead.mapVersion = () => saveMap(h, map, peer);

    const { move } = await ok<{ move: MoveState }>(ana, 'player:move', { to: { x: 13, y: 20 } });
    expectWalkable(map, move, h.clock.now());
    expect(await moveOf(h, 'ana')).toEqual(move);
    await sleep(50);
    expect(moved.at(-1)).toEqual({ userId: 'ana', move });
  });

  it('dois mapas seguidos: vale o mais novo, mesmo se o primeiro ainda recolocava gente', async () => {
    const h = await startHarness();
    const peer = await startPeer(h);
    h.clock.freeze();
    const ana = await connect(h, 'ana');
    await join(ana);
    await walk(h, ana, { x: 22, y: 20 });
    // O segundo mapa libera o lugar da Ana e fecha justamente o tile para onde o primeiro a manda.
    const first = editMap(h.map, { walls: [{ x: 22, y: 20 }] });
    const second = editMap(h.map, { walls: [{ x: 23, y: 20 }] });
    h.prisma.afterRead.mapVersion = () => saveMap(h, second, peer);
    const versions = record(ana, 'office:map-updated');

    await saveMap(h, first);
    expectWalkable(second, await moveOf(h, 'ana'), h.clock.now());
    await sleep(50);
    expect(versions.at(-1)).toEqual({ mapVersion: 3, map: second });
  });

  it('dois eventos ao mesmo tempo na mesma instância: a versão nunca volta', async () => {
    const h = await startHarness();
    h.clock.freeze();
    const ana = await connect(h, 'ana');
    await join(ana);
    await walk(h, ana, { x: 22, y: 20 });
    const versions = record(ana, 'office:map-updated');
    const second = editMap(h.map, { walls: [{ x: 23, y: 20 }] });
    let later: Promise<void> | undefined;
    h.prisma.afterRead.mapVersion = async () => {
      later = saveMap(h, second);
      await sleep(30);
    };
    await saveMap(h, editMap(h.map, { walls: [{ x: 22, y: 20 }] }));
    await later;
    await sleep(50);
    const seen = versions.map((e) => e.mapVersion);
    expect(seen).toEqual([...seen].sort());
    expect(seen.at(-1)).toBe(3);
    expectWalkable(second, await moveOf(h, 'ana'), h.clock.now());
  });

  it('quem está na tolerância de reconexão também é recolocado, e volta no lugar novo', async () => {
    const h = await startHarness();
    h.clock.freeze();
    const ana = await connect(h, 'ana');
    await join(ana);
    const bruno = await connect(h, 'bruno');
    await join(bruno);
    await walk(h, bruno, { x: 22, y: 20 });
    bruno.disconnect();
    await sleep(60);

    const moved = next(ana, 'player:moved');
    const map = editMap(h.map, { walls: [{ x: 22, y: 20 }] });
    await saveMap(h, map);
    await expect(moved).resolves.toMatchObject({ userId: 'bruno' });

    const again = await join(await connect(h, 'bruno'));
    expect(again).toMatchObject({ mapVersion: 2, map });
    const self = again.players.find((p) => p.userId === 'bruno');
    expect(self?.move.from).toEqual({ x: 23, y: 20 });
  });

  it('entrar enquanto o mapa é salvo: o snapshot já traz o mapa novo e um lugar que existe', async () => {
    const h = await startHarness();
    const peer = await startPeer(h);
    h.clock.freeze();
    const spawn = { x: 20, y: 22 };
    const map = editMap(h.map, { walls: [h.map.spawn], spawn });
    h.prisma.afterRead.mapVersion = () => saveMap(h, map, peer);
    const snapshot = await join(await connect(h, 'ana'));
    expect(snapshot).toMatchObject({ mapVersion: 2, map });
    expectWalkable(map, snapshot.players[0]?.move, h.clock.now());
    expect(await moveOf(h, 'ana')).toEqual(snapshot.players[0]?.move);
  });

  it.each([
    ['apagada', (zones: OfficeMapData['zones']) => zones.filter((z) => z.id !== 'meeting-a')],
    [
      'que virou aberta',
      (zones: OfficeMapData['zones']) =>
        zones.map((z) => (z.id === 'meeting-a' ? { ...z, kind: 'OPEN' as const } : z)),
    ],
  ])('a tranca da sala %s cai, com byUserId null', async (_, change) => {
    const h = await startHarness({ sweepIntervalMs: 60_000 });
    h.clock.freeze();
    const ana = await connect(h, 'ana');
    await join(ana);
    const bruno = await connect(h, 'bruno');
    await join(bruno);
    await walk(h, ana, { x: 24, y: 4 });
    await lockAndWait(ana, { zoneId: 'meeting-a', locked: true }, bruno);

    // Salvar sem mexer na sala não solta a tranca de quem está dentro.
    const unlocked = record(bruno, 'zone:locked');
    await saveMap(h, editMap(h.map, { walls: [{ x: 5, y: 22 }] }));
    await sleep(50);
    expect(unlocked).toEqual([]);

    await saveMap(h, editMap(h.map, { zones: change(h.map.zones) }));
    await sleep(50);
    expect(unlocked).toEqual([{ zoneId: 'meeting-a', locked: false, byUserId: null }]);
    expect(await h.app.get(ZoneLockService).list(OFFICE)).toEqual(new Map());
  });
});

/** Apaga o vínculo e publica o evento, como o `DELETE /offices/:id/members/:userId`. */
async function removeMember(
  h: Harness,
  userId: string,
  app: INestApplication = h.app,
): Promise<void> {
  h.prisma.members.delete(`${OFFICE}|${userId}`);
  await app.get(DomainEvents).emit('office.member-removed', { officeId: OFFICE, userId });
}

describe('office.member-removed', () => {
  it('sai na hora: office:removed só para a pessoa, player:left para os outros, e não volta', async () => {
    const h = await startHarness();
    const ana = await connect(h, 'ana');
    await join(ana);
    const bruno = await connect(h, 'bruno');
    await join(bruno);
    const elsewhere = await connect(h, 'bruno');
    await join(elsewhere, OTHER_OFFICE);
    const seen: string[] = [];
    ana.on('office:removed', () => seen.push('ana'));
    elsewhere.on('office:removed', () => seen.push('outra aba'));
    const left = next(ana, 'player:left');
    const removed = next(bruno, 'office:removed');

    await removeMember(h, 'bruno');
    await expect(left).resolves.toEqual({ userId: 'bruno' });
    await expect(removed).resolves.toEqual({});
    expect(ids(await h.app.get(PresenceReader).listPlayers(OFFICE))).toEqual(['ana']);

    // A conexão continua, mas este socket não faz nem ouve mais nada do escritório.
    const heard = record(bruno, 'player:media');
    await ok(ana, 'media:state', { mic: true, camera: false, screen: false });
    for (const [event, payload] of [
      ['player:move', { to: { x: 26, y: 20 } }],
      ['zone:lock', { zoneId: 'meeting-a', locked: true }],
      ['media:state', { mic: true, camera: false, screen: false }],
    ] as const) {
      await expect(ack(bruno, event, payload)).resolves.toMatchObject({
        ok: false,
        error: { code: 'NOT_IN_OFFICE' },
      });
    }
    expect(heard).toEqual([]);
    expect(bruno.connected).toBe(true);
    const [server] = await h.app.get(RealtimeEmitter).toUser('bruno').fetchSockets();
    expect([server?.data.officeId, seen]).toEqual([null, []]);

    await expect(ack(bruno, 'office:join', { officeId: OFFICE })).resolves.toMatchObject({
      ok: false,
      error: { code: 'NOT_FOUND' },
    });
    await expect(ok(elsewhere, 'player:move', { to: { x: 26, y: 20 } })).resolves.toBeDefined();
  });

  it('quem só está na tolerância some do mesmo jeito, e a tranca da sala que esvaziou cai', async () => {
    const h = await startHarness({ sweepIntervalMs: 60_000 });
    h.clock.freeze();
    const ana = await connect(h, 'ana');
    await join(ana);
    const bruno = await connect(h, 'bruno');
    await join(bruno);
    await walk(h, bruno, { x: 24, y: 4 });
    await lockAndWait(bruno, { zoneId: 'meeting-a', locked: true }, ana);
    bruno.disconnect();
    await sleep(60);

    const left = next(ana, 'player:left');
    const released = next(ana, 'zone:locked');
    await removeMember(h, 'bruno');
    await expect(left).resolves.toEqual({ userId: 'bruno' });
    await expect(released).resolves.toEqual({ zoneId: 'meeting-a', locked: false, byUserId: null });
  });

  it('entrar e ser removido ao mesmo tempo não deixa a pessoa dentro', async () => {
    const h = await startHarness();
    const ana = await connect(h, 'ana');
    await join(ana);
    const joined = record(ana, 'player:joined');
    const bruno = await connect(h, 'bruno');
    // O papel já foi lido (membro); a remoção acontece inteira antes de a presença ser gravada.
    h.prisma.afterRead.role = () => removeMember(h, 'bruno');
    await expect(ack(bruno, 'office:join', { officeId: OFFICE })).resolves.toMatchObject({
      ok: false,
      error: { code: 'NOT_FOUND' },
    });
    expect(ids(await h.app.get(PresenceReader).listPlayers(OFFICE))).toEqual(['ana']);
    await expect(ack(bruno, 'player:move', { to: { x: 26, y: 20 } })).resolves.toMatchObject({
      ok: false,
      error: { code: 'NOT_IN_OFFICE' },
    });
    await sleep(50);
    expect(joined).toEqual([]);
  });

  it('sair no meio do office:join não deixa uma presença sem dono', async () => {
    const h = await startHarness();
    const bruno = await connect(h, 'bruno');
    let left: Promise<unknown> | undefined;
    h.prisma.afterRead.mapVersion = async () => {
      left = ok(bruno, 'office:leave', {});
      await sleep(30);
    };
    await expect(ack(bruno, 'office:join', { officeId: OFFICE })).resolves.toMatchObject({
      ok: false,
      error: { code: 'NOT_IN_OFFICE' },
    });
    await left;
    expect(await h.app.get(PresenceReader).listPlayers(OFFICE)).toEqual([]);
  });

  it('removido enquanto abre outra aba: a aba que estava dentro também recebe o aviso', async () => {
    const h = await startHarness();
    const ana = await connect(h, 'ana');
    await join(ana);
    const first = await connect(h, 'bruno');
    await join(first);
    const removed = next(first, 'office:removed');
    const left = next(ana, 'player:left');
    let done: Promise<void> | undefined;
    h.prisma.afterRead.mapVersion = async () => {
      // Já na fila do jogador: o evento só é tratado depois que o join termina.
      done = removeMember(h, 'bruno');
    };
    const second = await connect(h, 'bruno');
    await expect(ack(second, 'office:join', { officeId: OFFICE })).resolves.toMatchObject({
      ok: false,
      error: { code: 'NOT_FOUND' },
    });
    await done;
    await expect(removed).resolves.toEqual({});
    await expect(left).resolves.toEqual({ userId: 'bruno' });
    expect(ids(await h.app.get(PresenceReader).listPlayers(OFFICE))).toEqual(['ana']);
  });
});

/** Troca o papel e publica o evento, como o `PATCH /offices/:id/members/:userId`. */
async function setRole(h: Harness, userId: string, role: OfficeRole): Promise<void> {
  h.prisma.members.set(`${OFFICE}|${userId}`, role);
  await h.app.get(DomainEvents).emit('office.member-updated', { officeId: OFFICE, userId, role });
}

describe('office.member-updated', () => {
  it('troca o papel na hora: todos recebem player:updated, e a tranca passa a valer para ele', async () => {
    const h = await startHarness();
    h.clock.freeze();
    const ana = await connect(h, 'ana');
    await join(ana);
    const carla = await connect(h, 'carla'); // ADMIN
    await join(carla);
    await walk(h, ana, { x: 24, y: 4 });
    await lockAndWait(ana, { zoneId: 'meeting-a', locked: true }, carla);

    const toAna = next(ana, 'player:updated');
    const toCarla = next(carla, 'player:updated');
    await setRole(h, 'carla', 'MEMBER');
    const updated = {
      userId: 'carla',
      displayName: 'Carla',
      avatar: DEFAULT_AVATAR,
      role: 'MEMBER',
    };
    await expect(toAna).resolves.toEqual(updated);
    await expect(toCarla).resolves.toEqual(updated);
    const inside = { to: { x: 25, y: 5 } };
    await expect(ack(carla, 'player:move', inside)).resolves.toMatchObject({
      ok: false,
      error: { code: 'ZONE_LOCKED' },
    });

    await setRole(h, 'carla', 'ADMIN');
    await expect(ok(carla, 'player:move', inside)).resolves.toBeDefined();
  });

  it('quem não está no escritório não gera evento nem presença', async () => {
    const h = await startHarness();
    const ana = await connect(h, 'ana');
    await join(ana);
    const seen = record(ana, 'player:updated');
    await setRole(h, 'dani', 'ADMIN');
    await sleep(50);
    expect(seen).toEqual([]);
    expect(ids(await h.app.get(PresenceReader).listPlayers(OFFICE))).toEqual(['ana']);
  });

  it('papel trocado durante o office:join: a pessoa entra com o papel novo', async () => {
    const h = await startHarness();
    h.prisma.afterRead.role = () => setRole(h, 'bruno', 'ADMIN');
    const snapshot = await join(await connect(h, 'bruno'));
    expect(snapshot.players[0]?.role).toBe('ADMIN');
  });
});
