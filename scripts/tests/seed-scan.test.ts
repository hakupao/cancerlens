import { describe, expect, it } from 'vitest';
import { SEED_TARGETS, type TargetSpec } from '../../src/engine/index.ts';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  formatRecord,
  parseScanArgs,
  scanSeeds,
  sourceFiles,
  sourceHash,
} from '../lib/seed-scan.ts';

/**
 * The scan script's record on a tiny range of fixed test seeds (1-2, both of which fail some
 * target): one row per seed, the same bytes on a second run, no time stamp or path.
 */
describe('scanSeeds', () => {
  const r = scanSeeds(1, 2);
  it('tries every seed in order and stops at none when none passes', () => {
    expect(r.outcome).toBe('none');
    expect(r.seed).toBeNull();
    expect(r.seeds.map((s) => s.seed)).toEqual([1, 2]);
    expect(r.seeds[0]!.failed).toContain('T2');
    expect(r.seeds[0]!.values).toHaveLength(r.columns.length);
    expect(r.included.every((id) => r.columns.includes(id))).toBe(true);
    expect(r.versions.studyDesignRevision).toBe(7);
    expect(r.seeds[0]!.conformance).toEqual([0, 0]);
  });
  it('the formatted record is JSON, one line per seed, reproducible, without paths or dates', () => {
    const text = formatRecord(r);
    expect(JSON.parse(text)).toEqual(JSON.parse(JSON.stringify(r)));
    expect(text.split('\n').filter((l) => l.trimStart().startsWith('{"seed"'))).toHaveLength(2);
    expect(formatRecord(scanSeeds(1, 2))).toBe(text);
    expect(text).not.toMatch(/\/Users\/|\/home\/|\d{4}-\d\d-\d\dT/);
  });
  it('stops at the first seed that passes, and at the first whose outcome is ambiguous', () => {
    const only = (id: string, scope: 'inexact' | 'all' = 'inexact'): TargetSpec => ({
      ...SEED_TARGETS,
      ambiguity: { ...SEED_TARGETS.ambiguity, scope },
      // Every check is measured; only `id` decides.
      checks: SEED_TARGETS.checks.map((c) => ({ ...c, include: c.id === id })),
    });
    // T1 alone: seed 1 (466 randomized) passes.
    const pass = scanSeeds(1, 2, only('T1'));
    expect([pass.outcome, pass.seed, pass.tried]).toEqual(['selected', 1, 1]);
    expect(pass.adamSha256).toMatch(/^[0-9a-f]{64}$/);
    // T18.mss alone with the literal rule: 100% is on its bound, so seed 1 is ambiguous: the
    // scan stops there and neither accepts nor skips it.
    const amb = scanSeeds(1, 2, only('T18.mss', 'all'));
    expect([amb.outcome, amb.seed, amb.tried]).toEqual(['ambiguous', 1, 1]);
    expect(amb.seeds[0]!.ambiguous).toEqual(['T18.mss']);
  });
  it('tries every seed of the range in order, none skipped (19-30, where none passes)', () => {
    const r1930 = scanSeeds(19, 30);
    expect(r1930.outcome).toBe('none');
    expect(r1930.seeds.map((x) => x.seed)).toEqual(Array.from({ length: 12 }, (_, i) => 19 + i));
    expect(r1930.tried).toBe(12);
  });
  it('a seed whose conformance report has a warning is recorded as failing "conformance"', () => {
    const r13 = scanSeeds(13, 13);
    expect(r13.seeds[0]!.failed).toContain('conformance');
    expect(r13.seeds[0]!.conformance).toEqual([0, 3]);
  });
  it('refuses a bad range', () => {
    expect(() => scanSeeds(0, 3)).toThrow();
    expect(() => scanSeeds(5, 4)).toThrow();
  });
});

describe('the source hash in the scan record', () => {
  const ROOT = fileURLToPath(new URL('../../', import.meta.url));
  it('covers the pipeline, the engine, the judge and the spec data, without tests or the UI', () => {
    const files = sourceFiles();
    for (const f of [
      'spec/seed-targets.json',
      'spec/adam.json',
      'src/engine/targets/judge.ts',
      'src/engine/stats/cox.ts',
      'src/pipeline/generate/index.ts',
      'scripts/scan-seeds.ts',
      'scripts/lib/seed-scan.ts',
      'scripts/lib/determinism-trap.ts',
    ])
      expect(files).toContain(f);
    expect(files.some((f) => f.endsWith('.test.ts') || f.startsWith('src/ui/'))).toBe(false);
    // the record is not hashed: writing it must not change the hash it records
    expect(files).not.toContain('spec/seed-scan.json');
    expect(new Set(files).size).toBe(files.length);
    expect([...files].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))).toEqual(files);
    expect(scanSeeds(1, 1).versions.sourceSha256).toBe(sourceHash());
    expect(scanSeeds(1, 1).versions.sourceFiles).toBe(files.length);
  });
  it('is a content hash: the same files give the same hash anywhere; one changed byte changes it', () => {
    const files = ['spec/seed-targets.json', 'src/engine/targets/judge.ts'];
    const copy = mkdtempSync(join(tmpdir(), 'source-hash-'));
    for (const f of files) {
      mkdirSync(dirname(join(copy, f)), { recursive: true });
      copyFileSync(join(ROOT, f), join(copy, f));
    }
    const h = sourceHash(copy, files);
    expect(h).toBe(sourceHash(ROOT, files));
    expect(h).toMatch(/^[0-9a-f]{64}$/);
    writeFileSync(join(copy, files[1]!), '// changed\n', { flag: 'a' });
    expect(sourceHash(copy, files)).not.toBe(h);
  });
});

describe('scripts/scan-seeds.ts exit codes', () => {
  const ROOT = fileURLToPath(new URL('../../', import.meta.url));
  const cli = (...args: string[]) =>
    spawnSync(process.execPath, ['scripts/scan-seeds.ts', ...args], {
      cwd: ROOT,
      encoding: 'utf8',
    });
  it('4 when no seed of the range passes, 2 without both bounds', () => {
    const none = cli('--from', '19', '--to', '20');
    expect(none.status).toBe(4);
    expect(JSON.parse(none.stdout).outcome).toBe('none');
    expect(cli('--from', '19').status).toBe(2);
    expect(cli('--from', 'x', '--to', '3').status).toBe(2);
  });
});

describe('the command line (parsed only: no seed is run here)', () => {
  it('--from defaults to the scan start of the spec; --to is required', () => {
    expect(SEED_TARGETS.scan.start).toBe(1001);
    expect(parseScanArgs(['--to', '5000'])).toEqual({
      from: SEED_TARGETS.scan.start,
      to: 5000,
      out: undefined,
    });
    expect(parseScanArgs(['--from', '7', '--to', '9', '--out', 'r.json'])).toEqual({
      from: 7,
      to: 9,
      out: 'r.json',
    });
    expect('error' in parseScanArgs([])).toBe(true);
    expect('error' in parseScanArgs(['--from', '-3', '--to', '9'])).toBe(true);
  });
});
