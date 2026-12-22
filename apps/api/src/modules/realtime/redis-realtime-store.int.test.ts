import { Redis } from 'ioredis';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadIntegrationEnv } from '../../testing/integration-env.js';
import { defineRealtimeStoreContract } from './realtime-store.contract.js';
import { RedisRealtimeStore } from './realtime-store.js';

// Redis real, no índice dos testes (REDIS_URL_TEST).
const env = loadIntegrationEnv();

describe('RedisRealtimeStore (contrato do RealtimeStore, Redis real)', () => {
  const redis = new Redis(env.REDIS_URL, { lazyConnect: true });
  const store = new RedisRealtimeStore(redis);
  const run = `int-store-${randomUUID()}`;
  const keys = new Set<string>();

  beforeAll(async () => {
    await redis.connect();
  });

  afterAll(async () => {
    if (keys.size > 0) await redis.del(...keys);
    await redis.quit();
  });

  let seq = 0;
  defineRealtimeStoreContract(it, expect, () => {
    const prefix = `${run}:${++seq}`;
    return {
      store,
      key: (name) => {
        const key = `${prefix}:${name}`;
        keys.add(key);
        return key;
      },
    };
  });

  it('o contador da janela expira no Redis (não fica chave sem validade)', async () => {
    const key = `${run}:ttl`;
    keys.add(key);
    await store.hitWindow(key, 5_000);
    const ttl = await redis.pttl(key);
    expect(ttl).toBeGreaterThan(0);
    expect(ttl).toBeLessThanOrEqual(5_000);
  });
});
