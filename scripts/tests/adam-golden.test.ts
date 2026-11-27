import { describe, expect, it } from 'vitest';
import { currentAdamGolden, readAdamGolden, GOLDEN_SEED } from '../lib/golden.ts';

/**
 * The committed ADaM hash of the published seed, run by `pnpm test:golden` in three time zones /
 * locales next to the CDASH and SDTM ones. The ADaM derivation works in whole days without Date objects (lint
 * enforces it), and this hash is the backstop for anything lint cannot see.
 */
describe('golden hash (spec/golden/adam.json)', () => {
  it('the environment is the one this run claims to test', () => {
    const offset = process.env['EXPECT_TZ_OFFSET'];
    if (offset !== undefined) expect(new Date(0).getTimezoneOffset()).toBe(Number(offset));
    const locale = process.env['EXPECT_LOCALE'];
    if (locale !== undefined) expect(new Intl.NumberFormat().resolvedOptions().locale).toBe(locale);
  });

  it('toAdam(toSdtm(generate(seed))) of the published seed reproduces the committed hash and record counts', () => {
    const golden = readAdamGolden();
    expect(golden.seed).toBe(GOLDEN_SEED);
    const now = currentAdamGolden();
    expect(now.records).toEqual(golden.records);
    expect(now.specVersion).toBe(golden.specVersion);
    expect(now.adamSpecVersion).toBe(golden.adamSpecVersion);
    expect(now.sha256).toBe(golden.sha256);
  });
});
