import { defineConfig, devices } from '@playwright/test';

/**
 * E2E do Virtual Office.
 * - Por padrão sobe só a web (`next dev`), suficiente para os testes @smoke.
 * - Com E2E_WITH_API=1 sobe também a API (precisa de Postgres e Redis: npm run services:up).
 * Pré-requisito: `npm run build` na raiz (os pacotes compartilhados precisam de dist).
 */
const withApi = process.env.E2E_WITH_API === '1';
const isCI = !!process.env.CI;

export default defineConfig({
  testDir: './tests',
  fullyParallel: false,
  forbidOnly: isCI,
  retries: isCI ? 1 : 0,
  reporter: isCI ? 'github' : 'list',
  timeout: 60_000,
  use: {
    baseURL: 'http://localhost:3000',
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        // Microfone e câmera falsos para os testes de voz e vídeo (Fase 3).
        permissions: ['microphone', 'camera'],
        launchOptions: {
          args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'],
        },
      },
    },
  ],
  webServer: [
    ...(withApi
      ? [
          {
            command: 'npm run dev -w @vo/api',
            cwd: '..',
            url: 'http://localhost:4000/api/health',
            reuseExistingServer: !isCI,
            timeout: 120_000,
          },
        ]
      : []),
    {
      command: 'npm run dev -w @vo/web',
      cwd: '..',
      url: 'http://localhost:3000',
      reuseExistingServer: !isCI,
      timeout: 180_000,
    },
  ],
});
