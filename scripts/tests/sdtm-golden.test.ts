import { describe, expect, it } from 'vitest';
import { currentSdtmGolden, readSdtmGolden, GOLDEN_SEED } from '../lib/golden.ts';

/**
 * The committed SDTM hash of the published seed, run by `pnpm test:golden` in three time zones /
 * locales next to the CDASH one. The SDTM mapping works in whole days without Date objects (lint
 * enforces it), and this hash is the backstop for anything lint cannot see.
 */
describe('golden hash (spec/golden/sdtm.json)', () => {
  it('the environment is the one this run claims to test', () => {
    const offset = process.env['EXPECT_TZ_OFFSET'];
    if (offset !== undefined) expect(new Date(0).getTimezoneOffset()).toBe(Number(offset));
    const locale = process.env['EXPECT_LOCALE'];
    if (locale !== undefined) expect(new Intl.NumberFormat().resolvedOptions().locale).toBe(locale);
  });

  it('toSdtm(generate(seed)) of the published seed reproduces the committed hash and record counts', () => {
    const golden = readSdtmGolden();
    expect(golden.seed).toBe(GOLDEN_SEED);
    const now = currentSdtmGolden();
    expect(now.records).toEqual(golden.records);
    expect(now.specVersion).toBe(golden.specVersion);
    expect(now.sha256).toBe(golden.sha256);
  });
});
