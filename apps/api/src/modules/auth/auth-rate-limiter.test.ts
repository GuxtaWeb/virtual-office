import { Test } from '@nestjs/testing';
import { RATE_LIMITS } from '@vo/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RedisService } from '../../infra/redis/redis.service.js';
import { authIpRateLimitKey, AuthRateLimiter, loginRateLimitKey } from './auth-rate-limiter.js';

describe('AuthRateLimiter (Redis mockado)', () => {
  const redis = { client: { eval: vi.fn() } };
  let limiter: AuthRateLimiter;

  beforeEach(async () => {
    redis.client.eval.mockReset();
    const moduleRef = await Test.createTestingModule({
      providers: [AuthRateLimiter, { provide: RedisService, useValue: redis }],
    }).compile();
    limiter = moduleRef.get(AuthRateLimiter);
  });

  it('conta a tentativa numa chave ratelimit:login com a janela de RATE_LIMITS.login', async () => {
    redis.client.eval.mockResolvedValue([1, RATE_LIMITS.login.windowMs]);

    await expect(limiter.login('::1', 'ana@demo.local')).resolves.toEqual({ allowed: true });

    const [script, numKeys, key, windowMs] = redis.client.eval.mock.calls[1]!;
    expect(script).toEqual(expect.stringContaining('INCR'));
    expect(numKeys).toBe(1);
    expect(key).toBe(loginRateLimitKey('::1', 'ana@demo.local'));
    expect(windowMs).toBe(RATE_LIMITS.login.windowMs);
  });

  it(`a ${RATE_LIMITS.login.points}ª tentativa na janela ainda passa`, async () => {
    redis.client.eval.mockResolvedValue([RATE_LIMITS.login.points, 12_000]);
    await expect(limiter.login('::1', 'ana@demo.local')).resolves.toEqual({ allowed: true });
  });

  it('acima do limite recusa e diz quantos segundos faltam para a janela acabar (para cima)', async () => {
    redis.client.eval.mockResolvedValue([RATE_LIMITS.login.points + 1, 41_200]);
    await expect(limiter.login('::1', 'ana@demo.local')).resolves.toEqual({
      allowed: false,
      retryAfterSec: 42,
    });
  });

  it('recusa com pelo menos 1 s de espera, mesmo no fim da janela', async () => {
    redis.client.eval.mockResolvedValue([RATE_LIMITS.login.points + 3, 0]);
    await expect(limiter.login('::1', 'ana@demo.local')).resolves.toEqual({
      allowed: false,
      retryAfterSec: 1,
    });
  });

  it('resposta inesperada do Redis vira erro (nunca libera por engano)', async () => {
    redis.client.eval.mockResolvedValue('OK');
    await expect(limiter.login('::1', 'ana@demo.local')).rejects.toThrow();
  });

  it('o login conta também por endereço: trocar de e-mail não zera a conta', async () => {
    redis.client.eval.mockResolvedValueOnce([RATE_LIMITS.loginIp.points + 1, 30_000]);
    await expect(limiter.login('10.0.0.7', 'outro@demo.local')).resolves.toEqual({
      allowed: false,
      retryAfterSec: 30,
    });
    // Barrado pelo endereço, nem gasta a tentativa do e-mail.
    expect(redis.client.eval).toHaveBeenCalledOnce();
    expect(redis.client.eval.mock.calls[0]!.slice(2)).toEqual([
      authIpRateLimitKey('loginIp', '10.0.0.7'),
      RATE_LIMITS.loginIp.windowMs,
    ]);
  });

  it('o cadastro conta por endereço', async () => {
    redis.client.eval.mockResolvedValueOnce([RATE_LIMITS.register.points, 1_000]);
    await expect(limiter.register('10.0.0.7')).resolves.toEqual({ allowed: true });
    redis.client.eval.mockResolvedValueOnce([RATE_LIMITS.register.points + 1, 1_000]);
    await expect(limiter.register('10.0.0.7')).resolves.toEqual({
      allowed: false,
      retryAfterSec: 1,
    });
    expect(redis.client.eval.mock.calls[0]!.slice(2)).toEqual([
      authIpRateLimitKey('register', '10.0.0.7'),
      RATE_LIMITS.register.windowMs,
    ]);
    expect(authIpRateLimitKey('register', '10.0.0.7')).toMatch(/^ratelimit:register:[\w-]+$/);
    expect(authIpRateLimitKey('register', '10.0.0.7')).not.toContain('10.0.0.7');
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
