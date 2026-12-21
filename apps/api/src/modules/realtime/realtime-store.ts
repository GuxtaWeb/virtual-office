import type { Redis } from 'ioredis';

/** Resultado de `hcas`: gravou, o valor atual não era o esperado, ou o hash está cheio. */
export type CasResult = 'ok' | 'conflict' | 'full';

/**
 * O pouco de Redis que o tempo real usa: hashes, troca atômica de um campo e contador de janela.
 * Em produção é o `RedisRealtimeStore`; nos testes unitários, o `MemoryRealtimeStore`. As duas
 * cumprem os mesmos casos (`realtime-store.contract.ts`).
 */
export interface RealtimeStore {
  hget(key: string, field: string): Promise<string | null>;
  hgetall(key: string): Promise<Map<string, string>>;
  hset(key: string, field: string, value: string): Promise<void>;
  /** `true` se o campo existia. */
  hdel(key: string, field: string): Promise<boolean>;
  /**
   * Troca atômica de um campo: grava `next` só se o valor atual for `expected` (`null` = campo
   * ausente). `next = null` apaga o campo. Com `maxFields`, criar um campo novo num hash que já tem
   * `maxFields` campos dá `'full'` (atualizar ou apagar um campo existente não conta).
   */
  hcas(
    key: string,
    field: string,
    expected: string | null,
    next: string | null,
    maxFields?: number,
  ): Promise<CasResult>;
  /** Registra uma ação na janela fixa de `windowMs` (começa na primeira) e devolve o total dela. */
  hitWindow(key: string, windowMs: number): Promise<number>;
}

/**
 * ARGV: 1 campo · 2 '1' se há valor esperado · 3 valor esperado · 4 '1' se há valor novo ·
 * 5 maxFields (0 = sem limite) · 6 valor novo. Devolve 1 (ok), 0 (conflito) ou -1 (cheio).
 */
const CAS_SCRIPT = `
local current = redis.call('HGET', KEYS[1], ARGV[1])
if ARGV[2] == '1' then
  if (not current) or current ~= ARGV[3] then return 0 end
else
  if current then return 0 end
  local max = tonumber(ARGV[5])
  if ARGV[4] == '1' and max > 0 and redis.call('HLEN', KEYS[1]) >= max then return -1 end
end
if ARGV[4] == '1' then
  redis.call('HSET', KEYS[1], ARGV[1], ARGV[6])
else
  redis.call('HDEL', KEYS[1], ARGV[1])
end
return 1
`;

/** Conta e, na primeira ação da janela (ou se a chave ficou sem validade), define a expiração. */
const HIT_WINDOW_SCRIPT = `
local n = redis.call('INCR', KEYS[1])
if n == 1 or redis.call('PTTL', KEYS[1]) < 0 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
end
return n
`;

/** `RealtimeStore` sobre uma conexão ioredis de comandos (`RedisService.client`). */
export class RedisRealtimeStore implements RealtimeStore {
  constructor(private readonly redis: Redis) {}

  async hget(key: string, field: string): Promise<string | null> {
    return this.redis.hget(key, field);
  }

  async hgetall(key: string): Promise<Map<string, string>> {
    return new Map(Object.entries(await this.redis.hgetall(key)));
  }

  async hset(key: string, field: string, value: string): Promise<void> {
    await this.redis.hset(key, field, value);
  }

  async hdel(key: string, field: string): Promise<boolean> {
    return (await this.redis.hdel(key, field)) > 0;
  }

  async hcas(
    key: string,
    field: string,
    expected: string | null,
    next: string | null,
    maxFields = 0,
  ): Promise<CasResult> {
    const reply = await this.redis.eval(
      CAS_SCRIPT,
      1,
      key,
      field,
      expected === null ? '0' : '1',
      expected ?? '',
      next === null ? '0' : '1',
      String(maxFields),
      next ?? '',
    );
    if (reply === 1) return 'ok';
    return reply === -1 ? 'full' : 'conflict';
  }

  async hitWindow(key: string, windowMs: number): Promise<number> {
    return Number(await this.redis.eval(HIT_WINDOW_SCRIPT, 1, key, String(windowMs)));
  }
}
