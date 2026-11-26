// Measure the browser-side pipeline: time of each stage (generate, toSdtm, toAdam; median of
// several runs in Node) and the size of the minified ES bundle of src/pipeline/index.ts.
// Usage: node scripts/measure-pipeline.ts <outDir> [seed]   (the bundle is written to outDir)
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { build } from 'vite';
import { generate, toAdam, toSdtm } from '../src/pipeline/index.ts';

const outDir = process.argv[2];
if (!outDir) throw new Error('usage: node scripts/measure-pipeline.ts <outDir> [seed]');
const seed = Number(process.argv[3] ?? 1);
const RUNS = 7;
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] as number;
const t = { generate: [] as number[], toSdtm: [] as number[], toAdam: [] as number[] };
for (let i = 0; i < RUNS; i += 1) {
  let t0 = performance.now();
  const cdash = generate(seed);
  t.generate.push(performance.now() - t0);
  t0 = performance.now();
  const sdtm = toSdtm(cdash);
  t.toSdtm.push(performance.now() - t0);
  t0 = performance.now();
  toAdam(sdtm);
  t.toAdam.push(performance.now() - t0);
}
for (const [k, v] of Object.entries(t))
  console.log(`${k}: median ${median(v).toFixed(0)} ms over ${RUNS} runs`);

await build({
  logLevel: 'silent',
  configFile: false,
  publicDir: false,
  build: {
    outDir,
    emptyOutDir: true,
    minify: true,
    lib: {
      entry: fileURLToPath(new URL('../src/pipeline/index.ts', import.meta.url)),
      formats: ['es'],
      fileName: 'pipeline',
    },
  },
});
for (const f of readdirSync(outDir, { recursive: true }).map(String)) {
  if (!f.endsWith('.js')) continue;
  const buf = readFileSync(join(outDir, f));
  console.log(
    `bundle ${f}: ${(buf.length / 1024).toFixed(0)} KB, ${(gzipSync(buf).length / 1024).toFixed(0)} KB gzip`,
  );
}
for (const s of ['sdtm.json', 'adam.json']) {
  const buf = readFileSync(fileURLToPath(new URL(`../spec/${s}`, import.meta.url)));
  const min = Buffer.from(JSON.stringify(JSON.parse(buf.toString())));
  console.log(
    `spec/${s} (minified JSON): ${(min.length / 1024).toFixed(0)} KB, ${(gzipSync(min).length / 1024).toFixed(0)} KB gzip`,
  );
}
