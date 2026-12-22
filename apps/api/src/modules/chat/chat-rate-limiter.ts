import { Injectable } from '@nestjs/common';
import { RATE_LIMITS } from '@vo/shared';
import { RedisService } from '../../infra/redis/redis.service.js';

/**
 * Janela fixa, atômica (um script Lua): conta o envio e, se a chave ainda não tem
 * expiração (primeiro da janela), põe `ARGV[1]` ms. Devolve o total na janela.
 */
const HIT_SCRIPT = `
local count = redis.call('INCR', KEYS[1])
if redis.call('PTTL', KEYS[1]) < 0 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
end
return count
`;

/** `ratelimit:chat:{socketId}` (docs/EVENTS.md §9). */
export function chatRateLimitKey(socketId: string): string {
  return `ratelimit:chat:${socketId}`;
}

/** Limite de `chat:send`: `RATE_LIMITS.chat` (5 a cada 5 s) por socket. */
@Injectable()
export class ChatRateLimiter {
  constructor(private readonly redis: RedisService) {}

  /** Conta um envio; `false` se passou do limite. Falha do Redis sobe como erro. */
  async consume(socketId: string): Promise<boolean> {
    const { points, windowMs } = RATE_LIMITS.chat;
    const count = await this.redis.client.eval(HIT_SCRIPT, 1, chatRateLimitKey(socketId), windowMs);
    if (typeof count !== 'number') {
      throw new Error(`Resposta inesperada do Redis no limite de chat: ${JSON.stringify(count)}`);
    }
    return count <= points;
  }
}
