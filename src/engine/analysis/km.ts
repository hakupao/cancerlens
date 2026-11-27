/** `km`: Kaplan-Meier curves of one time-to-event parameter, one per level of `by`. */
import type { FieldInfo } from '../query/catalog.ts';
import type { Prepared } from '../query/prepare.ts';
import { finite, has, type Ctx, type Obj } from '../aggregate/ctx.ts';
import type { RequestType, Selection } from '../aggregate/protocol.ts';
import type { RunResult } from '../aggregate/types.ts';
import { atRisk, kaplanMeier, kmMedian } from '../stats/km.ts';
import { bool, levelsOf, oneOf, optionalBy, tooMany, tteData } from './common.ts';
import { ANALYSIS_LIMITS, DAYS_PER_MONTH, type KmCurve, type TteParam } from './types.ts';

export const TTE_PARAMS: readonly TteParam[] = ['PFS', 'OS', 'DOR'];

export interface KmC {
  param: TteParam;
  by: FieldInfo | null;
  reverse: boolean;
  riskTimes: number[] | null;
}

function riskTimes(ctx: Ctx, x: Obj): number[] | null | undefined {
  if (!has(x, 'riskTimes')) return null;
  const list = x['riskTimes'];
  const len = Array.isArray(list) ? list.length : -1;
  if (len < 1 || len > ANALYSIS_LIMITS.riskTimes) {
    ctx.err(
      'OPTION',
      'riskTimes',
      `riskTimes is a list of 1 to ${ANALYSIS_LIMITS.riskTimes} times`,
    );
    return undefined;
  }
  const out: number[] = [];
  for (let i = 0; i < len; i++) {
    const v: unknown = (list as unknown[])[i];
    if (!finite(v) || v < 0 || (i > 0 && !(v > out[i - 1]!))) {
      ctx.err(
        'OPTION',
        `riskTimes[${i}]`,
        'riskTimes are finite numbers >= 0, strictly increasing',
      );
      return undefined;
    }
    out.push(v === 0 ? 0 : v);
  }
  return out;
}

const KEYS = new Set(['param', 'by', 'reverse', 'riskTimes']);

function compile(ctx: Ctx, x: Obj): KmC | null {
  const param = oneOf(ctx, x, 'param', TTE_PARAMS);
  const by = optionalBy(ctx, x);
  const reverse = bool(ctx, x, 'reverse', false);
  const times = riskTimes(ctx, x);
  if (
    ctx.errors.length ||
    param === null ||
    by === undefined ||
    reverse === null ||
    times === undefined
  )
    return null;
  return { param, by, reverse, riskTimes: times };
}

/** Every 3 months from 0 through the last time, at most ANALYSIS_LIMITS.riskTimes entries. */
function defaultTimes(last: number): number[] {
  const out: number[] = [];
  for (let k = 0; k < ANALYSIS_LIMITS.riskTimes && k * 3 * DAYS_PER_MONTH <= last; k++)
    out.push(k * 3 * DAYS_PER_MONTH);
  return out;
}

function execute(prepared: Prepared, c: KmC, sel: Selection): RunResult {
  const d = tteData(prepared, c.param, sel);
  const event = c.reverse ? d.event.map((e) => (e === 1 ? 0 : 1)) : d.event;
  // Subjects per level: one level (key null, not missing) without `by`.
  let parts: { key: KmCurve['key']; missing: boolean; idx: number[] }[];
  if (c.by) {
    const lv = levelsOf(c.by, prepared, d.subjects);
    if ('code' in lv) return { ok: false, errors: [{ ...lv, path: 'by' }] };
    const idx = lv.buckets.map(() => [] as number[]);
    lv.of.forEach((b, i) => idx[b]!.push(i));
    // Listed values always; values outside the list and the missing level when they occur.
    parts = lv.buckets
      .map((b, j) => ({ key: b.key, missing: b.role === 'missing', idx: idx[j]!, role: b.role }))
      .filter((p) => p.role === 'regular' || p.idx.length > 0)
      .map(({ key, missing, idx }) => ({ key, missing, idx }));
    if (parts.length > ANALYSIS_LIMITS.curves)
      return tooMany('by', parts.length, ANALYSIS_LIMITS.curves, 'curves');
  } else parts = [{ key: null, missing: false, idx: d.time.map((_, i) => i) }];
  let last = 0;
  for (const v of d.time) last = Math.max(last, v);
  const times = c.riskTimes ?? defaultTimes(last);
  const curves: KmCurve[] = parts.map((p) => {
    const km = kaplanMeier(
      p.idx.map((i) => d.time[i]!),
      p.idx.map((i) => event[i]!),
    );
    return {
      key: p.key,
      missing: p.missing,
      n: km.n,
      events: km.events,
      median: kmMedian(km),
      rows: km.rows,
      atRisk: atRisk(km, times),
    };
  });
  return {
    ok: true,
    type: 'km',
    group: { population: sel.population, base: sel.base, count: sel.count },
    param: c.param,
    by: c.by?.id ?? null,
    reverse: c.reverse,
    excluded: d.excluded,
    riskTimes: times,
    curves,
  };
}

const form = (c: KmC) => ({
  by: c.by?.id ?? null,
  param: c.param,
  reverse: c.reverse,
  riskTimes: c.riskTimes,
});

export const KM: RequestType<KmC> = { keys: KEYS, compile, execute, form };
