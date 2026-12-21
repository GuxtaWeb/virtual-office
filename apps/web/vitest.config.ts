import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  test: {
    include: ['src/**/*.test.{ts,tsx}'],
    // Node por padrão; testes que precisam de DOM declaram `// @vitest-environment jsdom`.
    environment: 'node',
    unstubGlobals: true,
  },
});
