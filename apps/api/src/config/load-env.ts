import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** `.env` da raiz do monorepo. Este arquivo fica em `apps/api/{src,dist}/config`. */
export const ROOT_ENV_FILE = fileURLToPath(new URL('../../../../.env', import.meta.url));

/**
 * Carrega o `.env` da raiz do monorepo em `process.env`, se o arquivo existir.
 * O que já está definido no ambiente tem prioridade (comportamento de `process.loadEnvFile`).
 * Devolve `true` se leu o arquivo.
 */
export function loadRootEnvFile(file: string = ROOT_ENV_FILE): boolean {
  if (!existsSync(file)) return false;
  process.loadEnvFile(file);
  return true;
}
