import { describe, expect, it } from 'vitest';
import en from './en.json';
import ja from './ja.json';
import zh from './zh.json';
import { marker, markerChecks } from './markers';
import { PAGE_MESSAGES, SHELL_MESSAGES } from './scopes';

type Dict = Record<string, unknown>;
const at = (d: Dict, p: string) => p.split('.').reduce<unknown>((o, k) => (o as Dict)[k], d);

/**
 * The parts (objects) of the dictionary whose HTML presence or absence `e2e/messages.spec.ts`
 * cannot check on any page, for want of a plain sentence of their own to look for; the walks'
 * console errors cover them (a key rendered without its part is an error). Listing them makes a
 * new one fail here instead of being skipped silently: give the part a plain sentence, or add it.
 */
const UNMARKED: Record<string, string> = {
  en: 'analysis.ep analysis.toc chart.forms chart.orientation chart.periods chart.populationScope chart.populationsShort chart.response chart.spider chart.stats chart.statusShort chart.summary chart.table1 chart.waterfall grid.cell grid.group grid.head groupText pages',
  ja: 'analysis.ep analysis.sections analysis.toc chart.forms chart.orientation chart.periods chart.populationScope chart.populationsShort chart.stats chart.statusShort chart.summary chart.waterfall grid.cell grid.group grid.groupBar grid.head groupText',
  zh: 'analysis.ep analysis.sections analysis.toc chart.forest chart.forms chart.orientation chart.periods chart.populationScope chart.populationsShort chart.response chart.spider chart.stats chart.statusShort chart.summary chart.waterfall grid.cell grid.group grid.groupBar grid.head groupText pages',
};

describe('markers', () => {
  it('takes a long Latin sentence, or a shorter CJK one, and skips unsafe text', () => {
    const plain = 'A plain sentence that is long enough.';
    expect(marker({ a: 'short', b: plain })).toBe(plain);
    expect(marker({ a: 'ヘルプを開く方法についての説明' })).toBe('ヘルプを開く方法についての説明');
    expect(marker({ a: '短い文' })).toBeUndefined();
    expect(marker({ a: 'has a {placeholder} in a long sentence indeed' })).toBeUndefined();
    expect(marker({ a: plain }, plain)).toBeUndefined();
  });

  for (const [l, d] of Object.entries({ en, ja, zh }) as [string, Dict][])
    it(`${l}: the parts without a marker are exactly the listed ones`, () => {
      const none = new Set<string>();
      for (const msgs of Object.values(PAGE_MESSAGES)) {
        const { present, absent } = markerChecks(d, [...SHELL_MESSAGES, ...msgs]);
        for (const c of [...present, ...absent])
          if (!c.marker && typeof at(d, c.path) === 'object') none.add(c.path);
      }
      expect([...none].sort().join(' ')).toBe(UNMARKED[l]);
    });
});
