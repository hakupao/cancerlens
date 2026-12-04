import { createTranslator } from 'next-intl';
import { describe, expect, it } from 'vitest';
import { evaluate, prepare } from '../../src/engine/query/index.ts';
import en from '../../src/i18n/en.json';
import ja from '../../src/i18n/ja.json';
import zh from '../../src/i18n/zh.json';
import { PUBLISHED_SEED, runPipeline } from '../../src/pipeline/index.ts';
import { buildGridData, tableKey } from '../../src/ui/grid/dataset.ts';
import { indexTable, whoseRows } from '../../src/ui/grid/model.ts';
import { COLUMN_SPECS } from '../../src/ui/grid/specs.ts';

/**
 * The data page's count line ends with whose rows a table's total is (Step 21 U7, fix round 1):
 * every one of the 40 tables, under the default group and a smaller one, checked against the
 * data written out here, and the sentence in three languages never says "outside the current
 * group" when nobody is outside it.
 */
const data = runPipeline(PUBLISHED_SEED);
const P = prepare(data.adam);
const grid = buildGridData(COLUMN_SPECS, data);
const adsl = grid.byKey.get(tableKey('adam', 'ADSL'))!.index;
const notRandomized = new Set(
  [...adsl.bySubject].flatMap(([id, [r]]) => (adsl.rows[r!]!['RANDFL'] === 'Y' ? [] : [id])),
);
const subjectsOf = (g: unknown) => {
  const r = evaluate(P, g as never);
  if (!r.ok) throw new Error('group');
  return new Set(r.subjects);
};
const GROUPS = {
  default: subjectsOf({ v: 1, population: 'ITT', where: { and: [] } }),
  women: subjectsOf({
    v: 1,
    population: 'ITT',
    where: { field: 'ADSL.SEX', op: 'in', value: ['F'] },
  }),
};
const MESSAGES = { en, ja, zh } as const;
const OUTSIDE = {
  en: 'outside the current group',
  ja: '現在のグループ以外',
  zh: '当前组以外',
} as const;
const line = (locale: keyof typeof MESSAGES, key: string, whose: string) =>
  createTranslator({ locale, messages: MESSAGES[locale] as never, namespace: 'grid' as never })(
    key as never,
    { rows: 1, subjects: 1, total: 2, table: 'T', id: 'x', whose, out: 'no' } as never,
  );

describe('the count line of every table', () => {
  it('40 tables, two groups: the ending is true of the data', () => {
    expect(grid.tables).toHaveLength(40);
    const seen = new Map<string, number>();
    for (const [name, group] of Object.entries(GROUPS))
      for (const t of grid.tables) {
        const w = whoseRows(t.index, notRandomized, group);
        const ids = [...t.index.bySubject.keys()];
        const label = `${name} ${t.meta.table}`;
        seen.set(`${name} ${w}`, (seen.get(`${name} ${w}`) ?? 0) + 1);
        if (w === 'none') expect(ids, label).toHaveLength(0);
        if (w === 'screened')
          expect(
            ids.some((s) => notRandomized.has(s)),
            label,
          ).toBe(true);
        if (w === 'outside') {
          expect(
            ids.some((s) => notRandomized.has(s)),
            label,
          ).toBe(false);
          expect(
            ids.some((s) => !group.has(s)),
            label,
          ).toBe(true);
        }
        if (w === 'all') expect(ids.every((s) => group.has(s) && !notRandomized.has(s))).toBe(true);
      }
    // the default group (every randomized patient): nobody is outside it
    expect(seen.get('default outside')).toBeUndefined();
    expect(seen.get('women outside')).toBeGreaterThan(0);
    expect(seen.get('default screened')).toBe(seen.get('women screened'));
  });

  it('under the default group no sentence says "outside the current group", in any language', () => {
    for (const t of grid.tables) {
      const w = whoseRows(t.index, notRandomized, GROUPS.default);
      for (const locale of ['en', 'ja', 'zh'] as const)
        for (const key of ['countGroup', 'countAll', 'countSubject'])
          expect(line(locale, key, w), `${t.meta.table} ${locale} ${key}`).not.toContain(
            OUTSIDE[locale],
          );
    }
  });

  it('a table without subject ids is "none"; RELREC is such a table (N1)', () => {
    const noOne = indexTable([{ RELID: 'A' }, { RELID: 'B' }], () => null);
    expect(whoseRows(noOne, notRandomized, GROUPS.default)).toBe('none');
    expect(whoseRows(noOne, notRandomized, null)).toBe('none');
    const relrec = grid.byKey.get(tableKey('sdtm', 'RELREC'))!.index;
    for (const g of [GROUPS.default, GROUPS.women, null])
      expect(whoseRows(relrec, notRandomized, g)).toBe('none');
  });

  it('each ending reads as its own sentence', () => {
    expect(line('en', 'countGroup', 'outside')).toContain(
      'T has 2 rows in all, including patients outside the current group',
    );
    expect(line('en', 'countGroup', 'all')).toMatch(/T has 2 rows in all$/);
    expect(line('zh', 'countGroup', 'none')).toContain('都是数据集层面的记录');
    expect(line('zh', 'countGroup', 'screened')).toContain('（全部筛选患者，含未随机化者）');
  });
});
