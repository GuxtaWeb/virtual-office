import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'prisma/config';

// O .env fica na raiz do monorepo. O que já está no ambiente vale mais que ele.
const envFile = fileURLToPath(new URL('../../.env', import.meta.url));
if (existsSync(envFile)) process.loadEnvFile(envFile);

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
    seed: 'tsx src/seed.ts',
  },
  datasource: {
    // `generate` e `migrate diff` não precisam de banco; o padrão evita erro sem .env.
    url: process.env.DATABASE_URL ?? 'postgresql://vo:vo@localhost:5432/virtual_office',
  },
});
