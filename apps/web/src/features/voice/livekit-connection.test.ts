// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createLiveKitConnection, type ConnectionOptions } from './livekit-connection';

// ---------------------------------------------------------------- um livekit-client de brinquedo

type Listener = (...args: unknown[]) => void;
class Emitter {
  private readonly listeners = new Map<string, Listener[]>();
  on(event: string, listener: Listener) {
    this.listeners.set(event, [...(this.listeners.get(event) ?? []), listener]);
    return this;
  }
  emit(event: string, ...args: unknown[]) {
    for (const listener of this.listeners.get(event) ?? []) listener(...args);
  }
}

class FakeRemoteTrack {
  readonly attachedElements: HTMLMediaElement[] = [];
  private volume: number | undefined;
  constructor(readonly kind: 'audio' | 'video') {}
  setVolume(volume: number) {
    this.volume = volume;
    for (const element of this.attachedElements) element.volume = volume;
  }
  attach(element: HTMLMediaElement) {
    this.attachedElements.push(element);
    if (this.volume !== undefined) element.volume = this.volume;
    return element;
  }
  detach(element: HTMLMediaElement) {
    this.attachedElements.splice(this.attachedElements.indexOf(element), 1);
    return element;
  }
}

class FakePublication {
  isDesired: boolean;
  isMuted = false;
  track: FakeRemoteTrack | undefined;
  constructor(
    readonly trackSid: string,
    readonly source: string,
    autoSubscribe: boolean,
  ) {
    this.isDesired = autoSubscribe;
  }
  setSubscribed = vi.fn((on: boolean) => void (this.isDesired = on));
}

class FakeParticipant {
  isSpeaking = false;
  readonly trackPublications = new Map<string, FakePublication>();
  constructor(readonly identity: string) {}
  getTrackPublication(source: string) {
    return [...this.trackPublications.values()].find((pub) => pub.source === source);
  }
}

let rooms: FakeRoom[];
let connectGate: Promise<void>;
class FakeRoom extends Emitter {
  readonly remoteParticipants = new Map<string, FakeParticipant>();
  readonly localTracks = new Set<{ replaceTrack: ReturnType<typeof vi.fn> }>();
  canPlaybackAudio = true;
  autoSubscribe = true;
  readonly localParticipant = {
    isSpeaking: false,
    publishTrack: vi.fn(async (mediaTrack: unknown, options: { source: string }) => {
      const track = { mediaTrack, replaceTrack: vi.fn(async () => undefined) };
      this.localTracks.add(track);
      return { track, source: options.source };
    }),
    unpublishTrack: vi.fn(
      async (track: { replaceTrack: ReturnType<typeof vi.fn> }, stop?: boolean) => {
        this.localTracks.delete(track);
        return stop;
      },
    ),
  };
  connect = vi.fn(async (_url: string, _token: string, options: { autoSubscribe: boolean }) => {
    this.autoSubscribe = options.autoSubscribe;
    await connectGate;
  });
  disconnect = vi.fn(async (_stopTracks?: boolean) => this.emit('disconnected', 1));
  dispose = vi.fn(async () => undefined);
  startAudio = vi.fn(async () => undefined);
  constructor(readonly options: Record<string, unknown>) {
    super();
    rooms.push(this);
  }

  /** Alguém liga algo; a faixa chega se estiver assinada. */
  publish(userId: string, source: string, sid = `${userId}-${source}`) {
    const person = this.remoteParticipants.get(userId) ?? new FakeParticipant(userId);
    this.remoteParticipants.set(userId, person);
    const pub = new FakePublication(sid, source, this.autoSubscribe);
    person.trackPublications.set(sid, pub);
    this.emit('trackPublished', pub, person);
    return pub;
  }
  deliver(userId: string, pub: FakePublication) {
    const track = new FakeRemoteTrack(/microphone|audio/.test(pub.source) ? 'audio' : 'video');
    pub.track = track;
    this.emit('trackSubscribed', track, pub, this.remoteParticipants.get(userId));
    return track;
  }
  undeliver(userId: string, pub: FakePublication) {
    const { track } = pub;
    pub.track = undefined;
    this.emit('trackUnsubscribed', track, pub, this.remoteParticipants.get(userId));
  }
}

vi.mock('livekit-client', () => ({
  Room: class {
    constructor(options: Record<string, unknown>) {
      return new FakeRoom(options);
    }
  },
  RoomEvent: new Proxy({}, { get: (_t, name: string) => name[0]!.toLowerCase() + name.slice(1) }),
  DisconnectReason: { DUPLICATE_IDENTITY: 2, PARTICIPANT_REMOVED: 4 },
  Track: {
    Source: {
      Microphone: 'microphone',
      Camera: 'camera',
      ScreenShare: 'screen_share',
      ScreenShareAudio: 'screen_share_audio',
    },
    Kind: { Audio: 'audio', Video: 'video' },
  },
  setLogLevel: () => undefined,
}));

// ---------------------------------------------------------------- testes

let onChange: ReturnType<typeof vi.fn<() => void>>;
let onDropped: ReturnType<typeof vi.fn<ConnectionOptions['onDropped']>>;
const sounds = () => [...document.querySelectorAll<HTMLAudioElement>('audio[data-voice-user]')];
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const mediaTrack = (id: string) => ({ id }) as MediaStreamTrack;

async function open(overrides: Partial<ConnectionOptions> = {}) {
  const connection = createLiveKitConnection({
    subscribeAll: false,
    speaker: null,
    onChange,
    onDropped,
    ...overrides,
  });
  await connection.connect('ws://livekit', 'token');
  return { connection, room: rooms.at(-1)! };
}

beforeEach(() => {
  rooms = [];
  connectGate = Promise.resolve();
  onChange = vi.fn<() => void>();
  onDropped = vi.fn<ConnectionOptions['onDropped']>();
});
afterEach(() => {
  document.body.replaceChildren();
});

describe('som na área aberta', () => {
  it('nada é assinado até alguém mandar ouvir; aí o som entra na página com o volume certo', async () => {
    const { connection, room } = await open();
    const pub = room.publish('bruno', 'microphone');
    expect(room.connect.mock.calls[0]?.[2]).toMatchObject({ autoSubscribe: false });
    expect(pub.isDesired).toBe(false);

    connection.listen('bruno', 0.4);
    expect(pub.isDesired).toBe(true);
    room.deliver('bruno', pub);
    expect(sounds().map((el) => [el.dataset.voiceUser, el.volume])).toEqual([['bruno', 0.4]]);
  });

  it('mudar o volume não assina de novo nem avisa mudança', async () => {
    const { connection, room } = await open();
    const pub = room.publish('bruno', 'microphone');
    connection.listen('bruno', 0.4);
    room.deliver('bruno', pub);
    await settle();
    onChange.mockClear();
    connection.listen('bruno', 0.9);
    await settle();
    expect(sounds()[0]?.volume).toBe(0.9);
    expect(pub.setSubscribed).toHaveBeenCalledOnce();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('parar de ouvir cala na hora, sem esperar o servidor; ouvir de novo traz de volta', async () => {
    const { connection, room } = await open();
    const pub = room.publish('bruno', 'microphone');
    connection.listen('bruno', 1);
    room.deliver('bruno', pub);
    connection.listen('bruno', null);
    expect(sounds()).toEqual([]);
    expect(pub.isDesired).toBe(false);

    connection.listen('bruno', 0.2);
    expect(sounds().map((el) => el.volume)).toEqual([0.2]);
  });

  it('vale para o que a pessoa ligar depois', async () => {
    const { connection, room } = await open();
    room.publish('bruno', 'camera');
    connection.listen('bruno', 0.7);
    const pub = room.publish('bruno', 'microphone');
    expect(pub.isDesired).toBe(true);
    room.deliver('bruno', pub);
    expect(sounds()[0]?.volume).toBe(0.7);
  });
});

describe('sala privada', () => {
  it('ouve todos com volume 1, inclusive o som da tela', async () => {
    const { room } = await open({ subscribeAll: true });
    room.deliver('bruno', room.publish('bruno', 'microphone'));
    room.deliver('bruno', room.publish('bruno', 'screen_share_audio'));
    expect(sounds().map((el) => [el.dataset.voiceUser, el.volume])).toEqual([
      ['bruno', 1],
      ['bruno', 1],
    ]);
  });

  it('o som sai da página quando a assinatura acaba e quando a conexão fecha', async () => {
    const { connection, room } = await open({ subscribeAll: true });
    const mic = room.publish('bruno', 'microphone');
    room.deliver('bruno', mic);
    room.deliver('carla', room.publish('carla', 'microphone'));
    room.undeliver('bruno', mic);
    expect(sounds().map((el) => el.dataset.voiceUser)).toEqual(['carla']);
    await connection.close();
    expect(sounds()).toEqual([]);
  });
});

describe('quem está na sala', () => {
  it('mostra microfone, fala e imagem de cada um', async () => {
    const { connection, room } = await open({ subscribeAll: true });
    const mic = room.publish('bruno', 'microphone');
    const camera = room.publish('bruno', 'camera');
    expect(connection.people.get('bruno')).toMatchObject({ mic: true, camera: null });

    room.deliver('bruno', camera);
    room.remoteParticipants.get('bruno')!.isSpeaking = true;
    const feed = connection.people.get('bruno')!.camera!;
    expect(connection.people.get('bruno')).toMatchObject({ speaking: true });
    // A mesma transmissão é sempre o mesmo objeto, para o React não refazer o vídeo.
    expect(connection.people.get('bruno')!.camera).toBe(feed);

    const video = document.createElement('video');
    const stop = feed.attach(video);
    expect(camera.track!.attachedElements).toEqual([video]);
    stop();
    expect(camera.track!.attachedElements).toEqual([]);

    mic.isMuted = camera.isMuted = true;
    expect(connection.people.get('bruno')).toMatchObject({
      mic: false,
      speaking: false,
      camera: null,
    });
  });

  it('desligar e ligar a câmera é outra transmissão', async () => {
    const { connection, room } = await open({ subscribeAll: true });
    const camera = room.publish('bruno', 'camera');
    room.deliver('bruno', camera);
    const first = connection.people.get('bruno')!.camera!.id;
    room.undeliver('bruno', camera);
    expect(connection.people.get('bruno')!.camera).toBeNull();
    room.deliver('bruno', camera);
    expect(connection.people.get('bruno')!.camera!.id).not.toBe(first);
  });

  it('na área aberta, longe: microfone aparece ligado, mas sem fala nem câmera', async () => {
    const { connection, room } = await open();
    room.publish('bruno', 'microphone');
    const camera = room.publish('bruno', 'camera');
    room.remoteParticipants.get('bruno')!.isSpeaking = true;
    expect(connection.people.get('bruno')).toMatchObject({ mic: true, speaking: false });

    connection.watch('bruno', true);
    room.deliver('bruno', camera);
    expect(connection.people.get('bruno')!.camera).not.toBeNull();
    connection.watch('bruno', false);
    expect(camera.isDesired).toBe(false);
    expect(connection.people.get('bruno')!.camera).toBeNull();
  });

  it('junta os avisos de mudança e nunca avisa de dentro de um método', async () => {
    const { connection, room } = await open();
    await settle();
    onChange.mockClear();
    room.publish('bruno', 'microphone');
    connection.listen('bruno', 1);
    connection.watch('bruno', true);
    expect(onChange).not.toHaveBeenCalled();
    await settle();
    expect(onChange).toHaveBeenCalledOnce();
  });
});

describe('fim da conexão', () => {
  it.each([
    [2, 'duplicate'],
    [4, 'other'],
  ] as const)('caiu com o motivo %i → %s', async (reason, cause) => {
    const { room } = await open();
    room.emit('disconnected', reason);
    expect(onDropped).toHaveBeenCalledExactlyOnceWith(cause);
  });

  it('sair por conta própria não é queda, e não para as faixas', async () => {
    const { connection, room } = await open();
    await connection.close();
    await connection.close();
    expect(onDropped).not.toHaveBeenCalled();
    expect(room.disconnect).toHaveBeenCalledExactlyOnceWith(false);
    expect(room.dispose).toHaveBeenCalledOnce();
    expect(room.options).toMatchObject({ stopLocalTrackOnUnpublish: false });
  });

  it('fechada antes de a biblioteca carregar: nem chega a conectar', async () => {
    const connection = createLiveKitConnection({
      subscribeAll: false,
      speaker: null,
      onChange,
      onDropped,
    });
    const connecting = connection.connect('ws://livekit', 'token');
    await connection.close();
    await expect(connecting).rejects.toThrow();
    expect(rooms).toEqual([]);
  });

  it('fechada no meio da conexão: rejeita e desliga', async () => {
    let finish: () => void = () => undefined;
    connectGate = new Promise((resolve) => (finish = resolve));
    const connection = createLiveKitConnection({
      subscribeAll: false,
      speaker: null,
      onChange,
      onDropped,
    });
    const refused = expect(connection.connect('ws://livekit', 'token')).rejects.toThrow();
    await vi.waitFor(() => expect(rooms).toHaveLength(1));
    await connection.close();
    finish();
    await refused;
    expect(rooms[0]!.disconnect).toHaveBeenCalled();
    expect(onDropped).not.toHaveBeenCalled();
  });

  it('reconectando sozinha', async () => {
    const { connection, room } = await open();
    room.emit('reconnecting');
    expect(connection.reconnecting).toBe(true);
    room.emit('reconnected');
    expect(connection.reconnecting).toBe(false);
  });
});

describe('transmitir', () => {
  it('a mesma faixa duas vezes é uma publicação só; outra faixa entra no lugar', async () => {
    const { connection, room } = await open();
    const [a, b] = [mediaTrack('a'), mediaTrack('b')];
    await Promise.all([connection.publish('mic', a), connection.publish('mic', a)]);
    expect(room.localParticipant.publishTrack).toHaveBeenCalledExactlyOnceWith(
      a,
      expect.objectContaining({ source: 'microphone' }),
    );
    await connection.publish('mic', b);
    expect(room.localParticipant.publishTrack).toHaveBeenCalledOnce();
    expect([...room.localTracks][0]?.replaceTrack).toHaveBeenCalledExactlyOnceWith(b, true);
  });

  it('desligar durante a publicação espera por ela e a desfaz, sem parar a faixa', async () => {
    const { connection, room } = await open();
    const publishing = connection.publish('mic', mediaTrack('a'));
    await connection.unpublish('mic');
    await publishing;
    expect(room.localTracks.size).toBe(0);
    expect(room.localParticipant.unpublishTrack.mock.calls[0]?.[1]).toBe(false);
  });

  it('uma publicação que falha não trava a próxima', async () => {
    const { connection, room } = await open();
    room.localParticipant.publishTrack.mockRejectedValueOnce(new Error('sem permissão'));
    await expect(connection.publish('mic', mediaTrack('a'))).rejects.toThrow('sem permissão');
    await connection.publish('mic', mediaTrack('b'));
    expect(room.localTracks.size).toBe(1);
  });

  it('depois de fechada, recusa', async () => {
    const { connection, room } = await open();
    await connection.close();
    await expect(connection.publish('mic', mediaTrack('a'))).rejects.toThrow();
    await expect(connection.unpublish('mic')).resolves.toBeUndefined();
    expect(room.localParticipant.publishTrack).not.toHaveBeenCalled();
  });
});

describe('saída de som', () => {
  it('usa o alto-falante escolhido, no que já toca e no que vier', async () => {
    const setSinkId = vi.fn(async (_id: string) => undefined);
    Object.assign(HTMLMediaElement.prototype, { setSinkId });
    try {
      const { connection, room } = await open({ subscribeAll: true, speaker: 'out-1' });
      room.deliver('bruno', room.publish('bruno', 'microphone'));
      connection.setSpeaker('out-2');
      room.deliver('carla', room.publish('carla', 'microphone'));
      connection.setSpeaker(null);
      expect(setSinkId.mock.calls.map(([id]) => id)).toEqual(['out-1', 'out-2', 'out-2', '', '']);
    } finally {
      delete (HTMLMediaElement.prototype as Partial<HTMLMediaElement>).setSinkId;
    }
  });

  it('som bloqueado pelo navegador', async () => {
    const { connection, room } = await open();
    room.canPlaybackAudio = false;
    room.emit('audioPlaybackStatusChanged', false);
    expect(connection.audioBlocked).toBe(true);
    await connection.resumeAudio();
    expect(room.startAudio).toHaveBeenCalledOnce();
  });
});
