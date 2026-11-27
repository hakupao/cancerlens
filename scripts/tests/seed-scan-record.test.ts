import Ajv from 'ajv';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { SEED_TARGETS } from '../../src/engine/index.ts';
import { PUBLISHED_SEED } from '../../src/pipeline/index.ts';
import { readAdamGolden, readGolden, readSdtmGolden } from '../lib/golden.ts';
import { formatRecord, scanSeeds, type ScanRecord } from '../lib/seed-scan.ts';

/**
 * spec/seed-scan.json is the record of the scan that chose the published seed, committed as
 * scripts/scan-seeds.ts wrote it. Its versions.sourceSha256 / sourceFiles describe the source as
 * it was when the scan ran; this test repeats the scan with today's code and requires every other
 * field to be the same: each seed's values, decision, failed checks and conformance counts, the
 * selected seed, the number tried, the targets hash and the ADaM hash of the selected seed.
 */
const read = (p: string) => readFileSync(new URL(`../../spec/${p}`, import.meta.url));
const TEXT = read('seed-scan.json').toString('utf8');
const RECORD = JSON.parse(TEXT) as ScanRecord;

// The range is written out, not read from the record: a changed record must never make the test
// run a seed after the selected one.
const RESCAN_FROM = 1001;
const RESCAN_TO = 1016;

describe('spec/seed-scan.json matches spec/seed-scan.schema.json', () => {
  const validate = new Ajv({ allErrors: true }).compile(
    JSON.parse(read('seed-scan.schema.json').toString('utf8')),
  );
  it('is valid', () => {
    const ok = validate(RECORD);
    expect(validate.errors ?? []).toEqual([]);
    expect(ok).toBe(true);
  });
  it('the schema rejects an unknown field, a bad decision, a short hash', () => {
    expect(validate({ ...RECORD, extra: 1 })).toBe(false);
    const row = { ...RECORD.seeds[0]!, decision: 'maybe' };
    expect(validate({ ...RECORD, seeds: [row] })).toBe(false);
    expect(validate({ ...RECORD, adamSha256: 'abc' })).toBe(false);
  });
});

describe('the record is a sequential scan that stopped at its first passing seed', () => {
  it('the file is byte for byte as scripts/scan-seeds.ts writes it (not reformatted)', () => {
    expect(TEXT).toBe(formatRecord(RECORD));
  });
  it('starts at the scan start of spec/seed-targets.json', () => {
    expect(RECORD.from).toBe(SEED_TARGETS.scan.start);
  });
  it('the seeds are the consecutive integers from `from`, one row each', () => {
    expect(RECORD.seeds.map((s) => s.seed)).toEqual(
      Array.from({ length: RECORD.seeds.length }, (_, i) => RECORD.from + i),
    );
    expect(RECORD.tried).toBe(RECORD.seeds.length);
  });
  it('the selected seed lies in from..to, and every seed from `from` to it was tried', () => {
    expect(RECORD.outcome).toBe('selected');
    const seed = RECORD.seed!;
    expect(RECORD.from).toBeLessThanOrEqual(seed);
    expect(seed).toBeLessThanOrEqual(RECORD.to);
    expect(RECORD.tried).toBe(seed - RECORD.from + 1);
  });
  it('only the last seed passes, and it is the selected seed', () => {
    const last = RECORD.seeds.at(-1)!;
    expect(RECORD.outcome).toBe('selected');
    expect(last).toMatchObject({
      decision: 'pass',
      failed: [],
      ambiguous: [],
      conformance: [0, 0],
    });
    expect(RECORD.seed).toBe(last.seed);
    for (const s of RECORD.seeds.slice(0, -1)) {
      expect(s.decision, String(s.seed)).toBe('fail');
      expect(s.failed.length, String(s.seed)).toBeGreaterThan(0);
    }
  });
  it('the targets are the ones committed now', () => {
    expect(RECORD.versions.targetsSha256).toBe(
      createHash('sha256').update(read('seed-targets.json')).digest('hex'),
    );
  });
});

describe('the published seed is the selected one', () => {
  it('PUBLISHED_SEED equals the record', () => {
    expect(PUBLISHED_SEED).toBe(RECORD.seed);
    expect(RESCAN_TO).toBe(RECORD.seed);
  });
  it('the three golden files are of that seed, and the ADaM hash is the one in the record', () => {
    expect([readGolden().seed, readSdtmGolden().seed, readAdamGolden().seed]).toEqual([
      RECORD.seed,
      RECORD.seed,
      RECORD.seed,
    ]);
    expect(readAdamGolden().sha256).toBe(RECORD.adamSha256);
  });
});

describe('today’s code repeats the scan exactly', () => {
  let now: ScanRecord;
  beforeAll(() => {
    now = scanSeeds(RESCAN_FROM, RESCAN_TO);
  }, 120_000);
  it('every field but the source hash and --to is identical', () => {
    // `to` is the command line's upper limit (the scan stopped before it); the source hash covers
    // every pipeline, engine and spec file and so changes with any later edit to them.
    const same = (r: ScanRecord) => ({
      ...r,
      to: null,
      versions: { ...r.versions, sourceSha256: null, sourceFiles: null },
    });
    expect(same(now)).toEqual(same(RECORD));
  });
  it('seed by seed: values, decision, failed and ambiguous checks, conformance counts', () => {
    expect(now.seeds).toHaveLength(RECORD.seeds.length);
    RECORD.seeds.forEach((s, i) => expect(now.seeds[i], String(s.seed)).toEqual(s));
  });
});
