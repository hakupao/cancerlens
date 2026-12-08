import { readFileSync } from 'node:fs';
import { createTranslator } from 'next-intl';
import { describe, expect, it } from 'vitest';
import { FIELDS } from '../../src/engine/fields.ts';
import { PUBLISHED_SEED, runPipeline } from '../../src/pipeline/index.ts';
import { describeCondition, type Translate } from '../../src/ui/group/describe.ts';

/**
 * Condition texts of every registered field whose values hold a list separator (a comma, 、 or a
 * semicolon), found in the registry and in the published data: a list of all its values is
 * joined with semicolons when one value holds the language's separator, so the number of values
 * can be read off the text.
 */
type Dict = Parameters<typeof createTranslator>[0]['messages'];
const dict = (l: string) =>
  JSON.parse(readFileSync(new URL(`../../src/i18n/${l}.json`, import.meta.url), 'utf8')) as Dict;
const tr = (locale: string): Translate => {
  const t = createTranslator({ locale, messages: dict(locale), namespace: 'groupText' });
  return (key, values) => (t as (k: string, v?: unknown) => string)(key, values);
};
const T = { en: tr('en'), zh: tr('zh'), ja: tr('ja') };
const data = runPipeline(PUBLISHED_SEED);
const tables = data.adam.datasets as unknown as Record<string, Record<string, unknown>[]>;
const SEP = /[,、;；]/;

const valuesOf = (f: (typeof FIELDS.fields)[number]) => {
  const out = new Set<string>();
  for (const v of f.values ?? []) if (typeof v === 'string') out.add(v);
  for (const r of tables[f.dataset] ?? []) {
    const v = r[f.variable];
    if (typeof v === 'string') out.add(v);
  }
  return [...out];
};
const withSep = FIELDS.fields
  .map((f) => ({ f, values: valuesOf(f) }))
  .filter((x) => x.values.some((v) => SEP.test(v)));

describe('fields with a separator in a value', () => {
  it('are the ones of the enumeration (spec/fields.json and the published data)', () => {
    expect(withSep.map((x) => x.f.id).sort()).toEqual([
      'ADAE.AEDECOD',
      'ADSL.ARMNRS',
      'ADSL.PRIMSITE',
      'ADSL.SCRFREAS',
    ]);
    // derived fields have none
    for (const d of FIELDS.derived)
      for (const v of d.values ?? []) expect(SEP.test(String(v)), d.id).toBe(false);
  });
  for (const { f, values } of withSep)
    it(f.id, () => {
      const c = { field: f.id, op: 'in', value: values };
      const label = () => null;
      const en = describeCondition(c, T.en, label);
      // a semicolon in a value: every value quoted (only SCRFREAS has one)
      const semi = values.some((v) => /[;；]/.test(v));
      expect(semi).toBe(f.id === 'ADSL.SCRFREAS');
      expect(en, en).toBe(
        `${f.variable}: ${semi ? values.map((v) => `“${v}”`).join('; ') : values.join('; ')}`,
      );
      // no value holds 、: the Chinese and Japanese lists keep it, unless quoted; their colon is
      // full-width (D59 ④)
      for (const l of ['zh', 'ja'] as const) {
        expect(values.some((v) => v.includes('、'))).toBe(false);
        expect(describeCondition(c, T[l], label)).toBe(
          `${f.variable}：${semi ? values.map((v) => (l === 'ja' ? `『${v}』` : `“${v}”`)).join('；') : values.join('、')}`,
        );
      }
      // the values without a separator alone keep the comma
      const plain = values.filter((v) => !/[,;；]/.test(v));
      if (plain.length > 1)
        expect(describeCondition({ ...c, value: plain }, T.en, label)).toBe(
          `${f.variable}: ${plain.join(', ')}`,
        );
    });
});
