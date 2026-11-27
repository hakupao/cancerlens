/**
 * From a cell back to a condition (§1 grammar), for drill-down and column brushing:
 * `group.where AND bucketCondition(request, key)` evaluates to exactly the cell's subjects.
 */
import { FIELDS, type Registry } from '../fields.ts';
import { form as conditionForm } from '../query/canonical.ts';
import { catalogOf } from '../query/catalog.ts';
import { compileGroup } from '../query/validate.ts';
import type { AggregateC } from './aggregate.ts';
import { keyCondition } from './dims.ts';
import { compileRequest, groupForm } from './run.ts';
import type { RequestError } from './types.ts';

export type BucketConditionResult =
  | {
      ok: true;
      /** The condition alone. */
      condition: unknown;
      /** The request's group with the condition added: `{ and: [group.where, condition] }`. */
      group: unknown;
    }
  | { ok: false; errors: RequestError[] };

const fail = (
  code: RequestError['code'],
  path: string,
  message: string,
): BucketConditionResult => ({
  ok: false,
  errors: [{ code, path, message }],
});

/**
 * The condition of one cell of an aggregate request: `key` is the cell's `key` (one entry per
 * dimension). With a record-level source the cell's records become one `exists` on the source,
 * holding the request's `where` and the record-level dimensions; subject-level dimensions stand
 * beside it. A key that no bucket of the request can have is a `BUCKET_KEY` error. If adding the
 * condition takes the group past the depth or size limits of §1.8, those errors are returned.
 * Never throws.
 */
export function bucketCondition(
  request: unknown,
  key: unknown,
  registry: Registry = FIELDS,
): BucketConditionResult {
  const cat = catalogOf(registry);
  const { errors, request: r } = compileRequest(request, cat);
  if (!r) return { ok: false, errors };
  if (r.type !== 'aggregate')
    return fail('REQUEST_TYPE', 'type', 'cells belong to aggregate requests');
  const c = r.body as AggregateC;
  try {
    if (!Array.isArray(key) || key.length !== c.dims.length)
      return fail('BUCKET_KEY', 'key', `a cell key is a list of ${c.dims.length} bucket keys`);
    const subject: unknown[] = [];
    const record: unknown[] = c.where ? [conditionForm(c.where)] : [];
    for (let i = 0; i < c.dims.length; i++) {
      const d = c.dims[i]!;
      const k: unknown = key[i];
      const cond = keyCondition(d, k);
      if ('error' in cond) return fail('BUCKET_KEY', `key[${i}]`, cond.error);
      (d.level === 'subject' ? subject : record).push(...cond.leaves);
    }
    const condition = {
      and: c.table === null ? subject : [...subject, { exists: c.table, where: { and: record } }],
    };
    const group = {
      ...groupForm(r.group),
      where: { and: [conditionForm(r.group.where), condition] },
    };
    const check = compileGroup(group, cat);
    if (!check.group)
      return {
        ok: false,
        errors: check.errors.map((e) => ({ ...e, path: e.path ? `group.${e.path}` : 'group' })),
      };
    return { ok: true, condition, group };
  } catch {
    return fail('UNREADABLE', 'key', 'the key could not be read (a property access threw)');
  }
}
