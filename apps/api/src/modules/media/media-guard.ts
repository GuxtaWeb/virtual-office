import {
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { randomInt } from 'node:crypto';
import { ENV, type Env } from '../../config/env.js';
import { PresenceReader } from '../realtime/presence.reader.js';
import { LiveKitAdmin } from './livekit-admin.js';
import { RoomEpochs } from './room-epochs.js';
import { parseLiveKitRoomName, type MediaRoomRef } from './room-names.js';

/** Token do sorteio do atraso até a próxima varredura (os testes usam valores conhecidos). */
export const MEDIA_SWEEP_DELAY = Symbol('MEDIA_SWEEP_DELAY');

/** De 500 a 1500 ms, 1 s em média. */
export const randomSweepDelay = (): number => randomInt(500, 1_501);

/**
 * Por quanto tempo lembrar de quem foi tirado: mais que o prazo de qualquer token. O nosso vale
 * 60 s, mas quem entra recebe do próprio LiveKit outro que vale 10 min.
 */
const REMOVAL_MEMORY_MS = 15 * 60_000;

/**
 * Tira das salas do LiveKit quem não está mais no lugar delas (PROJECT §7.7): sair da sala
 * privada precisa acabar com o áudio, mesmo de um cliente que não obedece.
 *
 * O token não se revoga neste servidor. Por isso quem é tirado e volta com o mesmo token faz a
 * sala trocar de nome: quem está no lugar pede outro token e segue, e o antigo vale só para um
 * nome que ninguém mais usa. As salas vêm sempre do próprio LiveKit, então a guarda continua de
 * onde parou depois de a API reiniciar.
 *
 * O intervalo é aleatório porque, num ritmo fixo, um cliente modificado aprenderia a entrar logo
 * depois de cada varredura e a sair antes da seguinte, e ouviria quase tudo sem nunca ser visto.
 */
@Injectable()
export class MediaGuard implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(MediaGuard.name);
  private timer: NodeJS.Timeout | null = null;
  private stopped = false;
  private failing = false;

  /** Quem a varredura anterior viu fora do lugar. A primeira vez é tolerância. */
  private seenOutside: ReadonlySet<string> = new Set();
  /** Quem já foi tirado de cada sala, e quando. */
  private readonly removedAt = new Map<string, number>();

  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly livekit: LiveKitAdmin,
    private readonly presence: PresenceReader,
    private readonly epochs: RoomEpochs,
    @Inject(MEDIA_SWEEP_DELAY) private readonly nextDelay: () => number,
  ) {}

  onModuleInit(): void {
    this.scheduleSweep();
  }

  onModuleDestroy(): void {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
  }

  /** Uma varredura por vez: a seguinte só é marcada quando a atual termina, dando certo ou não. */
  private scheduleSweep(): void {
    if (this.stopped) return;
    this.timer = setTimeout(() => {
      void this.sweep().finally(() => this.scheduleSweep());
    }, this.nextDelay());
    this.timer.unref();
  }

  private async sweep(): Promise<void> {
    const outside = new Set<string>();
    let failure: unknown;
    try {
      this.forgetOldRemovals();
      const names = await this.livekit.listRooms();
      const results = await Promise.allSettled(names.map((name) => this.guardRoom(name, outside)));
      failure = results.find((result) => result.status === 'rejected')?.reason;
    } catch (error) {
      failure = error;
    }
    this.seenOutside = outside;
    this.report(failure);
  }

  /** `outside` recebe quem está fora do lugar e continua na sala depois desta varredura. */
  private async guardRoom(name: string, outside: Set<string>): Promise<void> {
    const ref = parseLiveKitRoomName(this.env.LIVEKIT_ROOM_PREFIX, name);
    if (!ref) return;

    // A época só cresce. Uma sala à frente dela é sinal de que o Redis perdeu os dados: também sai,
    // senão quem já está e quem chega ficariam em salas diferentes.
    if (ref.epoch !== (await this.epochs.current(ref.officeId, ref.room))) {
      await this.livekit.deleteRoom(name);
      return;
    }

    // Os participantes antes da presença: só recebe token quem já está no lugar, então ninguém
    // que acabou de chegar parece estar fora.
    const participants = await this.livekit.listParticipants(name);
    const allowed = await this.whoBelongs(ref);
    for (const userId of allowed) this.removedAt.delete(entryKey(name, userId));

    for (const userId of participants) {
      if (allowed.has(userId)) continue;
      const entry = entryKey(name, userId);
      if (this.removedAt.has(entry)) {
        await this.renameRoom(name, ref, userId);
        return;
      }
      outside.add(entry);
      if (!this.seenOutside.has(entry)) continue;
      await this.livekit.removeParticipant(name, userId);
      this.removedAt.set(entry, Date.now());
      outside.delete(entry);
      this.logger.log(`${userId} saiu do lugar e foi tirado da sala ${name}.`);
    }
  }

  private async whoBelongs({ officeId, room }: MediaRoomRef): Promise<ReadonlySet<string>> {
    return new Set(
      room.type === 'open'
        ? (await this.presence.listPlayers(officeId)).map((player) => player.userId)
        : await this.presence.listUsersInZone(officeId, room.zoneId),
    );
  }

  private async renameRoom(name: string, ref: MediaRoomRef, userId: string): Promise<void> {
    await this.epochs.advance(ref.officeId, ref.room, ref.epoch);
    await this.livekit.deleteRoom(name);
    this.logger.warn(`${userId} voltou à sala ${name} sem estar no lugar: ela trocou de nome.`);
  }

  private forgetOldRemovals(): void {
    const limit = Date.now() - REMOVAL_MEMORY_MS;
    for (const [entry, at] of this.removedAt) {
      if (at <= limit) this.removedAt.delete(entry);
    }
  }

  /** Com o LiveKit ou o Redis fora, registra a primeira falha, não uma por segundo. */
  private report(failure: unknown): void {
    if (this.stopped) return;
    const failed = failure !== undefined;
    if (failed && !this.failing) {
      const reason = failure instanceof Error ? failure.message : String(failure);
      this.logger.error(`Falha na guarda das salas de mídia: ${reason}`);
    } else if (!failed && this.failing) {
      this.logger.log('A guarda das salas de mídia voltou a funcionar.');
    }
    this.failing = failed;
  }
}

const entryKey = (room: string, userId: string): string => `${room}\n${userId}`;
