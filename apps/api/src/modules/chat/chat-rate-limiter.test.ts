import { RATE_LIMITS } from '@vo/shared';
import { describe, expect, it, vi } from 'vitest';
import type { RedisService } from '../../infra/redis/redis.service.js';
import { chatRateLimitKey, ChatRateLimiter } from './chat-rate-limiter.js';

function limiterWith(reply: unknown) {
  const evalScript = vi.fn(async () => reply);
  const redis = { client: { eval: evalScript } } as unknown as RedisService;
  return { limiter: new ChatRateLimiter(redis), evalScript };
}

describe('ChatRateLimiter', () => {
  it('usa a chave ratelimit:chat:{userId} com a janela de RATE_LIMITS.chat', async () => {
    const { limiter, evalScript } = limiterWith(1);
    await limiter.consume('user-1');
    expect(chatRateLimitKey('user-1')).toBe('ratelimit:chat:user-1');
    expect(evalScript).toHaveBeenCalledWith(
      expect.any(String),
      1,
      'ratelimit:chat:user-1',
      RATE_LIMITS.chat.windowMs,
    );
  });

  it('libera até o limite e recusa acima dele', async () => {
    await expect(limiterWith(RATE_LIMITS.chat.points).limiter.consume('s')).resolves.toBe(true);
    await expect(limiterWith(RATE_LIMITS.chat.points + 1).limiter.consume('s')).resolves.toBe(
      false,
    );
  });

  it('não libera às cegas se o Redis responder algo inesperado', async () => {
    await expect(limiterWith(null).limiter.consume('s')).rejects.toThrow(/Redis/);
  });
});
