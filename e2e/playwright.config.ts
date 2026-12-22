import { defineConfig, devices } from '@playwright/test';
import { API_ENV, API_URL, ROOT, RUNNING_URL, WEB_PORT, WEB_URL, WITH_API } from './support/env';

/**
 * E2E do Virtual Office. Antes, uma vez por máquina:
 * `npx --workspace @vo/e2e playwright install --only-shell chromium`.
 *
 * - `npm run e2e`: só os testes @smoke, com a web de desenvolvimento na porta 3000 (reaproveita o
 *   `npm run dev`, se estiver aberto). Precisa de `npm run build`.
 * - Com `E2E_WITH_API=1`, roda também `tests/flows`: compila e sobe a web e a API de produção em
 *   portas próprias, com um banco recriado a cada rodada. Precisa de `npm run services:up`.
 * - Com `E2E_URL=https://…`, roda contra uma pilha de produção de teste, sem subir nada. Ficam de
 *   fora os testes `@local`, que usam o escritório de demonstração.
 */
const isCI = !!process.env.CI;

export default defineConfig({
  testDir: './tests',
  testIgnore: WITH_API ? [] : ['**/flows/**'],
  grepInvert: RUNNING_URL ? /@local/ : undefined,
  fullyParallel: true,
  // Cada teste com duas pessoas abre dois jogos: mais que isto pesa no processador.
  workers: isCI ? 1 : 2,
  forbidOnly: isCI,
  retries: isCI ? 1 : 0,
  reporter: isCI ? 'github' : 'list',
  // O CI não tem placa de vídeo: uma foto da tela do jogo leva segundos, às vezes mais de dez.
  timeout: isCI ? 180_000 : 60_000,
  expect: { timeout: isCI ? 40_000 : 10_000 },
  use: {
    baseURL: WEB_URL,
    // Numa pilha de teste em `localhost`, o certificado é do próprio Caddy.
    ignoreHTTPSErrors: RUNNING_URL !== undefined,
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
          args: [
            '--use-fake-ui-for-media-stream',
            '--use-fake-device-for-media-stream',
            // Sem isto o Chromium de teste desenha o jogo no processador, 5x mais devagar.
            ...(process.platform === 'win32' ? ['--use-angle=d3d11'] : []),
          ],
        },
      },
    },
  ],
  webServer: RUNNING_URL
    ? undefined
    : WITH_API
      ? [
          {
            name: 'api',
            command:
              'npx turbo run build --filter=@vo/api && node e2e/scripts/prepare-db.mjs && node apps/api/dist/main.js',
            cwd: ROOT,
            env: API_ENV,
            url: `${API_URL}/api/health`,
            reuseExistingServer: false,
            timeout: 120_000,
          },
          {
            name: 'web',
            // O endereço da API é embutido no build, e o Turborepo guarda um cache por endereço.
            command: `npx turbo run build --filter=@vo/web && npm exec -w @vo/web -- next start --port ${WEB_PORT}`,
            cwd: ROOT,
            env: { NEXT_PUBLIC_API_URL: API_URL },
            url: WEB_URL,
            reuseExistingServer: false,
            timeout: 180_000,
          },
        ]
      : [
          {
            name: 'web',
            command: 'npm run dev -w @vo/web',
            cwd: ROOT,
            url: WEB_URL,
            reuseExistingServer: !isCI,
            timeout: 180_000,
          },
        ],
});
