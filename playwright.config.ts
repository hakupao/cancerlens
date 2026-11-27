import { defineConfig } from '@playwright/test';

/**
 * End-to-end tests of the exported site. They need `pnpm build` first and a local Google Chrome
 * (channel "chrome"); `pnpm e2e` does both steps. out/ is served by e2e/static-server.ts, a plain
 * static server without rewrites, so a page that works here works on any static host.
 */
const PORT = 4173;

export default defineConfig({
  testDir: 'e2e',
  testMatch: '*.spec.ts',
  fullyParallel: true,
  forbidOnly: true,
  retries: 0,
  reporter: [['list']],
  timeout: 60_000,
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    channel: 'chrome',
    headless: true,
    viewport: { width: 1440, height: 900 },
  },
  webServer: {
    command: `node e2e/static-server.ts out ${PORT}`,
    url: `http://127.0.0.1:${PORT}/en/`,
    reuseExistingServer: false,
  },
});
