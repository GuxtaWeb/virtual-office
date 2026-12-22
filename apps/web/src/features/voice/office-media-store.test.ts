// @vitest-environment jsdom
import {
  DEFAULT_AVATAR,
  MEDIA_OFF,
  createDefaultOfficeMap,
  idleMove,
  mediaRoomName,
  type MediaRoom,
  type MediaState,
  type MediaTokenResponse,
  type MoveState,
  type OfficeSnapshot,
  type PlayerState,
  type TilePos,
} from '@vo/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeOfficeSession, type OfficeSession } from '@/features/realtime';
import { apiErrorFromCode, ApiError } from '@/lib/api';
import type { ConnectionOptions, LocalSource, MediaConnection } from './livekit-connection';
import { NO_DEVICES, type DeviceChoices, type LocalDevices } from './media-devices';
import { MediaError, type MediaParticipant } from './office-media';
import { OfficeMediaStore } from './office-media-store';
import { fakeVideoFeed } from './testing';

// ---------------------------------------------------------------- apoio

const map = createDefaultOfficeMap();
const OPEN: MediaRoom = { type: 'open' };
const AURORA: MediaRoom = { type: 'zone', zoneId: 'meeting-a' };
const BOREAL: MediaRoom = { type: 'zone', zoneId: 'meeting-b' };

function deferred<T = void>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

type Deferred = ReturnType<typeof deferred<void>>;

let trackCount = 0;
class FakeTrack extends EventTarget {
  readonly id = `track-${(trackCount += 1)}`;
  readyState: 'live' | 'ended' = 'live';
  constructor(readonly label: string) {
    super();
  }
  stop() {
    this.readyState = 'ended';
  }
  /** O dispositivo sumiu, ou a pessoa parou pela barra do navegador. */
  end() {
    this.readyState = 'ended';
    this.dispatchEvent(new Event('ended'));
  }
}
const asTrack = (track: FakeTrack) => track as unknown as MediaStreamTrack;

/** O que aconteceu, na ordem, com todas as conexões. */
let log: string[];
let connections: FakeConnection[];
/** Quando existe, a próxima conexão espera por ele. */
let holdConnect: Deferred | null;
let holdClose: Promise<void> | null;
/** A conexão fechada no meio termina como se tivesse dado certo. */
let lateSuccess: boolean;

class FakeConnection implements MediaConnection {
  people = new Map<string, MediaParticipant>();
  selfSpeaking = false;
  reconnecting = false;
  audioBlocked = false;
  state: 'new' | 'connecting' | 'connected' | 'closed' = 'new';
  readonly published = new Map<LocalSource, MediaStreamTrack>();
  readonly volumes = new Map<string, number | null>();
  readonly watching = new Map<string, boolean>();
  speaker: string | null;
  room = '';
  publishFailure: Error | null = null;
  readonly resumeAudio = vi.fn(async () => {
    this.audioBlocked = false;
    this.options.onChange();
  });

  constructor(readonly options: ConnectionOptions) {
    this.speaker = options.speaker;
    connections.push(this);
  }
  async connect(_url: string, token: string) {
    this.room = token;
    this.state = 'connecting';
    log.push(`connect ${token}`);
    const hold = holdConnect;
    holdConnect = null;
    await hold?.promise;
    if (this.isClosed()) {
      if (lateSuccess) return;
      throw new Error('fechada no meio');
    }
    this.state = 'connected';
  }
  private isClosed() {
    return this.state === 'closed';
  }
  async close() {
    if (this.isClosed()) return;
    this.state = 'closed';
    this.published.clear();
    log.push(`close ${this.room}`);
    await holdClose;
  }
  async publish(source: LocalSource, track: MediaStreamTrack) {
    if (this.state !== 'connected') throw new Error(`publicou em ${this.state}`);
    if (this.publishFailure) throw this.publishFailure;
    log.push(`publish ${source} ${this.room}`);
    this.published.set(source, track);
  }
  async unpublish(source: LocalSource) {
    this.published.delete(source);
  }
  listen(userId: string, volume: number | null) {
    this.volumes.set(userId, volume);
  }
  watch(userId: string, on: boolean) {
    this.watching.set(userId, on);
  }
  setSpeaker(deviceId: string | null) {
    this.speaker = deviceId;
  }

  // o teste faz o papel do LiveKit
  join(userId: string, feeds: Partial<MediaParticipant> = {}) {
    this.people = new Map(this.people).set(userId, {
      userId,
      mic: true,
      speaking: false,
      camera: null,
      screen: null,
      ...feeds,
    });
    this.options.onChange();
  }
  drop(cause: 'duplicate' | 'other' = 'other') {
    this.options.onDropped(cause);
  }
}

class FakeDevices implements LocalDevices {
  lists = NO_DEVICES;
  choices: DeviceChoices = { microphone: null, speaker: null, camera: null };
  failure: MediaError | null = null;
  hold: Deferred | null = null;
  readonly opened: FakeTrack[] = [];
  private listener: () => void = () => undefined;

  private async open(label: string) {
    await this.hold?.promise;
    if (this.failure) throw this.failure;
    const track = new FakeTrack(label);
    this.opened.push(track);
    return asTrack(track);
  }
  openMicrophone = vi.fn((id: string | null) => this.open(`mic:${id}`));
  openCamera = vi.fn((id: string | null) => this.open(`camera:${id}`));
  openScreen = vi.fn(async () => ({
    video: await this.open('screen'),
    audio: await this.open('screenAudio'),
  }));
  list = async () => this.lists;
  onChange(listener: () => void) {
    this.listener = listener;
    return () => (this.listener = () => undefined);
  }
  loadChoices = () => this.choices;
  saveChoices = (choices: DeviceChoices) => void (this.choices = choices);
  plug(lists: Partial<LocalDevices['list'] extends () => Promise<infer L> ? L : never>) {
    this.lists = { ...this.lists, ...lists };
    this.listener();
  }
}

function player(userId: string, at: TilePos, media: MediaState = MEDIA_OFF): PlayerState {
  return {
    userId,
    displayName: userId,
    avatar: DEFAULT_AVATAR,
    role: 'MEMBER',
    move: idleMove(at, 0),
    connected: true,
    media,
  };
}

const snapshot: OfficeSnapshot = {
  office: { id: 'o1', name: 'Escritório' },
  mapVersion: 1,
  map,
  selfUserId: 'ana',
  players: [],
  lockedZoneIds: [],
  serverTime: 0,
};

let session: OfficeSession;
let setMediaState: ReturnType<typeof vi.fn<(state: MediaState) => Promise<void>>>;
let requestToken: ReturnType<
  typeof vi.fn<(officeId: string, room: MediaRoom) => Promise<MediaTokenResponse>>
>;
let devices: FakeDevices;
let store: OfficeMediaStore;

const flush = () => vi.advanceTimersByTimeAsync(0);
const media = () => store.getMedia();
const last = () => connections.at(-1)!;
const alive = () => connections.filter((c) => c.state === 'connected' || c.state === 'connecting');

function update(patch: Partial<OfficeSession>) {
  session = { ...session, ...patch };
  store.update(session);
}
const walkTo = (zoneId: string | null) => update({ selfZoneId: zoneId });
function place(userId: string, at: TilePos | MoveState) {
  const move = 'path' in at ? at : idleMove(at, 0);
  const current = session.players.get(userId) ?? player(userId, { x: 0, y: 0 });
  update({ players: new Map(session.players).set(userId, { ...current, move }) });
}
async function enter(zoneId: string | null = null) {
  store.start();
  walkTo(zoneId);
  await flush();
}

beforeEach(() => {
  vi.useFakeTimers();
  log = [];
  connections = [];
  holdConnect = null;
  holdClose = null;
  lateSuccess = false;
  setMediaState = vi.fn(async () => undefined);
  session = createFakeOfficeSession({
    snapshot,
    selfUserId: 'ana',
    players: new Map([['ana', player('ana', { x: 10, y: 10 })]]),
    serverNow: () => Date.now(),
    setMediaState,
  });
  // O "token" é o nome da sala, para o teste ler onde cada conexão entrou.
  requestToken = vi.fn(async (officeId, room) => ({
    url: 'ws://livekit',
    token: mediaRoomName(officeId, room),
    roomName: '',
  }));
  devices = new FakeDevices();
  store = new OfficeMediaStore({
    requestToken: (...args) => requestToken(...args),
    createConnection: (options) => new FakeConnection(options),
    devices,
  });
});
afterEach(() => {
  store.stop();
  vi.useRealTimers();
});

// ---------------------------------------------------------------- testes

describe('em que sala ficar', () => {
  it('fora de sala privada, na aberta; zona aberta não muda nada', async () => {
    await enter();
    expect(media()).toMatchObject({ status: 'connected', room: OPEN });
    expect(last().options.subscribeAll).toBe(false);

    walkTo('reception');
    await flush();
    expect(log).toEqual(['connect office:o1:open']);
  });

  it('na sala privada, sai da aberta antes de pedir o token da outra', async () => {
    await enter();
    const closing = deferred<void>();
    holdClose = closing.promise;
    walkTo('meeting-a');
    expect(media()).toMatchObject({ status: 'connecting', room: AURORA });
    await flush();
    expect(log).toEqual(['connect office:o1:open', 'close office:o1:open']);
    expect(requestToken).toHaveBeenCalledTimes(1);

    closing.resolve();
    await flush();
    expect(requestToken).toHaveBeenLastCalledWith('o1', AURORA);
    expect(media()).toMatchObject({ status: 'connected', room: AURORA });
    expect(last().options.subscribeAll).toBe(true);
  });

  it('uma saída que não termina não prende a pessoa fora da sala nova', async () => {
    await enter();
    holdClose = new Promise(() => undefined);
    walkTo('meeting-a');
    await vi.advanceTimersByTimeAsync(3_000);
    expect(media()).toMatchObject({ status: 'connected', room: AURORA });
  });

  it('durante a reconexão da sessão, continua na sala; substituída, solta tudo', async () => {
    await enter('meeting-a');
    await media().setMic(true);
    await media().setCamera(true);
    update({ status: 'reconnecting' });
    await flush();
    expect(alive()).toHaveLength(1);

    update({ status: 'replaced' });
    await flush();
    expect(alive()).toEqual([]);
    expect(media()).toMatchObject({ status: 'idle', room: null });
    expect(media().self).toMatchObject({ mic: false, camera: null });
    expect(devices.opened.every((track) => track.readyState === 'ended')).toBe(true);
  });

  it('antes de entrar no escritório não há sala, e ligar o microfone explica', async () => {
    store.start();
    update({ status: 'connecting', snapshot: null });
    await flush();
    expect(media()).toMatchObject({ status: 'idle', room: null });
    await expect(media().setMic(true)).rejects.toMatchObject({ code: 'unavailable' });
    expect(devices.openMicrophone).not.toHaveBeenCalled();
  });

  it('aguenta start → stop → start do React StrictMode, com uma conexão só', async () => {
    store.start();
    store.update(session);
    store.stop();
    store.start();
    store.update(session);
    await flush();
    expect(alive()).toHaveLength(1);
    expect(media().status).toBe('connected');

    store.stop();
    await flush();
    expect(alive()).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('entrar e sair depressa: vale o último destino', () => {
  /** Uma conexão viva, na sala certa, e o microfone nunca publicado em outra. */
  function expectOnlyIn(room: MediaRoom) {
    const name = mediaRoomName('o1', room);
    expect(alive().map((c) => [c.room, c.state])).toEqual([[name, 'connected']]);
    expect([...last().published.keys()]).toEqual(['mic']);
    expect(media()).toMatchObject({ status: 'connected', room, self: { mic: true } });
  }
  const publishedIn = () => log.filter((entry) => entry.startsWith('publish'));

  beforeEach(async () => {
    await enter();
    await media().setMic(true);
    log.length = 0;
  });

  it('saiu antes de o token chegar', async () => {
    const token = deferred<MediaTokenResponse>();
    requestToken.mockImplementationOnce(() => token.promise);
    walkTo('meeting-a');
    await flush();
    walkTo(null);
    await flush();
    token.resolve({ url: '', token: 'office:o1:zone:meeting-a', roomName: '' });
    await flush();

    expectOnlyIn(OPEN);
    expect(log.some((entry) => entry.startsWith('connect office:o1:zone'))).toBe(false);
  });

  it.each([false, true])(
    'saiu entre o token e o fim da conexão (que termina bem: %s)',
    async (ok) => {
      lateSuccess = ok;
      const connecting = (holdConnect = deferred<void>());
      walkTo('meeting-a');
      await flush();
      expect(last().state).toBe('connecting');
      walkTo(null);
      await flush();
      connecting.resolve();
      await flush();

      expectOnlyIn(OPEN);
      expect(publishedIn()).toEqual(['publish mic office:o1:open']);
    },
  );

  it('A → B → A, com a primeira resposta chegando por último', async () => {
    const first = deferred<MediaTokenResponse>();
    requestToken.mockImplementationOnce(() => first.promise);
    walkTo('meeting-a');
    await flush();
    walkTo('meeting-b');
    walkTo('meeting-a');
    await flush();
    first.resolve({ url: '', token: 'office:o1:zone:meeting-a', roomName: '' });
    await flush();

    expectOnlyIn(AURORA);
    expect(publishedIn()).toEqual(['publish mic office:o1:zone:meeting-a']);
    expect(requestToken.mock.calls.map(([, room]) => room)).not.toContainEqual(BOREAL);
  });

  it('uma falha atrasada da sala antiga não derruba a nova', async () => {
    const token = deferred<MediaTokenResponse>();
    requestToken.mockImplementationOnce(() => token.promise);
    walkTo('meeting-a');
    await flush();
    const old = connections[0]!;
    walkTo(null);
    await flush();
    token.reject(new ApiError(0, 'INTERNAL', 'rede'));
    old.drop();
    old.options.onChange();
    await vi.advanceTimersByTimeAsync(20_000);
    expectOnlyIn(OPEN);
    expect(connections).toHaveLength(2);
  });
});

describe('quando não conecta', () => {
  it.each(['NOT_IN_ZONE', 'NOT_IN_OFFICE'] as const)(
    '%s (relógios desencontrados na porta): tenta em 300 ms, sem alarme',
    async (code) => {
      requestToken.mockRejectedValueOnce(apiErrorFromCode(code, 'ainda não'));
      await enter('meeting-a');
      expect(media().status).toBe('connecting');
      await vi.advanceTimersByTimeAsync(299);
      expect(requestToken).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1);
      expect(media().status).toBe('connected');
    },
  );

  it('não insiste numa sala de onde a pessoa já saiu', async () => {
    requestToken.mockRejectedValueOnce(apiErrorFromCode('NOT_IN_ZONE', 'ainda não'));
    await enter('meeting-a');
    walkTo(null);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(requestToken.mock.calls.map(([, room]) => room)).toEqual([AURORA, OPEN]);
  });

  it('outra falha: avisa e tenta em 1, 2, 4, 8 e depois a cada 10 s, até voltar', async () => {
    requestToken.mockRejectedValue(new ApiError(0, 'INTERNAL', 'rede'));
    await enter();
    expect(media().status).toBe('unavailable');

    let calls = 1;
    for (const seconds of [1, 2, 4, 8, 10, 10]) {
      await vi.advanceTimersByTimeAsync(seconds * 1_000 - 1);
      expect(requestToken).toHaveBeenCalledTimes(calls);
      await vi.advanceTimersByTimeAsync(1);
      expect(requestToken).toHaveBeenCalledTimes((calls += 1));
      expect(media().status).toBe('unavailable');
    }
    requestToken.mockResolvedValue({ url: '', token: 'office:o1:open', roomName: '' });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(media().status).toBe('connected');
  });

  it('LiveKit fora: o microfone ligado fica guardado e volta com a conexão', async () => {
    holdConnect = deferred<void>();
    holdConnect.reject(new Error('sem LiveKit'));
    await enter();
    expect(media().status).toBe('unavailable');
    await media().setMic(true);
    expect(media().self.mic).toBe(true);

    await vi.advanceTimersByTimeAsync(1_000);
    expect(media().status).toBe('connected');
    expect(last().published.has('mic')).toBe(true);
  });

  it('queda sem ninguém pedir: outro token na hora, com o que estava ligado', async () => {
    await enter('meeting-a');
    await media().setMic(true);
    await media().setScreen(true);
    await vi.advanceTimersByTimeAsync(60_000);
    const mic = last().published.get('mic');
    last().drop();
    expect(media()).toMatchObject({ status: 'reconnecting', self: { mic: true } });
    expect(media().self.screen).not.toBeNull();
    await flush();

    expect(alive()).toHaveLength(1);
    expect(connections).toHaveLength(2);
    expect(last().published.get('mic')).toBe(mic);
    expect([...last().published.keys()].sort()).toEqual(['mic', 'screen', 'screenAudio']);
    expect(devices.openMicrophone).toHaveBeenCalledOnce();
  });

  it('se cada conexão cai logo depois de entrar, espera cada vez mais', async () => {
    await enter();
    for (const seconds of [1, 2, 4]) {
      const before = connections.length;
      last().drop();
      await vi.advanceTimersByTimeAsync(seconds * 1_000 - 1);
      expect(connections).toHaveLength(before);
      await vi.advanceTimersByTimeAsync(1);
      expect(connections).toHaveLength(before + 1);
    }
  });

  it('uma conexão que durou zera a contagem de falhas', async () => {
    await enter();
    for (const seconds of [1, 2, 4]) {
      last().drop();
      await vi.advanceTimersByTimeAsync(seconds * 1_000);
    }
    await vi.advanceTimersByTimeAsync(60_000);
    requestToken.mockRejectedValueOnce(new ApiError(0, 'INTERNAL', 'rede'));
    last().drop();
    await flush();
    expect(media().status).toBe('unavailable');
    await vi.advanceTimersByTimeAsync(1_000);
    expect(media().status).toBe('connected');
  });

  it('a mesma conta em outra conexão: espera 10 s, para não ficarem se derrubando', async () => {
    await enter();
    await vi.advanceTimersByTimeAsync(60_000);
    last().drop('duplicate');
    expect(media().status).toBe('unavailable');
    await vi.advanceTimersByTimeAsync(9_999);
    expect(connections).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(media().status).toBe('connected');
  });

  it('a conexão que se refaz sozinha aparece como reconectando', async () => {
    await enter();
    last().reconnecting = true;
    last().options.onChange();
    expect(media().status).toBe('reconnecting');
    last().reconnecting = false;
    last().options.onChange();
    expect(media().status).toBe('connected');
  });
});

describe('área aberta', () => {
  beforeEach(async () => {
    await enter();
    last().join('bruno');
  });

  it.each([
    [11, 1, true],
    [14.5, 0.5, false],
    [17, 0, false],
    [18.5, null, false],
  ])('Bruno em x=%f: volume %s, câmera %s', async (x, volume, camera) => {
    place('bruno', { x, y: 10 });
    await vi.advanceTimersByTimeAsync(100);
    const heard = last().volumes.get('bruno');
    if (volume === null) expect(heard).toBeNull();
    else expect(heard).toBeCloseTo(volume, 10);
    expect(last().watching.get('bruno')).toBe(camera);
  });

  it('acompanha quem anda, de 100 em 100 ms, com folga para soltar', async () => {
    // De x=17,5 para longe, 4 tiles por segundo.
    const path = Array.from({ length: 4 }, (_, i) => ({ x: 18 + i, y: 10 }));
    place('bruno', { from: { x: 17, y: 10 }, path, startedAt: Date.now(), direction: 'SE' });
    const heard: (number | null | undefined)[] = [];
    for (let i = 0; i < 6; i += 1) {
      await vi.advanceTimersByTimeAsync(100);
      heard.push(last().volumes.get('bruno'));
    }
    // Aos 500 ms está a 9 tiles; só depois disso é solto.
    expect(heard).toEqual([0, 0, 0, 0, 0, null]);
  });

  it('quem a sessão não mostra não é ouvido', async () => {
    last().join('fantasma');
    await vi.advanceTimersByTimeAsync(100);
    expect(last().volumes.get('fantasma') ?? null).toBeNull();
    expect(last().watching.get('fantasma') ?? false).toBe(false);
  });

  it('andar por perto não refaz o estado do React', async () => {
    place('bruno', { x: 12, y: 10 });
    await vi.advanceTimersByTimeAsync(100);
    const changed = vi.fn();
    store.subscribe(changed);
    const before = media();
    for (let x = 12; x < 16; x += 0.5) {
      place('bruno', { x, y: 10 });
      await vi.advanceTimersByTimeAsync(100);
    }
    expect(changed).not.toHaveBeenCalled();
    expect(media()).toBe(before);
  });

  it('na sala privada a distância não conta', async () => {
    walkTo('meeting-a');
    await flush();
    last().join('bruno');
    place('bruno', { x: 30, y: 1 });
    await vi.advanceTimersByTimeAsync(500);
    expect(last().volumes.size).toBe(0);
  });
});

describe('quem está na sala', () => {
  it('mostra os outros e só muda o objeto de quem mudou', async () => {
    await enter('meeting-a');
    const feed = fakeVideoFeed('cam-bruno');
    last().join('bruno', { camera: feed });
    last().join('carla');
    const [bruno, carla] = ['bruno', 'carla'].map((id) => media().others.get(id));
    expect(bruno).toMatchObject({ userId: 'bruno', mic: true, camera: feed });

    last().join('bruno', { camera: feed });
    expect(media().others.get('bruno')).toBe(bruno);
    const before = media();
    last().options.onChange();
    expect(media()).toBe(before);
    last().join('carla', { speaking: true });
    expect(media().others.get('bruno')).toBe(bruno);
    expect(media().others.get('carla')).not.toBe(carla);

    walkTo(null);
    expect(media().others.size).toBe(0);
  });

  it('o próprio "falando" só vale com o microfone ligado', async () => {
    await enter();
    last().selfSpeaking = true;
    last().options.onChange();
    expect(media().self.speaking).toBe(false);
    await media().setMic(true);
    expect(media().self.speaking).toBe(true);
  });
});

describe('microfone e câmera', () => {
  it('desligar solta o dispositivo e para de transmitir', async () => {
    await enter();
    await media().setMic(true);
    await media().setCamera(true);
    expect(media().self.camera?.id).toBeTruthy();
    expect([...last().published.keys()]).toEqual(['mic', 'camera']);

    await media().setMic(false);
    await media().setCamera(false);
    expect(media().self).toMatchObject({ mic: false, camera: null });
    expect(last().published.size).toBe(0);
    expect(devices.opened.map((track) => track.readyState)).toEqual(['ended', 'ended']);
  });

  it('dois cliques seguidos abrem o microfone uma vez só', async () => {
    await enter();
    await Promise.all([media().setMic(true), media().setMic(true)]);
    await media().setMic(true);
    expect(devices.openMicrophone).toHaveBeenCalledOnce();
  });

  it('desistiu enquanto o navegador ainda perguntava: solta o que chegar', async () => {
    await enter();
    const prompt = (devices.hold = deferred<void>());
    const turningOn = media().setMic(true);
    await media().setMic(false);
    prompt.resolve();
    await turningOn;
    expect(media().self.mic).toBe(false);
    expect(devices.opened[0]?.readyState).toBe('ended');
    expect(last().published.size).toBe(0);
  });

  it('negado: o erro chega a quem clicou, e o resto segue igual', async () => {
    await enter();
    devices.failure = new MediaError('denied', 'Libere o microfone.');
    await expect(media().setMic(true)).rejects.toMatchObject({ code: 'denied' });
    expect(media()).toMatchObject({ status: 'connected', self: { mic: false } });

    devices.failure = null;
    await media().setMic(true);
    expect(media().self.mic).toBe(true);
  });

  it('o LiveKit recusou a publicação: desliga e avisa', async () => {
    await enter();
    last().publishFailure = new Error('insufficient permissions');
    await expect(media().setMic(true)).rejects.toMatchObject({ code: 'unavailable' });
    expect(media().self.mic).toBe(false);
    expect(devices.opened[0]?.readyState).toBe('ended');
  });

  it('o microfone foi arrancado: volta com o padrão, sem a pessoa fazer nada', async () => {
    await enter();
    await media().setMic(true);
    devices.opened[0]!.end();
    await flush();
    expect(media().self.mic).toBe(true);
    expect(last().published.get('mic')).toBe(devices.opened[1]);
  });

  it('sem outro microfone para voltar, fica desligado', async () => {
    await enter();
    await media().setMic(true);
    devices.failure = new MediaError('not-found', 'Nenhum microfone.');
    devices.opened[0]!.end();
    await flush();
    expect(media().self.mic).toBe(false);
    expect(last().published.size).toBe(0);
  });

  it('ao voltar para uma conexão, uma faixa que morreu no caminho é reaberta', async () => {
    await enter();
    await media().setMic(true);
    devices.opened[0]!.stop();
    walkTo('meeting-a');
    await flush();
    expect(last().published.get('mic')).toBe(devices.opened[1]);
    expect(media().self.mic).toBe(true);
  });
});

describe('tela', () => {
  it('fora de sala privada, nem abre a janela de escolha', async () => {
    await enter();
    await expect(media().setScreen(true)).rejects.toMatchObject({ code: 'not-here' });
    expect(devices.openScreen).not.toHaveBeenCalled();
  });

  it('transmite imagem e som, e para com os dois', async () => {
    await enter('meeting-a');
    await media().setScreen(true);
    expect([...last().published.keys()]).toEqual(['screen', 'screenAudio']);
    await media().setScreen(false);
    expect(media().self.screen).toBeNull();
    expect(last().published.size).toBe(0);
    expect(devices.opened.every((track) => track.readyState === 'ended')).toBe(true);
  });

  it('parada pela barra do navegador: some e avisa o servidor', async () => {
    await enter('meeting-a');
    await media().setScreen(true);
    await flush();
    devices.opened[0]!.end();
    await flush();
    expect(media().self.screen).toBeNull();
    expect(last().published.size).toBe(0);
    expect(devices.opened[1]?.readyState).toBe('ended');
    expect(setMediaState).toHaveBeenLastCalledWith(MEDIA_OFF);
  });

  it('não acompanha a pessoa para fora da sala; o microfone, sim', async () => {
    await enter('meeting-a');
    await media().setMic(true);
    await media().setScreen(true);
    walkTo(null);
    expect(media().self).toMatchObject({ mic: true, screen: null });
    await flush();
    expect([...last().published.keys()]).toEqual(['mic']);
    expect(devices.opened.map((track) => track.readyState)).toEqual(['live', 'ended', 'ended']);
  });

  it('escolhida depois de sair da sala: é solta, sem transmitir', async () => {
    await enter('meeting-a');
    const picker = (devices.hold = deferred<void>());
    const sharing = media().setScreen(true);
    const refused = expect(sharing).rejects.toMatchObject({ code: 'not-here' });
    walkTo(null);
    picker.resolve();
    await refused;
    await flush();
    expect(media().self.screen).toBeNull();
    expect(devices.opened.every((track) => track.readyState === 'ended')).toBe(true);
    expect(log.some((entry) => entry.startsWith('publish'))).toBe(false);
  });
});

describe('media:state', () => {
  const ON: MediaState = { mic: true, camera: false, screen: false };

  it('sai quando algo é ligado ou desligado, e só então', async () => {
    await enter();
    expect(setMediaState).not.toHaveBeenCalled();
    await media().setMic(true);
    await flush();
    expect(setMediaState.mock.calls).toEqual([[ON]]);
    last().selfSpeaking = true;
    last().options.onChange();
    walkTo('meeting-a');
    await flush();
    expect(setMediaState).toHaveBeenCalledOnce();
  });

  it('um envio por vez, valendo o último', async () => {
    await enter();
    const first = deferred<void>();
    setMediaState.mockImplementationOnce(() => first.promise);
    await media().setMic(true);
    await media().setCamera(true);
    await media().setMic(false);
    expect(setMediaState).toHaveBeenCalledOnce();
    first.resolve();
    await flush();
    expect(setMediaState.mock.calls.at(-1)).toEqual([{ mic: false, camera: true, screen: false }]);
    expect(setMediaState).toHaveBeenCalledTimes(2);
  });

  it('F5 com o microfone ligado: o servidor ainda acha que está, e é corrigido', async () => {
    update({ players: new Map([['ana', player('ana', { x: 1, y: 1 }, ON)]]) });
    await enter();
    expect(setMediaState.mock.calls).toEqual([[MEDIA_OFF]]);
  });

  it('depois de reconectar, reenvia só se o servidor estiver diferente', async () => {
    await enter();
    await media().setMic(true);
    update({ players: new Map([['ana', player('ana', { x: 1, y: 1 }, ON)]]) });
    update({ status: 'reconnecting' });
    update({ status: 'joined' });
    await flush();
    expect(setMediaState).toHaveBeenCalledOnce();

    update({ status: 'reconnecting' });
    update({ status: 'joined', players: new Map([['ana', player('ana', { x: 1, y: 1 })]]) });
    await flush();
    expect(setMediaState.mock.calls).toEqual([[ON], [ON]]);
  });

  it('sem sessão, espera; se falhar, tenta de novo', async () => {
    await enter();
    update({ status: 'reconnecting' });
    await media().setMic(true);
    await flush();
    expect(setMediaState).not.toHaveBeenCalled();

    setMediaState.mockRejectedValueOnce(apiErrorFromCode('INTERNAL', 'falhou'));
    update({ status: 'joined' });
    await flush();
    expect(setMediaState).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(setMediaState.mock.calls).toEqual([[ON], [ON]]);
  });
});

describe('som bloqueado pelo navegador', () => {
  beforeEach(async () => {
    await enter();
    last().audioBlocked = true;
    last().options.onChange();
  });

  it('aparece no estado, e resumeAudio libera', async () => {
    expect(media().audioBlocked).toBe(true);
    await media().resumeAudio();
    expect(media().audioBlocked).toBe(false);
  });

  it.each(['pointerdown', 'keydown'])(
    'o primeiro %s em qualquer lugar também libera',
    async (type) => {
      document.dispatchEvent(new Event(type));
      await flush();
      expect(media().audioBlocked).toBe(false);
      document.dispatchEvent(new Event(type));
      expect(last().resumeAudio).toHaveBeenCalledOnce();
    },
  );

  it('se o navegador ainda recusar, continua oferecendo', async () => {
    last().resumeAudio.mockRejectedValueOnce(new Error('NotAllowedError'));
    await expect(media().resumeAudio()).resolves.toBeUndefined();
    expect(media().audioBlocked).toBe(true);
  });
});

describe('dispositivos', () => {
  const mics = [
    { id: 'mic-1', label: 'Fone' },
    { id: 'mic-2', label: 'Webcam' },
  ];

  it('a lista chega depois da permissão', async () => {
    await enter();
    expect(media().devices).toEqual(NO_DEVICES);
    devices.lists = { ...NO_DEVICES, microphone: mics };
    await media().setMic(true);
    await flush();
    expect(media().devices.microphone).toEqual(mics);
  });

  it('usa o que ficou guardado da última visita', async () => {
    devices.choices = { microphone: 'mic-2', speaker: 'out-1', camera: null };
    await enter();
    expect(media().selectedDevices).toEqual(devices.choices);
    expect(last().options.speaker).toBe('out-1');
    await media().setMic(true);
    expect(devices.openMicrophone).toHaveBeenCalledWith('mic-2');
  });

  it('trocar com o microfone ligado troca a transmissão e solta o antigo', async () => {
    await enter();
    await media().setMic(true);
    await media().selectDevice('microphone', 'mic-2');
    expect(last().published.get('mic')).toBe(devices.opened[1]);
    expect(devices.opened.map((t) => [t.label, t.readyState])).toEqual([
      ['mic:null', 'ended'],
      ['mic:mic-2', 'live'],
    ]);
    expect(media().selectedDevices.microphone).toBe('mic-2');
    expect(devices.choices.microphone).toBe('mic-2');
  });

  it('se o novo não abrir, continua com o antigo e avisa', async () => {
    await enter();
    await media().setMic(true);
    devices.failure = new MediaError('in-use', 'Em uso.');
    await expect(media().selectDevice('microphone', 'mic-2')).rejects.toMatchObject({
      code: 'in-use',
    });
    expect(media().selectedDevices.microphone).toBeNull();
    expect(devices.opened[0]?.readyState).toBe('live');
  });

  it('alto-falante vale na hora e nas próximas salas; vazio volta ao padrão', async () => {
    await enter();
    await media().selectDevice('speaker', 'out-1');
    expect(last().speaker).toBe('out-1');
    walkTo('meeting-a');
    await flush();
    expect(last().options.speaker).toBe('out-1');
    await media().selectDevice('speaker', '');
    expect(media().selectedDevices.speaker).toBeNull();
    expect(last().speaker).toBeNull();
  });

  it('se o escolhido sumir, volta para o padrão', async () => {
    devices.choices = { microphone: 'mic-2', speaker: 'out-1', camera: 'cam-1' };
    await enter();
    devices.plug({ microphone: [mics[0]!], speaker: [{ id: 'out-2', label: 'Caixa' }] });
    await flush();
    // Da câmera ainda não há lista (sem permissão), então nada se sabe dela.
    expect(media().selectedDevices).toEqual({ microphone: null, speaker: null, camera: 'cam-1' });
    expect(devices.choices).toEqual({ microphone: null, speaker: null, camera: 'cam-1' });
    expect(last().speaker).toBeNull();
  });
});
