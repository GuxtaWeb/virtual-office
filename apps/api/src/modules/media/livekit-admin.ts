import { Inject, Injectable } from '@nestjs/common';
import { RoomServiceClient, ServerError } from 'livekit-server-sdk';
import { ENV, type Env } from '../../config/env.js';

/** Curto: a guarda roda a cada segundo, e uma resposta velha não serve mais. */
const REQUEST_TIMEOUT_S = 3;

/** O que a guarda das salas precisa do servidor LiveKit. */
export abstract class LiveKitAdmin {
  /**
   * Nomes de todas as salas abertas, de todos os ambientes que dividem o servidor. Sem a contagem
   * de gente do LiveKit de propósito: ela diz 0 logo depois de alguém entrar.
   */
  abstract listRooms(): Promise<string[]>;

  /** Quem está na sala (os `userId`). Sala que já fechou → vazio. */
  abstract listParticipants(room: string): Promise<string[]>;

  /** Desliga a pessoa da sala. Quem já saiu não é erro. O token dela continua valendo. */
  abstract removeParticipant(room: string, userId: string): Promise<void>;

  /** Fecha a sala e desliga todos. Sala que já fechou não é erro. */
  abstract deleteRoom(room: string): Promise<void>;
}

/** O `RoomServiceClient` do SDK, na chave e no endereço do ambiente. */
@Injectable()
export class RoomServiceLiveKitAdmin extends LiveKitAdmin {
  private readonly client: RoomServiceClient;

  constructor(@Inject(ENV) env: Env) {
    super();
    this.client = new RoomServiceClient(
      env.LIVEKIT_INTERNAL_URL,
      env.LIVEKIT_API_KEY,
      env.LIVEKIT_API_SECRET,
      { requestTimeout: REQUEST_TIMEOUT_S },
    );
  }

  async listRooms(): Promise<string[]> {
    return (await this.client.listRooms()).map((room) => room.name);
  }

  async listParticipants(room: string): Promise<string[]> {
    return (await this.client.listParticipants(room)).map((participant) => participant.identity);
  }

  async removeParticipant(room: string, userId: string): Promise<void> {
    await this.client.removeParticipant(room, userId).catch(ignoreNotFound);
  }

  async deleteRoom(room: string): Promise<void> {
    await this.client.deleteRoom(room).catch(ignoreNotFound);
  }
}

function ignoreNotFound(error: unknown): void {
  if (!(error instanceof ServerError && error.code === 'not_found')) throw error;
}
