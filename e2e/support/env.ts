import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** Raiz do monorepo. */
export const ROOT = fileURLToPath(new URL('../..', import.meta.url));

/**
 * `E2E_URL=https://localhost`: roda contra uma instalação que já está no ar, com a web e a API no
 * mesmo endereço. Os testes criam contas: nunca aponte para a que as pessoas usam.
 */
export const RUNNING_URL = process.env.E2E_URL?.replace(/\/$/, '');

/** `E2E_WITH_API=1`: roda também os testes de `tests/flows`, com API, Postgres e Redis reais. */
export const WITH_API = process.env.E2E_WITH_API === '1' || RUNNING_URL !== undefined;

/**
 * Com API, o E2E usa portas, banco e índice do Redis só dele. Assim não toca nos dados de
 * desenvolvimento e pode rodar com o `npm run dev` aberto.
 */
export const WEB_PORT = WITH_API ? 3100 : 3000;
export const API_PORT = 4100;
/**
 * Com API, 127.0.0.1: em `localhost` o cliente do Socket.IO ignora o aviso de rede fora do ar do
 * navegador, e o teste de queda não veria o que acontece em produção.
 */
const HOST = WITH_API ? '127.0.0.1' : 'localhost';
export const WEB_URL = RUNNING_URL ?? `http://${HOST}:${WEB_PORT}`;
export const API_URL = RUNNING_URL ?? `http://${HOST}:${API_PORT}`;

const rootEnvFile = fileURLToPath(new URL('../../.env', import.meta.url));
if (existsSync(rootEnvFile)) process.loadEnvFile(rootEnvFile);

/** Mesmo servidor do `.env`, com outro banco (Postgres) ou índice (Redis). */
function withPath(url: string, path: string): string {
  const next = new URL(url);
  next.pathname = path;
  return next.href;
}

/** Ambiente da API do E2E. O resto (segredos de desenvolvimento, LiveKit) vem do `.env`. */
export const API_ENV = {
  API_PORT: String(API_PORT),
  WEB_ORIGIN: WEB_URL,
  DATABASE_URL: withPath(
    process.env.DATABASE_URL || 'postgresql://vo:vo@localhost:5432/virtual_office',
    '/virtual_office_e2e',
  ),
  REDIS_URL: withPath(process.env.REDIS_URL || 'redis://localhost:6379', '/9'),
  LIVEKIT_ROOM_PREFIX: 'e2e:',
};
