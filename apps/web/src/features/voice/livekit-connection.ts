import type {
  LocalTrack,
  RemoteAudioTrack,
  RemoteParticipant,
  RemoteTrack,
  RemoteTrackPublication,
  Room,
  Track,
} from 'livekit-client';
import type { MediaParticipant, VideoFeed } from './office-media';

type LiveKit = typeof import('livekit-client');

export type LocalSource = 'mic' | 'camera' | 'screen' | 'screenAudio';

export interface ConnectionOptions {
  /** Sala privada: assina tudo com volume 1. Senão, só o que `listen` e `watch` pedirem. */
  subscribeAll: boolean;
  /** Alto-falante escolhido; `null` é o padrão. */
  speaker: string | null;
  /** Mudou algo que dá para ler abaixo. Nunca é chamado de dentro de um método desta conexão. */
  onChange(): void;
  /** Caiu sem ninguém pedir, depois de conectar. Ela não volta: é preciso criar outra. */
  onDropped(cause: 'duplicate' | 'other'): void;
}

/**
 * Uma conexão com uma sala de mídia, do começo ao fim. As regras (quem ouvir, quando tentar de
 * novo) são da store; aqui fica só a conversa com o LiveKit.
 */
export interface MediaConnection {
  connect(url: string, token: string): Promise<void>;
  /** Sai da sala. As faixas próprias continuam vivas, para a sala seguinte. */
  close(): Promise<void>;
  /** Os outros na sala, por `userId`. */
  readonly people: ReadonlyMap<string, MediaParticipant>;
  readonly selfSpeaking: boolean;
  /** Caiu e está tentando voltar sozinha. */
  readonly reconnecting: boolean;
  readonly audioBlocked: boolean;
  resumeAudio(): Promise<void>;
  /** Transmite a faixa; se já havia outra nesta fonte, troca sem interromper. */
  publish(source: LocalSource, track: MediaStreamTrack): Promise<void>;
  unpublish(source: LocalSource): Promise<void>;
  /** Ouve a pessoa com este volume; `null` deixa de ouvir. Vale também para o que ela ligar depois. */
  listen(userId: string, volume: number | null): void;
  /** Recebe ou deixa de receber a câmera da pessoa. */
  watch(userId: string, on: boolean): void;
  setSpeaker(deviceId: string | null): void;
}

export type CreateConnection = (options: ConnectionOptions) => MediaConnection;

const closedError = () => new Error('A conexão de voz foi fechada.');

/** Conexão de verdade. O `livekit-client` só é baixado aqui, na primeira vez que alguém conecta. */
export const createLiveKitConnection: CreateConnection = (options) =>
  new LiveKitConnection(options);

class LiveKitConnection implements MediaConnection {
  private lk: LiveKit | null = null;
  private room: Room | null = null;
  private connected = false;
  private closed = false;
  private notifying = false;
  private speaker: string | null;
  reconnecting = false;

  /** O que a store pediu para cada pessoa; vale também para o que ela ligar depois. */
  private readonly volumes = new Map<string, number>();
  private readonly watched = new Set<string>();

  private readonly sounds = new Map<RemoteTrack, HTMLAudioElement>();
  private readonly feeds = new WeakMap<RemoteTrack, VideoFeed>();
  private feedCount = 0;

  private readonly published = new Map<
    LocalSource,
    { track: LocalTrack; mediaTrack: MediaStreamTrack }
  >();
  private readonly queues = new Map<LocalSource, Promise<unknown>>();

  constructor(private readonly options: ConnectionOptions) {
    this.speaker = options.speaker;
  }

  async connect(url: string, token: string): Promise<void> {
    const lk = await import('livekit-client');
    if (this.closed) throw closedError();
    lk.setLogLevel('warn');
    this.lk = lk;
    const room = new lk.Room({
      adaptiveStream: true,
      dynacast: true,
      // As faixas próprias são da store: sobrevivem à troca de sala e às quedas.
      stopLocalTrackOnUnpublish: false,
    });
    this.room = room;
    this.watchRoom(lk, room);
    await room.connect(url, token, { autoSubscribe: this.options.subscribeAll });
    if (this.closed) throw closedError();
    this.connected = true;
  }

  private watchRoom({ RoomEvent, DisconnectReason }: LiveKit, room: Room): void {
    const changed = () => this.notify();
    room
      .on(RoomEvent.ParticipantConnected, changed)
      .on(RoomEvent.ParticipantDisconnected, changed)
      .on(RoomEvent.TrackPublished, (_publication, person) => {
        this.apply(person);
        changed();
      })
      .on(RoomEvent.TrackUnpublished, changed)
      .on(RoomEvent.TrackSubscribed, (_track, _publication, person) => {
        this.apply(person);
        changed();
      })
      .on(RoomEvent.TrackUnsubscribed, (track) => {
        this.silence(track);
        changed();
      })
      .on(RoomEvent.TrackMuted, changed)
      .on(RoomEvent.TrackUnmuted, changed)
      .on(RoomEvent.ActiveSpeakersChanged, changed)
      .on(RoomEvent.AudioPlaybackStatusChanged, changed)
      .on(RoomEvent.SignalReconnecting, () => this.setReconnecting(true))
      .on(RoomEvent.Reconnecting, () => this.setReconnecting(true))
      .on(RoomEvent.Reconnected, () => this.setReconnecting(false))
      .on(RoomEvent.Disconnected, (reason) => {
        // Uma conexão que não chegou a existir rejeita o `connect`; a que saiu, saiu porque quis.
        if (!this.connected || this.closed) return;
        this.connected = false;
        this.options.onDropped(
          reason === DisconnectReason.DUPLICATE_IDENTITY ? 'duplicate' : 'other',
        );
      });
  }

  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    for (const track of [...this.sounds.keys()]) this.silence(track);
    const { room } = this;
    if (!room) return;
    await room.disconnect(false);
    await room.dispose();
  }

  // ---------------------------------------------------------------- os outros

  get people(): ReadonlyMap<string, MediaParticipant> {
    const people = new Map<string, MediaParticipant>();
    if (!this.lk || !this.room) return people;
    const { Source } = this.lk.Track;
    for (const person of this.room.remoteParticipants.values()) {
      const userId = person.identity;
      const publication = person.getTrackPublication(Source.Microphone);
      const mic = publication !== undefined && !publication.isMuted;
      const near = this.options.subscribeAll || this.watched.has(userId);
      people.set(userId, {
        userId,
        mic,
        speaking: mic && person.isSpeaking && this.volumeOf(userId) !== null,
        camera: near ? this.feedOf(person, Source.Camera) : null,
        screen: this.feedOf(person, Source.ScreenShare),
      });
    }
    return people;
  }

  /** A imagem que está chegando; `null` se não há, está pausada ou ainda não chegou. */
  private feedOf(person: RemoteParticipant, source: Track.Source): VideoFeed | null {
    const publication = person.getTrackPublication(source);
    const track = publication?.track;
    if (!track || publication.isMuted) return null;
    let feed = this.feeds.get(track);
    if (!feed) {
      this.feedCount += 1;
      feed = {
        id: `${publication.trackSid}/${this.feedCount}`,
        attach(element) {
          track.attach(element);
          return () => void track.detach(element);
        },
      };
      this.feeds.set(track, feed);
    }
    return feed;
  }

  listen(userId: string, volume: number | null): void {
    const before = this.volumeOf(userId);
    if (volume === null) this.volumes.delete(userId);
    else this.volumes.set(userId, volume);
    this.applyTo(userId);
    if ((before === null) !== (volume === null)) this.notify();
  }

  watch(userId: string, on: boolean): void {
    const before = this.watched.has(userId);
    if (on) this.watched.add(userId);
    else this.watched.delete(userId);
    this.applyTo(userId);
    if (before !== on) this.notify();
  }

  private volumeOf(userId: string): number | null {
    return this.options.subscribeAll ? 1 : (this.volumes.get(userId) ?? null);
  }

  private applyTo(userId: string): void {
    const person = this.room?.remoteParticipants.get(userId);
    if (person) this.apply(person);
  }

  /** Deixa assinaturas e sons da pessoa como a store pediu. */
  private apply(person: RemoteParticipant): void {
    if (!this.lk || this.closed) return;
    const { Source } = this.lk.Track;
    const volume = this.volumeOf(person.identity);
    for (const publication of person.trackPublications.values()) {
      if (
        publication.source === Source.Microphone ||
        publication.source === Source.ScreenShareAudio
      ) {
        this.subscribe(publication, volume !== null);
        const { track } = publication;
        if (!track) continue;
        if (volume === null) this.silence(track);
        else this.play(track as RemoteAudioTrack, person.identity, volume);
      } else if (publication.source === Source.Camera) {
        this.subscribe(publication, this.watched.has(person.identity));
      }
    }
  }

  private subscribe(publication: RemoteTrackPublication, on: boolean): void {
    // Na sala privada, o próprio LiveKit assina tudo.
    if (this.options.subscribeAll || publication.isDesired === on) return;
    publication.setSubscribed(on);
  }

  // ---------------------------------------------------------------- som

  private play(track: RemoteAudioTrack, userId: string, volume: number): void {
    track.setVolume(volume);
    if (this.sounds.has(track)) return;
    const element = document.createElement('audio');
    element.dataset.voiceUser = userId;
    this.sounds.set(track, element);
    document.body.append(element);
    if (this.speaker !== null) this.route(element);
    track.attach(element);
  }

  private silence(track: RemoteTrack): void {
    const element = this.sounds.get(track);
    if (!element) return;
    this.sounds.delete(track);
    track.detach(element);
    element.remove();
  }

  setSpeaker(deviceId: string | null): void {
    this.speaker = deviceId;
    for (const element of this.sounds.values()) this.route(element);
  }

  private route(element: HTMLAudioElement): void {
    // Nem todo navegador deixa escolher; e, se o escolhido sumiu, toca no padrão.
    if ('setSinkId' in element) element.setSinkId(this.speaker ?? '').catch(() => undefined);
  }

  get audioBlocked(): boolean {
    return this.room !== null && !this.room.canPlaybackAudio;
  }

  async resumeAudio(): Promise<void> {
    await this.room?.startAudio();
  }

  // ---------------------------------------------------------------- a própria pessoa

  get selfSpeaking(): boolean {
    return this.room?.localParticipant.isSpeaking ?? false;
  }

  publish(source: LocalSource, mediaTrack: MediaStreamTrack): Promise<void> {
    return this.enqueue(source, async () => {
      if (!this.lk || !this.room || this.closed) throw closedError();
      const current = this.published.get(source);
      if (current?.mediaTrack === mediaTrack) return;
      if (current) {
        await current.track.replaceTrack(mediaTrack, true);
        current.mediaTrack = mediaTrack;
        return;
      }
      const { Source } = this.lk.Track;
      const { track } = await this.room.localParticipant.publishTrack(mediaTrack, {
        source: {
          mic: Source.Microphone,
          camera: Source.Camera,
          screen: Source.ScreenShare,
          screenAudio: Source.ScreenShareAudio,
        }[source],
      });
      if (track) this.published.set(source, { track, mediaTrack });
    });
  }

  unpublish(source: LocalSource): Promise<void> {
    return this.enqueue(source, async () => {
      const current = this.published.get(source);
      this.published.delete(source);
      if (current && !this.closed) {
        await this.room?.localParticipant.unpublishTrack(current.track, false);
      }
    });
  }

  /** Uma operação por vez em cada fonte: desligar espera a publicação que está no meio. */
  private enqueue(source: LocalSource, task: () => Promise<void>): Promise<void> {
    const previous = this.queues.get(source) ?? Promise.resolve();
    const next = previous.catch(() => undefined).then(task);
    this.queues.set(source, next);
    return next;
  }

  // ---------------------------------------------------------------- avisos

  private setReconnecting(reconnecting: boolean): void {
    this.reconnecting = reconnecting;
    this.notify();
  }

  /** Junta os avisos do mesmo instante num só, sempre depois do código que os causou. */
  private notify(): void {
    if (this.notifying) return;
    this.notifying = true;
    queueMicrotask(() => {
      this.notifying = false;
      if (this.connected && !this.closed) this.options.onChange();
    });
  }
}
