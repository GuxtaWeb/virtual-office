import type { Env } from '../config/env.js';

/**
 * Ambiente completo e válido para testes unitários. Não lê `process.env` e não
 * aponta para serviços que os testes unitários usem: Prisma e Redis são mockados.
 */
export function testEnv(overrides: Partial<Env> = {}): Env {
  return Object.freeze({
    NODE_ENV: 'test',
    API_PORT: 4000,
    DATABASE_URL: 'postgresql://vo:vo@localhost:5432/virtual_office_test',
    REDIS_URL: 'redis://localhost:6379',
    JWT_SECRET: 'test-only-jwt-secret-0123456789abcdef',
    WEB_ORIGIN: 'http://localhost:3000',
    TRUST_PROXY: 0,
    LIVEKIT_URL: 'ws://localhost:7880',
    LIVEKIT_INTERNAL_URL: 'ws://localhost:7880',
    LIVEKIT_API_KEY: 'devkey',
    LIVEKIT_API_SECRET: 'secret',
    LIVEKIT_ROOM_PREFIX: '',
    ...overrides,
  });
}
