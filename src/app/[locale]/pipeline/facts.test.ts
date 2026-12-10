import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DEFECT_KINDS } from '../../../pipeline/index.ts';
import { repoFacts } from './facts';

/** The counts, checked against git's own list of the repository's files (a second way). */
const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], {
  encoding: 'utf8',
})
  .split('\n')
  .filter(Boolean);
const n = (re: RegExp) => files.filter((f) => re.test(f)).length;

describe('repoFacts', () => {
  const f = repoFacts();
  const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as Record<
    string,
    Record<string, string>
  >;
  it('packages and versions are package.json', () => {
    expect(Object.fromEntries(f.packages.runtime)).toEqual(pkg['dependencies']);
    expect(Object.fromEntries(f.packages.tools)).toEqual(pkg['devDependencies']);
    expect(Object.fromEntries(f.packages.engines)).toEqual(pkg['engines']);
  });
  it('test files by kind', () => {
    expect(f.tests.unitSrc).toBe(n(/^src\/.*\.test\.ts$/));
    expect(f.tests.unitScripts).toBe(n(/^scripts\/tests\/[^/]+\.test\.ts$/));
    expect(f.tests.e2e).toBe(n(/^e2e\/[^/]+\.spec\.ts$/));
    expect(f.tests.combo).toBe(n(/^e2e\/[^/]+\.combo\.ts$/));
    expect(f.tests.baselines).toBe(n(/^e2e\/baselines\/[^/]+\.png$/));
    expect(f.tests.reference).toBe(n(/^scripts\/reference\/[^/]+\.py$/));
    // cdash, sdtm, adam and the cohort's rwd-golden
    expect(f.tests.goldenFiles).toBe(4);
    expect(f.tests.unitOther).toBe(n(/^scripts\/.*\.test\.ts$/) - f.tests.unitScripts);
    // together, every file Vitest runs (vitest.config.ts: src/** and scripts/**)
    expect(f.tests.unitSrc + f.tests.unitScripts + f.tests.unitOther).toBe(
      n(/^(src|scripts)\/.*\.test\.ts$/),
    );
    expect(f.tests.goldenZones).toBe(pkg['scripts']!['test:golden']!.split('TZ=').length - 1);
  });
  it('the pipeline numbers', () => {
    expect(f.pipeline.defectKinds).toBe(DEFECT_KINDS.length);
    expect(f.pipeline.perKind).toBe(2);
    expect(f.pipeline.locales).toBe(3);
  });
  it('the verify steps, in order', () => {
    expect(f.verify.map((s) => `pnpm ${s}`).join(' && ')).toBe(pkg['scripts']!['verify']);
  });
  it('the scan record without its values', () => {
    const scan = JSON.parse(readFileSync('spec/seed-scan.json', 'utf8')) as {
      seeds: { seed: number; failed: string[] }[];
      tried: number;
      seed: number;
    };
    expect(f.scan.tried).toBe(scan.tried);
    expect(f.scan.seed).toBe(scan.seed);
    expect(f.scan.seeds.map((s) => [s.seed, s.failed])).toEqual(
      scan.seeds.map((s) => [s.seed, s.failed]),
    );
    expect(JSON.stringify(f.scan)).not.toContain('"values"');
  });
  it('golden fingerprints are the committed ones', () => {
    for (const l of ['cdash', 'sdtm', 'adam'] as const)
      expect(f.golden[l]).toBe(
        (JSON.parse(readFileSync(`spec/golden/${l}.json`, 'utf8')) as { sha256: string }).sha256,
      );
  });
  it('golden record counts are the committed ones (the pipeline page sizes its placeholders by them)', () => {
    for (const l of ['cdash', 'sdtm', 'adam'] as const)
      expect(f.goldenRecords[l]).toEqual(
        (JSON.parse(readFileSync(`spec/golden/${l}.json`, 'utf8')) as { records: object }).records,
      );
  });
});
