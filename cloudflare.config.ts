// Cloudflare deployment: an assets-only Worker serving the static export.
// `pnpm deploy:cf` builds, then uploads out/ (cf skips its own build for a directory).
import { defineConfig } from 'cf/config';

export default defineConfig({
  worker: {
    name: 'cancerlens',
    compatibilityDate: '2026-12-09',
    assets: {
      // next.config.ts sets trailingSlash: pages are folders with index.html (/en/data/).
      htmlHandling: 'auto-trailing-slash',
      notFoundHandling: '404-page',
    },
  },
});
