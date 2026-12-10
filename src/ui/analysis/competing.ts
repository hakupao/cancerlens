/**
 * The data of the analysis page's two further analyses, run in the browser on the ADaM rows of
 * the current group's subjects by the engine (`engine/analysis/competing.ts`; no request type,
 * as the waterfall; docs/statistical-methods.md §8–§9):
 *
 * - **Competing risks** (`cifRun`): CIF-A (progression; death without documented progression
 *   competing) or CIF-B (death of a chosen cause; deaths of other causes competing), per planned
 *   arm, with Gray's test stratified as the comparison of the arms; and the times of the table
 *   view, every 3 months as the KM risk table.
 * - **ORV-BM1 cut-point** (`cutRun`): the 13 cuts P20 … P80 of the group's ITT patients with a
 *   value, computed once per group so that the slider only picks a row.
 *
 * `cifAt` reads a curve at a time as the step function it is. Pure.
 */
import {
  competingRisks,
  cutpointRun,
  type Cif,
  type CompetingResult,
  type CutpointResult,
  type CutRow,
} from '../../engine/analysis/competing.ts';
import { DAYS_PER_MONTH } from '../../engine/analysis/types.ts';
import type { Row } from '../../pipeline/adam/types.ts';
import { CIF_CAUSE, type CifChoice } from './address.ts';

export interface Sets {
  adsl: readonly Row[];
  adtte: readonly Row[];
}

export interface CifRun extends CompetingResult {
  choice: CifChoice;
  /** Every 3 months from 0 through the last time (days), as the KM risk table. */
  times: number[];
}

export type CutRun = CutpointResult;

/** The competing-risk analysis of the group's subjects. */
export function cifRun(sets: Sets, subjects: ReadonlySet<string>, choice: CifChoice): CifRun {
  const r = competingRisks(
    sets.adtte,
    sets.adsl,
    subjects,
    choice === 'pfs' ? null : CIF_CAUSE[choice],
  );
  const last = Math.max(0, ...r.arms.flatMap((a) => a.cif.rows.map((x) => x.t)));
  const times: number[] = [];
  for (let k = 0; r.n > 0 && k * 3 * DAYS_PER_MONTH <= last; k++)
    times.push(k * 3 * DAYS_PER_MONTH);
  return { ...r, choice, times };
}

/** The cut-point analysis of the group's ITT patients with a value; null when none has one. */
export const cutRun = (sets: Sets, subjects: ReadonlySet<string>): CutRun | null =>
  cutpointRun(sets.adtte, sets.adsl, subjects);

export interface CifPoint {
  /** F(t) from the last row at or before t (0 before the first row). */
  cif: number;
  lower: number | null;
  upper: number | null;
  /** Subjects with time >= t: the first row at or after t (0 after the last). */
  atRisk: number;
}

/** The curve read at a time: a step function, no interpolation. */
export function cifAt(c: Cif, t: number): CifPoint {
  let before = -1;
  while (before + 1 < c.rows.length && c.rows[before + 1]!.t <= t) before++;
  const at = c.rows.find((r) => r.t >= t);
  const r = before >= 0 ? c.rows[before]! : null;
  return {
    cif: r ? r.cif : 0,
    lower: r ? r.lower : null,
    upper: r ? r.upper : null,
    atRisk: at ? at.nRisk : 0,
  };
}

/** The row of a percentile. */
export const cutRow = (run: CutRun, percent: number): CutRow =>
  run.rows.find((r) => r.percent === percent) ?? run.rows[0]!;
