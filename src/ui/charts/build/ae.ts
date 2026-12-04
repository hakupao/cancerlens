/**
 * aggregate results -> the safety section of the analysis page: the adverse event table (HTML,
 * drawn by the page, `analysis/AeTable.tsx`) and the butterfly plot (a bar per arm and event term,
 * the experimental arm to the left, the control arm to the right, and the difference between the
 * arms with its interval).
 *
 * Every count is an engine result of the section's requests (`pages/requests.ts` `aeBody`): the
 * patients of an arm with at least one event of the row, so a patient counts once per event term,
 * once per organ-system group and once in "any event", at their worst grade. A rate is that count
 * over the arm's patients (the arm bucket's `total`, docs/request-protocol.md §2.2), through
 * `share`. The difference is the experimental arm minus the control arm with a Wald 95% interval,
 * computed by the engine from those counts (`rateDifference`, docs/statistical-methods.md §4);
 * when both rates are 0% or 100% its interval has no width and it is not estimated, as for the
 * response rate.
 *
 * The rows are the CancerLens demo dictionary's organ-system groups and event terms (data-spec §6),
 * named through the dictionary (`values.ADAE_AEDECOD`, `values.ADAE_AEBODSYS`), never by code.
 */
import type { AggregateResult, Key } from '../../../engine/aggregate/index.ts';
import { rateDifference } from '../../../engine/analysis/index.ts';
import { share } from '../format.ts';
import { ARM_CTL, ARM_EXP } from '../tokens.ts';
import { esc, tipRow } from './common.ts';
import {
  cell,
  rangeCell,
  type Built,
  type Ctx,
  type LegendItem,
  type TableModel,
} from './types.ts';

export const AE_TERM = 'ADAE.AEDECOD';
export const AE_GROUP = 'ADAE.AEBODSYS';
export const AE_ARM = 'ADSL.TRT01A';

/** The section's further results, run by the page with the same group as the table's own request
 * (patients with an event, by event term and arm, any grade). */
export interface AeExtra {
  /** By event term and arm, grade 3 or higher. */
  termG3: AggregateResult;
  /** By organ-system group and arm, any grade and grade 3 or higher. */
  group: AggregateResult;
  groupG3: AggregateResult;
  /** By arm only: patients with any event, any grade and grade 3 or higher. */
  any: AggregateResult;
  anyG3: AggregateResult;
  /** By organ-system group and event term: which group each term is in. */
  map: AggregateResult;
}

export interface AeArm {
  key: string;
  label: string;
  /** The arm's patients in the group (the denominator). */
  n: number;
}
export interface AeCount {
  x: number;
  /** x / n of the arm; null when the arm has no patient. */
  share: number | null;
}
export interface AeRow {
  kind: 'any' | 'group' | 'term';
  key: string;
  label: string;
  /** Per arm (the order of `arms`): patients with an event of the row, any grade. */
  all: AeCount[];
  /** Per arm: patients with an event of the row of grade 3 or higher. */
  g3: AeCount[];
  /** Patients of every arm with an event of the row (the sort key). */
  total: number;
}
export interface AeTableModel {
  arms: AeArm[];
  groupCount: number;
  any: AeRow;
  groups: { row: AeRow; terms: AeRow[] }[];
}

const keyOf = (k: Key) => String(k);

/** cells -> count by "row|arm" (a result by arm only: by "|arm"). */
function counts(r: AggregateResult): Map<string, number> {
  const two = r.dims.length === 2;
  const m = new Map<string, number>();
  for (const c of r.cells)
    m.set(two ? `${keyOf(c.key[0]!)}|${keyOf(c.key[1]!)}` : `|${keyOf(c.key[0]!)}`, c.subjects);
  return m;
}

/** The arms of a result whose last dimension is the arm, with patients in the group, in the
 * registry's order. */
export function aeArms(r: AggregateResult, ctx: Ctx): AeArm[] {
  const d = r.dims[r.dims.length - 1];
  if (!d || d.field !== AE_ARM) return [];
  return d.buckets
    .filter((b) => b.key !== null && (b.total ?? 0) > 0)
    .map((b) => ({ key: keyOf(b.key), label: ctx.labels.value(AE_ARM, b.key), n: b.total ?? 0 }));
}

function row(
  kind: AeRow['kind'],
  key: string,
  label: string,
  arms: AeArm[],
  all: Map<string, number>,
  g3: Map<string, number>,
  rowKey: string,
): AeRow {
  const at = (m: Map<string, number>, a: AeArm): AeCount => {
    const x = m.get(`${rowKey}|${a.key}`) ?? 0;
    return { x, share: share(x, a.n) };
  };
  const allC = arms.map((a) => at(all, a));
  return {
    kind,
    key,
    label,
    all: allC,
    g3: arms.map((a) => at(g3, a)),
    total: allC.reduce((s, c) => s + c.x, 0),
  };
}

/** Rows by their count of patients, most first; a tie keeps the dictionary's order (the order of
 * the buckets, which is the registry's). */
const byTotal = (rows: AeRow[]) =>
  rows
    .map((r, i) => ({ r, i }))
    .sort((a, b) => b.r.total - a.r.total || a.i - b.i)
    .map((x) => x.r);

/** The AE table: "any event", then each organ-system group with its event terms. Only groups and
 * terms with at least one patient (any grade) in the group are rows. */
export function aeTableModel(term: AggregateResult, x: AeExtra, ctx: Ctx): AeTableModel {
  // every count is of patients (a request counting records would give other numbers in the
  // results' `value`, the same `subjects`: refuse it rather than draw it as patients)
  for (const r of [term, ...Object.values(x)])
    if ((r.metric as { count?: string }).count !== 'subjects')
      throw new Error('the AE table counts patients');
  const arms = aeArms(x.any, ctx);
  const L = ctx.labels;
  const any = row('any', '', L.t('ae.any'), arms, counts(x.any), counts(x.anyG3), '');
  const termAll = counts(term);
  const termG3 = counts(x.termG3);
  const groupAll = counts(x.group);
  const groupG3 = counts(x.groupG3);
  const groupOf = new Map<string, string>();
  for (const c of x.map.cells) if (c.subjects > 0) groupOf.set(keyOf(c.key[1]!), keyOf(c.key[0]!));
  const termKeys = (term.dims[0]?.field === AE_TERM ? term.dims[0].buckets : [])
    .filter((b) => b.key !== null)
    .map((b) => keyOf(b.key));
  const groupKeys = (x.group.dims[0]?.field === AE_GROUP ? x.group.dims[0].buckets : [])
    .filter((b) => b.key !== null)
    .map((b) => keyOf(b.key));
  const groups = byTotal(
    groupKeys.map((g) => row('group', g, L.value(AE_GROUP, g), arms, groupAll, groupG3, g)),
  )
    .filter((g) => g.total > 0)
    .map((g) => ({
      row: g,
      terms: byTotal(
        termKeys
          .filter((t) => groupOf.get(t) === g.key)
          .map((t) => row('term', t, L.value(AE_TERM, t), arms, termAll, termG3, t)),
      ).filter((t) => t.total > 0),
    }));
  return { arms, groupCount: x.any.group.count, any, groups };
}

/** The data table of the AE table (its second view): a row per line of the table, every group
 * followed by its terms (indented), two columns per arm. */
export function aeTableTable(m: AeTableModel, ctx: Ctx): TableModel {
  const f = ctx.labels.fmt;
  const t = ctx.labels.t;
  const c = (k: AeCount) => ({
    ...cell(t('countPct', { n: f.int(k.x), pct: f.pct(k.share) }), k.x),
    share: k.share,
  });
  const line = (r: AeRow, head: string) => ({
    head,
    cells: m.arms.flatMap((_, i) => [c(r.all[i]!), c(r.g3[i]!)]),
  });
  return {
    columns: [
      { label: '', numeric: false },
      ...m.arms.flatMap((a) => [
        { label: t('ae.armAll', { arm: a.label, n: f.int(a.n) }), numeric: true },
        { label: t('ae.armG3', { arm: a.label, n: f.int(a.n) }), numeric: true },
      ]),
    ],
    rows: [
      line(m.any, m.any.label),
      ...m.groups.flatMap((g) => [
        line(g.row, g.row.label),
        ...g.terms.map((r) => line(r, `   ${r.label}`)),
      ]),
    ],
  };
}

export function aeTableSummary(m: AeTableModel, ctx: Ctx): string {
  const f = ctx.labels.fmt;
  const t = ctx.labels.t;
  return t('summary.aeTable', {
    groups: f.int(m.groups.length),
    terms: f.int(m.groups.reduce((s, g) => s + g.terms.length, 0)),
    list: m.arms
      .map((a, i) =>
        t('summary.aeArm', { arm: a.label, n: f.int(a.n), pct: f.pct(m.any.all[i]!.share) }),
      )
      .join(t('listSep')),
  });
}

// ---------- butterfly plot ----------

/** The butterfly plot shows by default the event terms reported in at least this share of the
 * patients of either arm, at any grade. */
export const COMMON_AE = 0.1;

/** The butterfly plot's rows, from the any-grade result by event term and arm: every term with a
 * patient, by its patients in all arms, most first (ties in the dictionary's order), and those
 * reported in at least `COMMON_AE` of an arm's patients. */
export function aeChoice(r: AggregateResult): { all: string[]; common: string[] } {
  const arms = r.dims[1]?.field === AE_ARM ? r.dims[1].buckets : [];
  const m = counts(r);
  const rows = (r.dims[0]?.field === AE_TERM ? r.dims[0].buckets : [])
    .filter((b) => b.key !== null)
    .map((b, i) => {
      const k = keyOf(b.key);
      const xs = arms.map((a) => ({ x: m.get(`${k}|${keyOf(a.key)}`) ?? 0, n: a.total ?? 0 }));
      return {
        k,
        i,
        total: xs.reduce((s, a) => s + a.x, 0),
        // the largest share of an arm: the arm's count over the arm's patients
        top: Math.max(0, ...xs.map((a) => share(a.x, a.n) ?? 0)),
      };
    })
    .filter((x) => x.total > 0)
    .sort((a, b) => b.total - a.total || a.i - b.i);
  return {
    all: rows.map((x) => x.k),
    common: rows.filter((x) => x.top >= COMMON_AE).map((x) => x.k),
  };
}

export interface AeDifference {
  /** ok: estimated; none: an arm has no patient; not-estimable: both rates 0% or 100%. */
  status: 'ok' | 'none' | 'not-estimable';
  estimate: number | null;
  lower: number | null;
  upper: number | null;
}
export interface BflyRow {
  key: string;
  label: string;
  /** The experimental arm, then the control arm (null: the arm has no patient in the group). */
  exp: AeCount | null;
  ctl: AeCount | null;
  /** Both arms together (null unless both arms have patients): a patient is in one arm only,
   * so the sum of the arms counts each patient once. */
  total: AeCount | null;
  diff: AeDifference;
}
export interface BflyModel {
  exp: AeArm | null;
  ctl: AeArm | null;
  /** The patients of both arms (null unless both arms have patients). */
  total: number | null;
  groupCount: number;
  rows: BflyRow[];
}

/** The experimental arm minus the control arm, Wald 95% interval (the engine's). */
export function aeDifference(
  exp: AeCount | null,
  nExp: number,
  ctl: AeCount | null,
  nCtl: number,
): AeDifference {
  if (!exp || !ctl) return { status: 'none', estimate: null, lower: null, upper: null };
  const d = rateDifference(exp.x, nExp, ctl.x, nCtl);
  return {
    status: d.status === 'ok' ? 'ok' : d.status === 'empty' ? 'none' : 'not-estimable',
    estimate: d.estimate,
    lower: d.lower,
    upper: d.upper,
  };
}

/** The butterfly plot's rows: the event terms `terms` (in that order; null: every term of the
 * result, most frequent first), each with both arms' counts and the difference. */
export function bflyModel(
  r: AggregateResult,
  terms: readonly string[] | null,
  ctx: Ctx,
): BflyModel {
  const arms = aeArms(r, ctx);
  const exp = arms.find((a) => a.key === ARM_EXP) ?? null;
  const ctl = arms.find((a) => a.key === ARM_CTL) ?? null;
  const m = counts(r);
  const at = (t: string, a: AeArm | null): AeCount | null => {
    if (!a) return null;
    const x = m.get(`${t}|${a.key}`) ?? 0;
    return { x, share: share(x, a.n) };
  };
  const own = (r.dims[0]?.field === AE_TERM ? r.dims[0].buckets : [])
    .filter((b) => b.key !== null)
    .map((b, i) => ({ k: keyOf(b.key), n: b.subjects, i }))
    .sort((a, b) => b.n - a.n || a.i - b.i)
    .map((x) => x.k);
  const keys = terms ?? own;
  const total = exp && ctl ? exp.n + ctl.n : null;
  return {
    exp,
    ctl,
    total,
    groupCount: r.group.count,
    rows: keys.map((k) => {
      const e = at(k, exp);
      const c = at(k, ctl);
      return {
        key: k,
        label: ctx.labels.value(AE_TERM, k),
        exp: e,
        ctl: c,
        total: e && c && total !== null ? { x: e.x + c.x, share: share(e.x + c.x, total) } : null,
        diff: aeDifference(e, exp?.n ?? 0, c, ctl?.n ?? 0),
      };
    }),
  };
}

/** The difference as written: "+19.6 (95% CI +11.0 to +28.2)" or why there is none. */
export function diffText(d: AeDifference, ctx: Ctx): string {
  const f = ctx.labels.fmt;
  const t = ctx.labels.t;
  if (d.status === 'ok')
    return t('ae.diffValue', {
      d: f.points(d.estimate),
      lo: f.points(d.lower),
      hi: f.points(d.upper),
    });
  return t(d.status === 'none' ? 'ae.diffNone' : 'orr.notEstimable');
}

export function bflyTable(m: BflyModel, ctx: Ctx): TableModel {
  const f = ctx.labels.fmt;
  const t = ctx.labels.t;
  const c = (k: AeCount | null) =>
    k
      ? { ...cell(t('countPct', { n: f.int(k.x), pct: f.pct(k.share) }), k.x), share: k.share }
      : cell('–');
  const arms = [m.exp, m.ctl].filter((a): a is AeArm => a !== null);
  return {
    columns: [
      { label: '', numeric: false },
      ...arms.map((a) => ({ label: t('ae.armN', { arm: a.label, n: f.int(a.n) }), numeric: true })),
      ...(m.total !== null
        ? [{ label: t('ae.totalN', { n: f.int(m.total) }), numeric: true }]
        : []),
      { label: t('ae.difference'), numeric: true },
      { label: t('ci95'), numeric: true },
    ],
    rows: m.rows.map((r) => ({
      head: r.label,
      cells: [
        ...(m.exp ? [c(r.exp)] : []),
        ...(m.ctl ? [c(r.ctl)] : []),
        ...(m.total !== null ? [c(r.total)] : []),
        r.diff.status === 'ok'
          ? cell(f.points(r.diff.estimate), r.diff.estimate)
          : cell(diffText(r.diff, ctx)),
        r.diff.status === 'ok'
          ? rangeCell(
              t('orr.pointsRange', { lo: f.points(r.diff.lower), hi: f.points(r.diff.upper) }),
              r.diff.lower,
              r.diff.upper,
            )
          : cell(''),
      ],
    })),
  };
}

/** Height of a row of the butterfly plot (px) and of the room around the rows. */
export const BFLY_ROW = 24;
const BFLY_TOP = 8;
const BFLY_BOTTOM = 72;
/** Room for a bar's share label beyond the end of its panel (px): "100.0%" at 12 px is about
 * 41 px wide, plus the 4 px between bar and label and a margin for wider digits. */
export const SHARE_ROOM = 52;
/** Row height of the narrow layout: the term's name over its bars. */
export const BFLY_ROW_NARROW = 44;
/** Font size of the share labels and the axes. */
const SMALL = 12;

/** Whole multiples k · step for k = from..to, without floating-point noise (0.30000000000000004). */
const ticks = (step: number, from: number, to: number) => {
  const out: number[] = [];
  for (let k = from; k <= to; k++) out.push(Number((k * step).toFixed(10)));
  return out;
};

/** A share axis [0, top]: the first of 5, 10, 20 or 25% steps whose top (at most five steps, at
 * most 100%) reaches the longest bar. Each bar panel has `SHARE_ROOM` px of its own beyond 100%
 * for the share written at a bar's end (`bflyLayout`), so a label never reaches the term names or
 * the difference panel, whatever the top. */
function shareAxis(max: number): { max: number; step: number } {
  for (const step of [0.05, 0.1, 0.2, 0.25])
    for (const top of ticks(step, 1, 5)) if (top >= max - 1e-12) return { max: top, step };
  return { max: 1, step: 0.25 };
}

/** The difference axis: whole steps from 0 on both sides (so 0 is a tick), covering every
 * interval, at most four steps (or 0.5 steps whatever the range). */
export function diffAxis(lo: number, hi: number): { min: number; max: number; step: number } {
  // at least ±5 points, so an axis with no interval on it still has ticks either side of 0
  const a = Math.min(lo, -0.05);
  const b = Math.max(hi, 0.05);
  for (const step of [0.05, 0.1, 0.2, 0.25, 0.5]) {
    const steps = ticks(step, 0, 40);
    const i = steps.findIndex((x) => -x <= a + 1e-9);
    const j = steps.findIndex((x) => x >= b - 1e-9);
    if (i < 0 || j < 0) continue;
    if (i + j <= 4 || step === 0.5) return { min: i === 0 ? 0 : -steps[i]!, max: steps[j]!, step };
  }
  return { min: -1, max: 1, step: 0.5 };
}

/** Below this chart width, and on any page narrower than 1024 px (`ctx.tablet`), the butterfly
 * plot has its narrow layout: no label column, each term's name on its own line above its bars,
 * so both arms and the difference fit without scrolling sideways. */
export const BFLY_NARROW = 720;

/** The plot's geometry in px: the label column (wide layout only), the two bar panels (as wide as
 * each other, so a share has the same length on both sides), each with `SHARE_ROOM` beyond its
 * far end for the share labels, and the difference panel. */
export function bflyLayout(ctx: Ctx) {
  const width = ctx.width > 0 ? ctx.width : 800;
  const narrow = ctx.width > 0 && (ctx.width < BFLY_NARROW || ctx.tablet === true);
  const label = narrow ? 0 : Math.max(120, ctx.labelWidth);
  const avail = Math.max(240, width - label - 8);
  const diff = Math.floor(avail * (narrow ? 0.28 : 0.26));
  const bar = Math.floor((avail - diff - 2 * SHARE_ROOM) * 0.5);
  // the experimental panel starts after the label column and its label room
  const left = label + SHARE_ROOM;
  return { width, narrow, label, left, bar, diff, diffLeft: left + 2 * bar + SHARE_ROOM };
}

/** The butterfly plot's rows as the page chose them: the terms drawn, how many terms the group
 * has (any grade), and whether these are every term or the common ones. */
export interface BflyRows {
  keys: readonly string[];
  of: number;
  every: boolean;
}

export function bflyBuild(r: AggregateResult, rows: BflyRows | null, ctx: Ctx): Built {
  const m = bflyModel(r, rows?.keys ?? null, ctx);
  const table = bflyTable(m, ctx);
  const f = ctx.labels.fmt;
  const t = ctx.labels.t;
  const summary = t('summary.butterfly', { n: f.int(m.rows.length) });
  if (m.groupCount === 0 || (!m.exp && !m.ctl))
    return { state: 'empty', reason: 'group', table, summary };
  // which rows: a line under the chart (inside the tile's reserved height)
  const note = !rows
    ? null
    : rows.every
      ? t('ae.shownAll', { n: f.int(rows.of) })
      : t('ae.shownCommon', { n: f.int(rows.keys.length), all: f.int(rows.of) });
  if (rows && !rows.every && rows.keys.length === 0)
    return { state: 'status', text: t('ae.shownNone'), table, summary };
  if (m.rows.length === 0) return { state: 'empty', reason: 'nodata', table, summary };
  const p = ctx.palette;
  const g = bflyLayout(ctx);
  const top = Math.max(0, ...m.rows.flatMap((x) => [x.exp?.share ?? 0, x.ctl?.share ?? 0]));
  const sx = shareAxis(top);
  const oks = m.rows.filter((x) => x.diff.status === 'ok');
  const dx = diffAxis(
    Math.min(0, ...oks.map((x) => x.diff.lower!)),
    Math.max(0, ...oks.map((x) => x.diff.upper!)),
  );
  const cats = m.rows.map((x) => x.key);
  const expLabel = m.exp?.label ?? ctx.labels.value(AE_ARM, ARM_EXP);
  const ctlLabel = m.ctl?.label ?? ctx.labels.value(AE_ARM, ARM_CTL);
  const rowH = g.narrow ? BFLY_ROW_NARROW : BFLY_ROW;
  const height = m.rows.length * rowH + BFLY_TOP + BFLY_BOTTOM;
  const grid = (left: number, width: number) => ({
    left,
    width,
    top: BFLY_TOP,
    bottom: BFLY_BOTTOM,
    containLabel: false,
  });
  const axisText = { color: p['ink-2'], fontSize: SMALL, fontFamily: p.font };
  const shareX = (i: number, inverse: boolean, name: string) => ({
    type: 'value',
    gridIndex: i,
    min: 0,
    max: sx.max,
    interval: sx.step,
    inverse,
    name,
    nameLocation: 'middle',
    nameGap: 28,
    nameTextStyle: { color: p['ink-1'], fontSize: SMALL, fontFamily: p.font },
    // a tick label that would touch its neighbour is left out (a narrow panel)
    // narrow: only 0 (once, at the centre) and the top, so the centre labels do not meet
    axisLabel: {
      ...axisText,
      hideOverlap: true,
      formatter: (v: number) =>
        !g.narrow || v === sx.max || (v === 0 && inverse) ? f.pct0(v) : '',
    },
    splitLine: { show: true, lineStyle: { color: p['line-grid'] } },
  });
  const catY = (i: number, show: boolean) => ({
    type: 'category',
    gridIndex: i,
    data: cats,
    inverse: true,
    axisTick: { show: false },
    axisLine: { show: i < 2, lineStyle: { color: p['ink-2'] } },
    axisLabel: show
      ? {
          show: true,
          color: p['ink-1'],
          fontSize: 14,
          fontFamily: p.font,
          // left of the panel's label room
          margin: SHARE_ROOM + 8,
          formatter: (k: string) => m.rows.find((x) => x.key === k)?.label ?? k,
        }
      : { show: false },
  });
  const tip = (i: number) => {
    const row = m.rows[i]!;
    const arm = (a: AeArm | null, k: AeCount | null) =>
      a && k
        ? tipRow(a.label, t('ae.ofN', { x: f.int(k.x), n: f.int(a.n), pct: f.pct(k.share) }))
        : '';
    return `<div style="margin-bottom:4px">${esc(row.label)}</div>${arm(m.exp, row.exp)}${arm(
      m.ctl,
      row.ctl,
    )}${tipRow(t('ae.difference'), diffText(row.diff, ctx))}`;
  };
  const bar = (i: number, arm: AeArm | null, side: 'exp' | 'ctl') => ({
    type: 'bar',
    name: side === 'exp' ? expLabel : ctlLabel,
    xAxisIndex: i,
    yAxisIndex: i,
    barWidth: 12,
    emphasis: { disabled: true },
    itemStyle: { color: p[side === 'exp' ? 'arm-exp' : 'arm-ctl'] },
    label: {
      show: true,
      position: side === 'exp' ? 'left' : 'right',
      distance: 4,
      color: p['ink-2'],
      fontSize: SMALL,
      fontFamily: p.font,
      formatter: (q: { dataIndex: number }) => {
        const k = m.rows[q.dataIndex]![side];
        return k ? f.pct(k.share) : '';
      },
    },
    data: m.rows.map((x) => (arm ? (x[side]?.share ?? 0) : null)),
  });
  const option = {
    animation: false,
    grid: [grid(g.left, g.bar), grid(g.left + g.bar, g.bar), grid(g.diffLeft, g.diff)],
    xAxis: [
      shareX(0, true, expLabel),
      shareX(1, false, ctlLabel),
      {
        type: 'value',
        gridIndex: 2,
        min: dx.min,
        max: dx.max,
        interval: dx.step,
        name: t('ae.diffAxis'),
        nameLocation: 'middle',
        // two lines (the dictionary's line break), so it fits a narrow panel
        nameTextStyle: { color: p['ink-1'], fontSize: SMALL, fontFamily: p.font, lineHeight: 16 },
        nameGap: 36,
        // whole points on the axis ("+20", "−10"); the values keep one decimal
        axisLabel: {
          ...axisText,
          hideOverlap: true,
          formatter: (v: number) => {
            const k = f.int(Math.abs(v * 100));
            return `${k === '0' ? '' : v > 0 ? '+' : '−'}${k}`;
          },
        },
        splitLine: { show: false },
      },
    ],
    yAxis: [catY(0, !g.narrow), catY(1, false), catY(2, false)],
    tooltip: {
      trigger: 'item',
      formatter: (q: { dataIndex: number }) => tip(q.dataIndex),
    },
    series: [
      bar(0, m.exp, 'exp'),
      bar(1, m.ctl, 'ctl'),
      {
        type: 'custom',
        name: 'difference',
        xAxisIndex: 2,
        yAxisIndex: 2,
        data: m.rows.map((x, i) => ({
          value: [x.diff.estimate, i, x.diff.lower, x.diff.upper],
          status: x.diff.status,
        })),
        encode: { x: [0, 2, 3], y: 1 },
        renderItem: (
          params: { dataIndex: number },
          api: { coord: (v: [number, number]) => [number, number] },
        ) => {
          const d = m.rows[params.dataIndex]!.diff;
          // no difference: nothing. `null`, not an empty group: ECharts keeps the children an
          // item drew before when it gets an empty group, so a point of an earlier view stayed
          if (d.status !== 'ok') return null;
          const [x0, y] = api.coord([d.lower!, params.dataIndex]);
          const [x1] = api.coord([d.upper!, params.dataIndex]);
          const [xe] = api.coord([d.estimate!, params.dataIndex]);
          return {
            type: 'group',
            children: [
              {
                type: 'line',
                shape: { x1: x0, y1: y, x2: x1, y2: y },
                style: { stroke: p['ink-1'], lineWidth: 1.5 },
              },
              {
                type: 'rect',
                name: 'point',
                shape: { x: xe - 4, y: y - 4, width: 8, height: 8 },
                style: { fill: p['ink-1'] },
              },
            ],
          };
        },
        z: 3,
      },
      ...(g.narrow
        ? [
            {
              // the narrow layout: each term's name on its own line above its bars, from the
              // left edge of the chart
              type: 'custom',
              name: 'names',
              xAxisIndex: 0,
              yAxisIndex: 0,
              silent: true,
              clip: false,
              data: m.rows.map((_, i) => [0, i]),
              encode: { x: 0, y: 1 },
              renderItem: (
                params: { dataIndex: number },
                api: { coord: (v: [number, number]) => [number, number] },
              ) => {
                const [, y] = api.coord([0, params.dataIndex]);
                return {
                  type: 'text',
                  name: 'term',
                  x: 0,
                  y: y - 9,
                  style: {
                    text: m.rows[params.dataIndex]!.label,
                    fill: p['ink-1'],
                    font: `400 13px ${p.font}`,
                    textAlign: 'left',
                    textVerticalAlign: 'bottom',
                  },
                };
              },
            },
          ]
        : []),
      {
        type: 'line',
        xAxisIndex: 2,
        yAxisIndex: 2,
        data: [],
        silent: true,
        markLine: {
          symbol: 'none',
          silent: true,
          label: { show: false },
          lineStyle: { color: p['ink-2'], width: 1, type: 'solid' },
          data: [{ xAxis: 0 }],
        },
      },
    ],
  };
  // both arms always (an arm without patients has no bars), so the tile keeps its height
  const legend: LegendItem[] = [
    { label: expLabel, token: 'arm-exp' },
    { label: ctlLabel, token: 'arm-ctl' },
  ];
  return {
    state: 'chart',
    option,
    table,
    summary,
    legend,
    height,
    ...(note ? { notes: [note] } : {}),
  };
}
