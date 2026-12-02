import { fileURLToPath } from 'node:url';
import { defineConfig } from '@playwright/test';
import base from '../playwright.config';

/**
 * The combination tests of the analysis page's response section (`*.combo.ts`): every width
 * either side of the breakpoints × three languages × light and dark, and the boundary groups.
 * Kept out of `pnpm e2e` for its running time; run with `pnpm e2e:analysis` (after a build).
 */
export default defineConfig({
  ...base,
  testDir: '.',
  testMatch: '*.combo.ts',
  // the server of the main config, started from the repository's root
  webServer: { ...base.webServer, cwd: fileURLToPath(new URL('..', import.meta.url)) } as never,
});
