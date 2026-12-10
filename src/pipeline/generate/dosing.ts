import type { Course } from './course.ts';
import type { Randomized } from './population.ts';
import type { Rng } from './rng.ts';
import type { AdverseEvent } from './safety.ts';

// Dose delays (study-design §1.2, data-spec F12). Design choice: a grade 3-4 interruption delays
// the next dose by two cycles with this probability, otherwise by one.
const TWO_CYCLE_DELAY = 0.3;

/**
 * Dose delays after an interruption, by whole cycles: the cycle dates drawn in drawCourse are
 * grid slots, and every adverse event with action DRUG INTERRUPTED skips the first slot after
 * its onset that is not skipped yet (two slots for a grade 3-4 event with probability 0.3).
 * Delays add up, later cycles move with them, and the last slot is never skipped, so the first
 * and the last dose do not move: AE windows, safety follow-up and every ADaM date stay as they
 * were. Kept slots are renumbered CYCLE 1..n'. Draws come from a stream of their own
 * ("dosedelay"), so no earlier draw changes. Updates course.cycles in place.
 */
export function applyDoseDelays(
  root: Rng,
  s: Randomized,
  course: Course,
  aes: readonly AdverseEvent[],
): void {
  const slots = course.cycles;
  const n = slots.length;
  if (n === 0) return;
  const dd = root.fork('dosedelay').fork(s.index);
  const skip = new Set<number>();
  for (const a of aes) {
    if (a.action !== 'DRUG INTERRUPTED') continue;
    // drawn for every grade 3-4 interruption, before the slot is looked for
    const m = a.grade >= 3 && dd.chance(TWO_CYCLE_DELAY) ? 2 : 1;
    let k = slots.findIndex((d, i) => d > a.start && !skip.has(i));
    if (k < 0) continue;
    for (let j = 0; j < m; j += 1) {
      while (k < n && skip.has(k)) k += 1;
      if (k >= n - 1) break; // the last slot is the anchor of the last dose
      skip.add(k);
      k += 1;
    }
  }
  if (skip.size > 0) course.cycles = slots.filter((_, i) => !skip.has(i));
}
