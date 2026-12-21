import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    // Só a lógica pura é testada aqui; o Phaser nunca é importado nos testes.
    environment: 'node',
  },
});
