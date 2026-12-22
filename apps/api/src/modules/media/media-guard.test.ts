import { Logger } from '@nestjs/common';
import type { MediaRoom, PlayerState } from '@vo/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { testEnv } from '../../testing/test-env.js';
import { PresenceReader } from '../realtime/presence.reader.js';
import { LiveKitAdmin } from './livekit-admin.js';
import { MediaGuard, randomSweepDelay } from './media-guard.js';
import type { RoomEpochs } from './room-epochs.js';

const PREFIX = 'test:';
const OPEN = 'test:office:o1:open';
const AURORA = 'test:office:o1:zone:meeting-a';
const SECOND = 1_000;

/** Quem está em cada escritório e em que zona (`null` = fora de zona). */
class FakePresence extends PresenceReader {
  private readonly offices = new Map<string, Map<string, string | null>>();
  failure: Error | null = null;

  enter(userId: string, zoneId: string | null, officeId = 'o1'): void {
    const people = this.offices.get(officeId) ?? new Map<string, string | null>();
    this.offices.set(officeId, people.set(userId, zoneId));
  }

  leave(userId: string, officeId = 'o1'): void {
    this.offices.get(officeId)?.delete(userId);
  }

  async listPlayers(officeId: string): Promise<PlayerState[]> {
    return [...this.read(officeId).keys()].map((userId) => ({ userId }) as PlayerState);
  }

  async listUsersInZone(officeId: string, zoneId: string): Promise<string[]> {
    return [...this.read(officeId)].filter(([, zone]) => zone === zoneId).map(([id]) => id);
  }

  async getPlayer(): Promise<never> {
    throw new Error('a guarda não usa');
  }

  async getCurrentZoneId(): Promise<never> {
    throw new Error('a guarda não usa');
  }

  private read(officeId: string): Map<string, string | null> {
    if (this.failure) throw this.failure;
    return this.offices.get(officeId) ?? new Map<string, string | null>();
  }
}

/** Um servidor LiveKit de brinquedo: salas com pessoas dentro. */
class FakeLiveKit extends LiveKitAdmin {
  readonly rooms = new Map<string, Set<string>>();
  readonly calls: string[] = [];
  failure: Error | null = null;
  /** Falha só ao mexer nestas salas. */
  readonly brokenRooms = new Set<string>();
  /** Chamado depois de a sala ser lida e antes de a guarda receber a resposta. */
  afterListing: () => void = () => undefined;

  join(room: string, ...userIds: string[]): void {
    const people = this.rooms.get(room) ?? new Set<string>();
    for (const userId of userIds) people.add(userId);
    this.rooms.set(room, people);
  }

  in(room: string): string[] {
    return [...(this.rooms.get(room) ?? [])];
  }

  async listRooms(): Promise<string[]> {
    this.record('listRooms');
    return [...this.rooms.keys()];
  }

  async listParticipants(room: string): Promise<string[]> {
    this.record(`listParticipants ${room}`, room);
    const people = this.in(room);
    this.afterListing();
    return people;
  }

  async removeParticipant(room: string, identity: string): Promise<void> {
    this.record(`removeParticipant ${room} ${identity}`, room);
    this.rooms.get(room)?.delete(identity);
  }

  async deleteRoom(room: string): Promise<void> {
    this.record(`deleteRoom ${room}`, room);
    this.rooms.delete(room);
  }

  /** O que a guarda mudou no servidor (as leituras ficam de fora). */
  changes(): string[] {
    return this.calls.filter((call) => /^(remove|delete)/.test(call));
  }

  private record(call: string, room?: string): void {
    this.calls.push(call);
    if (this.failure) throw this.failure;
    if (room !== undefined && this.brokenRooms.has(room)) throw new Error(`${room} quebrada`);
  }
}

class FakeEpochs {
  readonly values = new Map<string, number>();
  /** Chamado logo antes de a troca ser gravada (outra instância da API no meio). */
  beforeAdvance: () => void = () => undefined;

  readonly key = (officeId: string, room: MediaRoom): string =>
    `${officeId}/${room.type === 'open' ? 'open' : room.zoneId}`;

  async current(officeId: string, room: MediaRoom): Promise<number> {
    return this.values.get(this.key(officeId, room)) ?? 0;
  }

  async advance(officeId: string, room: MediaRoom, from: number): Promise<boolean> {
    this.beforeAdvance();
    if ((await this.current(officeId, room)) !== from) return false;
    this.values.set(this.key(officeId, room), from + 1);
    return true;
  }
}

interface Settle {
  resolve: (rooms: string[]) => void;
  reject: (error: Error) => void;
}

let presence: FakePresence;
let livekit: FakeLiveKit;
let epochs: FakeEpochs;
let guard: MediaGuard;
/** O sorteio do atraso até a próxima varredura: aqui, 1 s, até o teste dizer outra coisa. */
let nextDelay: () => number;
let warnings: ReturnType<typeof vi.spyOn>;
let errors: ReturnType<typeof vi.spyOn>;

const createGuard = (prefix = PREFIX) =>
  new MediaGuard(
    testEnv({ LIVEKIT_ROOM_PREFIX: prefix }),
    livekit,
    presence,
    epochs as unknown as RoomEpochs,
    () => nextDelay(),
  );

/** Deixa passar `count` varreduras. */
const sweeps = (count: number) => vi.advanceTimersByTimeAsync(count * SECOND);

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(Logger.prototype, 'log').mockReturnValue();
  warnings = vi.spyOn(Logger.prototype, 'warn').mockReturnValue();
  errors = vi.spyOn(Logger.prototype, 'error').mockReturnValue();
  presence = new FakePresence();
  livekit = new FakeLiveKit();
  epochs = new FakeEpochs();
  nextDelay = () => SECOND;
  guard = createGuard();
  guard.onModuleInit();
});

afterEach(() => {
  guard.onModuleDestroy();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('quem pode estar em cada sala', () => {
  it('na aberta, todo mundo do escritório, mesmo quem está numa sala privada', async () => {
    presence.enter('ana', null);
    presence.enter('bruno', 'meeting-a');
    livekit.join(OPEN, 'ana', 'bruno');

    await sweeps(5);
    expect(livekit.changes()).toEqual([]);
  });

  it('na privada, só quem está na zona: os outros saem na segunda varredura', async () => {
    presence.enter('ana', 'meeting-a');
    presence.enter('bruno', null);
    livekit.join(AURORA, 'ana', 'bruno');

    await sweeps(1);
    expect(livekit.in(AURORA)).toEqual(['ana', 'bruno']);
    await sweeps(1);
    expect(livekit.in(AURORA)).toEqual(['ana']);
    expect(livekit.changes()).toEqual([`removeParticipant ${AURORA} bruno`]);
  });

  it('na aberta, quem saiu do escritório sai na segunda varredura', async () => {
    presence.enter('ana', null);
    presence.enter('carla', null, 'o2');
    livekit.join(OPEN, 'ana', 'carla');

    await sweeps(2);
    expect(livekit.in(OPEN)).toEqual(['ana']);
  });

  it('a tolerância recomeça quando a pessoa volta ao lugar', async () => {
    livekit.join(AURORA, 'ana');
    for (let round = 0; round < 3; round += 1) {
      presence.leave('ana');
      await sweeps(1);
      presence.enter('ana', 'meeting-a');
      await sweeps(1);
    }
    expect(livekit.changes()).toEqual([]);
  });

  it('lê a sala antes da presença: quem acabou de entrar no lugar nunca parece estar fora', async () => {
    livekit.join(AURORA, 'ana');
    livekit.afterListing = () => presence.enter('ana', 'meeting-a');
    for (let round = 0; round < 4; round += 1) {
      presence.leave('ana');
      await sweeps(1);
    }
    expect(livekit.changes()).toEqual([]);
  });
});

describe('quem volta com o token antigo', () => {
  /** Ana e Carla na sala; Bruno saiu dela, foi tirado e voltou. */
  async function returnAfterRemoval() {
    presence.enter('ana', 'meeting-a');
    presence.enter('bruno', null);
    livekit.join(AURORA, 'ana', 'bruno');
    await sweeps(2);
    expect(livekit.in(AURORA)).toEqual(['ana']);
    livekit.join(AURORA, 'bruno');
  }

  it('faz a sala trocar de nome na varredura seguinte, sem segunda tolerância', async () => {
    await returnAfterRemoval();
    livekit.calls.length = 0;

    await sweeps(1);
    expect(livekit.changes()).toEqual([`deleteRoom ${AURORA}`]);
    await expect(epochs.current('o1', { type: 'zone', zoneId: 'meeting-a' })).resolves.toBe(1);
    expect(warnings).toHaveBeenCalledOnce();
  });

  it('o nome antigo não serve mais: a sala reaberta com ele é apagada na hora', async () => {
    await returnAfterRemoval();
    await sweeps(1);
    livekit.join(AURORA, 'bruno');
    livekit.join(`${AURORA}#1`, 'ana');
    livekit.calls.length = 0;

    await sweeps(3);
    expect(livekit.changes()).toEqual([`deleteRoom ${AURORA}`]);
    expect(livekit.in(`${AURORA}#1`)).toEqual(['ana']);
  });

  it('a API que acabou de subir também apaga as salas de nome antigo', async () => {
    epochs.values.set('o1/meeting-a', 2);
    presence.enter('ana', 'meeting-a');
    livekit.join(AURORA, 'ana');
    livekit.join(`${AURORA}#1`, 'ana');
    livekit.join(`${AURORA}#2`, 'ana');

    await sweeps(1);
    expect([...livekit.rooms.keys()]).toEqual([`${AURORA}#2`]);
  });

  it('se o Redis perdeu a época, a sala de nome mais novo também é refeita', async () => {
    presence.enter('ana', 'meeting-a');
    livekit.join(`${AURORA}#3`, 'ana');

    await sweeps(1);
    expect(livekit.changes()).toEqual([`deleteRoom ${AURORA}#3`]);
  });

  it('vale também se a sala fechou vazia e reabriu', async () => {
    livekit.join(AURORA, 'bruno');
    await sweeps(2);
    livekit.rooms.delete(AURORA);
    await sweeps(60);
    livekit.join(AURORA, 'bruno');

    await sweeps(1);
    await expect(epochs.current('o1', { type: 'zone', zoneId: 'meeting-a' })).resolves.toBe(1);
  });

  it('esquece a remoção quando vê a pessoa no lugar certo', async () => {
    await returnAfterRemoval();
    presence.enter('bruno', 'meeting-a');
    await sweeps(1);
    presence.enter('bruno', null);
    livekit.calls.length = 0;

    await sweeps(1);
    expect(livekit.changes()).toEqual([]);
    await sweeps(1);
    expect(livekit.changes()).toEqual([`removeParticipant ${AURORA} bruno`]);
    expect(epochs.values.size).toBe(0);
  });

  it('esquece a remoção depois de 15 min: nenhum token dura tanto', async () => {
    livekit.join(AURORA, 'bruno');
    await sweeps(2);
    livekit.rooms.delete(AURORA);
    await sweeps(15 * 60);
    livekit.join(AURORA, 'bruno');
    livekit.calls.length = 0;

    await sweeps(1);
    expect(livekit.changes()).toEqual([]);
  });

  it('se outra instância já trocou o nome, não troca de novo, só apaga a antiga', async () => {
    await returnAfterRemoval();
    epochs.beforeAdvance = () => epochs.values.set('o1/meeting-a', 1);

    await sweeps(1);
    expect(epochs.values.get('o1/meeting-a')).toBe(1);
    expect(livekit.rooms.has(AURORA)).toBe(false);
  });
});

describe('ambientes que dividem o servidor', () => {
  it.each([
    ['voice:', ['office:o1:open', 'video:office:o1:open', 'outro-sistema']],
    ['', ['voice:office:o1:open', 'e2e:office:o1:zone:meeting-a', 'outro-sistema']],
  ])('com o prefixo "%s", não toca nas salas dos outros', async (prefix, names) => {
    guard.onModuleDestroy();
    guard = createGuard(prefix);
    guard.onModuleInit();
    for (const name of names) livekit.join(name, 'alguém');

    await sweeps(4);
    expect(livekit.calls.filter((call) => call !== 'listRooms')).toEqual([]);
  });
});

describe('quando algo falha', () => {
  it('sem conseguir ler a presença, não tira ninguém e registra uma vez só', async () => {
    presence.enter('ana', 'meeting-a');
    livekit.join(AURORA, 'ana', 'bruno');
    presence.failure = new Error('Redis fora do ar');
    await sweeps(5);
    expect(livekit.changes()).toEqual([]);
    expect(errors).toHaveBeenCalledOnce();

    // Quando a leitura volta, a tolerância conta do começo.
    presence.failure = null;
    await sweeps(1);
    expect(livekit.changes()).toEqual([]);
    await sweeps(1);
    expect(livekit.in(AURORA)).toEqual(['ana']);
  });

  it('LiveKit fora do ar: registra a primeira falha de cada queda, não uma por segundo', async () => {
    livekit.failure = new Error('connect ECONNREFUSED');
    await sweeps(10);
    expect(errors).toHaveBeenCalledOnce();
    expect(String(errors.mock.calls[0]?.[0])).toContain('ECONNREFUSED');

    livekit.failure = null;
    livekit.join(AURORA, 'bruno');
    await sweeps(2);
    expect(livekit.in(AURORA)).toEqual([]);

    livekit.failure = new Error('connect ECONNREFUSED');
    await sweeps(10);
    expect(errors).toHaveBeenCalledTimes(2);
  });

  it('uma sala com problema não impede as outras', async () => {
    livekit.join('test:office:o2:open', 'bruno');
    livekit.join(AURORA, 'bruno');
    livekit.brokenRooms.add('test:office:o2:open');

    await sweeps(2);
    expect(livekit.in(AURORA)).toEqual([]);
  });

  it('se a remoção falhar, tenta de novo na varredura seguinte', async () => {
    livekit.join(AURORA, 'bruno');
    await sweeps(1);
    const remove = vi.spyOn(livekit, 'removeParticipant').mockRejectedValueOnce(new Error('caiu'));
    await sweeps(1);
    expect(livekit.in(AURORA)).toEqual(['bruno']);

    await sweeps(1);
    expect(remove).toHaveBeenCalledTimes(2);
    expect(livekit.in(AURORA)).toEqual([]);
    expect(epochs.values.size).toBe(0);
  });

  it('se apagar a sala falhar depois da troca de nome, apaga na varredura seguinte', async () => {
    livekit.join(AURORA, 'bruno');
    await sweeps(2);
    livekit.join(AURORA, 'bruno');
    vi.spyOn(livekit, 'deleteRoom').mockRejectedValueOnce(new Error('caiu'));
    await sweeps(1);
    expect(livekit.rooms.has(AURORA)).toBe(true);

    await sweeps(1);
    expect(livekit.rooms.has(AURORA)).toBe(false);
    expect(epochs.values.get('o1/meeting-a')).toBe(1);
  });
});

describe('o ritmo das varreduras', () => {
  it('cada atraso vem de um sorteio novo', async () => {
    guard.onModuleDestroy();
    const drawn = [700, 1_400, 500, 1_500];
    nextDelay = () => drawn.shift() ?? 60_000;
    const list = vi.spyOn(livekit, 'listRooms');
    guard = createGuard();
    guard.onModuleInit();

    let expected = 0;
    for (const delay of [700, 1_400, 500, 1_500]) {
      await vi.advanceTimersByTimeAsync(delay - 1);
      expect(list).toHaveBeenCalledTimes(expected);
      await vi.advanceTimersByTimeAsync(1);
      expected += 1;
      expect(list).toHaveBeenCalledTimes(expected);
    }
  });

  it('o sorteio fica entre 0,5 e 1,5 s, com média de 1 s, e não é previsível', () => {
    const predictable = vi.spyOn(Math, 'random');
    const delays = Array.from({ length: 4_000 }, randomSweepDelay);

    expect(delays.every((delay) => Number.isInteger(delay))).toBe(true);
    expect(Math.min(...delays)).toBeGreaterThanOrEqual(500);
    expect(Math.min(...delays)).toBeLessThan(520);
    expect(Math.max(...delays)).toBeLessThanOrEqual(1_500);
    expect(Math.max(...delays)).toBeGreaterThan(1_480);
    const average = delays.reduce((sum, delay) => sum + delay, 0) / delays.length;
    expect(Math.abs(average - 1_000)).toBeLessThan(50);
    expect(predictable).not.toHaveBeenCalled();
  });

  it('uma varredura por vez: o atraso conta do fim dela', async () => {
    let answer: (rooms: string[]) => void = () => undefined;
    const list = vi
      .spyOn(livekit, 'listRooms')
      .mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    await sweeps(10);
    expect(list).toHaveBeenCalledOnce();

    answer([]);
    await vi.advanceTimersByTimeAsync(SECOND - 1);
    expect(list).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(1);
    expect(list).toHaveBeenCalledTimes(2);
  });

  it('a falha de uma sala não encerra a varredura enquanto outra ainda responde', async () => {
    livekit.join('test:office:o2:open', 'bruno');
    livekit.join(AURORA, 'bruno');
    const list = vi.spyOn(livekit, 'listRooms');
    vi.spyOn(livekit, 'listParticipants').mockImplementation((room) =>
      room === AURORA ? new Promise(() => undefined) : Promise.reject(new Error('quebrada')),
    );

    await sweeps(5);
    expect(list).toHaveBeenCalledOnce();
  });

  it('uma varredura que falha ainda agenda a seguinte', async () => {
    const list = vi.spyOn(livekit, 'listRooms').mockRejectedValue(new Error('caiu'));
    await sweeps(3);
    expect(list).toHaveBeenCalledTimes(3);
  });

  it('desligar o módulo cancela a varredura agendada', async () => {
    await sweeps(1);
    livekit.calls.length = 0;
    guard.onModuleDestroy();
    await sweeps(5);
    expect(livekit.calls).toEqual([]);
  });

  it.each([
    ['termina', (settle: Settle) => settle.resolve([])],
    ['falha', (settle: Settle) => settle.reject(new Error('Connection is closed.'))],
  ])('desligar no meio de uma varredura que depois %s não agenda outra', async (_label, end) => {
    let settle: Settle = { resolve: () => undefined, reject: () => undefined };
    const list = vi
      .spyOn(livekit, 'listRooms')
      .mockImplementation(() => new Promise((resolve, reject) => (settle = { resolve, reject })));
    await sweeps(1);
    guard.onModuleDestroy();
    end(settle);
    await sweeps(5);

    expect(list).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
    expect(errors).not.toHaveBeenCalled();
  });

  it('não segura o processo', () => {
    vi.useRealTimers();
    const start = vi.spyOn(globalThis, 'setTimeout');
    const other = createGuard();
    other.onModuleInit();
    expect((start.mock.results[0]?.value as NodeJS.Timeout).hasRef()).toBe(false);
    other.onModuleDestroy();
  });
});
