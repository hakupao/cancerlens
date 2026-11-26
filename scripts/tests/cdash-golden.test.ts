import { describe, expect, it } from 'vitest';
import { currentGolden, readGolden } from '../lib/golden.ts';

/**
 * The committed hash of the temporary seed. `pnpm verify` runs this file in several time zones
 * and locales (see test:golden in package.json); every run must reproduce the same hash.
 * EXPECT_TZ_OFFSET / EXPECT_LOCALE make the test prove that the environment really took effect.
 */
describe('golden hash (spec/golden/cdash-seed1.json)', () => {
  it('the environment is the one this run claims to test', () => {
    const offset = process.env['EXPECT_TZ_OFFSET'];
    if (offset !== undefined) expect(new Date(0).getTimezoneOffset()).toBe(Number(offset));
    const locale = process.env['EXPECT_LOCALE'];
    if (locale !== undefined) expect(new Intl.NumberFormat().resolvedOptions().locale).toBe(locale);
  });

  it('generate(1) reproduces the committed hash and record counts', () => {
    const golden = readGolden();
    const now = currentGolden();
    expect(now.records).toEqual(golden.records);
    expect(now.sha256).toBe(golden.sha256);
  });
});
