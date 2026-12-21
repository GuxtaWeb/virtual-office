import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config as loadDotenv } from 'dotenv';
import { defineConfig } from 'prisma/config';

// O .env fica na raiz do monorepo.
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
loadDotenv({ path: path.join(repoRoot, '.env'), quiet: true });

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
