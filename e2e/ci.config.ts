import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from '@playwright/test';
import base from '../playwright.config';

/**
 * The browser tests CI runs (`pnpm e2e:ci`, after `pnpm build`), in Playwright's own browsers:
 * - `@hash`: the committed fingerprints of both datasets, in Chromium, Firefox and WebKit;
 * - `@smoke`: a part of `pnpm e2e` in Chromium that checks what the page says and does (texts,
 *   states, addresses, focus, storage). Tests that measure the page or compare images stay out:
 *   their numbers depend on the machine's fonts.
 * A test takes part by the tag in its title. `e2e/ci-check.ts` runs first: no tag may be lost.
 */
const root = fileURLToPath(new URL('..', import.meta.url));
if (!existsSync(`${root}out/en/index.html`))
  throw new Error('out/ has no built site: run `pnpm build` first');

const BROWSERS = ['chromium', 'firefox', 'webkit'] as const;

export default defineConfig({
  ...base,
  testDir: '.',
  // no channel: the main config uses the installed Google Chrome, this one Playwright's browsers
  use: { ...base.use, channel: undefined, trace: 'retain-on-failure' },
  projects: [
    ...BROWSERS.map((browserName) => ({
      name: `hash-${browserName}`,
      grep: /@hash\b/,
      use: { browserName },
    })),
    {
      name: 'smoke',
      grep: /@smoke\b/,
      use: { browserName: 'chromium' as const },
      // with a wrong fingerprint in Chromium many of these would only wait for their time-outs
      dependencies: ['hash-chromium'],
    },
  ],
  // the server of the main config, started from the repository's root
  webServer: { ...base.webServer, cwd: root } as never,
});
