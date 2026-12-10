import { defineConfig } from '@playwright/test';

/**
 * End-to-end tests of the exported site. They need `pnpm build` first and a local Google Chrome
 * (channel "chrome"); `pnpm e2e` does both steps. out/ is served by e2e/static-server.ts, a plain
 * static server without fallbacks, so a page that works here works on any static host (its only
 * rewrites are those of public/_redirects, as on Cloudflare: the not-found page's own addresses).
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
  // Screenshot baselines of the charts (e2e/visual.spec.ts): made and compared on this machine's
  // Chrome only; update with `pnpm e2e --update-snapshots`.
  snapshotPathTemplate: '{testDir}/baselines/{arg}{ext}',
  expect: {
    // per-pixel colour threshold 0.02 (the default 0.2 misses a changed shade) and at most 20
    // differing pixels (a bar a few pixels shorter is a failure)
    toHaveScreenshot: { animations: 'disabled', scale: 'css', threshold: 0.02, maxDiffPixels: 20 },
  },
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    channel: 'chrome',
    headless: true,
    viewport: { width: 1440, height: 900 },
    // every test runs without motion (D72 M-10): new transitions cannot make a test depend on
    // timing; e2e/motion.spec.ts runs with motion and checks that the exits end
    reducedMotion: 'reduce',
  },
  webServer: {
    command: `node e2e/static-server.ts out ${PORT}`,
    url: `http://127.0.0.1:${PORT}/en/`,
    reuseExistingServer: false,
  },
});
