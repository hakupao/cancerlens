/**
 * The engine in the test process: the published seed generated once per worker, and requests run
 * on it directly, so the numbers the site shows can be compared with the engine's own.
 */
import { run, type RunResult } from '../src/engine/aggregate/index.ts';
import { prepare, type Prepared } from '../src/engine/query/index.ts';
import { PUBLISHED_SEED, runPipeline } from '../src/pipeline/index.ts';

let P: Prepared | null = null;
export const ITT = { v: 1, population: 'ITT', where: { and: [] } };
export const RAS_WILD_LEFT = {
  v: 1,
  population: 'ITT',
  where: {
    and: [
      { field: 'ADSL.RASSTAT', op: 'in', value: ['WILD-TYPE'] },
      { field: 'ADSL.PRIMSIDE', op: 'in', value: ['LEFT'] },
    ],
  },
};

/** The published seed, prepared once per worker. */
export const preparedData = (): Prepared => (P ??= prepare(runPipeline(PUBLISHED_SEED).adam));

/** Run one request (body without group) with a group on the published seed. */
export function engine<T = Exclude<RunResult, { ok: false }>>(
  body: Record<string, unknown>,
  group: unknown = ITT,
): T {
  P ??= prepare(runPipeline(PUBLISHED_SEED).adam);
  const r = run(P, { ...body, group });
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return r as T;
}
