/**
 * table1 result -> the baseline table: one column per level of `by` and the total, one block per
 * row field. Categories show `n (share)` per value, the share out of the column's patients with a
 * value (`format.ts` `share`); a missing value is a row of its own, a count without a share.
 * Numbers show n, mean (SD), median (Q1–Q3) and the range, each number written as the summary
 * table of the chart builder writes it (`statText`), the brackets from the dictionary. The test of
 * each block is in the model; the views show it only when asked to (randomized arms differ at
 * baseline by chance alone). A value no patient of the whole group has (ECOG 2 when the
 * eligibility excludes it) is left out of the drawn table unless asked for (`hideEmpty`), as on
 * the forest plot; the table view keeps every line.
 */
import type {
  Table1Result,
  Table1Row,
  Table1Summary,
  Table1Test,
} from '../../../engine/analysis/index.ts';
import { share } from '../format.ts';
import { statText } from './range.ts';
import { cell, type Ctx, type TableCell, type TableModel } from './types.ts';

export interface Table1Line {
  label: string;
  /** Per column, then the total. */
  cells: TableCell[];
  /** The missing-value row (a count without a share). */
  missing?: boolean;
  /** A value without a patient in any column (the total is 0). */
  empty?: boolean;
}

export interface Table1TestText {
  name: string;
  /** The p value as text ('—' without one), with the status in words when there is none. */
  p: string;
  value: number | null;
  /** A chi-square with an expected count below 5. */
  lowExpected: boolean;
}

export interface Table1Block {
  field: string;
  /** The field's name for a table head (with its unit). */
  label: string;
  lines: Table1Line[];
  test: Table1TestText;
}

export interface Table1Model {
  by: string;
  /** The columns' heads: the levels of `by`, then the total; `n` is each column's patients. */
  columns: { label: string; n: number; total: boolean }[];
  blocks: Table1Block[];
  groupCount: number;
}

const EM = '—';

function testText(t: Table1Test, ctx: Ctx): Table1TestText {
  const L = ctx.labels;
  return {
    name: t.name ? L.t(`table1.test.${t.name}`) : EM,
    p: t.status === 'ok' ? L.fmt.p(t.p) : L.t(`table1.status.${t.status}`),
    value: t.status === 'ok' ? t.p : null,
    lowExpected: t.name === 'chisq' && t.minExpected !== null && t.minExpected < 5,
  };
}

function numberLines(sums: Table1Summary[], ctx: Ctx): Table1Line[] {
  const t = ctx.labels.t;
  const s = (k: Parameters<typeof statText>[0], v: number | null) => statText(k, v, ctx);
  const line = (
    label: string,
    text: (x: Table1Summary) => string,
    v: (x: Table1Summary) => number | null,
  ) => ({
    label,
    cells: sums.map((x) => cell(text(x), v(x))),
  });
  const lines: Table1Line[] = [
    line(
      t('table1.n'),
      (x) => s('n', x.n),
      (x) => x.n,
    ),
    line(
      t('table1.meanSd'),
      (x) =>
        x.mean === null
          ? EM
          : t('table1.meanSdValue', { mean: s('mean', x.mean), sd: s('sd', x.sd) }),
      (x) => x.mean,
    ),
    line(
      t('table1.medianIqr'),
      (x) =>
        x.median === null
          ? EM
          : t('table1.medianIqrValue', {
              median: s('median', x.median),
              q1: s('q1', x.q1),
              q3: s('q3', x.q3),
            }),
      (x) => x.median,
    ),
    line(
      t('table1.range'),
      (x) =>
        x.min === null
          ? EM
          : t('table1.rangeValue', { min: s('min', x.min), max: s('max', x.max) }),
      (x) => x.min,
    ),
  ];
  if (sums.some((x) => x.missing > 0))
    lines.push({
      label: t('missing'),
      missing: true,
      cells: sums.map((x) => cell(ctx.labels.fmt.int(x.missing), x.missing)),
    });
  return lines;
}

function blockOf(r: Table1Row, ctx: Ctx): Table1Block {
  const L = ctx.labels;
  const f = L.fmt;
  if (r.kind === 'number')
    return {
      field: r.field,
      label: L.field(r.field, undefined, 'axis'),
      lines: numberLines([...r.summaries, r.total], ctx),
      test: testText(r.test, ctx),
    };
  const dens = [...r.n, r.nTotal];
  const lines: Table1Line[] = r.levels.map((l) => ({
    label: L.value(r.field, l.key),
    empty: l.total === 0,
    cells: [...l.counts, l.total].map((c, j) => {
      const sh = share(c, dens[j]!);
      return { text: L.t('countPct', { n: f.int(c), pct: f.pct(sh) }), value: c, share: sh };
    }),
  }));
  if (r.missing.total > 0)
    lines.push({
      label: L.value(r.field, null),
      missing: true,
      cells: [...r.missing.counts, r.missing.total].map((c) => cell(f.int(c), c)),
    });
  return {
    field: r.field,
    label: L.field(r.field, undefined, 'axis'),
    lines,
    test: testText(r.test, ctx),
  };
}

export function table1Model(r: Table1Result, ctx: Ctx): Table1Model {
  const L = ctx.labels;
  return {
    by: r.by,
    columns: [
      ...r.columns.map((c) => ({
        label: L.value(r.by, c.missing ? null : c.key),
        n: c.n,
        total: false,
      })),
      { label: L.t('table1.total'), n: r.total, total: true },
    ],
    blocks: r.rows.map((row) => blockOf(row, ctx)),
    groupCount: r.group.count,
  };
}

/** The lines the drawn table shows: without the values no patient of the group has. */
export const shownLines = (b: Table1Block, hideEmpty: boolean): Table1Line[] =>
  hideEmpty ? b.lines.filter((l) => !l.empty) : b.lines;

/** The table view (the tile's data-table switch and the e2e reconciliation): every line; with
 * `tests` (the page's switch, off by default) the test of each block on its first line, a χ² with
 * an expected count below 5 said so in its name. */
export function table1Table(m: Table1Model, ctx: Ctx, tests = false): TableModel {
  const t = ctx.labels.t;
  const f = ctx.labels.fmt;
  return {
    columns: [
      { label: '', numeric: false },
      ...m.columns.map((c) => ({
        label: t('table1.column', { label: c.label, n: f.int(c.n) }),
        numeric: true,
      })),
      ...(tests
        ? [
            { label: t('table1.testHead'), numeric: false },
            { label: t('table1.p'), numeric: true },
          ]
        : []),
    ],
    rows: m.blocks.flatMap((b) =>
      b.lines.map((l, i) => ({
        head: t('fieldValue', { field: b.label, value: l.label }),
        cells: tests
          ? [
              ...l.cells,
              cell(
                i !== 0
                  ? ''
                  : b.test.lowExpected
                    ? t('table1.lowExpectedName', { name: b.test.name })
                    : b.test.name,
              ),
              i === 0 ? cell(b.test.p, b.test.value) : cell(''),
            ]
          : l.cells,
      })),
    ),
  };
}

export function table1Summary(m: Table1Model, ctx: Ctx): string {
  const t = ctx.labels.t;
  return t('summary.table1', {
    rows: ctx.labels.fmt.int(m.blocks.length),
    columns: m.columns
      .filter((c) => !c.total)
      .map((c) => t('table1.column', { label: c.label, n: ctx.labels.fmt.int(c.n) }))
      .join(t('listSep')),
  });
}
