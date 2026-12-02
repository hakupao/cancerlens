/**
 * `response`: best overall response per level of `by`: the counts of CR / PR / SD / PD / NE and
 * missing, the objective response rate (CR or PR) with its Clopper-Pearson interval, and with an
 * explicit reference and two levels the rate difference (other - reference, Wald interval; status
 * `out-of-range` when the interval has no width because every rate is 0 or 1).
 */
import type { Value } from '../fields.ts';
import type { FieldInfo } from '../query/catalog.ts';
import type { Prepared } from '../query/prepare.ts';
import { has, type Ctx, type Obj } from '../aggregate/ctx.ts';
import type { AxisBucket } from '../aggregate/dims.ts';
import type { RequestType, Selection } from '../aggregate/protocol.ts';
import type { RunResult } from '../aggregate/types.ts';
import { clopperPearson, riskDifference } from '../stats/proportions.ts';
import { levelsOf, levelValue, oneOf, optionalBy, tooMany, twoArms } from './common.ts';
import {
  ANALYSIS_LIMITS,
  type ResponseParam,
  type ResponseResult,
  type ResponseRow,
} from './types.ts';

const PARAMS: readonly ResponseParam[] = ['BOR', 'CBOR'];
const RESPONSES = ['CR', 'PR', 'SD', 'PD', 'NE'] as const;

interface ResponseC {
  param: ResponseParam;
  by: FieldInfo | null;
  reference: Value | null;
}

const KEYS = new Set(['param', 'by', 'reference']);

function compile(ctx: Ctx, x: Obj): ResponseC | null {
  const param = oneOf(ctx, x, 'param', PARAMS);
  const by = optionalBy(ctx, x);
  let reference: Value | null | undefined = null;
  if (has(x, 'reference')) {
    if (by === null) {
      ctx.err('REFERENCE', 'reference', 'a reference needs by');
      reference = undefined;
    } else if (by) reference = levelValue(ctx, x['reference'], by, 'reference');
  }
  if (ctx.errors.length || param === null || by === undefined || reference === undefined)
    return null;
  return { param, by, reference };
}

function execute(prepared: Prepared, c: ResponseC, sel: Selection): RunResult {
  const subjects: number[] = [];
  for (let s = 0; s < prepared.n; s++) if (sel.mask[s]) subjects.push(s);
  const bor = prepared.subjectColumns.get(`DERIVED.${c.param}`) ?? [];
  let parts: { key: Value; missing: boolean; idx: number[] }[];
  let buckets: AxisBucket[] = [];
  let present: number[] = [];
  if (c.by) {
    const lv = levelsOf(c.by, prepared, subjects);
    if ('code' in lv) return { ok: false, errors: [{ ...lv, path: 'by' }] };
    buckets = lv.buckets;
    const idx = lv.buckets.map(() => [] as number[]);
    lv.of.forEach((b, i) => idx[b]!.push(subjects[i]!));
    present = [...new Set(lv.of)].sort((a, b) => a - b);
    parts = lv.buckets
      .map((b, j) => ({ key: b.key, missing: b.role === 'missing', idx: idx[j]!, role: b.role }))
      .filter((p) => p.role === 'regular' || p.idx.length > 0)
      .map(({ key, missing, idx }) => ({ key, missing, idx }));
    if (parts.length > ANALYSIS_LIMITS.curves)
      return tooMany('by', parts.length, ANALYSIS_LIMITS.curves, 'levels');
  } else parts = [{ key: null, missing: false, idx: subjects }];
  const rows: ResponseRow[] = parts.map((p) => {
    const counts = { CR: 0, PR: 0, SD: 0, PD: 0, NE: 0, missing: 0 };
    for (const s of p.idx) {
      const v = bor[s];
      if (typeof v === 'string' && (RESPONSES as readonly string[]).includes(v))
        counts[v as (typeof RESPONSES)[number]]++;
      else counts.missing++;
    }
    return {
      key: p.key,
      missing: p.missing,
      n: p.idx.length,
      counts,
      orr: clopperPearson(counts.CR + counts.PR, p.idx.length),
    };
  });
  let difference: ResponseResult['difference'] = null;
  if (c.reference !== null) {
    const arms = twoArms(buckets, present, c.reference);
    if (arms.status !== 'ok')
      difference = { status: arms.status, other: null, estimate: null, lower: null, upper: null };
    else {
      const row = (b: number) => rows.find((r) => r.key === buckets[b]!.key && !r.missing)!;
      const o = row(arms.other);
      const r = row(arms.ref);
      const rd = riskDifference(o.orr.x, o.n, r.orr.x, r.n);
      // both rates 0 or 1 (all of one level responding or none): the standard error is 0 and the
      // Wald interval a point; as a Cox fit whose se is not a positive finite double (§4.2)
      if (!(typeof rd.se === 'number' && Number.isFinite(rd.se) && rd.se > 0))
        difference = {
          status: 'out-of-range',
          other: o.key,
          estimate: null,
          lower: null,
          upper: null,
        };
      else
        difference = {
          status: 'ok',
          other: o.key,
          estimate: rd.estimate,
          lower: rd.lower,
          upper: rd.upper,
        };
    }
  }
  return {
    ok: true,
    type: 'response',
    group: { population: sel.population, base: sel.base, count: sel.count },
    param: c.param,
    by: c.by?.id ?? null,
    reference: c.reference,
    rows,
    difference,
  };
}

const form = (c: ResponseC) => ({ by: c.by?.id ?? null, param: c.param, reference: c.reference });

export const RESPONSE: RequestType<ResponseC> = { keys: KEYS, compile, execute, form };
