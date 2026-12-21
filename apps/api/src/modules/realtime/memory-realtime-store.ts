import type { CasResult, RealtimeStore } from './realtime-store.js';

/**
 * `RealtimeStore` em memória, com a mesma semântica do Redis (inclusive a atomicidade, por ser
 * síncrono por dentro). Para testes: a API usa o `RedisRealtimeStore`.
 */
export class MemoryRealtimeStore implements RealtimeStore {
  private readonly hashes = new Map<string, Map<string, string>>();
  private readonly windows = new Map<string, { count: number; expiresAt: number }>();

  constructor(private readonly now: () => number = Date.now) {}

  async hget(key: string, field: string): Promise<string | null> {
    return this.hashes.get(key)?.get(field) ?? null;
  }

  async hgetall(key: string): Promise<Map<string, string>> {
    return new Map(this.hashes.get(key));
  }

  async hset(key: string, field: string, value: string): Promise<void> {
    this.hash(key).set(field, value);
  }

  async hdel(key: string, field: string): Promise<boolean> {
    const hash = this.hashes.get(key);
    const existed = hash?.delete(field) ?? false;
    if (hash?.size === 0) this.hashes.delete(key);
    return existed;
  }

  async hcas(
    key: string,
    field: string,
    expected: string | null,
    next: string | null,
    maxFields = 0,
  ): Promise<CasResult> {
    const hash = this.hashes.get(key);
    const current = hash?.get(field) ?? null;
    if (current !== expected) return 'conflict';
    if (next === null) {
      await this.hdel(key, field);
      return 'ok';
    }
    if (current === null && maxFields > 0 && (hash?.size ?? 0) >= maxFields) return 'full';
    this.hash(key).set(field, next);
    return 'ok';
  }

  async hitWindow(key: string, windowMs: number): Promise<number> {
    const now = this.now();
    const window = this.windows.get(key);
    if (!window || now >= window.expiresAt) {
      this.windows.set(key, { count: 1, expiresAt: now + windowMs });
      return 1;
    }
    window.count += 1;
    return window.count;
  }

  private hash(key: string): Map<string, string> {
    let hash = this.hashes.get(key);
    if (!hash) {
      hash = new Map();
      this.hashes.set(key, hash);
    }
    return hash;
  }
}
