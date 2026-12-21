import { Injectable } from '@nestjs/common';
import type { PlayerState } from '@vo/shared';
import { PresenceReader } from './presence.reader.js';

/**
 * Provisório até o `PresenceService` (Redis) do Multiplayer (F2-MP-01): ninguém
 * está presente. Existe para que Chat e Voz consigam subir a API e injetar
 * `PresenceReader` antes da integração. O Multiplayer remove este arquivo.
 */
@Injectable()
export class EmptyPresenceReader extends PresenceReader {
  async getPlayer(): Promise<PlayerState | null> {
    return null;
  }

  async listPlayers(): Promise<PlayerState[]> {
    return [];
  }

  async getCurrentZoneId(): Promise<string | null> {
    return null;
  }

  async listUsersInZone(): Promise<string[]> {
    return [];
  }
}
