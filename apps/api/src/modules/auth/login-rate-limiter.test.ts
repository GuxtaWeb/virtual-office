import { Test } from '@nestjs/testing';
import { RATE_LIMITS } from '@vo/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RedisService } from '../../infra/redis/redis.service.js';
import { LoginRateLimiter, loginRateLimitKey } from './login-rate-limiter.js';

describe('LoginRateLimiter (Redis mockado)', () => {
  const redis = { client: { eval: vi.fn() } };
  let limiter: LoginRateLimiter;

  beforeEach(async () => {
    redis.client.eval.mockReset();
    const moduleRef = await Test.createTestingModule({
      providers: [LoginRateLimiter, { provide: RedisService, useValue: redis }],
    }).compile();
    limiter = moduleRef.get(LoginRateLimiter);
  });

  it('conta a tentativa numa chave ratelimit:login com a janela de RATE_LIMITS.login', async () => {
    redis.client.eval.mockResolvedValue([1, RATE_LIMITS.login.windowMs]);

    await expect(limiter.consume('::1', 'ana@demo.local')).resolves.toEqual({ allowed: true });

    expect(redis.client.eval).toHaveBeenCalledOnce();
    const [script, numKeys, key, windowMs] = redis.client.eval.mock.calls[0]!;
    expect(script).toEqual(expect.stringContaining('INCR'));
    expect(numKeys).toBe(1);
    expect(key).toBe(loginRateLimitKey('::1', 'ana@demo.local'));
    expect(windowMs).toBe(RATE_LIMITS.login.windowMs);
  });

  it(`a ${RATE_LIMITS.login.points}ª tentativa na janela ainda passa`, async () => {
    redis.client.eval.mockResolvedValue([RATE_LIMITS.login.points, 12_000]);
    await expect(limiter.consume('::1', 'ana@demo.local')).resolves.toEqual({ allowed: true });
  });

  it('acima do limite recusa e diz quantos segundos faltam para a janela acabar (para cima)', async () => {
    redis.client.eval.mockResolvedValue([RATE_LIMITS.login.points + 1, 41_200]);
    await expect(limiter.consume('::1', 'ana@demo.local')).resolves.toEqual({
      allowed: false,
      retryAfterSec: 42,
    });
  });

  it('recusa com pelo menos 1 s de espera, mesmo no fim da janela', async () => {
    redis.client.eval.mockResolvedValue([RATE_LIMITS.login.points + 3, 0]);
    await expect(limiter.consume('::1', 'ana@demo.local')).resolves.toEqual({
      allowed: false,
      retryAfterSec: 1,
    });
  });

  it('resposta inesperada do Redis vira erro (nunca libera por engano)', async () => {
    redis.client.eval.mockResolvedValue('OK');
    await expect(limiter.consume('::1', 'ana@demo.local')).rejects.toThrow();
  });

  it('a chave separa cada par IP + e-mail e não guarda o e-mail em claro', () => {
    const key = loginRateLimitKey('::1', 'ana@demo.local');

    expect(key).toMatch(/^ratelimit:login:[A-Za-z0-9_-]+$/);
    expect(key).not.toContain('ana');
    expect(loginRateLimitKey('::1', 'ana@demo.local')).toBe(key);
    expect(loginRateLimitKey('10.0.0.7', 'ana@demo.local')).not.toBe(key);
    expect(loginRateLimitKey('::1', 'bruno@demo.local')).not.toBe(key);
  });
});
