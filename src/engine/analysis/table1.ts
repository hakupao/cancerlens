/**
 * `table1`: a baseline table. For each row field, per level of `by` and in total: the count of
 * each value and of the missing (categories, ordinals, flags), or n, mean, SD, median, quartiles
 * and range (numbers, as the aggregation's summary metric). Each row has a test across the
 * non-missing levels of `by`: Pearson chi-square, Fisher's exact test for a 2 x 2 table with an
 * expected count below 5, the Wilcoxon rank-sum test for a number. Missing values take no part
 * in a test. The engine returns counts; the views write the percentages.
 */
import type { Value } from '../fields.ts';
import type { FieldInfo } from '../query/catalog.ts';
import type { Prepared } from '../query/prepare.ts';
import { has, type Ctx, type Obj } from '../aggregate/ctx.ts';
import type { RequestType, Selection } from '../aggregate/protocol.ts';
import { summarize } from '../aggregate/summary.ts';
import type { RunResult } from '../aggregate/types.ts';
import { chiSquareTest, fisherExact, wilcoxonRankSum } from '../stats/table1.ts';
import { levelField, levelsOf } from './common.ts';
import { ANALYSIS_LIMITS, type Table1Column, type Table1Row, type Table1Test } from './types.ts';

interface Table1C {
  by: FieldInfo;
  rows: FieldInfo[];
}

const KEYS = new Set(['by', 'rows']);
const ROW_KINDS = new Set(['category', 'ordinal', 'flag', 'number']);

function rowField(ctx: Ctx, raw: unknown, path: string): FieldInfo | null {
  const f = ctx.field(raw, path);
  if (!f || !ctx.level(f, null, path)) return null;
  if (!ROW_KINDS.has(f.kind))
    return ctx.err(
      'DIM_KIND',
      path,
      `${f.id} is a ${f.kind}: a row is a category, ordinal, flag or number`,
    );
  return f;
}

function compile(ctx: Ctx, x: Obj): Table1C | null {
  let by: FieldInfo | null = null;
  if (!has(x, 'by')) ctx.err('MISSING_KEY', 'by', 'a table1 needs by');
  else by = levelField(ctx, x['by'], 'by');
  const rows: FieldInfo[] = [];
  if (!has(x, 'rows')) ctx.err('MISSING_KEY', 'rows', 'a table1 needs rows');
  else {
    const list = x['rows'];
    const len = Array.isArray(list) ? list.length : -1;
    if (len < 1 || len > ANALYSIS_LIMITS.table1Rows)
      ctx.err('DIM_COUNT', 'rows', `rows is a list of 1 to ${ANALYSIS_LIMITS.table1Rows} fields`);
    else
      for (let i = 0; i < len; i++) {
        const f = rowField(ctx, (list as unknown[])[i], `rows[${i}]`);
        if (f && rows.some((g) => g.id === f.id))
          ctx.err('DIM_COUNT', `rows[${i}]`, `${f.id} is already a row`);
        else if (f) rows.push(f);
      }
  }
  if (ctx.errors.length || !by) return null;
  return { by, rows };
}

const noTest = (status: Table1Test['status']): Table1Test => ({
  name: null,
  status,
  statistic: null,
  df: null,
  p: null,
  minExpected: null,
});

/** The test of a contingency table (rows: values, columns: the compared levels), missing values
 * already left out: chi-square, or Fisher when the table left after dropping empty rows and
 * columns is 2 x 2 with an expected count below 5. */
export function categoryTest(table: number[][]): Table1Test {
  const chi = chiSquareTest(table);
  if (chi.status !== 'ok') return { ...noTest('degenerate'), name: 'chisq', df: chi.df };
  const rows = table.filter((r) => r.some((v) => v > 0));
  const keep = (rows[0] ?? []).map((_, j) => rows.some((r) => r[j]! > 0));
  const reduced = rows.map((r) => r.filter((_, j) => keep[j]));
  if (reduced.length === 2 && reduced[0]!.length === 2 && chi.minExpected! < 5)
    return {
      name: 'fisher',
      status: 'ok',
      statistic: null,
      df: null,
      p: fisherExact(reduced).p,
      minExpected: chi.minExpected,
    };
  return {
    name: 'chisq',
    status: 'ok',
    statistic: chi.statistic,
    df: chi.df,
    p: chi.p,
    minExpected: chi.minExpected,
  };
}

/** The test of a number: Wilcoxon rank-sum of the first compared level against the second. */
export function numberTest(groups: number[][]): Table1Test {
  if (groups.length !== 2) return { ...noTest('levels'), name: 'wilcoxon' };
  const r = wilcoxonRankSum(groups[0], groups[1]);
  return {
    name: 'wilcoxon',
    status: r.status,
    statistic: r.w,
    df: null,
    p: r.p,
    minExpected: null,
  };
}

function execute(prepared: Prepared, c: Table1C, sel: Selection): RunResult {
  const subjects: number[] = [];
  for (let s = 0; s < prepared.n; s++) if (sel.mask[s]) subjects.push(s);
  const lv = levelsOf(c.by, prepared, subjects);
  if ('code' in lv) return { ok: false, errors: [{ ...lv, path: 'by' }] };
  const members = lv.buckets.map(() => [] as number[]);
  lv.of.forEach((b, i) => members[b]!.push(subjects[i]!));
  // Listed levels always; values outside the list and the missing level when they occur.
  const cols = lv.buckets
    .map((b, j) => ({ b, idx: members[j]! }))
    .filter(({ b, idx }) => b.role === 'regular' || idx.length > 0);
  const columns: Table1Column[] = cols.map(({ b, idx }) => ({
    key: b.key,
    missing: b.role === 'missing',
    n: idx.length,
  }));
  // The levels a test compares: not missing, with subjects.
  const compared = cols.map((col, j) => j).filter((j) => !columns[j]!.missing && columns[j]!.n > 0);
  const colOf = new Int32Array(prepared.n).fill(-1);
  cols.forEach(({ idx }, j) => idx.forEach((s) => (colOf[s] = j)));
  const rows: Table1Row[] = [];
  for (const [r, f] of c.rows.entries()) {
    const col = prepared.subjectColumns.get(f.id) ?? [];
    if (f.kind === 'number') {
      const parts = cols.map(({ idx }) => {
        const vals: number[] = [];
        let miss = 0;
        for (const s of idx) {
          const v = col[s];
          if (typeof v === 'number' && Number.isFinite(v)) vals.push(v);
          else miss++;
        }
        return { vals, miss };
      });
      const allVals: number[] = [];
      let allMiss = 0;
      for (const s of subjects) {
        const v = col[s];
        if (typeof v === 'number' && Number.isFinite(v)) allVals.push(v);
        else allMiss++;
      }
      rows.push({
        field: f.id,
        kind: 'number',
        summaries: parts.map((p) => summarize(p.vals, p.miss)),
        total: summarize(allVals, allMiss),
        test: numberTest(compared.map((j) => parts[j]!.vals)),
      });
      continue;
    }
    const rl = levelsOf(f, prepared, subjects);
    if ('code' in rl) return { ok: false, errors: [{ ...rl, path: `rows[${r}]` }] };
    // counts[value bucket][column]; every subject of the group is in one column
    const counts = rl.buckets.map(() => new Array<number>(cols.length).fill(0));
    const totals = rl.buckets.map(() => 0);
    rl.of.forEach((b, i) => {
      counts[b]![colOf[subjects[i]!]!]!++;
      totals[b]!++;
    });
    const levels: { key: Value; counts: number[]; total: number }[] = [];
    let missing = { counts: new Array<number>(cols.length).fill(0), total: 0 };
    rl.buckets.forEach((b, i) => {
      if (b.role === 'missing') missing = { counts: counts[i]!, total: totals[i]! };
      else if (b.role === 'regular' || totals[i]! > 0)
        levels.push({ key: b.key, counts: counts[i]!, total: totals[i]! });
    });
    rows.push({
      field: f.id,
      kind: f.kind as 'category' | 'ordinal' | 'flag',
      n: cols.map((_, j) => levels.reduce((a, l) => a + l.counts[j]!, 0)),
      nTotal: levels.reduce((a, l) => a + l.total, 0),
      levels,
      missing,
      test: categoryTest(levels.map((l) => compared.map((j) => l.counts[j]!))),
    });
  }
  return {
    ok: true,
    type: 'table1',
    group: { population: sel.population, base: sel.base, count: sel.count },
    by: c.by.id,
    columns,
    total: subjects.length,
    rows,
  };
}

const form = (c: Table1C) => ({ by: c.by.id, rows: c.rows.map((f) => f.id) });

export const TABLE1: RequestType<Table1C> = { keys: KEYS, compile, execute, form };
