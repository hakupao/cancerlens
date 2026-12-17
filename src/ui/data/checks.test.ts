import { describe, expect, it } from 'vitest';
import { hashOf, PUBLISHED_SEED, runConformance, runPipeline } from '../../pipeline/index.ts';
import {
  RWD_PUBLISHED_SEED,
  runRwd,
  runRwdConformance,
  rwdFingerprints,
  visitIndex,
} from '../../pipeline/rwd/index.ts';

/**
 * Since Step 55a each data worker posts the data first and only then runs the conformance rules
 * and the fingerprints on the same objects (pipeline.worker.ts, rwd.worker.ts). That is sound only
 * if the rules leave the data as it was: the fingerprints after the rules must be the ones before
 * them. For the cohort, the visit arrays are moved to the page before the checks: the checks
 * must not need them.
 */
describe('the checks do not change the data they check', () => {
  it('trial: each layer fingerprint is the same before and after runConformance', () => {
    const data = runPipeline(PUBLISHED_SEED);
    const fp = () => ({
      cdash: hashOf(data.cdash),
      sdtm: hashOf(data.sdtm),
      adam: hashOf(data.adam),
    });
    const before = fp();
    runConformance(data);
    expect(fp()).toEqual(before);
  }, 120_000);

  it('cohort: the fingerprints are the same before and after runRwdConformance, with the visit arrays moved away', () => {
    const data = runRwd(RWD_PUBLISHED_SEED);
    const before = rwdFingerprints(data);
    const visits = visitIndex(data.cdm);
    // as postMessage(…, transfer) does: the arrays' buffers are detached here
    structuredClone(visits, {
      transfer: [visits.offsets.buffer, visits.days.buffer, visits.kinds.buffer],
    });
    expect(visits.days.length).toBe(0);
    runRwdConformance(data);
    expect(rwdFingerprints(data)).toEqual(before);
  }, 180_000);
});
