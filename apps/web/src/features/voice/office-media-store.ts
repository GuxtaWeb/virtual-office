import {
  MEDIA_OFF,
  mediaRoomName,
  type MediaRoom,
  type MediaState,
  type MediaTokenResponse,
} from '@vo/shared';
import type { OfficeSession } from '@/features/realtime';
import { ApiError } from '@/lib/api';
import type { CreateConnection, LocalSource, MediaConnection } from './livekit-connection';
import {
  DEFAULT_CHOICES,
  NO_DEVICES,
  type DeviceChoices,
  type DeviceLists,
  type LocalDevices,
  type ScreenCapture,
} from './media-devices';
import {
  FEEDS_OFF,
  MediaError,
  type MediaDeviceRole,
  type MediaFeeds,
  type MediaParticipant,
  type OfficeMedia,
  type OfficeMediaStatus,
  type VideoFeed,
} from './office-media';
import { hearsAt, playerDistance, seesAt, voiceVolume } from './proximity';
import { trackFeed } from './track-feed';

/** O que a store usa de fora (injetável nos testes). */
export interface OfficeMediaDeps {
  requestToken(officeId: string, room: MediaRoom): Promise<MediaTokenResponse>;
  createConnection: CreateConnection;
  devices: LocalDevices;
}

/** De quanto em quanto tempo revê volume e assinaturas na área aberta. */
export const PROXIMITY_TICK_MS = 100;
/** O servidor ainda não viu a pessoa na sala (relógios desencontrados na porta). */
export const PLACE_RETRY_MS = 300;
/** Espera depois de cada falha seguida; a última se repete. */
export const RETRY_MS = [1_000, 2_000, 4_000, 8_000, 10_000] as const;
/** Duas conexões com a mesma conta se derrubam: espera antes de disputar de novo. */
export const DUPLICATE_RETRY_MS = 10_000;
/** Uma conexão que durou menos que isso conta como falha, para não ficar entrando e caindo. */
export const STABLE_MS = 5_000;
/** Quanto esperar, no máximo, pela saída da sala antiga. */
export const CLOSE_TIMEOUT_MS = 2_000;
/** Espera antes de reenviar um `media:state` que falhou. */
export const MEDIA_STATE_RETRY_MS = 1_000;

/** Microfone e câmera têm as mesmas regras; a tela, não. */
type CaptureSource = 'mic' | 'camera';
const ROLE = { mic: 'microphone', camera: 'camera' } as const;
const SOURCES = ['mic', 'camera'] as const;

/** Onde a pessoa está, para a mídia. */
interface Place {
  officeId: string;
  room: MediaRoom;
}

/** A conexão atual, do pedido de conexão até a saída. */
interface Link {
  connection: MediaConnection;
  room: MediaRoom;
  /** Quando conectou; `null` enquanto ainda conecta. */
  connectedAt: number | null;
}

interface State {
  status: OfficeMediaStatus;
  room: MediaRoom | null;
  self: MediaFeeds;
  others: ReadonlyMap<string, MediaParticipant>;
  audioBlocked: boolean;
  devices: DeviceLists;
  selectedDevices: DeviceChoices;
}

const NOBODY: ReadonlyMap<string, MediaParticipant> = new Map();

const INITIAL: State = {
  status: 'idle',
  room: null,
  self: FEEDS_OFF,
  others: NOBODY,
  audioBlocked: false,
  devices: NO_DEVICES,
  selectedDevices: DEFAULT_CHOICES,
};

const notReady = () => new MediaError('unavailable', 'A voz ainda não está conectada. Aguarde.');
const notHere = () =>
  new MediaError('not-here', 'Entre numa sala privada para compartilhar a tela.');
const notPublished = () =>
  new MediaError('unavailable', 'O servidor de voz recusou a transmissão. Tente de novo.');

/**
 * Voz e vídeo de um escritório no cliente (PROJECT §7.7), sem React: escolhe a sala de mídia pela
 * zona onde o avatar está, mantém uma conexão só, ajusta volume e assinaturas pela distância e
 * guarda o que a própria pessoa deixou ligado. O `OfficeMediaProvider` expõe com
 * `useSyncExternalStore`.
 *
 * Duas regras evitam corridas. Cada mudança de destino soma um em `attempt`, e uma resposta
 * atrasada (token, conexão, queda) de outra tentativa é ignorada. E o que está ligado (`tracks`,
 * `screen`) é da store, não da conexão: cada conexão nova publica o que encontrar ligado.
 */
export class OfficeMediaStore {
  private state: State = INITIAL;
  private media: OfficeMedia;
  private readonly listeners = new Set<() => void>();
  private running = false;
  private session: OfficeSession | null = null;

  private place: Place | null = null;
  private attempt = 0;
  private failures = 0;
  private link: Link | null = null;
  /** Termina quando a última conexão deixada para trás saiu da sala. */
  private closing: Promise<unknown> = Promise.resolve();
  private retryTimer: ReturnType<typeof setTimeout> | null = null;

  private proximityTimer: ReturnType<typeof setInterval> | null = null;
  /** De quem a área aberta está ouvindo a voz e vendo a câmera. */
  private readonly near = new Map<string, { voice: boolean; camera: boolean }>();

  private readonly tracks: Record<CaptureSource, MediaStreamTrack | null> = {
    mic: null,
    camera: null,
  };
  private cameraFeed: VideoFeed | null = null;
  private screen: (ScreenCapture & { feed: VideoFeed }) | null = null;
  /** Cada liga/desliga soma um: o que o navegador entregar para um pedido antigo é solto. */
  private readonly turn = { mic: 0, camera: 0, screen: 0 };
  private readonly opening = new Map<CaptureSource | 'screen', Promise<void>>();

  private serverMedia: MediaState = MEDIA_OFF;
  private serverMediaSource: MediaState | null = null;
  private sendingMedia = false;
  private mediaTimer: ReturnType<typeof setTimeout> | null = null;

  private stopDeviceWatch: () => void = () => undefined;

  constructor(private readonly deps: OfficeMediaDeps) {
    this.media = this.build();
  }

  // ---------------------------------------------------------------- ciclo de vida

  start(): void {
    if (this.running) return;
    this.running = true;
    this.stopDeviceWatch = this.deps.devices.onChange(() => void this.refreshDevices());
    this.setState({ selectedDevices: this.deps.devices.loadChoices() });
    void this.refreshDevices();
  }

  /** Sai da página: desconecta e solta microfone, câmera e tela. */
  stop(): void {
    if (!this.running) return;
    this.running = false;
    this.stopDeviceWatch();
    this.session = null;
    this.serverMediaSource = null;
    this.moveTo(null);
    if (this.mediaTimer) clearTimeout(this.mediaTimer);
    this.mediaTimer = null;
  }

  /** A sessão do escritório mudou (posição, zona, conexão, quem está presente). */
  update(session: OfficeSession): void {
    if (!this.running) return;
    this.session = session;
    const place = placeOf(session);
    if (placeKey(place) !== placeKey(this.place)) this.moveTo(place);
    this.readServerMedia(session);
    void this.syncMediaState();
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getMedia = (): OfficeMedia => this.media;

  // ---------------------------------------------------------------- em que sala ficar

  private moveTo(place: Place | null): void {
    this.place = place;
    // A tela é da sala onde foi compartilhada: não acompanha a pessoa.
    this.dropScreen();
    if (!place) {
      for (const source of SOURCES) this.dropTrack(source);
      this.failures = 0;
      this.leave();
      this.setState({ status: 'idle', room: null });
      return;
    }
    this.setState({
      room: place.room,
      // Já estava indisponível: continua avisando até conectar.
      status: this.state.status === 'unavailable' ? 'unavailable' : 'connecting',
    });
    this.enter(0);
  }

  /** Deixa a conexão atual e tudo que estava em andamento para ela. */
  private leave(): void {
    this.attempt += 1;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    if (this.proximityTimer) clearInterval(this.proximityTimer);
    this.retryTimer = this.proximityTimer = null;
    this.near.clear();
    const link = this.link;
    this.link = null;
    if (link) {
      if (isStable(link)) this.failures = 0;
      this.closing = Promise.all([this.closing, closeSoon(link.connection)]);
    }
    this.refresh();
  }

  private enter(delayMs: number): void {
    this.leave();
    const { attempt, place } = this;
    if (!place) return;
    if (delayMs === 0) {
      void this.connect(attempt, place);
      return;
    }
    this.retryTimer = setTimeout(() => void this.connect(attempt, place), delayMs);
  }

  private async connect(attempt: number, { officeId, room }: Place): Promise<void> {
    const isStale = () => attempt !== this.attempt;
    try {
      await this.closing;
      if (isStale()) return;
      const { url, token } = await this.deps.requestToken(officeId, room);
      if (isStale()) return;
      const connection = this.deps.createConnection({
        subscribeAll: room.type === 'zone',
        speaker: this.state.selectedDevices.speaker,
        onChange: () => {
          if (isStale()) return;
          this.updateProximity();
          this.refresh();
        },
        onDropped: (cause) => {
          if (!isStale()) this.onDropped(cause);
        },
      });
      const link: Link = { connection, room, connectedAt: null };
      this.link = link;
      await connection.connect(url, token);
      if (isStale()) return;
      link.connectedAt = Date.now();
      this.onConnected(link);
    } catch (error) {
      if (!isStale()) this.onConnectFailed(error);
    }
  }

  private onConnected(link: Link): void {
    if (link.room.type === 'open') {
      this.updateProximity();
      this.proximityTimer = setInterval(() => this.updateProximity(), PROXIMITY_TICK_MS);
    }
    this.refresh();
    for (const source of SOURCES) void this.resume(source);
    if (this.screen) void this.publishScreen(this.screen).catch(() => undefined);
  }

  private onConnectFailed(error: unknown): void {
    if (
      error instanceof ApiError &&
      (error.code === 'NOT_IN_ZONE' || error.code === 'NOT_IN_OFFICE')
    ) {
      this.enter(PLACE_RETRY_MS);
      return;
    }
    this.setState({ status: 'unavailable' });
    this.enter(this.nextRetryDelay());
  }

  private onDropped(cause: 'duplicate' | 'other'): void {
    if (cause === 'duplicate') {
      this.setState({ status: 'unavailable' });
      this.enter(DUPLICATE_RETRY_MS);
      return;
    }
    this.setState({ status: 'reconnecting' });
    this.enter(this.link && isStable(this.link) ? 0 : this.nextRetryDelay());
  }

  private nextRetryDelay(): number {
    const delay = RETRY_MS[Math.min(this.failures, RETRY_MS.length - 1)]!;
    this.failures += 1;
    return delay;
  }

  // ---------------------------------------------------------------- proximidade

  /**
   * Área aberta: volume e assinaturas pela distância. Fala direto com a conexão, sem passar pelo
   * estado: isto roda 10 vezes por segundo.
   */
  private updateProximity(): void {
    const { link, session } = this;
    if (!link || link.connectedAt === null || link.room.type !== 'open' || !session) return;
    const self = session.players.get(session.selfUserId ?? '');
    const now = session.serverNow();
    for (const userId of link.connection.people.keys()) {
      const was = this.near.get(userId) ?? { voice: false, camera: false };
      const other = session.players.get(userId);
      const distance = self && other ? playerDistance(self.move, other.move, now) : Infinity;
      const is = { voice: hearsAt(distance, was.voice), camera: seesAt(distance, was.camera) };
      this.near.set(userId, is);
      link.connection.listen(userId, is.voice ? voiceVolume(distance) : null);
      link.connection.watch(userId, is.camera);
    }
    for (const userId of this.near.keys()) {
      if (!link.connection.people.has(userId)) this.near.delete(userId);
    }
  }

  // ---------------------------------------------------------------- microfone e câmera

  private readonly setMic = (on: boolean): Promise<void> => this.toggle('mic', on);
  private readonly setCamera = (on: boolean): Promise<void> => this.toggle('camera', on);

  private async toggle(source: CaptureSource, on: boolean): Promise<void> {
    if (!on) {
      this.dropTrack(source);
      return;
    }
    if (!this.place) throw notReady();
    if (this.tracks[source]) return;
    await this.once(source, () => this.open(source));
  }

  /** Um pedido por vez por fonte: o segundo clique espera o primeiro. */
  private once(source: CaptureSource | 'screen', open: () => Promise<void>): Promise<void> {
    const pending = this.opening.get(source);
    if (pending) return pending;
    const opening = open().finally(() => {
      if (this.opening.get(source) === opening) this.opening.delete(source);
    });
    this.opening.set(source, opening);
    return opening;
  }

  private async open(source: CaptureSource): Promise<void> {
    const turn = (this.turn[source] += 1);
    const track = await this.capture(source, this.state.selectedDevices[ROLE[source]]);
    if (turn !== this.turn[source]) {
      track.stop();
      return;
    }
    this.adopt(source, track);
    void this.refreshDevices();
    await this.publish(source, track);
  }

  private capture(source: CaptureSource, deviceId: string | null): Promise<MediaStreamTrack> {
    const { devices } = this.deps;
    return source === 'mic' ? devices.openMicrophone(deviceId) : devices.openCamera(deviceId);
  }

  /** A faixa passa a ser a que está ligada; a anterior solta o dispositivo. */
  private adopt(source: CaptureSource, track: MediaStreamTrack): void {
    const previous = this.tracks[source];
    this.tracks[source] = track;
    if (source === 'camera') this.cameraFeed = trackFeed(track);
    previous?.stop();
    track.addEventListener('ended', () => void this.reopen(source, track));
    this.refresh();
  }

  private dropTrack(source: CaptureSource): void {
    this.turn[source] += 1;
    this.opening.delete(source);
    const track = this.tracks[source];
    if (!track) return;
    this.tracks[source] = null;
    if (source === 'camera') this.cameraFeed = null;
    track.stop();
    this.refresh();
    this.unpublish(source);
  }

  /** O dispositivo sumiu com a faixa ligada: volta com o que houver, ou desliga. */
  private async reopen(source: CaptureSource, dead: MediaStreamTrack): Promise<void> {
    if (this.tracks[source] !== dead) return;
    try {
      const track = await this.capture(source, this.state.selectedDevices[ROLE[source]]);
      if (this.tracks[source] !== dead) {
        track.stop();
        return;
      }
      this.adopt(source, track);
      await this.publish(source, track);
    } catch {
      if (this.tracks[source] === dead) this.dropTrack(source);
    }
  }

  /** Numa conexão nova, volta a transmitir o que estava ligado. */
  private async resume(source: CaptureSource): Promise<void> {
    const track = this.tracks[source];
    if (!track) return;
    // Uma tentativa de sair da página, mesmo cancelada, faz o LiveKit parar as faixas.
    if (track.readyState === 'ended') await this.reopen(source, track);
    else await this.publish(source, track).catch(() => undefined);
  }

  /** Transmite, se estiver conectado. Senão, a próxima conexão publica (`resume`). */
  private async publish(source: CaptureSource, track: MediaStreamTrack): Promise<void> {
    if (await this.send(source, track, () => this.tracks[source] === track)) return;
    this.dropTrack(source);
    throw notPublished();
  }

  /** `false`: a conexão está de pé e recusou a faixa, que ainda é a atual. */
  private async send(
    source: LocalSource,
    track: MediaStreamTrack,
    isCurrent: () => boolean,
  ): Promise<boolean> {
    const link = this.link;
    if (!link || link.connectedAt === null) return true;
    try {
      await link.connection.publish(source, track);
      return true;
    } catch (error) {
      if (this.link !== link || !isCurrent()) return true;
      console.warn(`[voz] não foi possível transmitir (${source})`, error);
      return false;
    }
  }

  private unpublish(...sources: LocalSource[]): void {
    const link = this.link;
    if (!link || link.connectedAt === null) return;
    for (const source of sources) {
      // Se falhar, a conexão já caiu; a faixa está parada de qualquer jeito.
      link.connection.unpublish(source).catch(() => undefined);
    }
  }

  // ---------------------------------------------------------------- tela

  private readonly setScreen = async (on: boolean): Promise<void> => {
    if (!on) {
      this.dropScreen();
      return;
    }
    if (!this.place) throw notReady();
    if (this.place.room.type !== 'zone') throw notHere();
    if (this.screen) return;
    await this.once('screen', () => this.openScreen());
  };

  private async openScreen(): Promise<void> {
    const turn = (this.turn.screen += 1);
    const place = this.place;
    const capture = await this.deps.devices.openScreen();
    if (turn !== this.turn.screen) {
      stopScreen(capture);
      // Saiu da sala enquanto escolhia a tela.
      if (this.place !== place) throw notHere();
      return;
    }
    const screen = { ...capture, feed: trackFeed(capture.video) };
    this.screen = screen;
    // A barra do próprio navegador também para a transmissão.
    capture.video.addEventListener('ended', () => {
      if (this.screen === screen) this.dropScreen();
    });
    this.refresh();
    await this.publishScreen(screen);
  }

  private async publishScreen(screen: NonNullable<typeof this.screen>): Promise<void> {
    const isCurrent = () => this.screen === screen;
    const sent = await this.send('screen', screen.video, isCurrent);
    if (sent && screen.audio && isCurrent()) {
      await this.send('screenAudio', screen.audio, isCurrent);
    }
    if (sent) return;
    this.dropScreen();
    throw notPublished();
  }

  private dropScreen(): void {
    this.turn.screen += 1;
    this.opening.delete('screen');
    const screen = this.screen;
    if (!screen) return;
    this.screen = null;
    stopScreen(screen);
    this.refresh();
    this.unpublish('screen', 'screenAudio');
  }

  // ---------------------------------------------------------------- media:state

  /** O que o servidor acha que está ligado. Só um valor novo da sessão muda o que já sabemos. */
  private readServerMedia({ players, selfUserId }: OfficeSession): void {
    const media = players.get(selfUserId ?? '')?.media ?? null;
    if (media === null || media === this.serverMediaSource) return;
    this.serverMediaSource = media;
    this.serverMedia = media;
  }

  /** Um envio por vez; no fim dele, confere de novo: vale o último estado. */
  private async syncMediaState(): Promise<void> {
    const { session } = this;
    if (this.sendingMedia || this.mediaTimer || session?.status !== 'joined') return;
    const { self } = this.state;
    const wanted = { mic: self.mic, camera: self.camera !== null, screen: self.screen !== null };
    if (sameMedia(wanted, this.serverMedia)) return;
    this.sendingMedia = true;
    let failed = false;
    try {
      await session.setMediaState(wanted);
      this.serverMedia = wanted;
    } catch {
      failed = true;
    }
    this.sendingMedia = false;
    if (!this.running) return;
    if (!failed) {
      void this.syncMediaState();
      return;
    }
    this.mediaTimer = setTimeout(() => {
      this.mediaTimer = null;
      void this.syncMediaState();
    }, MEDIA_STATE_RETRY_MS);
  }

  // ---------------------------------------------------------------- som e dispositivos

  private readonly resumeAudio = async (): Promise<void> => {
    // Se o navegador ainda recusar, `audioBlocked` continua valendo e o aviso fica.
    await this.link?.connection.resumeAudio().catch(() => undefined);
  };

  private readonly onGesture = (): void => void this.resumeAudio();

  private listenForGesture(blocked: boolean): void {
    for (const type of ['pointerdown', 'pointerup', 'keydown'] as const) {
      if (blocked) document.addEventListener(type, this.onGesture, true);
      else document.removeEventListener(type, this.onGesture, true);
    }
  }

  /** Relê a lista. Um dispositivo escolhido que sumiu volta para o padrão. */
  private async refreshDevices(): Promise<void> {
    const devices = await this.deps.devices.list().catch(() => null);
    if (!devices || !this.running) return;
    this.setState({ devices });
    const choices = { ...this.state.selectedDevices };
    for (const role of Object.keys(choices) as MediaDeviceRole[]) {
      const known = devices[role];
      // Lista vazia é falta de permissão, não falta de dispositivo.
      if (known.length > 0 && !known.some(({ id }) => id === choices[role])) choices[role] = null;
    }
    this.choose(choices);
  }

  private readonly selectDevice = async (
    role: MediaDeviceRole,
    deviceId: string,
  ): Promise<void> => {
    // Vazio volta para o padrão do navegador.
    const choice = deviceId || null;
    if (role !== 'speaker') await this.switchTrack(role === 'camera' ? 'camera' : 'mic', choice);
    this.choose({ ...this.state.selectedDevices, [role]: choice });
  };

  /** Ligado, troca a faixa no ar; só solta a antiga depois de a nova abrir. */
  private async switchTrack(source: CaptureSource, deviceId: string | null): Promise<void> {
    await this.opening.get(source)?.catch(() => undefined);
    if (!this.tracks[source]) return;
    const turn = (this.turn[source] += 1);
    const track = await this.capture(source, deviceId);
    if (turn !== this.turn[source]) {
      track.stop();
      return;
    }
    this.adopt(source, track);
    await this.publish(source, track);
  }

  private choose(choices: DeviceChoices): void {
    const before = this.state.selectedDevices;
    const roles = Object.keys(choices) as MediaDeviceRole[];
    if (roles.every((role) => choices[role] === before[role])) return;
    this.deps.devices.saveChoices(choices);
    this.setState({ selectedDevices: choices });
    if (choices.speaker !== before.speaker) this.link?.connection.setSpeaker(choices.speaker);
  }

  // ---------------------------------------------------------------- estado

  /** Relê da conexão e das faixas o que aparece na tela. */
  private refresh(): void {
    const { link, state } = this;
    const connection = link && link.connectedAt !== null ? link.connection : null;
    const self: MediaFeeds = {
      mic: this.tracks.mic !== null,
      speaking: this.tracks.mic !== null && (connection?.selfSpeaking ?? false),
      camera: this.cameraFeed,
      screen: this.screen?.feed ?? null,
    };
    this.setState({
      self: sameFeeds(state.self, self) ? state.self : self,
      others: connection ? mergePeople(state.others, connection.people) : NOBODY,
      audioBlocked: connection?.audioBlocked ?? false,
      ...(connection && { status: connection.reconnecting ? 'reconnecting' : 'connected' }),
    });
    void this.syncMediaState();
  }

  private setState(patch: Partial<State>): void {
    const { state } = this;
    const keys = Object.keys(patch) as (keyof State)[];
    if (keys.every((key) => Object.is(patch[key], state[key]))) return;
    this.state = { ...state, ...patch };
    if (this.state.audioBlocked !== state.audioBlocked) {
      this.listenForGesture(this.state.audioBlocked);
    }
    this.media = this.build();
    for (const listener of [...this.listeners]) listener();
  }

  private build(): OfficeMedia {
    return {
      ...this.state,
      resumeAudio: this.resumeAudio,
      setMic: this.setMic,
      setCamera: this.setCamera,
      setScreen: this.setScreen,
      selectDevice: this.selectDevice,
    };
  }
}

/** A sala da zona `PRIVATE` onde o avatar está; senão, a aberta; fora do escritório, nenhuma. */
function placeOf({ status, snapshot, selfZoneId }: OfficeSession): Place | null {
  if (!snapshot || (status !== 'joined' && status !== 'reconnecting')) return null;
  const zone = snapshot.map.zones.find(({ id }) => id === selfZoneId);
  return {
    officeId: snapshot.office.id,
    room: zone?.kind === 'PRIVATE' ? { type: 'zone', zoneId: zone.id } : { type: 'open' },
  };
}

const placeKey = (place: Place | null): string | null =>
  place && mediaRoomName(place.officeId, place.room);

const isStable = ({ connectedAt }: Link): boolean =>
  connectedAt !== null && Date.now() - connectedAt >= STABLE_MS;

/** Fecha a conexão, sem esperar para sempre por um servidor que não responde. */
function closeSoon(connection: MediaConnection): Promise<unknown> {
  let timer: ReturnType<typeof setTimeout>;
  const timeout = new Promise((resolve) => {
    timer = setTimeout(resolve, CLOSE_TIMEOUT_MS);
  });
  return Promise.race([connection.close().catch(() => undefined), timeout]).finally(() =>
    clearTimeout(timer),
  );
}

function stopScreen({ video, audio }: ScreenCapture): void {
  video.stop();
  audio?.stop();
}

const sameMedia = (a: MediaState, b: MediaState): boolean =>
  a.mic === b.mic && a.camera === b.camera && a.screen === b.screen;

const sameFeeds = (a: MediaFeeds, b: MediaFeeds): boolean =>
  a.mic === b.mic && a.speaking === b.speaking && a.camera === b.camera && a.screen === b.screen;

/** Reaproveita o objeto de quem não mudou, e o mapa inteiro se ninguém mudou. */
function mergePeople(
  before: ReadonlyMap<string, MediaParticipant>,
  now: ReadonlyMap<string, MediaParticipant>,
): ReadonlyMap<string, MediaParticipant> {
  let changed = before.size !== now.size;
  const merged = new Map<string, MediaParticipant>();
  for (const [userId, person] of now) {
    const known = before.get(userId);
    const same = known !== undefined && sameFeeds(known, person);
    if (!same) changed = true;
    merged.set(userId, same ? known : person);
  }
  return changed ? merged : before;
}
