import {
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import {
  MEDIA_OFF,
  idleMove,
  type MediaState,
  type OfficeJoinInput,
  type OfficeMapData,
  type OfficeRole,
  type OfficeSnapshot,
  type PlayerState,
} from '@vo/shared';
import { OfficeAccessService } from '../../common/access/office-access.service.js';
import { AppException } from '../../common/errors/app-exception.js';
import { DomainEvents, type DomainEventMap } from '../../common/events/domain-events.js';
import { OfficeMapService } from '../../common/maps/office-map.service.js';
import {
  RealtimeEmitter,
  type TypedServer,
  type TypedSocket,
} from '../../common/realtime/realtime-emitter.service.js';
import { rooms } from '../../common/realtime/rooms.js';
import { KeyedMutex } from './keyed-mutex.js';
import { PlayerDirectory, type PlayerProfile } from './player-directory.js';
import { isExpired, type PresenceRecord } from './presence-record.js';
import { KEEP, PresenceService } from './presence.service.js';
import { REALTIME_OPTIONS, type RealtimeOptions } from './realtime.constants.js';

/** Resultado de ocupar a presença no `office:join`. */
interface SeatClaim {
  /** Presença que já existia e ainda valia (reconexão ou outra aba), ou `null` se é entrada nova. */
  previous: PresenceRecord | null;
  next: PresenceRecord;
}

/**
 * Regras do tempo real (docs/EVENTS.md): entrar e sair do escritório, um socket por usuário por
 * escritório, mídia e perfil. O gateway só valida o payload e devolve o `Ack`; tudo o que muda a
 * presença de um jogador passa pela fila desse jogador (`KeyedMutex`) e pela troca atômica do
 * Redis (`PresenceService.update`).
 */
@Injectable()
export class RealtimeService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RealtimeService.name);
  private readonly mutex = new KeyedMutex();
  private readonly unsubscribe: (() => void)[] = [];
  private server: TypedServer | null = null;

  constructor(
    private readonly presence: PresenceService,
    private readonly directory: PlayerDirectory,
    private readonly access: OfficeAccessService,
    private readonly maps: OfficeMapService,
    private readonly emitter: RealtimeEmitter,
    private readonly events: DomainEvents,
    @Inject(REALTIME_OPTIONS) private readonly options: RealtimeOptions,
  ) {}

  onModuleInit(): void {
    this.unsubscribe.push(
      this.events.on('user.profile-updated', (payload) => this.onProfileUpdated(payload)),
    );
  }

  onModuleDestroy(): void {
    for (const off of this.unsubscribe.splice(0)) off();
  }

  /** O gateway entrega o servidor Socket.IO no `afterInit`. */
  attachServer(server: TypedServer): void {
    this.server = server;
  }

  // ------------------------------------------------------------------ office:join

  async join(socket: TypedSocket, { officeId }: OfficeJoinInput): Promise<OfficeSnapshot> {
    const { userId } = socket.data.user;
    const role = await this.access.requireRole(officeId, userId);
    const [officeName, profile, current] = await Promise.all([
      this.directory.getOfficeName(officeId),
      this.directory.getProfile(userId),
      this.maps.getCurrent(officeId),
    ]);
    if (officeName === null || profile === null) {
      throw new AppException('NOT_FOUND', 'Escritório não encontrado.');
    }

    // Um socket fica em um escritório por vez (docs/EVENTS.md §12, item 4).
    if (socket.data.officeId !== null && socket.data.officeId !== officeId) {
      await this.leave(socket);
    }
    if (socket.disconnected) throw new AppException('NOT_IN_OFFICE');

    // Entra na sala antes de ler a presença: nenhum evento entre o snapshot e o ack se perde
    // (o cliente aplica os que chegarem antes do ack depois do snapshot).
    const room = rooms.office(officeId);
    socket.data.officeId = officeId;
    await socket.join(room);
    try {
      const claim = await this.mutex.run(this.key(officeId, userId), () =>
        this.claimSeat(socket, officeId, role, profile, current.map),
      );
      this.announceClaim(socket, officeId, claim);
    } catch (error) {
      if (socket.data.officeId === officeId) {
        socket.data.officeId = null;
        await socket.leave(room);
      }
      throw error;
    }

    const records = await this.presence.listRecords(officeId);
    return {
      office: { id: officeId, name: officeName },
      mapVersion: current.version,
      map: current.map,
      selfUserId: userId,
      players: this.presence.livePlayers(records, Date.now()),
      lockedZoneIds: [],
      serverTime: Date.now(),
    };
  }

  /**
   * Ocupa a presença do usuário com este socket. Se ela ainda vale (reconexão ou outra aba),
   * mantém o `MoveState` e a mídia; senão, entra nova no `spawn`.
   */
  private async claimSeat(
    socket: TypedSocket,
    officeId: string,
    role: OfficeRole,
    profile: PlayerProfile,
    map: OfficeMapData,
  ): Promise<SeatClaim> {
    const { userId } = socket.data.user;
    let previous: PresenceRecord | null = null;
    const result = await this.presence.update(
      officeId,
      userId,
      (current) => {
        const now = Date.now();
        previous = current && !isExpired(current, now, this.options.graceMs) ? current : null;
        const player: PlayerState = previous
          ? { ...previous.player, ...profile, role, connected: true }
          : {
              userId,
              ...profile,
              role,
              move: idleMove(map.spawn, now),
              connected: true,
              media: MEDIA_OFF,
            };
        return { player, socketId: socket.id, disconnectedAt: null };
      },
      { maxPlayers: this.options.maxPlayers },
    );
    if (result.outcome === 'full') throw new AppException('OFFICE_FULL');
    return { previous, next: result.next! };
  }

  private announceClaim(
    socket: TypedSocket,
    officeId: string,
    { previous, next }: SeatClaim,
  ): void {
    const others = this.emitter.toOffice(officeId).except(socket.id);
    const { userId, displayName, avatar } = next.player;
    if (!previous) {
      others.emit('player:joined', next.player);
      return;
    }
    if (previous.socketId !== null && previous.socketId !== socket.id) {
      this.replaceSocket(previous.socketId);
    }
    if (!previous.player.connected) others.emit('player:presence', { userId, connected: true });
    if (
      previous.player.displayName !== displayName ||
      JSON.stringify(previous.player.avatar) !== JSON.stringify(avatar)
    ) {
      others.emit('player:updated', { userId, displayName, avatar });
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
    }
    return null;
  }

  // ------------------------------------------------------------------ media:state

  async setMediaState(socket: TypedSocket, media: MediaState): Promise<null> {
    const officeId = this.requireOffice(socket);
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

  async handleDisconnect(socket: TypedSocket): Promise<void> {
    try {
      await this.leave(socket);
    } catch (error) {
      this.logError(`Falha ao tratar a queda do socket ${socket.id}`, error);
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
          this.emitter.toOffice(officeId).emit('player:updated', { userId, displayName, avatar });
        }
      }),
    );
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
