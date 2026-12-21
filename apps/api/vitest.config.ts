import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

// O esbuild/oxc do Vite não emitem os metadados de decorators que a injeção do Nest usa;
// o SWC lê `experimentalDecorators` e `emitDecoratorMetadata` do tsconfig.json.
export default defineConfig({
  plugins: [swc.vite({ jsc: { target: 'es2023' } })],
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
    // Testes de integração precisam de Postgres e Redis: `npm run test:integration`.
    exclude: ['src/**/*.int.test.ts', 'node_modules/**', 'dist/**'],
  },
});
