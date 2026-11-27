/**
 * `forest`: the hazard ratio of the other arm against the reference within each level of each
 * subgroup field, by an unstratified Cox model (Efron ties; study-design §3), plus the overall
 * row. A level where the ratio cannot be estimated is returned with its status.
 */
import type { FieldInfo } from '../query/catalog.ts';
import type { Prepared } from '../query/prepare.ts';
import { has, type Ctx, type Obj } from '../aggregate/ctx.ts';
import type { RequestType, Selection } from '../aggregate/protocol.ts';
import type { RunResult } from '../aggregate/types.ts';
import { coxph } from '../stats/cox.ts';
import { levelField, levelsOf, tooMany } from './common.ts';
import { armsData, compileArms, type ArmsC } from './tte.ts';
import { ANALYSIS_LIMITS, type ForestResult, type ForestRow } from './types.ts';

interface ForestC extends ArmsC {
  subgroups: FieldInfo[];
}

const KEYS = new Set(['param', 'by', 'reference', 'subgroups']);

function compile(ctx: Ctx, x: Obj): ForestC | null {
  const arms = compileArms(ctx, x);
  const subgroups: FieldInfo[] = [];
  if (!has(x, 'subgroups')) ctx.err('MISSING_KEY', 'subgroups', 'a forest needs subgroups');
  else {
    const list = x['subgroups'];
    const len = Array.isArray(list) ? list.length : -1;
    if (len < 1 || len > ANALYSIS_LIMITS.subgroups)
      ctx.err(
        'DIM_COUNT',
        'subgroups',
        `subgroups is a list of 1 to ${ANALYSIS_LIMITS.subgroups} fields`,
      );
    else
      for (let i = 0; i < len; i++) {
        const f = levelField(ctx, (list as unknown[])[i], `subgroups[${i}]`);
        if (f && subgroups.some((g) => g.id === f.id))
          ctx.err('DIM_COUNT', `subgroups[${i}]`, `${f.id} is already a subgroup`);
        else if (f) subgroups.push(f);
      }
  }
  if (ctx.errors.length || !arms) return null;
  return { ...arms, subgroups };
}

function execute(prepared: Prepared, c: ForestC, sel: Selection): RunResult {
  const a = armsData(prepared, c, sel);
  if (!a.ok) return a;
  const { d, lv, keep, missingBy, arms } = a;
  const result: ForestResult = {
    ok: true,
    type: 'forest',
    group: { population: sel.population, base: sel.base, count: sel.count },
    param: c.param,
    by: c.by.id,
    reference: c.reference,
    status: arms.status,
    excluded: { ...d.excluded, missingBy },
    overall: null,
    rows: [],
  };
  if (arms.status !== 'ok') return result;
  // Arms in registry order (bucket order), whichever is the reference.
  const order = [arms.ref, arms.other].sort((x, y) => x - y);
  const row = (
    field: string | null,
    key: ForestRow['key'],
    missing: boolean,
    idx: number[],
  ): ForestRow => {
    const cox = coxph(
      idx.map((i) => d.time[i]!),
      idx.map((i) => d.event[i]!),
      idx.map((i) => (lv.of[i] === arms.other ? 1 : 0)),
      { ties: 'efron' },
    );
    return {
      field,
      key,
      missing,
      n: idx.length,
      arms: order.map((b) => {
        let n = 0;
        let events = 0;
        for (const i of idx)
          if (lv.of[i] === b) {
            n++;
            events += d.event[i]!;
          }
        return { key: lv.buckets[b]!.key, n, events };
      }),
      status: cox.status,
      hr: cox.hr,
      lower: cox.lower,
      upper: cox.upper,
    };
  };
  result.overall = row(null, null, false, keep);
  const subjects = keep.map((i) => d.subjects[i]!);
  for (let g = 0; g < c.subgroups.length; g++) {
    const f = c.subgroups[g]!;
    const sv = levelsOf(f, prepared, subjects);
    if ('code' in sv) return { ok: false, errors: [{ ...sv, path: `subgroups[${g}]` }] };
    const idx = sv.buckets.map(() => [] as number[]);
    sv.of.forEach((b, j) => idx[b]!.push(keep[j]!));
    sv.buckets.forEach((b, j) => {
      // Listed levels always (an empty one has status empty); others when they occur.
      if (b.role !== 'regular' && idx[j]!.length === 0) return;
      result.rows.push(row(f.id, b.key, b.role === 'missing', idx[j]!));
    });
    if (result.rows.length > ANALYSIS_LIMITS.forestRows)
      return tooMany('subgroups', result.rows.length, ANALYSIS_LIMITS.forestRows, 'rows');
  }
  return result;
}

const form = (c: ForestC) => ({
  by: c.by.id,
  param: c.param,
  reference: c.reference,
  subgroups: c.subgroups.map((f) => f.id),
});

export const FOREST: RequestType<ForestC> = { keys: KEYS, compile, execute, form };
