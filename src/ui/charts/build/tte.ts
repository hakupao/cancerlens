/**
 * tte result -> the comparison readout: per arm n, events and median, then the hazard ratio with
 * its interval and the log-rank p value, exactly as the engine returned them. When the ratio
 * cannot be estimated, the engine's status is said in words and no number is shown.
 */
import type { TteResult } from '../../../engine/analysis/index.ts';
import { hrAsShown, riskChange } from '../format.ts';
import { armStyleOf, type Token } from '../tokens.ts';
import { cell, rangeCell, type Ctx, type TableModel } from './types.ts';

export interface TteModel {
  param: string;
  stratified: boolean;
  arms: {
    label: string;
    token: Token | null;
    dash: number[] | null;
    n: number;
    events: number;
    median: number | null;
    lower: number | null;
    upper: number | null;
  }[];
  /** null unless the engine gave an estimate. */
  hr: { estimate: number; lower: number; upper: number } | null;
  p: number | null;
  /** Why there is no ratio (the comparison's or the Cox fit's status), or null. */
  status: string | null;
  strata: number | null;
  groupCount: number;
  /** The compared level and the reference (HR = other ÷ reference), as display names. */
  other: string | null;
  /** The compared level's name even when the group has none of its patients (the field's other
   * level; '–' if there is none): the ratio's name in plain language says what it divides. */
  compared: string;
  reference: string;
  /** OS is an interim look: its comparison is descriptive (study design). */
  descriptive: boolean;
}

export function tteModel(r: TteResult, ctx: Ctx): TteModel {
  const otherArm = r.arms.find((a) => !a.missing && a.key !== r.reference);
  const est = r.hr;
  const hr =
    est && est.estimate !== null && est.lower !== null && est.upper !== null
      ? { estimate: est.estimate, lower: est.lower, upper: est.upper }
      : null;
  const status =
    r.status !== 'ok' ? r.status : r.cox && r.cox.status !== 'ok' ? r.cox.status : null;
  return {
    other: otherArm ? ctx.labels.value(r.by, otherArm.key) : null,
    compared: ((k) => (k === undefined ? '–' : ctx.labels.value(r.by, k)))(
      otherArm?.key ?? ctx.labels.otherLevel?.(r.by, r.reference),
    ),
    reference: ctx.labels.value(r.by, r.reference),
    descriptive: r.param === 'OS',
    param: r.param,
    stratified: r.stratified,
    arms: r.arms.map((a) => {
      const arm = armStyleOf(r.by, a.key);
      return {
        label: ctx.labels.value(r.by, a.missing ? null : a.key),
        token: arm?.token ?? null,
        dash: arm?.dash ?? null,
        n: a.n,
        events: a.events,
        median: a.median.t,
        lower: a.median.lower,
        upper: a.median.upper,
      };
    }),
    hr,
    p: r.logRank?.p ?? null,
    status,
    strata: r.strata,
    groupCount: r.group.count,
  };
}

export function tteTable(m: TteModel, ctx: Ctx): TableModel {
  const f = ctx.labels.fmt;
  const t = ctx.labels.t;
  return {
    columns: [
      { label: '', numeric: false },
      { label: 'n', numeric: true },
      { label: t('km.events'), numeric: true },
      { label: t('km.medianMonths'), numeric: true },
      { label: t('ci95'), numeric: true },
    ],
    rows: [
      ...m.arms.map((a) => ({
        head: a.label,
        cells: [
          cell(f.int(a.n), a.n),
          cell(f.int(a.events), a.events),
          cell(f.months(a.median), a.median),
          rangeCell(f.monthsRange(a.lower, a.upper), a.lower, a.upper),
        ],
      })),
      {
        head: t('tte.hr', { other: m.compared, ref: m.reference }),
        cells: m.hr
          ? [
              cell(f.hr(m.hr.estimate), m.hr.estimate),
              cell(''),
              cell(''),
              rangeCell(f.range(m.hr.lower, m.hr.upper, f.hr), m.hr.lower, m.hr.upper),
            ]
          : [cell(t(`status.${m.status ?? 'empty'}`)), cell(''), cell(''), cell('')],
      },
      {
        head: t(m.stratified ? 'tte.pStratified' : 'tte.p'),
        cells: [cell(f.p(m.p), m.p), cell(''), cell(''), cell('')],
      },
    ],
  };
}

/**
 * From this hazard ratio up, a sentence says the ratio as a multiple: "524% higher" is hard to
 * read, "6.24 times the risk" is not (Step 22). It applies to the whole sentence, estimate and
 * interval alike, whenever the interval's upper end as shown (two decimals) reaches it, so one
 * sentence uses one unit.
 */
export const TIMES_FROM = 2;

/**
 * The hazard ratio in plain words, with "estimated" and its interval: "about 27% lower risk of
 * progression or death with KVR-3318 than with Control (95% CI: 8% to 43% lower)". The percent
 * is (1 − HR) × 100 rounded (riskChange), the interval the same of its two ends; when the
 * interval reaches TIMES_FROM, the ratio itself as a multiple ("about 2.50 times the risk ...
 * (95% CI: 1.30 to 6.24 times the risk)"). No sentence without an estimate. For a descriptive
 * comparison (OS) a second sentence says the arms cannot yet be said to differ.
 */
export function hrPlain(m: TteModel, ctx: Pick<Ctx, 'labels'>): string | null {
  if (!m.hr || m.status !== null || m.other === null) return null;
  const t = ctx.labels.t;
  const f = ctx.labels.fmt;
  const { estimate, lower, upper } = m.hr;
  const event = t(`tte.event.${m.param === 'PFS' || m.param === 'OS' ? m.param : 'other'}`);
  const vars = { event, other: m.other, ref: m.reference };
  let first: string;
  // compared as shown (two decimals): an end that reads "2.00" is a multiple, never "100% higher"
  if (hrAsShown(upper) >= TIMES_FROM) {
    const ci = t('tte.ciTimes', { a: f.hr(lower), b: f.hr(upper) });
    first = t('tte.plainTimes', { ...vars, x: f.hr(estimate), ci });
  } else {
    const ci =
      upper < 1
        ? t('tte.ciLower', { a: riskChange(upper), b: riskChange(lower) })
        : lower > 1
          ? t('tte.ciHigher', { a: -riskChange(lower), b: -riskChange(upper) })
          : t('tte.ciCross', { a: riskChange(lower), b: -riskChange(upper) });
    const pct = riskChange(estimate);
    first =
      pct > 0
        ? t('tte.plainLower', { ...vars, pct, ci })
        : pct < 0
          ? t('tte.plainHigher', { ...vars, pct: -pct, ci })
          : t('tte.plainSame', { ...vars, ci });
  }
  // an interval across 1 is said in words; a descriptive comparison (OS) says so as well (a fixed
  // sentence that does not depend on the data)
  const crosses = lower <= 1 && upper >= 1;
  const said = crosses ? t('twoSentences', { a: first, b: t('tte.crossNote') }) : first;
  return m.descriptive ? t('twoSentences', { a: said, b: t('tte.osCaution') }) : said;
}
