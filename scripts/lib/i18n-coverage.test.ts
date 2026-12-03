import { describe, expect, it } from 'vitest';
import { msgKey as labelsMsgKey } from '../../src/ui/charts/labels.ts';
import { countByFamily, i18nCoverage, msgKey, type FieldLike } from './i18n-coverage.ts';

const dict = (over: Record<string, unknown> = {}) => ({
  chart: { yes: 'Yes', no: 'No' },
  fields: { ADSL_SEX: 'Sex', ADSL_USUBJID: 'Id', ADSL_SAFFL: 'Safety' },
  values: { ADSL_SEX: { F: 'Female', M: 'Male' } },
  ...over,
});
const FIELDS: FieldLike[] = [
  { id: 'ADSL.SEX', kind: 'category', values: ['F', 'M'], dataset: 'ADSL', variable: 'SEX' },
  { id: 'ADSL.USUBJID', kind: 'category', open: true, dataset: 'ADSL', variable: 'USUBJID' },
  { id: 'ADSL.SAFFL', kind: 'flag', dataset: 'ADSL', variable: 'SAFFL' },
];
const DATA = { ADSL: [{ SEX: 'F', USUBJID: 'S-1', SAFFL: 'Y' }] };

describe('i18nCoverage', () => {
  it('uses the key transform of src/ui/charts/labels.ts', () => {
    for (const s of ['ADSL.SEX', 'NOT RECOVERED/NOT RESOLVED', 'a.b.c'])
      expect(msgKey(s)).toBe(labelsMsgKey(s));
  });
  it('passes when every field has a name and every value a translation', () => {
    const r = i18nCoverage({ en: dict(), ja: dict() }, FIELDS, DATA);
    expect(r.missing).toEqual([]);
    expect(r.inspected).toEqual({ languages: 2, fields: 3, valueFields: 2, values: 2 });
    expect(r.allowed.map((a) => a.id)).toEqual(['ADSL.USUBJID']);
  });
  it('reports a value deleted in one language', () => {
    const ja = dict({ values: { ADSL_SEX: { F: '女性' } } });
    expect(i18nCoverage({ en: dict(), ja }, FIELDS, DATA).missing).toEqual([
      { language: 'ja', family: 'values.ADSL.SEX', key: 'M' },
    ]);
  });
  it('reports a value present in the data but not in the registry list (enumerated from data)', () => {
    const r = i18nCoverage({ en: dict() }, FIELDS, { ADSL: [{ SEX: 'U' }] });
    expect(r.missing).toEqual([{ language: 'en', family: 'values.ADSL.SEX', key: 'U' }]);
  });
  it('reports a field without a name, and a missing namespace as such', () => {
    const r = i18nCoverage({ en: dict({ fields: undefined }) }, FIELDS.slice(0, 1), DATA);
    expect(r.missing).toEqual([
      { language: 'en', family: 'fields', key: '(namespace)' },
      { language: 'en', family: 'fields', key: 'ADSL.SEX' },
    ]);
  });
  it('a flag needs chart.yes / chart.no; a field on the allow-list is skipped with its reason', () => {
    const r = i18nCoverage({ en: dict({ chart: {} }) }, FIELDS, DATA, {
      'ADSL.SEX': 'shown as stored',
    });
    expect(r.missing).toEqual([
      { language: 'en', family: 'chart', key: 'yes' },
      { language: 'en', family: 'chart', key: 'no' },
    ]);
    expect(r.allowed).toContainEqual({ id: 'ADSL.SEX', reason: 'shown as stored' });
  });
  it('counts missing entries by family and language', () => {
    expect(
      countByFamily([
        { language: 'ja', family: 'values.X', key: 'a' },
        { language: 'ja', family: 'values.X', key: 'b' },
        { language: 'zh', family: 'values.X', key: 'a' },
      ]),
    ).toEqual({ 'values.X': { ja: 2, zh: 1 } });
  });
});
