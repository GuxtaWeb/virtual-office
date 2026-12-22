import { RATE_LIMITS } from '@vo/shared';
import { describe, expect, it } from 'vitest';
import { AppException } from '../../common/errors/app-exception.js';
import { MemoryRealtimeStore } from './memory-realtime-store.js';
import { RateLimiter } from './rate-limiter.js';

function setup() {
  let now = 1_000_000;
  const store = new MemoryRealtimeStore(() => now);
  return { limiter: new RateLimiter(store), advance: (ms: number) => (now += ms), store };
}

async function codeOf(promise: Promise<unknown>): Promise<string | null> {
  try {
    await promise;
    return null;
  } catch (error) {
    return error instanceof AppException ? error.code : 'OUTRO';
  }
}

describe('RateLimiter', () => {
  it(`move: ${RATE_LIMITS.move.points} a cada ${RATE_LIMITS.move.windowMs} ms; a seguinte → RATE_LIMITED`, async () => {
    const { limiter, advance } = setup();
    for (let i = 0; i < RATE_LIMITS.move.points; i++) {
      await expect(limiter.consume('move', 'sock-1')).resolves.toBeUndefined();
    }
    expect(await codeOf(limiter.consume('move', 'sock-1'))).toBe('RATE_LIMITED');

    advance(RATE_LIMITS.move.windowMs);
    await expect(limiter.consume('move', 'sock-1')).resolves.toBeUndefined();
  });

  it('conta por id (socket) e grava em ratelimit:{escopo}:{id}', async () => {
    const { limiter, store } = setup();
    for (let i = 0; i < RATE_LIMITS.move.points; i++) await limiter.consume('move', 'sock-1');
    await expect(limiter.consume('move', 'sock-2')).resolves.toBeUndefined();
    // A janela de sock-2 está na chave dele: a próxima conta é a 2ª.
    expect(await store.hitWindow('ratelimit:move:sock-2', RATE_LIMITS.move.windowMs)).toBe(2);
  });
});
