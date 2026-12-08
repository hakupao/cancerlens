import { describe, expect, it } from 'vitest';
import { THEME_BOOT_SCRIPT } from '../theme/decide';
import { GROUP_BOOT_SCRIPT, storedGroupIsCustom } from './boot';

describe('the head script marks a stored group the reader chose (D59 ①)', () => {
  const run = (group: string | null | (() => never)) => {
    const attrs: Record<string, string> = {};
    const env = {
      document: { documentElement: { setAttribute: (k: string, v: string) => (attrs[k] = v) } },
      localStorage: {
        getItem: (k: string) =>
          k === 'cl-group' ? (typeof group === 'function' ? group() : group) : null,
      },
      location: { search: '' },
      window: { matchMedia: () => ({ matches: false }) },
      matchMedia: () => ({ matches: false }),
      URLSearchParams,
    };
    // as the layout writes it: after the theme's part
    new Function(...Object.keys(env), THEME_BOOT_SCRIPT + GROUP_BOOT_SCRIPT)(...Object.values(env));
    return attrs;
  };
  const wrap = (where: unknown, population = 'ITT') =>
    JSON.stringify({ state: { group: { v: 1, population, where } }, version: 1 });

  it('embeds storedGroupIsCustom', () => {
    expect(GROUP_BOOT_SCRIPT).toContain(storedGroupIsCustom.toString());
    expect(GROUP_BOOT_SCRIPT).toContain('"cl-group"');
  });
  it('a chosen group: marked; the default, nothing or garbage: not marked', () => {
    expect(run(wrap({ field: 'ADSL.RASSTAT', op: 'in', value: ['WILD-TYPE'] }))['data-group']).toBe(
      'custom',
    );
    expect(run(wrap({ and: [] }, 'SAF'))['data-group']).toBe('custom');
    expect(run(wrap({ and: [] }))['data-group']).toBeUndefined();
    expect(run(null)['data-group']).toBeUndefined();
    expect(run('{not json')['data-group']).toBeUndefined();
  });
  it('storage that throws: no mark, the theme is still written', () => {
    const attrs = run(() => {
      throw new Error('blocked');
    });
    expect(attrs['data-group']).toBeUndefined();
    expect(attrs['data-theme']).toBe('light');
  });
});
