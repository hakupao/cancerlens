import { beforeAll, describe, expect, it } from 'vitest';
import { RWD_PUBLISHED_SEED, type RwdData } from '../../src/pipeline/rwd/index.ts';
import { currentRwd, readRwdGolden, RWD_GOLDEN_LAYERS, rwdGoldenOf } from '../lib/rwd-golden.ts';

/**
 * The committed fingerprints of the published cohort seed (spec/golden/rwd-*.json). `pnpm verify`
 * runs this file in three time zones and locales (test:golden); every run must reproduce them.
 */
describe('cohort golden hashes (spec/golden/rwd-src.json, rwd-cdm.json, rwd-anl.json)', () => {
  let data: RwdData;
  beforeAll(() => {
    data = currentRwd();
  }, 60_000);

  it('the environment is the one this run claims to test', () => {
    const offset = process.env['EXPECT_TZ_OFFSET'];
    if (offset !== undefined) expect(new Date(0).getTimezoneOffset()).toBe(Number(offset));
    const locale = process.env['EXPECT_LOCALE'];
    if (locale !== undefined) expect(new Intl.NumberFormat().resolvedOptions().locale).toBe(locale);
  });

  it.each(RWD_GOLDEN_LAYERS)(
    '%s: the published seed reproduces the committed hash and counts',
    (layer) => {
      const golden = readRwdGolden(layer);
      expect(golden.seed).toBe(RWD_PUBLISHED_SEED);
      const now = rwdGoldenOf(data, layer);
      expect(now.records).toEqual(golden.records);
      expect(now.generatorVersion).toBe(golden.generatorVersion);
      expect(now.specVersion).toBe(golden.specVersion);
      expect(now.sha256).toBe(golden.sha256);
    },
  );
});
