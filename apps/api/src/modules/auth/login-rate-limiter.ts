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

export type LoginAttempt = { allowed: true } | { allowed: false; retryAfterSec: number };

/**
 * Chave do limite de login: `ratelimit:login:{id}` (docs/EVENTS.md §9), com `id` = sha256
 * de IP + e-mail. Assim o e-mail não fica em claro no Redis.
 */
export function loginRateLimitKey(ip: string, email: string): string {
  return `ratelimit:login:${sha256(`${ip}\n${email}`)}`;
}

/**
 * Limite de `POST /auth/login`: `RATE_LIMITS.login` (5 tentativas a cada 60 s) por IP + e-mail.
 * Conta toda tentativa, certa ou errada (docs/API.md §1.5). Se o Redis falhar, o erro sobe
 * e o login responde 500: sem o contador, a API não libera tentativas às cegas.
 */
@Injectable()
export class LoginRateLimiter {
  constructor(private readonly redis: RedisService) {}

  async consume(ip: string, email: string): Promise<LoginAttempt> {
    const { points, windowMs } = RATE_LIMITS.login;
    const reply = await this.redis.client.eval(
      HIT_SCRIPT,
      1,
      loginRateLimitKey(ip, email),
      windowMs,
    );
    const [count, remainingMs] = parseHit(reply);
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
  throw new Error(`Resposta inesperada do Redis no limite de login: ${JSON.stringify(reply)}`);
}
