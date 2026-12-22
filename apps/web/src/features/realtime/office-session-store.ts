import {
  createZoneLookup,
  currentTile,
  type AuthResponse,
  type ErrorCode,
  type MediaState,
  type MoveState,
  type OfficeMapData,
  type OfficeSnapshot,
  type PlayerState,
  type ServerToClientEvents,
  type TilePos,
} from '@vo/shared';
import { ApiError, apiErrorFromCode } from '@/lib/api';
import { emitWithAck, type OfficeSocket } from '@/lib/socket';
import type { OfficeSession, OfficeSessionStatus } from './office-session';
import { tokenExpiresAt } from './token-expiry';

/** O que a store usa de fora (injetável nos testes). */
export interface OfficeSessionDeps {
  connect(): OfficeSocket;
  refreshSession(): Promise<AuthResponse | null>;
  getAccessToken(): string | null;
  expireSession(): void;
}

type ServerEvent = keyof ServerToClientEvents;
type Payload<E extends ServerEvent> = Parameters<ServerToClientEvents[E]>[0];
type AnyHandler = (payload: never) => void;

const SERVER_EVENTS = [
  'player:joined',
  'player:left',
  'player:moved',
  'player:presence',
  'player:updated',
  'player:media',
  'chat:message',
  'session:replaced',
  'zone:locked',
  'office:map-updated',
  'office:removed',
] as const satisfies readonly ServerEvent[];

/** Eventos que mudam o estado e esperam o snapshot quando chegam durante o join. */
type StateEvent = Exclude<ServerEvent, 'chat:message' | 'session:replaced' | 'office:removed'>;

/** Erros de `office:join` que não adianta tentar de novo. */
const TERMINAL_JOIN_ERRORS: ReadonlySet<ErrorCode> = new Set([
  'NOT_FOUND',
  'FORBIDDEN',
  'OFFICE_FULL',
  'VALIDATION_FAILED',
]);

/** Espera antes de refazer um `office:join` que falhou por erro passageiro. */
export const JOIN_RETRY_MS = 2_000;
/** Renova o access token quando faltar menos que isso para vencer (docs/EVENTS.md §12). */
export const TOKEN_REFRESH_LEAD_MS = 60_000;
/** De quanto em quanto tempo confere o vencimento do token. */
export const TOKEN_CHECK_MS = 10_000;
/** Depois de uma renovação que falhou por rede, espera isso para tentar de novo. */
export const TOKEN_RETRY_MS = 15_000;
/** Intervalo do recálculo de `selfZoneId` enquanto o próprio avatar anda. */
export const ZONE_TICK_MS = 100;
/** Ao sair da página, espera no máximo isso pela resposta do `office:leave` antes de desligar. */
export const LEAVE_TIMEOUT_MS = 1_000;

interface State {
  status: OfficeSessionStatus;
  error: ApiError | null;
  snapshot: OfficeSnapshot | null;
  players: ReadonlyMap<string, PlayerState>;
  selfUserId: string | null;
  selfZoneId: string | null;
  lockedZoneIds: ReadonlySet<string>;
  socket: OfficeSocket | null;
}

const INITIAL: State = {
  status: 'connecting',
  error: null,
  snapshot: null,
  players: new Map(),
  selfUserId: null,
  selfZoneId: null,
  lockedZoneIds: new Set(),
  socket: null,
};

const notInOffice = () =>
  new ApiError(409, 'NOT_IN_OFFICE', 'Você ainda não está no escritório. Aguarde a conexão.');

const noLongerMember = () =>
  apiErrorFromCode('FORBIDDEN', 'Você não faz mais parte deste escritório.');

/**
 * Sessão de um escritório no cliente (docs/EVENTS.md §1.1 e §7), sem React: conecta o socket,
 * faz `office:join`, aplica os eventos, reconecta (refazendo o join, com snapshot novo) e renova
 * o token antes de vencer. O `OfficeSessionProvider` expõe com `useSyncExternalStore`.
 */
export class OfficeSessionStore {
  private state: State = INITIAL;
  private session: OfficeSession;
  private readonly listeners = new Set<() => void>();
  private readonly handlers = new Map<ServerEvent, Set<AnyHandler>>();
  private offset = 0;
  private socket: OfficeSocket | null = null;
  private running = false;
  private joining = false;
  private replaced = false;
  /** Deixou de ser membro: a sessão acabou, e nada a traz de volta. */
  private removed = false;
  private buffered: { event: StateEvent; payload: unknown }[] = [];
  private zoneOf: ReturnType<typeof createZoneLookup> | null = null;
  private joinRetry: ReturnType<typeof setTimeout> | null = null;
  private zoneTimer: ReturnType<typeof setInterval> | null = null;
  private tokenTimer: ReturnType<typeof setInterval> | null = null;
  private tokenRetryAt = 0;
  private refreshing = false;

  constructor(
    private readonly officeId: string,
    private readonly deps: OfficeSessionDeps,
  ) {
    this.session = this.build();
  }

  // ---------------------------------------------------------------- ciclo de vida

  start(): void {
    if (this.running) return;
    this.running = true;
    this.replaced = false;
    this.removed = false;
    const socket = this.deps.connect();
    this.socket = socket;
    socket.on('connect', this.onConnect);
    socket.on('disconnect', this.onDisconnect);
    for (const event of SERVER_EVENTS) {
      socket.on(event, ((payload: unknown) => this.onServerEvent(event, payload)) as never);
    }
    this.zoneTimer = setInterval(() => this.updateSelfZone(), ZONE_TICK_MS);
    this.tokenTimer = setInterval(() => void this.checkToken(), TOKEN_CHECK_MS);
    this.setState({ ...INITIAL, socket });
    if (socket.connected) this.onConnect();
  }

  /**
   * Sai da página do escritório. Quem está dentro avisa com `office:leave`, para sumir na hora;
   * F5, aba fechada e queda de rede não passam por aqui e ficam com a tolerância de 30 s.
   */
  stop(): void {
    if (!this.running) return;
    this.running = false;
    const socket = this.socket;
    this.socket = null;
    for (const timer of [this.zoneTimer, this.tokenTimer]) if (timer) clearInterval(timer);
    if (this.joinRetry) clearTimeout(this.joinRetry);
    this.zoneTimer = this.tokenTimer = this.joinRetry = null;
    if (!socket) return;
    socket.removeAllListeners();
    if (!socket.connected || this.replaced) {
      socket.disconnect();
      return;
    }
    // Só desliga depois da resposta: o Socket.IO ignora um evento que chega junto com a desconexão.
    void emitWithAck(socket, 'office:leave', {}, LEAVE_TIMEOUT_MS)
      .catch(() => undefined)
      .then(() => socket.disconnect());
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSession = (): OfficeSession => this.session;

  // ---------------------------------------------------------------- conexão e join

  private readonly onConnect = (): void => {
    void this.join();
  };

  private readonly onDisconnect = (reason: string): void => {
    if (!this.running || this.removed) return;
    this.joining = false;
    if (this.replaced) {
      this.setState({ status: 'replaced' });
      return;
    }
    this.setState({ status: this.state.snapshot ? 'reconnecting' : 'connecting' });
    // Desligado pelo servidor, o Socket.IO não reconecta sozinho.
    if (reason === 'io server disconnect') this.socket?.connect();
  };

  private async join(): Promise<void> {
    const socket = this.socket;
    if (!socket || !this.running || this.replaced || this.removed) return;
    if (this.joinRetry) clearTimeout(this.joinRetry);
    this.joinRetry = null;
    this.joining = true;
    this.buffered = [];
    try {
      const snapshot = await emitWithAck(socket, 'office:join', { officeId: this.officeId });
      if (socket !== this.socket || !this.running || this.removed) return;
      this.applySnapshot(snapshot);
    } catch (error) {
      if (socket !== this.socket || !this.running || this.removed) return;
      this.joining = false;
      const apiError =
        error instanceof ApiError ? error : new ApiError(0, 'INTERNAL', String(error));
      if (TERMINAL_JOIN_ERRORS.has(apiError.code)) {
        this.setState({ status: 'error', error: apiError });
        return;
      }
      this.setState({ error: apiError });
      if (apiError.code === 'UNAUTHORIZED') await this.refreshToken();
      this.joinRetry = setTimeout(() => {
        if (this.socket?.connected) void this.join();
      }, JOIN_RETRY_MS);
    }
  }

  private applySnapshot(snapshot: OfficeSnapshot): void {
    this.offset = snapshot.serverTime - Date.now();
    this.zoneOf = createZoneLookup(snapshot.map);
    this.joining = false;
    this.setState({
      status: 'joined',
      error: null,
      snapshot,
      selfUserId: snapshot.selfUserId,
      players: new Map(snapshot.players.map((player) => [player.userId, player])),
      lockedZoneIds: new Set(snapshot.lockedZoneIds),
    });
    // O que chegou entre entrar na sala e o ack vale por cima do snapshot.
    const buffered = this.buffered;
    this.buffered = [];
    for (const { event, payload } of buffered) this.applyEvent(event, payload);
    this.updateSelfZone();
  }

  // ---------------------------------------------------------------- eventos

  private onServerEvent(event: ServerEvent, payload: unknown): void {
    if (event === 'session:replaced') {
      this.replaced = true;
      this.setState({ status: 'replaced' });
    } else if (event === 'office:removed') {
      this.endMembership();
    } else if (event !== 'chat:message' && !this.removed) {
      if (this.joining || !this.state.snapshot) this.buffered.push({ event, payload });
      else this.applyEvent(event, payload);
    }
    for (const handler of [...(this.handlers.get(event) ?? [])]) {
      try {
        (handler as (payload: unknown) => void)(payload);
      } catch (error) {
        console.error(`[office] erro no handler de ${event}`, error);
      }
    }
  }

  /**
   * A pessoa foi removida do escritório: a sessão termina em `error`, sem nada do escritório no
   * estado (o jogo, a conversa e o chat param), e o socket é desligado para não voltar sozinho.
   */
  private endMembership(): void {
    this.removed = true;
    this.joining = false;
    this.buffered = [];
    this.zoneOf = null;
    this.setState({ ...INITIAL, status: 'error', error: noLongerMember() });
    this.socket?.disconnect();
  }

  private applyEvent(event: StateEvent, raw: unknown): void {
    switch (event) {
      case 'player:joined': {
        const player = raw as Payload<'player:joined'>;
        this.setPlayers((players) => players.set(player.userId, player));
        break;
      }
      case 'player:left': {
        const { userId } = raw as Payload<'player:left'>;
        this.setPlayers((players) => players.delete(userId));
        break;
      }
      case 'player:moved': {
        const { userId, move } = raw as Payload<'player:moved'>;
        this.patchPlayer(userId, { move });
        break;
      }
      case 'player:presence': {
        const { userId, connected } = raw as Payload<'player:presence'>;
        this.patchPlayer(userId, { connected });
        break;
      }
      case 'player:updated': {
        const { userId, displayName, avatar, role } = raw as Payload<'player:updated'>;
        this.patchPlayer(userId, { displayName, avatar, role });
        break;
      }
      case 'player:media': {
        const { userId, mic, camera, screen } = raw as Payload<'player:media'>;
        this.patchPlayer(userId, { media: { mic, camera, screen } });
        break;
      }
      case 'zone:locked': {
        const { zoneId, locked } = raw as Payload<'zone:locked'>;
        this.setLocked(zoneId, locked);
        break;
      }
      case 'office:map-updated': {
        const { mapVersion, map } = raw as Payload<'office:map-updated'>;
        this.applyMap(mapVersion, map);
        break;
      }
    }
  }

  private applyMap(mapVersion: number, map: OfficeMapData): void {
    const snapshot = this.state.snapshot;
    // Dois mapas salvos em seguida podem chegar fora de ordem: a versão só cresce.
    if (!snapshot || mapVersion <= snapshot.mapVersion) return;
    this.zoneOf = createZoneLookup(map);
    this.setState({ snapshot: { ...snapshot, mapVersion, map } });
    this.updateSelfZone();
  }

  private setPlayers(mutate: (players: Map<string, PlayerState>) => unknown): void {
    const players = new Map(this.state.players);
    mutate(players);
    this.setState({ players });
    this.updateSelfZone();
  }

  private patchPlayer(userId: string, patch: Partial<PlayerState>): void {
    const player = this.state.players.get(userId);
    if (!player) return;
    this.setPlayers((players) => players.set(userId, { ...player, ...patch }));
  }

  private setLocked(zoneId: string, locked: boolean): void {
    if (this.state.lockedZoneIds.has(zoneId) === locked) return;
    const lockedZoneIds = new Set(this.state.lockedZoneIds);
    if (locked) lockedZoneIds.add(zoneId);
    else lockedZoneIds.delete(zoneId);
    this.setState({ lockedZoneIds });
  }

  private updateSelfZone(): void {
    const { selfUserId, players } = this.state;
    const self = selfUserId ? players.get(selfUserId) : undefined;
    const selfZoneId =
      self && this.zoneOf
        ? (this.zoneOf(currentTile(self.move, this.serverNow()))?.id ?? null)
        : null;
    if (selfZoneId !== this.state.selfZoneId) this.setState({ selfZoneId });
  }

  // ---------------------------------------------------------------- ações

  private readonly serverNow = (): number => Date.now() + this.offset;

  private readonly move = async (to: TilePos): Promise<MoveState> => {
    const socket = this.requireJoined();
    const { move } = await emitWithAck(socket, 'player:move', { to });
    const self = this.state.selfUserId;
    if (self) this.patchPlayer(self, { move });
    return move;
  };

  private readonly setZoneLock = async (zoneId: string, locked: boolean): Promise<void> => {
    const socket = this.requireJoined();
    const result = await emitWithAck(socket, 'zone:lock', { zoneId, locked });
    this.setLocked(result.zoneId, result.locked);
  };

  private readonly setMediaState = async (media: MediaState): Promise<void> => {
    const socket = this.requireJoined();
    await emitWithAck(socket, 'media:state', media);
    const self = this.state.selfUserId;
    if (self) this.patchPlayer(self, { media: { ...media } });
  };

  private readonly on = <E extends ServerEvent>(
    event: E,
    handler: ServerToClientEvents[E],
  ): (() => void) => {
    let set = this.handlers.get(event);
    if (!set) {
      set = new Set();
      this.handlers.set(event, set);
    }
    const entry = handler as AnyHandler;
    set.add(entry);
    return () => {
      set.delete(entry);
    };
  };

  private requireJoined(): OfficeSocket {
    if (!this.socket || this.state.status !== 'joined') throw notInOffice();
    return this.socket;
  }

  // ---------------------------------------------------------------- token

  /** Renova o access token um pouco antes de vencer: a reconexão já usa um token válido. */
  private async checkToken(): Promise<void> {
    if (this.refreshing || Date.now() < this.tokenRetryAt) return;
    const expiresAt = tokenExpiresAt(this.deps.getAccessToken());
    if (expiresAt === null || expiresAt - Date.now() > TOKEN_REFRESH_LEAD_MS) return;
    await this.refreshToken();
  }

  private async refreshToken(): Promise<void> {
    if (this.refreshing) return;
    this.refreshing = true;
    try {
      const response = await this.deps.refreshSession();
      if (!response && this.running) this.deps.expireSession();
    } catch {
      // Sem rede: tenta de novo daqui a pouco.
      this.tokenRetryAt = Date.now() + TOKEN_RETRY_MS;
    } finally {
      this.refreshing = false;
    }
  }

  // ---------------------------------------------------------------- estado

  private setState(patch: Partial<State>): void {
    this.state = { ...this.state, ...patch };
    this.session = this.build();
    for (const listener of [...this.listeners]) listener();
  }

  private build(): OfficeSession {
    const { status, error, snapshot, players, selfUserId, selfZoneId, lockedZoneIds, socket } =
      this.state;
    return {
      status,
      error,
      snapshot,
      players,
      selfUserId,
      selfZoneId,
      lockedZoneIds,
      socket,
      serverNow: this.serverNow,
      move: this.move,
      setZoneLock: this.setZoneLock,
      setMediaState: this.setMediaState,
      on: this.on,
    };
  }
}
