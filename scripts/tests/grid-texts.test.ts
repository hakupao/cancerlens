import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PUBLISHED_SEED, runPipeline } from '../../src/pipeline/index.ts';
import { buildGridData } from '../../src/ui/grid/dataset.ts';
import { COLUMN_SPECS } from '../../src/ui/grid/specs.ts';

/**
 * The plain-language sentence of each table against the data: who has rows ("screened" means
 * screen failures too, "randomized" means none) and how many rows each has ("One row per",
 * "Two rows per", "Five rows per" a patient or subject).
 */
const dict = (l: string) =>
  JSON.parse(readFileSync(new URL(`../../src/i18n/${l}.json`, import.meta.url), 'utf8')) as {
    grid: Record<string, unknown> & { tables: Record<string, string> };
  };
const data = runPipeline(PUBLISHED_SEED);
const grid = buildGridData(COLUMN_SPECS, data);
const adsl = data.adam.datasets.ADSL as unknown as Record<string, string>[];
const randomized = new Set(adsl.filter((r) => r['RANDFL'] === 'Y').map((r) => r['USUBJID']));
const COUNT: Record<string, number> = { One: 1, Two: 2, Five: 5 };

describe('table sentences agree with the data', () => {
  const en = dict('en').grid.tables;
  for (const t of grid.tables)
    it(t.meta.table, () => {
      const s = en[t.meta.table]!;
      expect(s, t.meta.table).toBeTruthy();
      const subjects = [...t.index.bySubject.keys()];
      const failures = subjects.filter((x) => !randomized.has(x)).length;
      const per = subjects.map((x) => t.index.bySubject.get(x)!.length);
      const m = /^(One|Two|Five) rows? per (screened|randomized) (patient|subject)\b/.exec(s);
      if (!m) return;
      if (m[2] === 'randomized') expect(failures, s).toBe(0);
      if (m[2] === 'screened') expect(subjects.length, s).toBe(adsl.length);
      const n = COUNT[m[1]!]!;
      // "One row per ... patient" means every one of them has exactly that many rows
      expect(Math.min(...per), s).toBe(n);
      expect(Math.max(...per), s).toBe(n);
      expect(subjects.length, s).toBe(m[2] === 'randomized' ? randomized.size : adsl.length);
    });

  it('the sentence of a table whose rows are not one per patient does not say so', () => {
    const en13 = en['F13']!;
    expect(en13).not.toMatch(/^One row per (screened|randomized) (patient|subject)/);
    expect(grid.byKey.get('cdash:F13')!.index.rows.length).toBe(
      (data.sdtm.domains.AE as unknown[]).length + 1,
    );
    expect(en13).toMatch(/none has a single row/);
  });

  it('the table sentences, plain language, say patient: never subject, 受试者 or 被験者', () => {
    const word = { en: /\bsubjects?\b/i, zh: /受试者/, ja: /被験者/ } as const;
    for (const l of ['en', 'zh', 'ja'] as const)
      for (const [k, s] of Object.entries(dict(l).grid.tables))
        expect(s, `${l}.${k}`).not.toMatch(word[l]);
  });

  it('the count lines name subjects in every language (not "patients", not 例)', () => {
    for (const l of ['en', 'ja', 'zh']) {
      const g = dict(l).grid as Record<string, string>;
      for (const k of ['countGroup', 'countAll'])
        expect(g[k], `${l}.${k}`).toMatch(
          l === 'en' ? /subject/ : l === 'ja' ? /被験者/ : /受试者/,
        );
      expect(JSON.stringify(dict(l).grid), l).not.toMatch(/\d\s*例|number\}\s*例/);
    }
  });
});
