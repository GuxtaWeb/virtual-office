import { Injectable } from '@nestjs/common';
import { RATE_LIMITS } from '@vo/shared';
import { sha256 } from '@vo/shared/server';
import { RedisService } from '../../infra/redis/redis.service.js';

/**
 * Janela fixa, atômica (um script Lua): conta a tentativa e, se a chave ainda não tem
 * expiração (primeira tentativa da janela), põe `ARGV[1]` ms. Devolve `{ total, ms restantes }`.
 * Recolocar a expiração sempre que faltar garante que uma chave nunca bloqueia para sempre.
 */
const HIT_SCRIPT = `
local count = redis.call('INCR', KEYS[1])
local ttl = redis.call('PTTL', KEYS[1])
if ttl < 0 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
  ttl = tonumber(ARGV[1])
end
return { count, ttl }
`;

export type AuthAttempt = { allowed: true } | { allowed: false; retryAfterSec: number };

/**
 * Chave do limite de login: `ratelimit:login:{id}` (docs/EVENTS.md §9), com `id` = sha256
 * de IP + e-mail. Assim o e-mail não fica em claro no Redis.
 */
export function loginRateLimitKey(ip: string, email: string): string {
  return `ratelimit:login:${sha256(`${ip}\n${email}`)}`;
}

/** Chave dos limites que contam só o endereço, também sem guardá-lo em claro. */
export function authIpRateLimitKey(scope: 'loginIp' | 'register', ip: string): string {
  return `ratelimit:${scope}:${sha256(ip)}`;
}

/**
 * Limites do login e do cadastro (docs/API.md §1.5). Contam toda tentativa, certa ou errada. Se o
 * Redis falhar, o erro sobe e a rota responde 500: sem o contador, a API não libera tentativas às
 * cegas.
 */
@Injectable()
export class AuthRateLimiter {
  constructor(private readonly redis: RedisService) {}

  /** Primeiro o endereço (muitos e-mails do mesmo lugar), depois o par endereço + e-mail. */
  async login(ip: string, email: string): Promise<AuthAttempt> {
    const byIp = await this.hit('loginIp', authIpRateLimitKey('loginIp', ip));
    return byIp.allowed ? this.hit('login', loginRateLimitKey(ip, email)) : byIp;
  }

  register(ip: string): Promise<AuthAttempt> {
    return this.hit('register', authIpRateLimitKey('register', ip));
  }

  private async hit(scope: 'login' | 'loginIp' | 'register', key: string): Promise<AuthAttempt> {
    const { points, windowMs } = RATE_LIMITS[scope];
    const [count, remainingMs] = parseHit(
      await this.redis.client.eval(HIT_SCRIPT, 1, key, windowMs),
    );
    if (count <= points) return { allowed: true };
    return { allowed: false, retryAfterSec: Math.max(1, Math.ceil(remainingMs / 1000)) };
  }
}

function parseHit(reply: unknown): [count: number, remainingMs: number] {
  if (
    Array.isArray(reply) &&
    reply.length === 2 &&
    Number.isInteger(reply[0]) &&
    Number.isInteger(reply[1])
  ) {
    return [reply[0] as number, reply[1] as number];
  }
  throw new Error(`Resposta inesperada do Redis no limite de entrada: ${JSON.stringify(reply)}`);
}
