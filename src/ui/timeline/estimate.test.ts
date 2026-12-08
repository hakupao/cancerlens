import { createTranslator } from 'next-intl';
import { describe, expect, it } from 'vitest';
import en from '../../i18n/en.json';
import { PUBLISHED_SEED, runPipeline } from '../../pipeline/index.ts';
import { fieldNames } from '../components/useFieldNames';
import type { Translate } from './describe';
import { panelHeight, tableLayout } from './estimate';

/** The loading block's height follows the table's layout at each width (Step 22 fix round 3). */
const t = (() => {
  const tr = createTranslator({ locale: 'en', messages: en, namespace: 'timeline' });
  return ((k, v) => (tr as (a: string, b?: unknown) => string)(k, v)) as Translate;
})();
const words = {
  t,
  named: (f: string, v: string) => fieldNames(en as never).value(f, v) ?? v,
  // 7 px a character: every text here fits its column on one line at these widths
  measure: (s: string) => 7 * s.length,
};

describe('the event table layout by panel width', () => {
  it('tight below 300; a day range on one line from 310; a date range on two from 330, one from 440', () => {
    expect(tableLayout(299)).toEqual({ tight: true, dayLine: false, dateLines: 3 });
    expect(tableLayout(300)).toEqual({ tight: false, dayLine: false, dateLines: 3 });
    expect(tableLayout(310)).toEqual({ tight: false, dayLine: true, dateLines: 3 });
    expect(tableLayout(330)).toEqual({ tight: false, dayLine: true, dateLines: 2 });
    expect(tableLayout(440)).toEqual({ tight: false, dayLine: true, dateLines: 1 });
  });
  it('a subject whose only range is a finished treatment: one line less per date line saved', () => {
    const { adam, sdtm } = runPipeline(PUBLISHED_SEED);
    const adsl = (adam.datasets['ADSL'] as unknown as Record<string, unknown>[]).find(
      (r) =>
        typeof r['RANDDT'] === 'number' &&
        typeof r['TRTSDT'] === 'number' &&
        typeof r['TRTEDT'] === 'number' &&
        r['TRTEDT'] !== r['TRTSDT'] &&
        r['EOTSTT'] !== 'ONGOING' &&
        r['SUBL2SDT'] == null,
    )!;
    expect(adsl).toBeDefined();
    const sv = sdtm.domains['SV']!.filter((r) => r['USUBJID'] === adsl['USUBJID']);
    const h = (w: number) => panelHeight(adsl, [], sv, w, words);
    // without its assessments (no response lane to stagger): the treatment's dates on three
    // lines, two, one; nothing else changes
    expect(h(330 - 1) - h(330)).toBe(21);
    expect(h(440 - 1) - h(440)).toBe(21);
  });
});
