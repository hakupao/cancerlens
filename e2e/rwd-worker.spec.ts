import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build, type Rollup } from 'vite';
import { expect, test } from './fixtures';

/**
 * The cohort worker (src/ui/data/rwd.worker.ts) in a real browser, on its own: the test bundles
 * the worker file itself, the way the site's bundler would, starts it from a Blob URL on a page
 * of the site, and requires the three layer fingerprints of spec/golden/rwd-*.json (the ones Node
 * computes), a clean conformance report, and the analysis datasets only in its message (Step
 * 44a), with the CDM's visit dates as typed arrays (Step 44c). The cohort's pages start it themselves (`e2e/rwd.spec.ts`).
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
        keys: string[];
        visits: { persons: number; visits: number; typed: boolean };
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
            anl: { datasets: Record<string, unknown[]> };
            visits: {
              persons: string[];
              offsets: Int32Array;
              days: Int32Array;
              kinds: Uint8Array;
            };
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
              Object.entries(m.anl.datasets).map(([k, v]) => [k, v.length]),
            ),
            keys: Object.keys(m).sort(),
            visits: {
              persons: new Set(m.visits.persons).size,
              visits: m.visits.days.length,
              typed:
                m.visits.offsets instanceof Int32Array &&
                m.visits.days instanceof Int32Array &&
                m.visits.kinds instanceof Uint8Array,
            },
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
  // the source and CDM layers stay in the worker; only the CDM's visit dates travel, as three
  // typed arrays (Step 44c: the patient timeline)
  expect(r.keys).toEqual([
    'anl',
    'conformance',
    'hashes',
    'issues',
    'rules',
    'seed',
    'timing',
    'type',
    'visits',
  ]);
  expect(r.visits).toEqual({ persons: anl.records['ADSL'], visits: 54525, typed: true });
});
