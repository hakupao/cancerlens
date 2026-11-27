import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { hashOf, sha256, sha256Text, stableSerialize, utf8 } from '../../src/pipeline/hash.ts';
import { PUBLISHED_SEED, runPipeline } from '../../src/pipeline/index.ts';
import { readAdamGolden, readGolden, readSdtmGolden } from '../lib/golden.ts';

/**
 * src/pipeline/hash.ts is the one SHA-256 of the project: the golden records, the seed scan and
 * the site all use it. Known answers come from FIPS 180-4 / NIST examples; everything else is
 * compared with Node's own implementation.
 */
const node = (b: Uint8Array | string) => createHash('sha256').update(b).digest('hex');

describe('SHA-256 known answers', () => {
  it('the empty string, "abc" and the two-block NIST message', () => {
    expect(sha256Text('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
    expect(sha256Text('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
    expect(sha256Text('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq')).toBe(
      '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1',
    );
  });
  it('one million times "a"', () => {
    expect(sha256Text('a'.repeat(1_000_000))).toBe(
      'cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0',
    );
  });
  it('non-ASCII text (2-, 3- and 4-byte UTF-8)', () => {
    expect(sha256Text('é')).toBe(node('é'));
    expect(sha256Text('合成データ 合成数据')).toBe(node('合成データ 合成数据'));
    expect(sha256Text('𝔸 😀')).toBe(node('𝔸 😀'));
  });
});

describe('SHA-256 against node:crypto', () => {
  it('every length around the block and padding boundaries', () => {
    for (const n of [0, 1, 54, 55, 56, 57, 63, 64, 65, 119, 120, 127, 128, 129, 1000]) {
      const bytes = new Uint8Array(n).map((_, i) => (i * 31 + 7) & 0xff);
      expect(sha256(bytes), String(n)).toBe(node(bytes));
    }
  });
  it('a multi-megabyte input', () => {
    const bytes = new Uint8Array(5 * 1024 * 1024 + 13).map((_, i) => (i * 2654435761) >>> 24);
    expect(sha256(bytes)).toBe(node(bytes));
  });
  it('UTF-8 bytes equal Buffer.from(text), lone surrogates included', () => {
    for (const s of ['', 'abc', 'ÿĀ߿ࠀ￿', '\u{10000}\u{10FFFF}', 'a\uD800b', '\uDC00', 'x\uD83D']) {
      expect([...utf8(s)], JSON.stringify(s)).toEqual([...Buffer.from(s, 'utf8')]);
      expect(sha256Text(s)).toBe(node(s));
    }
  });
});

describe('the published dataset hashes to the committed golden values', () => {
  it('CDASH, SDTM and ADaM of the published seed', () => {
    const { cdash, sdtm, adam } = runPipeline(PUBLISHED_SEED);
    expect(hashOf(cdash)).toBe(readGolden().sha256);
    expect(hashOf(sdtm)).toBe(readSdtmGolden().sha256);
    expect(hashOf(adam)).toBe(readAdamGolden().sha256);
    // and the same bytes through node:crypto, so the fingerprint is SHA-256 and nothing else
    expect(node(stableSerialize(adam))).toBe(readAdamGolden().sha256);
  }, 60_000);
});
