/**
 * `tte`: two arms compared on one time-to-event parameter: per arm n, events and the median;
 * the hazard ratio (Cox, Efron ties) of the other arm against the explicit reference; the
 * log-rank test. Stratified by STRAT1R x STRAT2R x STRAT3R when asked.
 */
import type { Value } from '../fields.ts';
import type { FieldInfo } from '../query/catalog.ts';
import type { Prepared } from '../query/prepare.ts';
import { has, type Ctx, type Obj } from '../aggregate/ctx.ts';
import type { RequestType, Selection } from '../aggregate/protocol.ts';
import type { RunResult } from '../aggregate/types.ts';
import { coxph } from '../stats/cox.ts';
import { kaplanMeier, kmMedian } from '../stats/km.ts';
import { logRank } from '../stats/logrank.ts';
import { bool, levelField, levelsOf, levelValue, oneOf, tteData, twoArms } from './common.ts';
import { TTE_PARAMS } from './km.ts';
import type { SurvivalSummary, TteParam, TteResult } from './types.ts';

/** The stratification factors as randomized (study-design §3). */
export const STRATA_FIELDS = ['ADSL.STRAT1R', 'ADSL.STRAT2R', 'ADSL.STRAT3R'] as const;

export interface ArmsC {
  param: TteParam;
  by: FieldInfo;
  reference: Value;
}

/** param, by and reference: shared with forest. */
export function compileArms(ctx: Ctx, x: Obj): ArmsC | null {
  const param = oneOf(ctx, x, 'param', TTE_PARAMS);
  let by: FieldInfo | null = null;
  if (!has(x, 'by')) ctx.err('MISSING_KEY', 'by', 'a request of this type needs by');
  else by = levelField(ctx, x['by'], 'by');
  let reference: Value | undefined;
  if (!has(x, 'reference'))
    ctx.err(
      'MISSING_KEY',
      'reference',
      'give reference: the level the hazard ratio is relative to',
    );
  else if (by) reference = levelValue(ctx, x['reference'], by, 'reference');
  if (param === null || !by || reference === undefined) return null;
  return { param, by, reference };
}

/** The analysed subjects (a record and a non-missing level of `by`) and the two arms. */
export function armsData(prepared: Prepared, c: ArmsC, sel: Selection) {
  const d = tteData(prepared, c.param, sel);
  const lv = levelsOf(c.by, prepared, d.subjects);
  if ('code' in lv) return { ok: false as const, errors: [{ ...lv, path: 'by' }] };
  const present = [...new Set(lv.of)].sort((a, b) => a - b);
  const keep: number[] = [];
  let missingBy = 0;
  lv.of.forEach((b, i) => {
    if (lv.buckets[b]!.role === 'missing') missingBy++;
    else keep.push(i);
  });
  const arms = twoArms(lv.buckets, present, c.reference);
  return { ok: true as const, d, lv, keep, missingBy, arms, present };
}

const KEYS = new Set(['param', 'by', 'reference', 'stratified']);

interface TteC extends ArmsC {
  stratified: boolean;
}

function compile(ctx: Ctx, x: Obj): TteC | null {
  const arms = compileArms(ctx, x);
  const stratified = bool(ctx, x, 'stratified');
  if (ctx.errors.length || !arms || stratified === null) return null;
  return { ...arms, stratified };
}

/** One stratum label per subject: the three factors as JSON (null stays distinct). */
export function strataOf(prepared: Prepared, subjects: readonly number[]): string[] {
  const cols = STRATA_FIELDS.map((f) => prepared.subjectColumns.get(f) ?? []);
  return subjects.map((s) => JSON.stringify(cols.map((col) => col[s] ?? null)));
}

function execute(prepared: Prepared, c: TteC, sel: Selection): RunResult {
  const a = armsData(prepared, c, sel);
  if (!a.ok) return a;
  const { d, lv, keep, missingBy, arms } = a;
  const summaries: SurvivalSummary[] = a.present
    .filter((b) => lv.buckets[b]!.role !== 'missing')
    .map((b) => {
      const idx = keep.filter((i) => lv.of[i] === b);
      const km = kaplanMeier(
        idx.map((i) => d.time[i]!),
        idx.map((i) => d.event[i]!),
      );
      return {
        key: lv.buckets[b]!.key,
        missing: false,
        n: km.n,
        events: km.events,
        median: kmMedian(km),
      };
    });
  const base: TteResult = {
    ok: true,
    type: 'tte',
    group: { population: sel.population, base: sel.base, count: sel.count },
    param: c.param,
    by: c.by.id,
    reference: c.reference,
    stratified: c.stratified,
    status: arms.status,
    excluded: { ...d.excluded, missingBy },
    arms: summaries,
    strata: null,
    hr: null,
    cox: null,
    logRank: null,
  };
  if (arms.status !== 'ok') return base;
  const time = keep.map((i) => d.time[i]!);
  const event = keep.map((i) => d.event[i]!);
  // HR = other / reference: the covariate is 1 for the other arm.
  const x = keep.map((i) => (lv.of[i] === arms.other ? 1 : 0));
  const strata = c.stratified
    ? strataOf(
        prepared,
        keep.map((i) => d.subjects[i]!),
      )
    : undefined;
  const cox = coxph(time, event, x, { strata, ties: 'efron' });
  const lr = logRank(time, event, x, strata);
  return {
    ...base,
    strata: strata ? new Set(strata).size : 1,
    hr: { estimate: cox.hr, lower: cox.lower, upper: cox.upper },
    cox,
    logRank: { status: lr.status, statistic: lr.statistic, df: lr.df, p: lr.p },
  };
}

const form = (c: TteC) => ({
  by: c.by.id,
  param: c.param,
  reference: c.reference,
  stratified: c.stratified,
});

export const TTE: RequestType<TteC> = { keys: KEYS, compile, execute, form };
