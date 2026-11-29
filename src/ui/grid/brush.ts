/**
 * From a selection of header buckets to a condition (docs/request-protocol.md §1). Pure. The
 * input is the engine's buckets (keys and bounds, ./distribution.ts) and the selected keys; the
 * bounds are taken from the buckets as the engine returned them, never computed again.
 *
 * The result has the shape of the engine's `bucketCondition` (§2.6): an `and` of the leaves of
 * the selection, so one bucket gives exactly the condition the engine gives for its key. With V
 * the leaves of the selected values:
 * - values only: `{ and: V }`; the missing bucket only: `{ and: [isMissing] }`;
 * - values and the missing bucket: `{ or: [{ and: V }, isMissing] }`;
 * - a field of a record-level dataset: the condition X above becomes
 *   `{ and: [{ exists: dataset, where: X }] }`.
 * V is, by kind: category / ordinal `in [values]` (in bucket order); flag `is "Y"` / `is "N"`,
 * both of a Y / N flag `notMissing`; number (adjacent bins) `between { min: first min }` and
 * `lt last max`; date (adjacent periods) `between { min: first from, max: last to }`.
 * Selecting every bucket (missing included) gives no condition, and nor does selecting both
 * values of a flag that writes "no" as null (it has no missing bucket).
 */
import type { Key } from '../../engine/aggregate/index.ts';
import { FIELDS } from '../../engine/fields.ts';
import type { DistBucket } from './distribution.ts';

/**
 * The record-level dataset of a registered field, or null for a subject-level one (ADSL), read
 * from the field registry: never from the table a column is shown on, since an ADSL field joined
 * onto a record-level table is still subject-level.
 */
export function recordDataset(field: string): string | null {
  const d = FIELDS.fields.find((f) => f.id === field)?.dataset ?? null;
  return d === null || d === 'ADSL' ? null : d;
}

export interface BrushField {
  /** Registry id: `ADSL.AGE`, `ADAE.ATOXGRN`. */
  id: string;
  kind: string;
  /** The record-level dataset of the field, or null for a subject-level (ADSL) field. */
  dataset: string | null;
}

export type BrushResult =
  | { ok: true; condition: unknown }
  | {
      ok: false;
      /** none: nothing selected; all: every bucket; gap: number or date bins that are not
       * adjacent; bucket: a key that is not a bucket. */
      reason: 'none' | 'all' | 'gap' | 'bucket';
    };

const sameKey = (a: Key, b: Key) => a === b;

/** The condition of a selection, or why there is none. */
export function brushCondition(
  field: BrushField,
  buckets: readonly DistBucket[],
  selected: readonly Key[],
): BrushResult {
  const f = field.id;
  const picked: number[] = [];
  for (const k of selected) {
    const i = buckets.findIndex((b) => sameKey(b.key, k));
    if (i < 0) return { ok: false, reason: 'bucket' };
    if (!picked.includes(i)) picked.push(i);
  }
  if (picked.length === 0) return { ok: false, reason: 'none' };
  if (picked.length === buckets.length) return { ok: false, reason: 'all' };
  picked.sort((a, b) => a - b);
  const missing = picked.some((i) => buckets[i]!.key === null);
  const vals = picked.filter((i) => buckets[i]!.key !== null).map((i) => buckets[i]!);

  let leaves: unknown[] = [];
  if (vals.length) {
    if (field.kind === 'number' || field.kind === 'date') {
      const idx = vals.map((b) => buckets.indexOf(b));
      if (idx.some((x, j) => j > 0 && x !== idx[j - 1]! + 1)) return { ok: false, reason: 'gap' };
      const first = vals[0]!;
      const last = vals[vals.length - 1]!;
      leaves =
        field.kind === 'number'
          ? [
              { field: f, op: 'between', value: { min: first.min } },
              { field: f, op: 'lt', value: last.max },
            ]
          : [{ field: f, op: 'between', value: { min: first.from, max: last.to } }];
    } else if (field.kind === 'flag') {
      leaves =
        vals.length === 1
          ? [{ field: f, op: 'is', value: vals[0]!.key }]
          : [{ field: f, op: 'notMissing' }];
    } else leaves = [{ field: f, op: 'in', value: vals.map((b) => b.key) }];
  }
  const inner = !vals.length
    ? { and: [{ field: f, op: 'isMissing' }] }
    : missing
      ? { or: [{ and: leaves }, { field: f, op: 'isMissing' }] }
      : { and: leaves };
  return {
    ok: true,
    condition: field.dataset ? { and: [{ exists: field.dataset, where: inner }] } : inner,
  };
}
