import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

// Só testes `*.int.test.ts`, contra Postgres e Redis reais (`npm run services:up`).
// As variáveis vêm do ambiente ou do `.env` da raiz do monorepo.
export default defineConfig({
  plugins: [swc.vite({ jsc: { target: 'es2023' } })],
  test: {
    environment: 'node',
    include: ['src/**/*.int.test.ts'],
    globalSetup: ['src/testing/clear-rate-limits.ts'],
    testTimeout: 20_000,
    hookTimeout: 20_000,
    // Os serviços são compartilhados: um arquivo por vez evita disputa.
    fileParallelism: false,
  },
});
