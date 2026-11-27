// Measure the browser-side pipeline: time of each stage (generate, toSdtm, toAdam, the
// conformance rules on the clean output, and injectDefects + the rules on the dirty copy; median
// of several runs in Node) and the size of the minified ES bundles of src/pipeline/index.ts and
// of src/pipeline/conformance/index.ts alone.
// Usage: node scripts/measure-pipeline.ts <outDir> [seed]   (the bundle is written to outDir;
// default seed: the published one)
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { build } from 'vite';
import {
  generate,
  injectDefects,
  PUBLISHED_SEED,
  runConformance,
  toAdam,
  toSdtm,
} from '../src/pipeline/index.ts';

const outDir = process.argv[2];
if (!outDir) throw new Error('usage: node scripts/measure-pipeline.ts <outDir> [seed]');
const seed = Number(process.argv[3] ?? PUBLISHED_SEED);
const RUNS = 7;
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] as number;
const t = {
  generate: [] as number[],
  toSdtm: [] as number[],
  toAdam: [] as number[],
  runConformance: [] as number[],
  'injectDefects + runConformance': [] as number[],
};
for (let i = 0; i < RUNS; i += 1) {
  let t0 = performance.now();
  const cdash = generate(seed);
  t.generate.push(performance.now() - t0);
  t0 = performance.now();
  const sdtm = toSdtm(cdash);
  t.toSdtm.push(performance.now() - t0);
  t0 = performance.now();
  const adam = toAdam(sdtm);
  t.toAdam.push(performance.now() - t0);
  t0 = performance.now();
  runConformance({ cdash, sdtm, adam });
  t.runConformance.push(performance.now() - t0);
  t0 = performance.now();
  runConformance(injectDefects({ cdash, sdtm, adam }, { seed }).data);
  t['injectDefects + runConformance'].push(performance.now() - t0);
}
for (const [k, v] of Object.entries(t))
  console.log(`${k}: median ${median(v).toFixed(0)} ms over ${RUNS} runs`);

for (const [name, entry] of [
  ['pipeline', '../src/pipeline/index.ts'],
  ['conformance', '../src/pipeline/conformance/index.ts'],
] as const) {
  const dir = join(outDir, name);
  await build({
    logLevel: 'silent',
    configFile: false,
    publicDir: false,
    build: {
      outDir: dir,
      emptyOutDir: true,
      minify: true,
      lib: {
        entry: fileURLToPath(new URL(entry, import.meta.url)),
        formats: ['es'],
        fileName: name,
      },
    },
  });
  for (const f of readdirSync(dir, { recursive: true }).map(String)) {
    if (!f.endsWith('.js')) continue;
    const buf = readFileSync(join(dir, f));
    console.log(
      `bundle ${name}/${f}: ${(buf.length / 1024).toFixed(0)} KB, ${(gzipSync(buf).length / 1024).toFixed(0)} KB gzip`,
    );
  }
}
for (const s of ['sdtm.json', 'adam.json']) {
  const buf = readFileSync(fileURLToPath(new URL(`../spec/${s}`, import.meta.url)));
  const min = Buffer.from(JSON.stringify(JSON.parse(buf.toString())));
  console.log(
    `spec/${s} (minified JSON): ${(min.length / 1024).toFixed(0)} KB, ${(gzipSync(min).length / 1024).toFixed(0)} KB gzip`,
  );
}
