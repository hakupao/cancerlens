import { describe, expect, it } from 'vitest';
import { checkDictionaries, flatten } from './i18n-keys.ts';

describe('flatten', () => {
  it('joins nested keys with dots', () => {
    expect([...flatten({ a: { b: 'x' }, c: 'y' })]).toEqual([
      ['a.b', 'x'],
      ['c', 'y'],
    ]);
  });
});

describe('checkDictionaries', () => {
  const ok = { a: { b: 'x' }, c: 'y' };

  it('accepts identical key sets', () => {
    expect(checkDictionaries({ en: ok, ja: ok, zh: ok })).toEqual([]);
  });

  it('reports a key missing from one language', () => {
    const problems = checkDictionaries({ en: ok, ja: { a: { b: 'x' } }, zh: ok });
    expect(problems).toEqual(['ja: missing key "c"']);
  });

  it('reports empty and non-string values', () => {
    const problems = checkDictionaries({
      en: ok,
      ja: { a: { b: ' ' }, c: 'y' },
      zh: { a: { b: 1 }, c: 'y' },
    });
    expect(problems).toEqual(['ja: empty value for "a.b"', 'zh: empty value for "a.b"']);
  });
});
