import { describe, expect, it } from 'vitest';
import { compareHashes } from './store';

const H = (c: string) => c.repeat(64);

describe('compareHashes: a layer passes only when it equals the committed value', () => {
  const actual = { cdash: H('a'), sdtm: H('b'), adam: H('c') };
  it('all equal', () => {
    expect(compareHashes(actual, actual).every((c) => c.match)).toBe(true);
  });
  it('one different layer is a mismatch, the others still pass', () => {
    const r = compareHashes(actual, { ...actual, sdtm: H('d') });
    expect(r.map((c) => c.match)).toEqual([true, false, true]);
  });
  it('a missing or malformed committed value is a mismatch, never a pass', () => {
    expect(compareHashes(actual, { cdash: H('a'), sdtm: H('b') })[2]!.match).toBe(false);
    expect(compareHashes({ ...actual, adam: '' }, { ...actual, adam: '' })[2]!.match).toBe(false);
    expect(compareHashes({ ...actual, adam: 'x' }, { ...actual, adam: 'x' })[2]!.match).toBe(false);
  });
});
