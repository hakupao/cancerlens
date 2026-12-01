/**
 * The denominators of a rate by two subject-level dimensions: a record-level source counted in
 * patients by two subject-level fields draws, for each combination, the patients with a record
 * over **all** the patients of that combination. The engine gives each bucket's `total` (one
 * dimension's category, whatever the other), not the combination's; the combination's patients
 * are the same `by` counted on ADSL for the same group (docs/request-protocol.md §2.2: a share
 * among the subjects of a category). Pure: one more `run`, nothing else.
 */
import { run } from '../../engine/aggregate/index.ts';
import { FIELDS } from '../../engine/fields.ts';
import type { Prepared } from '../../engine/query/index.ts';

const SUBJECT_LEVEL = new Set([
  ...FIELDS.fields.filter((f) => f.dataset === FIELDS.subjects.dataset).map((f) => f.id),
  ...FIELDS.derived.map((f) => f.id),
]);
const isObj = (x: unknown): x is Record<string, unknown> =>
  typeof x === 'object' && x !== null && !Array.isArray(x);

/** The patients of each combination (cell key as JSON), or null when the request is not such a
 * rate (or the count cannot be made). */
export function jointCounts(prepared: Prepared, request: unknown): Map<string, number> | null {
  if (!isObj(request) || request['type'] !== 'aggregate') return null;
  if (request['source'] === FIELDS.subjects.dataset) return null;
  const metric = request['metric'];
  if (!isObj(metric) || metric['count'] !== 'subjects') return null;
  const by = request['by'];
  if (!Array.isArray(by) || by.length !== 2) return null;
  if (!by.every((d) => isObj(d) && SUBJECT_LEVEL.has(d['field'] as string))) return null;
  const adsl: Record<string, unknown> = {};
  for (const k of Object.keys(request)) if (k !== 'where') adsl[k] = request[k];
  adsl['source'] = FIELDS.subjects.dataset;
  const r = run(prepared, adsl);
  if (!r.ok || r.type !== 'aggregate') return null;
  return new Map(r.cells.map((c) => [JSON.stringify(c.key), Number(c.value)]));
}
