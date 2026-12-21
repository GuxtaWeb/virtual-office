import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    // O compositor é puro; a parte de DOM é testada com um canvas falso.
    environment: 'node',
  },
});
