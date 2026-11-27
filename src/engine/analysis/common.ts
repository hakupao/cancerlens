/** What the four analysis requests share: reading their keys, and the per-subject data. */
import type { Value } from '../fields.ts';
import type { FieldInfo } from '../query/catalog.ts';
import type { Prepared } from '../query/prepare.ts';
import { has, join, show, type Ctx, type Obj } from '../aggregate/ctx.ts';
import { buildAxis, type AxisBucket } from '../aggregate/dims.ts';
import type { Selection } from '../aggregate/protocol.ts';
import type { RequestError } from '../aggregate/types.ts';
import type { Excluded } from './types.ts';

const LEVEL_KINDS = new Set(['category', 'ordinal', 'flag']);

/** A required string key from a fixed list (`param`). */
export function oneOf<T extends string>(
  ctx: Ctx,
  x: Obj,
  key: string,
  allowed: readonly T[],
): T | null {
  if (!has(x, key)) return ctx.err('MISSING_KEY', key, `a request of this type needs ${key}`);
  const v = x[key];
  if (typeof v !== 'string' || !(allowed as readonly string[]).includes(v))
    return ctx.err('PARAM', key, `${key} is one of ${allowed.join(', ')}, got ${show(v)}`);
  return v as T;
}

/** A subject-level category, ordinal or flag (a `by` or a subgroup). */
export function levelField(ctx: Ctx, raw: unknown, path: string): FieldInfo | null {
  const f = ctx.field(raw, path);
  if (!f || !ctx.level(f, null, path)) return null;
  if (!LEVEL_KINDS.has(f.kind))
    return ctx.err('DIM_KIND', path, `${f.id} is a ${f.kind}: give a category, ordinal or flag`);
  return f;
}

/** An optional `by`. */
export function optionalBy(ctx: Ctx, x: Obj): FieldInfo | null | undefined {
  if (!has(x, 'by')) return null;
  return levelField(ctx, x['by'], 'by') ?? undefined;
}

/** A level of field `f`, not missing: a listed value, "Y" / "N" for a flag, any string for an
 * open category. */
export function levelValue(ctx: Ctx, raw: unknown, f: FieldInfo, path: string): Value | undefined {
  const bad = () => {
    ctx.err('REFERENCE', path, `${show(raw)} is not a level of ${f.id}`);
    return undefined;
  };
  if (f.kind === 'flag') return raw === 'Y' || raw === 'N' ? raw : bad();
  const okType =
    f.type === 'number' ? typeof raw === 'number' && Number.isFinite(raw) : typeof raw === 'string';
  if (!okType || (f.rank && !f.rank.has(raw as Value))) return bad();
  return raw as Value;
}

/** A required boolean key (`stratified`), or an optional one with a default (`reverse`). */
export function bool(ctx: Ctx, x: Obj, key: string, fallback?: boolean): boolean | null {
  if (!has(x, key)) {
    if (fallback !== undefined) return fallback;
    return ctx.err('MISSING_KEY', key, `a request of this type needs ${key} (true or false)`);
  }
  const v = x[key];
  if (typeof v !== 'boolean') return ctx.err('OPTION', key, `${key} is true or false`);
  return v;
}

/** The levels of a field over some subjects: buckets in registry order (listed values, then
 * values outside the list, then missing) and the bucket of each subject. */
export function levelsOf(
  f: FieldInfo,
  prepared: Prepared,
  subjects: readonly number[],
): { buckets: AxisBucket[]; of: Int32Array } | RequestError {
  const col = prepared.subjectColumns.get(f.id) ?? [];
  const r = buildAxis(
    { t: 'value', f, level: 'subject', empty: true, missing: true },
    subjects.map((s) => col[s]),
  );
  if ('code' in r) return { code: r.code, path: '', message: r.message };
  const of = new Int32Array(subjects.length);
  subjects.forEach((s, i) => (of[i] = r.axis.index(col[s])));
  return { buckets: r.axis.buckets, of };
}

/** The record of one parameter per group subject, in subject (ADSL) order. */
export interface TteData {
  subjects: number[];
  time: number[];
  event: (0 | 1)[];
  excluded: Excluded;
}

/** ADTTE records of `param` for the group's subjects. The first record of a subject counts (the
 * data has one per subject and parameter). */
export function tteData(prepared: Prepared, param: string, sel: Selection): TteData {
  const t = prepared.tables.get('ADTTE');
  const at = new Int32Array(prepared.n).fill(-1);
  if (t) {
    const pc = t.columns.get('PARAMCD') ?? [];
    for (let r = 0; r < t.size; r++) {
      const s = t.subject[r]!;
      if (s >= 0 && sel.mask[s] && at[s] === -1 && pc[r] === param) at[s] = r;
    }
  }
  const aval = t?.columns.get('AVAL') ?? [];
  const cnsr = t?.columns.get('CNSR') ?? [];
  const out: TteData = { subjects: [], time: [], event: [], excluded: { noRecord: 0, invalid: 0 } };
  for (let s = 0; s < prepared.n; s++) {
    if (!sel.mask[s]) continue;
    const r = at[s]!;
    if (r < 0) {
      out.excluded.noRecord++;
      continue;
    }
    const v = aval[r];
    const c = cnsr[r];
    if (typeof v !== 'number' || !(v >= 0) || (c !== 0 && c !== 1)) {
      out.excluded.invalid++;
      continue;
    }
    out.subjects.push(s);
    out.time.push(v);
    out.event.push(c === 0 ? 1 : 0);
  }
  return out;
}

/** The two non-missing levels of `by` and the reference among them, or the comparison status. */
export function twoArms(
  buckets: readonly AxisBucket[],
  present: readonly number[],
  reference: Value,
): { status: 'ok'; ref: number; other: number } | { status: 'levels' | 'reference' } {
  const arms = present.filter((b) => buckets[b]!.role !== 'missing');
  if (arms.length !== 2) return { status: 'levels' };
  const ref = arms.find((b) => buckets[b]!.key === reference);
  if (ref === undefined) return { status: 'reference' };
  return { status: 'ok', ref, other: arms[0] === ref ? arms[1]! : arms[0]! };
}

export const tooMany = (path: string, n: number, max: number, what: string) => ({
  ok: false as const,
  errors: [{ code: 'TOO_MANY_BUCKETS' as const, path, message: `${n} ${what}; at most ${max}` }],
});

export { join };
