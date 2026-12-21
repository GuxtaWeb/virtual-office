import { loadEnv, type Env } from '../config/env.js';
import { loadRootEnvFile } from '../config/load-env.js';

/**
 * Ambiente dos testes `*.int.test.ts`: variáveis do ambiente ou do `.env` da raiz,
 * mas **sempre com o banco de teste**. `DATABASE_URL_TEST` é obrigatória, para que
 * um teste de integração nunca apague dados do banco de desenvolvimento.
 * `REDIS_URL_TEST` (opcional, ex.: `redis://localhost:6379/1`) isola o Redis.
 * Cada agente pode ter o próprio banco (ex.: `virtual_office_test_be`).
 */
export function loadIntegrationEnv(): Env {
  loadRootEnvFile();
  const databaseUrl = process.env['DATABASE_URL_TEST'];
  if (!databaseUrl) {
    throw new Error(
      'DATABASE_URL_TEST não definida: os testes de integração não rodam no banco de desenvolvimento.',
    );
  }
  return loadEnv({
    ...process.env,
    DATABASE_URL: databaseUrl,
    REDIS_URL: process.env['REDIS_URL_TEST'] || process.env['REDIS_URL'],
  });
}
