import type { NextConfig } from 'next';
import createNextIntlPlugin from 'next-intl/plugin';

const withNextIntl = createNextIntlPlugin('./src/i18n/request.ts');

const nextConfig: NextConfig = {
  // Pure static site: `next build` writes plain HTML/JS/CSS into `out/`.
  output: 'export',
  // /en/data -> out/en/data/index.html, so any static host serves it without rewrites.
  trailingSlash: true,
  images: { unoptimized: true },
};

export default withNextIntl(nextConfig);
