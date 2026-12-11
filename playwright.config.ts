import { defineConfig } from '@playwright/test';

/**
 * E2E do playground: o webServer sobe o ng serve (e o servidor de
 * referência) e os testes exercitam os fluxos REAIS no browser — o que o
 * unit test com jsdom não cobre (scroll, hover, foco, BroadcastChannel,
 * microfone).
 */
export default defineConfig({
  testDir: 'e2e',
  timeout: 30_000,
  forbidOnly: !!process.env['CI'],
  retries: process.env['CI'] ? 2 : 0,
  reporter: process.env['CI'] ? 'github' : 'list',
  use: {
    baseURL: 'http://localhost:4720',
    viewport: { width: 1500, height: 900 },
  },
  projects: [
    {
      name: 'chromium',
      use: {
        browserName: 'chromium',
        /*
         * MICROFONE SINTÉTICO. A gravação de áudio era o único caminho da
         * UI sem teste nenhum: o jsdom não tem MediaRecorder, e sem estes
         * flags o Chromium abriria o diálogo de permissão e travaria.
         *
         * - use-fake-device: entrega um stream de áudio gerado (um tom),
         *   então MediaRecorder produz dados de verdade;
         * - use-fake-ui: concede a permissão sem perguntar;
         * - autoplay-policy: deixa tocar a prévia da pausa sem gesto novo.
         */
        launchOptions: {
          args: [
            '--use-fake-device-for-media-stream',
            '--use-fake-ui-for-media-stream',
            '--autoplay-policy=no-user-gesture-required',
          ],
        },
        permissions: ['microphone'],
      },
    },
  ],
  webServer: [
    {
      command: 'npx ng serve playground --port 4720',
      url: 'http://localhost:4720',
      reuseExistingServer: !process.env['CI'],
      timeout: 120_000,
    },
    {
      // servidor de REFERÊNCIA (tools/dev-server): banco próprio e efêmero
      // por execução, provedor de IA determinístico (`canned`)
      command:
        'node --no-warnings tools/dev-server/server.mjs --reset --port 4751',
      url: 'http://localhost:4751/api/chat/conversations',
      reuseExistingServer: !process.env['CI'],
      timeout: 60_000,
      env: { MCH_DEV_DATA: '.data-e2e', MCH_LLM: 'canned' },
    },
  ],
});
