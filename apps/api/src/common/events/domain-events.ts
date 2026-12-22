import { Injectable, Logger } from '@nestjs/common';
import type { AvatarAppearance, OfficeRole } from '@vo/shared';

/**
 * Eventos de domínio trocados entre módulos da API, dentro do mesmo processo.
 * Quem publica não conhece quem assina (ex.: Users publica, Multiplayer reage).
 * Contrato do Coordenador: novos eventos entram aqui, por pedido no docs/TASKS.md.
 */
export interface DomainEventMap {
  /** Backend (`PUT /me/avatar`, `PATCH /me`) → Multiplayer atualiza a presença e emite `player:updated`. */
  'user.profile-updated': { userId: string; displayName: string; avatar: AvatarAppearance };
  /** Administração → Multiplayer derruba o jogador e emite `office:removed` para ele. */
  'office.member-removed': { officeId: string; userId: string };
  /** Administração → Multiplayer troca o papel na presença e emite `player:updated`. */
  'office.member-updated': { officeId: string; userId: string; role: OfficeRole };
  /** Editor de mapas → Multiplayer recarrega o mapa e emite `office:map-updated`. */
  'office.map-updated': { officeId: string; mapVersion: number };
}

export type DomainEventName = keyof DomainEventMap;
export type DomainEventHandler<E extends DomainEventName> = (
  payload: DomainEventMap[E],
) => void | Promise<void>;

/**
 * Barramento tipado em memória. `emit` chama os assinantes na ordem em que
 * assinaram e resolve quando todos terminam. Falha de um assinante é registrada
 * no log e não afeta os outros nem quem publicou.
 */
@Injectable()
export class DomainEvents {
  private readonly logger = new Logger(DomainEvents.name);
  private readonly handlers = new Map<DomainEventName, Set<DomainEventHandler<never>>>();

  on<E extends DomainEventName>(event: E, handler: DomainEventHandler<E>): () => void {
    let set = this.handlers.get(event);
    if (!set) {
      set = new Set();
      this.handlers.set(event, set);
    }
    const stored = handler as DomainEventHandler<never>;
    set.add(stored);
    return () => {
      set.delete(stored);
    };
  }

  async emit<E extends DomainEventName>(event: E, payload: DomainEventMap[E]): Promise<void> {
    const set = this.handlers.get(event);
    if (!set || set.size === 0) return;
    const runs = [...set].map(async (handler) => {
      try {
        await (handler as DomainEventHandler<E>)(payload);
      } catch (error) {
        this.logger.error(
          `Assinante de "${event}" falhou: ${error instanceof Error ? error.message : String(error)}`,
          error instanceof Error ? error.stack : undefined,
        );
      }
    });
    await Promise.all(runs);
  }
}
