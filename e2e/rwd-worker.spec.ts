import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build, type Rollup } from 'vite';
import { expect, test } from './fixtures';

/**
 * The cohort worker (src/ui/data/rwd.worker.ts) in a real browser. No page starts it yet (the
 * cohort pages come later), so the test bundles the worker file itself, the way the site's
 * bundler would, starts it from a Blob URL on a page of the site, and requires the three layer
 * fingerprints of spec/golden/rwd-*.json (the ones Node computes) and a clean conformance report.
 */
const WORKER = fileURLToPath(new URL('../src/ui/data/rwd.worker.ts', import.meta.url));
const golden = (layer: string) =>
  (
    JSON.parse(
      readFileSync(new URL(`../spec/golden/rwd-${layer}.json`, import.meta.url), 'utf8'),
    ) as {
      sha256: string;
    }
  ).sha256;

async function bundle(): Promise<string> {
  const out = (await build({
    configFile: false,
    logLevel: 'silent',
    build: {
      write: false,
      minify: true,
      target: 'es2022',
      rollupOptions: { input: WORKER, output: { format: 'es', codeSplitting: false } },
    },
  })) as Rollup.RollupOutput | Rollup.RollupOutput[];
  const chunks = (Array.isArray(out) ? out : [out]).flatMap((o) => o.output);
  const entry = chunks.find((c): c is Rollup.OutputChunk => c.type === 'chunk' && c.isEntry);
  if (!entry) throw new Error('no entry chunk');
  return entry.code;
}

test('the cohort worker reproduces the committed fingerprints in the browser', async ({ page }) => {
  test.setTimeout(120_000);
  const code = await bundle();
  await page.goto('/en/');
  const r = await page.evaluate(
    (src) =>
      new Promise<{
        seed: number;
        hashes: Record<string, string>;
        conformance: Record<string, number>;
        records: Record<string, number>;
      }>((resolve, reject) => {
        const url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
        const w = new Worker(url, { type: 'module' });
        w.onmessage = (e: MessageEvent) => {
          const m = e.data as {
            type: string;
            message?: string;
            seed: number;
            hashes: Record<string, string>;
            conformance: Record<string, number>;
            data: { anl: { datasets: Record<string, unknown[]> } };
          };
          if (m.type === 'error') reject(new Error(m.message));
          if (m.type !== 'ready') return;
          w.terminate();
          URL.revokeObjectURL(url);
          resolve({
            seed: m.seed,
            hashes: m.hashes,
            conformance: m.conformance,
            records: Object.fromEntries(
              Object.entries(m.data.anl.datasets).map(([k, v]) => [k, v.length]),
            ),
          });
        };
        w.onerror = (e) => reject(new Error(e.message));
      }),
    code,
  );
  const anl = JSON.parse(
    readFileSync(new URL('../spec/golden/rwd-anl.json', import.meta.url), 'utf8'),
  ) as { seed: number; records: Record<string, number> };
  expect(r.seed).toBe(anl.seed);
  expect(r.hashes).toEqual({ src: golden('src'), cdm: golden('cdm'), anl: golden('anl') });
  expect(r.records).toEqual(anl.records);
  expect(r.conformance).toMatchObject({ ERROR: 0, WARNING: 0 });
});
