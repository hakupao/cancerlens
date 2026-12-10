import type { Course } from './course.ts';
import { exp, ln } from './math.ts';
import type { Randomized } from './population.ts';
import type { Rng } from './rng.ts';

// ORV-BM1, a fictional serum protein (data-spec §3 F21; study-design §5.2 and §6 revision 7). Design values.
const MEDIAN = 100; // U/mL
const LOG_SD = 0.5;
const RHO = 0.2;
const NOT_DONE = 0.04;
const EULER_GAMMA = 0.5772156649015329;
const GUMBEL_SD = Math.PI / Math.sqrt(6);

export interface Biomarker {
  /** U/mL before rounding; null when the test was not done. */
  value: number | null;
}

/**
 * The screening ORV-BM1 value of one randomized subject. Three draws from a stream of its own
 * ("biomarker"), the same for every subject: u, eps, not-done. The value is log-normal around
 * the median. In the KVR-3318 arm its log shares a Gaussian copula (rho 0.2) with the subject's
 * own latent progression time P: W = k ln(P / scale) is standard Gumbel (minimum) because
 * (P / scale)^k is Exp(1). In the control arm W comes from u, with the same distribution and no
 * link to the outcome. So the marker is predictive and not prognostic, both arms have the same
 * marginal distribution, and no survival draw is repeated or changed.
 */
export function drawBiomarker(root: Rng, s: Randomized, course: Course): Biomarker {
  const b = root.fork('biomarker').fork(s.index);
  const u = b.next();
  const eps = b.normal(0, 1);
  const notDone = b.chance(NOT_DONE);
  if (notDone) return { value: null };
  const { progressionMonths: p, progressionScale: scale, progressionShape: k } = course.latent;
  const W = s.arm === 'KVR' ? k * ln(p / scale) : ln(-ln(1 - u));
  const z = (W + EULER_GAMMA) / GUMBEL_SD;
  const S = RHO * z + Math.sqrt(1 - RHO * RHO) * eps;
  return { value: MEDIAN * exp(LOG_SD * S) };
}
