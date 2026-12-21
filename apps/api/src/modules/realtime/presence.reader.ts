import type { PlayerState } from '@vo/shared';

/**
 * Leitura da presença em tempo real (Redis). O agente Multiplayer implementa
 * (`PresenceService`, F2-MP-01) e registra com
 * `{ provide: PresenceReader, useExisting: PresenceService }`; Chat e Voz só leem.
 *
 * `now` (ms epoch do servidor, padrão `Date.now()`) define o instante da consulta:
 * a zona de um jogador andando depende de onde ele está naquele momento.
 */
export abstract class PresenceReader {
  /** Jogador no escritório (conectado ou na tolerância de reconexão), ou `null`. */
  abstract getPlayer(officeId: string, userId: string): Promise<PlayerState | null>;

  /** Todos os jogadores presentes no escritório. */
  abstract listPlayers(officeId: string): Promise<PlayerState[]>;

  /** Zona em que o jogador está no instante `now`, ou `null` (fora de zona ou ausente). */
  abstract getCurrentZoneId(officeId: string, userId: string, now?: number): Promise<string | null>;

  /** Ids dos usuários dentro da zona no instante `now`. */
  abstract listUsersInZone(officeId: string, zoneId: string, now?: number): Promise<string[]>;
}
