import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createPrismaClient } from './client.js';
import { DEMO_PASSWORD, runSeed } from './seed-data.js';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const envFile = path.join(repoRoot, '.env');
if (existsSync(envFile)) process.loadEnvFile(envFile);

const url = process.env.DATABASE_URL;
if (!url) {
  console.error('DATABASE_URL não definida. Copie .env.example para .env na raiz do projeto.');
  process.exit(1);
}

const prisma = createPrismaClient(url);
try {
  const data = await runSeed(prisma);
  const emails = data.users.map((u) => u.email).join(' e ');
  console.log(`Seed concluído: ${emails} (senha ${DEMO_PASSWORD}) no "${data.office.name}".`);
} finally {
  await prisma.$disconnect();
}
