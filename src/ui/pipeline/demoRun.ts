/**
 * What the demonstration worker computes (`demo.worker.ts` only posts it): pure functions of the
 * request, so the unit tests run the very code the worker runs.
 */
import { judgeSeed } from '../../engine/targets/index.ts';
import {
  detection,
  hashOf,
  injectDefects,
  PUBLISHED_SEED,
  runConformance,
  runPipeline,
} from '../../pipeline/index.ts';
import type { DemoResult, SeedResult } from './demo.ts';
import { INJECT_PER_KIND } from './demoConfig.ts';

const count = (t: Record<string, readonly unknown[]>) =>
  Object.values(t).reduce((a, r) => a + r.length, 0);

/** The dirty-data demonstration on the published data. */
export function inject(seed: number): DemoResult {
  const { data, injected } = injectDefects(runPipeline(PUBLISHED_SEED), {
    seed,
    perKind: INJECT_PER_KIND,
  });
  const result = runConformance(data);
  return { seed, injected, detection: detection(injected, result), totals: result.totals };
}

/** The whole chain for one seed, as the page shows it. */
export function chain(seed: number): SeedResult {
  const t0 = performance.now();
  const data = runPipeline(seed);
  const t1 = performance.now();
  const hashes = { cdash: hashOf(data.cdash), sdtm: hashOf(data.sdtm), adam: hashOf(data.adam) };
  const t2 = performance.now();
  const totals = runConformance(data).totals;
  const t3 = performance.now();
  const j = judgeSeed(data);
  const t4 = performance.now();
  const mode = j.comparison;
  return {
    seed,
    hashes,
    records: {
      cdash: count(data.cdash.forms),
      sdtm: count(data.sdtm.domains),
      adam: count(data.adam.datasets),
    },
    totals,
    judgement: {
      decision: j.decision,
      conformance: { pass: j.conformance.pass, rules: j.conformance.rules },
      targets: j.targets.map((x) => ({
        id: x.id,
        pass: x.pass[mode],
        ambiguous: x.ambiguous[mode],
      })),
      checks: j.checks.map((c) => ({
        id: c.id,
        target: c.target,
        include: c.include,
        value: c.value,
        rounded: c.rounded,
        reason: c.reason ?? null,
        pass: c.pass[mode],
        ambiguous: c.ambiguous[mode],
      })),
    },
    timing: { pipeline: t1 - t0, hash: t2 - t1, conformance: t3 - t2, judge: t4 - t3 },
  };
}
