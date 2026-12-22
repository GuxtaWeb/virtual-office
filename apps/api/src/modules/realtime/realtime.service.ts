import {
  Inject,
  Injectable,
  Logger,
  type BeforeApplicationShutdown,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import {
  MEDIA_OFF,
  createZoneLookup,
  currentTile,
  entryTile,
  finalTile,
  idleMove,
  type MediaState,
  type MoveState,
  type OfficeJoinInput,
  type OfficeMapData,
  type OfficeRole,
  type OfficeSnapshot,
  type PlayerMoveInput,
  type PlayerState,
  type ZoneLockInput,
} from '@vo/shared';
import { OfficeAccessService } from '../../common/access/office-access.service.js';
import { AppException } from '../../common/errors/app-exception.js';
import { DomainEvents, type DomainEventMap } from '../../common/events/domain-events.js';
import { OfficeMapService, type CurrentOfficeMap } from '../../common/maps/office-map.service.js';
import {
  RealtimeEmitter,
  type TypedServer,
  type TypedSocket,
} from '../../common/realtime/realtime-emitter.service.js';
import { rooms } from '../../common/realtime/rooms.js';
import { KeyedMutex } from './keyed-mutex.js';
import { planMove } from './movement-rules.js';
import { PlayerDirectory, type PlayerProfile } from './player-directory.js';
import { isExpired, type PresenceRecord } from './presence-record.js';
import { KEEP, PresenceService } from './presence.service.js';
import { RateLimiter } from './rate-limiter.js';
import {
  REALTIME_CLOCK,
  REALTIME_OPTIONS,
  type RealtimeClock,
  type RealtimeOptions,
} from './realtime.constants.js';
import { moveAfterMapChange } from './relocate.js';
import { ZoneLockService } from './zone-lock.service.js';

/** Resultado de ocupar a presença no `office:join`. */
interface SeatClaim {
  /** Presença que já existia e ainda valia (reconexão ou outra aba), ou `null` se é entrada nova. */
  previous: PresenceRecord | null;
  next: PresenceRecord;
  /** Mapa em que a posição foi conferida; é o do snapshot. */
  current: CurrentOfficeMap;
}

/**
 * Regras do tempo real (docs/EVENTS.md): entrar e sair do escritório, um socket por usuário por
 * escritório, movimento autoritativo, tranca de sala, mídia e perfil. O gateway só valida o
 * payload e devolve o `Ack`; tudo o que muda a presença de um jogador passa pela fila desse
 * jogador (`KeyedMutex`) e pela troca atômica do Redis (`PresenceService.update`).
 *
 * O mapa, o papel e o vínculo podem mudar no banco a qualquer momento, até por outra instância.
 * Por isso, quem grava uma presença com base neles **lê de novo depois de gravar**: ou essa leitura
 * já traz a mudança, ou o evento de domínio, publicado depois do commit, encontra o que foi gravado.
 */
@Injectable()
export class RealtimeService implements OnModuleInit, OnModuleDestroy, BeforeApplicationShutdown {
  private readonly logger = new Logger(RealtimeService.name);
  private readonly mutex = new KeyedMutex();
  private readonly unsubscribe: (() => void)[] = [];
  private server: TypedServer | null = null;
  private sweepTimer: NodeJS.Timeout | null = null;
  private sweeping = false;
  private sweepFailing = false;
  private shuttingDown = false;
  /** Escritórios com presença na tolerância de reconexão que esta instância acompanha. */
  private readonly watched = new Set<string>();

  constructor(
    private readonly presence: PresenceService,
    private readonly zoneLocks: ZoneLockService,
    private readonly rateLimiter: RateLimiter,
    private readonly directory: PlayerDirectory,
    private readonly access: OfficeAccessService,
    private readonly maps: OfficeMapService,
    private readonly emitter: RealtimeEmitter,
    private readonly events: DomainEvents,
    @Inject(REALTIME_OPTIONS) private readonly options: RealtimeOptions,
    @Inject(REALTIME_CLOCK) private readonly clock: RealtimeClock,
  ) {}

  onModuleInit(): void {
    this.unsubscribe.push(
      this.events.on('user.profile-updated', (payload) => this.onProfileUpdated(payload)),
      this.events.on('office.map-updated', (payload) => this.onMapUpdated(payload)),
      this.events.on('office.member-removed', (payload) => this.onMemberRemoved(payload)),
      this.events.on('office.member-updated', (payload) => this.onMemberUpdated(payload)),
    );
  }

  onModuleDestroy(): void {
    for (const off of this.unsubscribe.splice(0)) off();
    this.stopSweeper();
  }

  /**
   * Antes de o Socket.IO fechar: as presenças dos sockets desta instância entram na tolerância
   * (em vez de sumirem), para quem reconectar em outra instância ou depois do reinício não ver
   * ninguém sair e entrar. A queda que o fechamento provoca é ignorada.
   */
  async beforeApplicationShutdown(): Promise<void> {
    this.shuttingDown = true;
    this.stopSweeper();
    if (!this.server) return;
    const sockets = [...this.server.sockets.sockets.values()];
    await Promise.allSettled(sockets.map((socket) => this.markDisconnected(socket)));
  }

  /** O gateway entrega o servidor Socket.IO no `afterInit`; a varredura começa aqui. */
  attachServer(server: TypedServer): void {
    this.server = server;
    server.sockets.adapter.on('leave-room', this.onLeaveRoom);
    this.startSweeper();
  }

  /**
   * Quem é tirado da sala do escritório (por esta instância ou por outra, `onMemberRemoved`) deixa
   * de estar nele: os eventos seguintes do socket respondem `NOT_IN_OFFICE`. A queda da conexão
   * também esvazia as salas, mas aí o escritório fica, para a tolerância (`markDisconnected`); por
   * isso a conferência espera a queda terminar.
   */
  private readonly onLeaveRoom = (room: string, socketId: string): void => {
    const socket = this.requireServer().sockets.sockets.get(socketId);
    if (!socket) return;
    queueMicrotask(() => {
      const { officeId } = socket.data;
      if (officeId === null || rooms.office(officeId) !== room) return;
      if (socket.connected && !socket.rooms.has(room)) socket.data.officeId = null;
    });
  };

  // ------------------------------------------------------------------ office:join

  async join(socket: TypedSocket, { officeId }: OfficeJoinInput): Promise<OfficeSnapshot> {
    await this.rateLimiter.consume('state', socket.id);
    const { userId } = socket.data.user;
    const role = await this.access.requireRole(officeId, userId);
    const [officeName, profile] = await Promise.all([
      this.directory.getOfficeName(officeId),
      this.directory.getProfile(userId),
    ]);
    if (officeName === null || profile === null) {
      throw new AppException('NOT_FOUND', 'Escritório não encontrado.');
    }

    // Um socket fica em um escritório por vez (docs/EVENTS.md §12, item 4).
    if (socket.data.officeId !== null && socket.data.officeId !== officeId) {
      await this.leave(socket);
    }
    if (socket.disconnected) throw new AppException('NOT_IN_OFFICE');

    // Entra na sala antes de ler o mapa e a presença: nenhum evento entre o snapshot e o ack se
    // perde (o cliente aplica os que chegarem antes do ack depois do snapshot).
    const room = rooms.office(officeId);
    socket.data.officeId = officeId;
    await socket.join(room);
    let current: CurrentOfficeMap;
    try {
      const claim = await this.mutex.run(this.key(officeId, userId), () =>
        this.claimSeat(socket, officeId, role, profile),
      );
      current = claim.current;
      this.announceClaim(socket, officeId, claim);
    } catch (error) {
      if (socket.data.officeId === officeId) {
        socket.data.officeId = null;
        await socket.leave(room);
      }
      throw error;
    }

    void this.detectOrphans(officeId).catch((error: unknown) =>
      this.logError(`Falha ao procurar presenças órfãs em ${officeId}`, error),
    );
    const lockedZoneIds = await this.releaseEmptyLocks(officeId, current.map);
    const records = await this.presence.listRecords(officeId);
    const now = this.clock.now();
    return {
      office: { id: officeId, name: officeName },
      mapVersion: current.version,
      map: current.map,
      selfUserId: userId,
      players: this.presence.livePlayers(records, now),
      lockedZoneIds,
      serverTime: now,
    };
  }

  /**
   * Ocupa a presença do usuário com este socket. Se ela ainda vale (reconexão ou outra aba),
   * mantém o `MoveState` e a mídia; senão, entra nova no `spawn` ou, se já tem alguém parado (ou
   * chegando) nele, no tile livre ao lado (`entryTile`).
   */
  private async claimSeat(
    socket: TypedSocket,
    officeId: string,
    role: OfficeRole,
    profile: PlayerProfile,
  ): Promise<SeatClaim> {
    const { userId } = socket.data.user;
    const current = await this.maps.getCurrent(officeId);
    const present = this.presence.livePlayers(
      await this.presence.listRecords(officeId),
      this.clock.now(),
    );
    const entry = entryTile(
      current.map,
      present.filter((player) => player.userId !== userId).map((player) => finalTile(player.move)),
    );
    let previous: PresenceRecord | null = null;
    const claim = () =>
      this.presence.update(
        officeId,
        userId,
        (record) => {
          const now = this.clock.now();
          previous = record && !isExpired(record, now, this.options.graceMs) ? record : null;
          const player: PlayerState = previous
            ? { ...previous.player, ...profile, role, connected: true }
            : {
                userId,
                ...profile,
                role,
                move: idleMove(entry, now),
                connected: true,
                media: MEDIA_OFF,
              };
          return { player, socketId: socket.id, disconnectedAt: null };
        },
        { maxPlayers: this.options.maxPlayers },
      );
    let result = await claim();
    if (result.outcome === 'full' && (await this.purgeExpired(officeId)) > 0) {
      // Presenças vencidas que a varredura ainda não apagou não ocupam lugar.
      result = await claim();
    }
    if (result.outcome === 'full') throw new AppException('OFFICE_FULL');
    try {
      return { previous, ...(await this.confirmSeat(socket, officeId, result.next!, current)) };
    } catch (error) {
      // Devolve a presença a quem a tinha (outra aba, ou a tolerância), como se não tivesse entrado.
      // A posição fica: ela pode ter mudado com o mapa.
      await this.presence.update(officeId, userId, (record) => {
        if (record?.socketId !== socket.id) return KEEP;
        const { move } = record.player;
        return previous && { ...previous, player: { ...previous.player, move } };
      });
      throw error;
    }
  }

  /**
   * Confere, com a presença já gravada, o que pode ter mudado enquanto a pessoa entrava: se ela
   * ainda é membro, com que papel, e o mapa.
   */
  private async confirmSeat(
    socket: TypedSocket,
    officeId: string,
    seated: PresenceRecord,
    used: CurrentOfficeMap,
  ): Promise<Pick<SeatClaim, 'next' | 'current'>> {
    const { userId } = socket.data.user;
    const role = await this.access.requireRole(officeId, userId);
    const current = await this.settleOnLatestMap(officeId, userId, used);
    const { next } = await this.presence.update(officeId, userId, (record) => {
      if (record?.socketId !== socket.id) return KEEP;
      if (record.player.role === role) return KEEP;
      return { ...record, player: { ...record.player, role } };
    });
    // Saiu do escritório, ou caiu, antes de terminar de entrar.
    if (socket.data.officeId !== officeId) throw new AppException('NOT_IN_OFFICE');
    return { next: next ?? seated, current };
  }

  private announceClaim(
    socket: TypedSocket,
    officeId: string,
    { previous, next }: SeatClaim,
  ): void {
    const others = this.emitter.toOffice(officeId).except(socket.id);
    const { userId, displayName, avatar, role } = next.player;
    if (!previous) {
      others.emit('player:joined', next.player);
      return;
    }
    if (
      previous.disconnectedAt === null &&
      previous.socketId !== null &&
      previous.socketId !== socket.id
    ) {
      this.replaceSocket(previous.socketId);
    }
    if (!previous.player.connected) others.emit('player:presence', { userId, connected: true });
    if (
      previous.player.displayName !== displayName ||
      previous.player.role !== role ||
      JSON.stringify(previous.player.avatar) !== JSON.stringify(avatar)
    ) {
      others.emit('player:updated', { userId, displayName, avatar, role });
    }
  }

  /** O socket antigo da mesma conta recebe `session:replaced` e é desligado (sem reconexão automática). */
  private replaceSocket(socketId: string): void {
    const server = this.requireServer();
    server.to(socketId).emit('session:replaced', {});
    server.in(socketId).disconnectSockets(true);
  }

  // ------------------------------------------------------------------ office:leave

  async leave(socket: TypedSocket): Promise<null> {
    const officeId = socket.data.officeId;
    if (officeId === null) return null;
    const { userId } = socket.data.user;
    socket.data.officeId = null;
    await socket.leave(rooms.office(officeId));

    const result = await this.mutex.run(this.key(officeId, userId), () =>
      this.presence.update(officeId, userId, (current) =>
        current?.socketId === socket.id ? null : KEEP,
      ),
    );
    if (result.outcome === 'updated') {
      this.emitter.toOffice(officeId).emit('player:left', { userId });
      // Se a pessoa estava sozinha numa sala trancada, a tranca cai agora (docs/EVENTS.md §5).
      await this.releaseEmptyLocksSafely(officeId);
    }
    return null;
  }

  // ------------------------------------------------------------------ player:move

  /**
   * Movimento autoritativo (docs/EVENTS.md §4.2): limite de taxa por socket, rota a partir do
   * próximo tile com as salas trancadas bloqueadas (`planMove`), gravação na presença e
   * `player:moved` para os outros.
   */
  async move(socket: TypedSocket, { to }: PlayerMoveInput): Promise<{ move: MoveState }> {
    const officeId = this.requireOffice(socket);
    const { userId } = socket.data.user;
    await this.rateLimiter.consume('move', socket.id);

    return this.mutex.run(this.key(officeId, userId), async () => {
      const current = await this.maps.getCurrent(officeId);
      const { map } = current;
      // Uma sala que esvaziou desde a última varredura não barra ninguém.
      const lockedZoneIds = await this.releaseEmptyLocks(officeId, map);
      await this.presence.update(officeId, userId, (record) => {
        if (record?.socketId !== socket.id) throw new AppException('NOT_IN_OFFICE');
        const plan = planMove({
          map,
          move: record.player.move,
          role: record.player.role,
          to,
          lockedZoneIds,
          now: this.clock.now(),
        });
        if (!plan.ok) throw new AppException(plan.code);
        return { ...record, player: { ...record.player, move: plan.move } };
      });
      await this.settleOnLatestMap(officeId, userId, current);

      const record = await this.presence.getRecord(officeId, userId);
      if (record?.socketId !== socket.id) throw new AppException('NOT_IN_OFFICE');
      const { move } = record.player;
      this.emitter.toOffice(officeId).except(socket.id).emit('player:moved', { userId, move });
      return { move };
    });
  }

  // ------------------------------------------------------------------ mapa novo

  /**
   * Alguém salvou o mapa (docs/EVENTS.md §3.2): o mapa novo vai para todos e, logo depois, o
   * `player:moved` de quem ficou em lugar impossível, inclusive quem está na tolerância de
   * reconexão. A tranca de uma sala que sumiu ou virou aberta cai. Um mapa por vez em cada
   * escritório; se outro foi salvo no meio (até em outra instância), refaz com ele.
   */
  private onMapUpdated({ officeId }: DomainEventMap['office.map-updated']): Promise<void> {
    return this.mutex.run(this.key(officeId, ''), async () => {
      this.maps.invalidate(officeId);
      let current = await this.maps.getCurrent(officeId);
      for (;;) {
        const { version, map } = current;
        this.emitter.toOffice(officeId).emit('office:map-updated', { mapVersion: version, map });
        const records = await this.presence.listRecords(officeId);
        await Promise.all(
          [...records.keys()].map((userId) =>
            this.mutex.run(this.key(officeId, userId), () => this.relocate(officeId, userId, map)),
          ),
        );
        current = await this.maps.getCurrent(officeId);
        if (current.version === version) break;
      }
      await this.releaseEmptyLocks(officeId, current.map);
    });
  }

  /** Tira a pessoa do que o mapa bloqueou e avisa todos, inclusive ela. Roda na fila do jogador. */
  private async relocate(officeId: string, userId: string, map: OfficeMapData): Promise<void> {
    const result = await this.presence.update(officeId, userId, (record) => {
      if (!record) return KEEP;
      const move = moveAfterMapChange(map, record.player.move, this.clock.now());
      if (move === record.player.move) return KEEP;
      return { ...record, player: { ...record.player, move } };
    });
    if (result.outcome === 'updated') {
      const { move } = result.next!.player;
      this.emitter.toOffice(officeId).emit('player:moved', { userId, move });
    }
  }

  /**
   * Depois de gravar uma posição calculada com o mapa `used`: se outra versão foi salva nesse meio,
   * acerta a posição com ela. Devolve o mapa em que a posição vale. Roda na fila do jogador.
   */
  private async settleOnLatestMap(
    officeId: string,
    userId: string,
    used: CurrentOfficeMap,
  ): Promise<CurrentOfficeMap> {
    let current = used;
    for (;;) {
      const latest = await this.maps.getCurrent(officeId);
      if (latest.version === current.version) return current;
      await this.relocate(officeId, userId, latest.map);
      current = latest;
    }
  }

  // ------------------------------------------------------------------ zone:lock

  /**
   * Tranca ou destranca uma sala privada (docs/EVENTS.md §5). Só zona `PRIVATE` (senão
   * `FORBIDDEN`) e só para quem está dentro dela agora (senão `NOT_IN_ZONE`), inclusive `OWNER`
   * e `ADMIN`. A mudança vai para todo o escritório em `zone:locked`.
   */
  async setZoneLock(
    socket: TypedSocket,
    { zoneId, locked }: ZoneLockInput,
  ): Promise<{ zoneId: string; locked: boolean }> {
    const officeId = this.requireOffice(socket);
    await this.rateLimiter.consume('state', socket.id);
    const { userId } = socket.data.user;
    const { map } = await this.maps.getCurrent(officeId);
    const zone = map.zones.find((candidate) => candidate.id === zoneId);
    if (!zone) throw new AppException('NOT_IN_ZONE');
    if (zone.kind !== 'PRIVATE') {
      throw new AppException('FORBIDDEN', 'Só as salas privadas podem ser trancadas.');
    }
    const record = await this.presence.getRecord(officeId, userId);
    if (record?.socketId !== socket.id) throw new AppException('NOT_IN_OFFICE');
    const here = createZoneLookup(map)(currentTile(record.player.move, this.clock.now()));
    if (here?.id !== zoneId) throw new AppException('NOT_IN_ZONE');

    const changed = locked
      ? await this.zoneLocks.lock(officeId, zoneId, userId)
      : await this.zoneLocks.unlock(officeId, zoneId);
    if (changed) {
      this.emitter.toOffice(officeId).emit('zone:locked', { zoneId, locked, byUserId: userId });
    }
    return { zoneId, locked };
  }

  /**
   * Solta a tranca das salas que esvaziaram (e das que deixaram de ser salas privadas) e avisa o
   * escritório com `zone:locked { locked: false, byUserId: null }`. Devolve as que continuam
   * trancadas. Sem tranca nenhuma, é uma leitura só.
   */
  private async releaseEmptyLocks(officeId: string, map?: OfficeMapData): Promise<string[]> {
    const locks = await this.zoneLocks.list(officeId);
    if (locks.size === 0) return [];
    const [current, records] = await Promise.all([
      map ? { map } : this.maps.getCurrent(officeId),
      this.presence.listRecords(officeId),
    ]);
    const now = this.clock.now();
    const players = this.presence.livePlayers(records, now);
    const { released, locked } = await this.zoneLocks.releaseEmpty(
      officeId,
      locks,
      current.map,
      players,
      now,
    );
    for (const zoneId of released) {
      this.emitter
        .toOffice(officeId)
        .emit('zone:locked', { zoneId, locked: false, byUserId: null });
    }
    return locked;
  }

  private async releaseEmptyLocksSafely(officeId: string): Promise<void> {
    try {
      await this.releaseEmptyLocks(officeId);
    } catch (error) {
      this.logError(`Falha ao soltar as trancas vazias de ${officeId}`, error);
    }
  }

  // ------------------------------------------------------------------ media:state

  async setMediaState(socket: TypedSocket, media: MediaState): Promise<null> {
    const officeId = this.requireOffice(socket);
    await this.rateLimiter.consume('state', socket.id);
    const { userId } = socket.data.user;
    await this.mutex.run(this.key(officeId, userId), () =>
      this.presence.update(officeId, userId, (current) => {
        if (current?.socketId !== socket.id) throw new AppException('NOT_IN_OFFICE');
        return { ...current, player: { ...current.player, media } };
      }),
    );
    this.emitter
      .toOffice(officeId)
      .except(socket.id)
      .emit('player:media', { userId, ...media });
    return null;
  }

  // ------------------------------------------------------------------ queda do socket

  /**
   * Queda do socket (docs/EVENTS.md §7): a presença fica, com `disconnectedAt`, por
   * `PRESENCE_GRACE_MS`. A varredura emite `player:presence false` depois de `offlineDelayMs`
   * (uma reconexão mais rápida não aparece) e `player:left` no fim da tolerância.
   */
  async handleDisconnect(socket: TypedSocket): Promise<void> {
    if (this.shuttingDown) return;
    try {
      await this.markDisconnected(socket);
    } catch (error) {
      this.logError(`Falha ao tratar a queda do socket ${socket.id}`, error);
    }
  }

  private async markDisconnected(socket: TypedSocket): Promise<void> {
    const officeId = socket.data.officeId;
    if (officeId === null) return;
    const { userId } = socket.data.user;
    socket.data.officeId = null;
    const result = await this.mutex.run(this.key(officeId, userId), () =>
      this.presence.update(officeId, userId, (current) =>
        current?.socketId === socket.id && current.disconnectedAt === null
          ? { ...current, disconnectedAt: this.clock.now() }
          : KEEP,
      ),
    );
    if (result.outcome === 'updated') this.watched.add(officeId);
  }

  /** Passa para `connected: false` quem caiu há mais de `offlineDelayMs` e avisa a sala. */
  private async markOffline(officeId: string, userId: string): Promise<void> {
    const result = await this.mutex.run(this.key(officeId, userId), () =>
      this.presence.update(officeId, userId, (current) => {
        if (current?.disconnectedAt == null || !current.player.connected) return KEEP;
        const now = this.clock.now();
        if (isExpired(current, now, this.options.graceMs)) return KEEP;
        if (now - current.disconnectedAt < this.options.offlineDelayMs) return KEEP;
        return { ...current, player: { ...current.player, connected: false } };
      }),
    );
    if (result.outcome === 'updated') {
      this.emitter.toOffice(officeId).emit('player:presence', { userId, connected: false });
    }
  }

  /** Apaga a presença cuja tolerância acabou. `true` se apagou (e avisou a sala). */
  private async expire(officeId: string, userId: string): Promise<boolean> {
    const result = await this.mutex.run(this.key(officeId, userId), () =>
      this.presence.update(officeId, userId, (current) =>
        current && isExpired(current, this.clock.now(), this.options.graceMs) ? null : KEEP,
      ),
    );
    if (result.outcome !== 'updated') return false;
    this.emitter.toOffice(officeId).emit('player:left', { userId });
    return true;
  }

  /** Apaga todas as presenças vencidas do escritório; devolve quantas. */
  private async purgeExpired(officeId: string): Promise<number> {
    const now = this.clock.now();
    let purged = 0;
    for (const [userId, record] of await this.presence.listRecords(officeId)) {
      if (isExpired(record, now, this.options.graceMs) && (await this.expire(officeId, userId))) {
        purged++;
      }
    }
    return purged;
  }

  /**
   * Presenças "conectadas" cujo socket não existe em instância nenhuma (a API caiu sem
   * desligar) entram na tolerância. Lê a presença antes dos sockets: quem entrou depois da
   * leitura não é confundido com órfão (o socket entra na sala antes de gravar a presença).
   */
  private async detectOrphans(officeId: string): Promise<void> {
    const records = await this.presence.listRecords(officeId);
    const live = new Set(
      (await this.requireServer().in(rooms.office(officeId)).fetchSockets()).map((s) => s.id),
    );
    for (const [userId, record] of records) {
      if (record.disconnectedAt !== null || (record.socketId && live.has(record.socketId))) {
        continue;
      }
      const result = await this.mutex.run(this.key(officeId, userId), () =>
        this.presence.update(officeId, userId, (current) =>
          current?.disconnectedAt === null && current.socketId === record.socketId
            ? { ...current, disconnectedAt: this.clock.now() }
            : KEEP,
        ),
      );
      if (result.outcome === 'updated') this.watched.add(officeId);
    }
  }

  // ------------------------------------------------------------------ perfil

  private async onProfileUpdated({
    userId,
    displayName,
    avatar,
  }: DomainEventMap['user.profile-updated']): Promise<void> {
    const officeIds = await this.directory.listOfficeIds(userId);
    await Promise.all(
      officeIds.map(async (officeId) => {
        const result = await this.mutex.run(this.key(officeId, userId), () =>
          this.presence.update(officeId, userId, (current) =>
            current ? { ...current, player: { ...current.player, displayName, avatar } } : KEEP,
          ),
        );
        if (result.outcome === 'updated') {
          const { role } = result.next!.player;
          this.emitter
            .toOffice(officeId)
            .emit('player:updated', { userId, displayName, avatar, role });
        }
      }),
    );
  }

  // ------------------------------------------------------------------ membros

  /**
   * A pessoa deixou de ser membro: some do escritório na hora, conectada ou na tolerância. Só o
   * socket dela neste escritório sai das salas e recebe `office:removed`; a conexão continua, e
   * outra aba em outro escritório não percebe nada.
   */
  private async onMemberRemoved({
    officeId,
    userId,
  }: DomainEventMap['office.member-removed']): Promise<void> {
    const removed = await this.mutex.run(this.key(officeId, userId), async () => {
      const { previous } = await this.presence.update(officeId, userId, () => null);
      const server = this.requireServer();
      const [person, room] = [rooms.user(userId), rooms.office(officeId)];
      // Com o adapter do Redis, até os sockets desta instância só sairiam na volta do pub/sub.
      server.local.in(person).socketsLeave(room);
      server.in(person).socketsLeave(room);
      if (!previous) return false;

      const others = this.emitter.toOffice(officeId);
      if (previous.socketId !== null) {
        server.to(previous.socketId).emit('office:removed', {});
        others.except(previous.socketId).emit('player:left', { userId });
      } else {
        others.emit('player:left', { userId });
      }
      return true;
    });
    if (removed) await this.releaseEmptyLocksSafely(officeId);
  }

  /**
   * O papel mudou: vale na hora (a tranca de sala lê o papel da presença). Lê do banco em vez de
   * usar o do evento, para duas trocas seguidas terminarem sempre no papel que ficou.
   */
  private async onMemberUpdated({
    officeId,
    userId,
  }: DomainEventMap['office.member-updated']): Promise<void> {
    await this.mutex.run(this.key(officeId, userId), async () => {
      const role = await this.access.getRole(officeId, userId);
      if (role === null) return;
      const result = await this.presence.update(officeId, userId, (record) =>
        record && record.player.role !== role
          ? { ...record, player: { ...record.player, role } }
          : KEEP,
      );
      if (result.outcome !== 'updated') return;
      const { displayName, avatar } = result.next!.player;
      this.emitter.toOffice(officeId).emit('player:updated', { userId, displayName, avatar, role });
    });
  }

  // ------------------------------------------------------------------ varredura

  /**
   * A cada `sweepIntervalMs`, revê os escritórios com sockets nesta instância e os que têm
   * presença na tolerância: queda (`player:presence`, `player:left`) e a tranca das salas que
   * esvaziaram com o movimento (não existe evento de "cheguei", docs/EVENTS.md §4.3).
   */
  private startSweeper(): void {
    if (this.sweepTimer) return;
    this.sweepTimer = setInterval(() => void this.sweep(), this.options.sweepIntervalMs);
    this.sweepTimer.unref();
  }

  private stopSweeper(): void {
    if (this.sweepTimer) clearInterval(this.sweepTimer);
    this.sweepTimer = null;
  }

  private async sweep(): Promise<void> {
    if (this.sweeping || !this.server) return;
    this.sweeping = true;
    let failed = false;
    try {
      for (const officeId of new Set([...this.localOfficeIds(), ...this.watched])) {
        try {
          await this.sweepOffice(officeId);
        } catch (error) {
          failed = true;
          // Com o Redis fora, loga a primeira falha, não uma por segundo.
          if (!this.sweepFailing) this.logError(`Falha na varredura de ${officeId}`, error);
        }
      }
    } finally {
      this.sweepFailing = failed;
      this.sweeping = false;
    }
  }

  /** Tolerância de reconexão das presenças caídas e trancas das salas que esvaziaram. */
  private async sweepOffice(officeId: string): Promise<void> {
    const now = this.clock.now();
    let pending = false;
    for (const [userId, record] of await this.presence.listRecords(officeId)) {
      if (record.disconnectedAt === null) continue;
      if (isExpired(record, now, this.options.graceMs)) {
        await this.expire(officeId, userId);
      } else {
        pending = true;
        if (record.player.connected && now - record.disconnectedAt >= this.options.offlineDelayMs) {
          await this.markOffline(officeId, userId);
        }
      }
    }
    if (!pending) this.watched.delete(officeId);
    await this.releaseEmptyLocks(officeId);
  }

  /** Escritórios em que algum socket desta instância entrou. */
  private localOfficeIds(): Set<string> {
    const officeIds = new Set<string>();
    for (const socket of this.requireServer().sockets.sockets.values()) {
      if (socket.data.officeId) officeIds.add(socket.data.officeId);
    }
    return officeIds;
  }

  // ------------------------------------------------------------------ apoio

  private requireOffice(socket: TypedSocket): string {
    const officeId = socket.data.officeId;
    if (officeId === null) throw new AppException('NOT_IN_OFFICE');
    return officeId;
  }

  private requireServer(): TypedServer {
    if (!this.server) throw new Error('RealtimeService: o servidor Socket.IO ainda não existe.');
    return this.server;
  }

  /** Chave da fila de um jogador num escritório. */
  private key(officeId: string, userId: string): string {
    return `${officeId}\u0000${userId}`;
  }

  private logError(message: string, error: unknown): void {
    this.logger.error(
      `${message}: ${error instanceof Error ? error.message : String(error)}`,
      error instanceof Error ? error.stack : undefined,
    );
  }
}
