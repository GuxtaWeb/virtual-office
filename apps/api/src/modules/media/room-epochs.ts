import { Injectable } from '@nestjs/common';
import type { MediaRoom } from '@vo/shared';
import { RedisService } from '../../infra/redis/redis.service.js';

/** Hash `open` ou o id da zona → época. Sem prazo: um nome abandonado nunca volta a valer. */
export const roomEpochsKey = (officeId: string): string => `mediaepoch:${officeId}`;

const fieldOf = (room: MediaRoom): string => (room.type === 'open' ? 'open' : room.zoneId);

/** KEYS[1] hash · ARGV: campo, época que a guarda leu. */
const ADVANCE_SCRIPT = `
if tonumber(redis.call('HGET', KEYS[1], ARGV[1]) or '0') ~= tonumber(ARGV[2]) then return 0 end
redis.call('HINCRBY', KEYS[1], ARGV[1], 1)
return 1
`;

/**
 * Época de cada sala de mídia: quantas vezes ela já trocou de nome no LiveKit. O nome novo é a
 * única coisa que tira de vez quem insiste com um token antigo, porque este servidor não revoga
 * tokens (medido na Fase 3).
 */
@Injectable()
export class RoomEpochs {
  constructor(private readonly redis: RedisService) {}

  async current(officeId: string, room: MediaRoom): Promise<number> {
    return Number((await this.redis.client.hget(roomEpochsKey(officeId), fieldOf(room))) ?? 0);
  }

  /** Sobe a época, só se ela ainda for `from`: entre instâncias da API, uma troca por vez. */
  async advance(officeId: string, room: MediaRoom, from: number): Promise<boolean> {
    const reply = await this.redis.client.eval(
      ADVANCE_SCRIPT,
      1,
      roomEpochsKey(officeId),
      fieldOf(room),
      String(from),
    );
    return reply === 1;
  }
}
