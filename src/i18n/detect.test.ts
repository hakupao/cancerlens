import { describe, expect, it } from 'vitest';
import { pickLocale } from './detect';

describe('pickLocale: saved choice > browser languages > English', () => {
  it('uses the browser languages in order', () => {
    expect(pickLocale(null, ['ja-JP', 'en-US'])).toBe('ja');
    expect(pickLocale(null, ['zh-CN'])).toBe('zh');
    expect(pickLocale(null, ['zh-TW', 'ja'])).toBe('zh');
    expect(pickLocale(null, ['en-GB', 'ja'])).toBe('en');
    expect(pickLocale(null, ['fr-FR', 'de', 'ja-JP'])).toBe('ja');
  });
  it('falls back to English', () => {
    expect(pickLocale(null, ['fr-FR'])).toBe('en');
    expect(pickLocale(null, [])).toBe('en');
    expect(pickLocale(null, ['java', 'zhx'])).toBe('en');
  });
  it('a saved choice wins; an unknown saved value is ignored', () => {
    expect(pickLocale('zh', ['ja-JP'])).toBe('zh');
    expect(pickLocale('en', ['zh-CN'])).toBe('en');
    expect(pickLocale('fr', ['ja-JP'])).toBe('ja');
    expect(pickLocale('', ['zh-Hans-CN'])).toBe('zh');
  });
  it('is self-contained, so it can be serialized into the root page', () => {
    const copy = new Function(`return (${pickLocale.toString()})`)() as typeof pickLocale;
    expect(copy(null, ['ja-JP'])).toBe('ja');
    expect(copy('zh', [])).toBe('zh');
  });
});
