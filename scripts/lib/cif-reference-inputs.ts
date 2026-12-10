/**
 * The inputs of the competing-risk and cut-point reference (scripts/reference/cif_reference.py):
 * the CIF-A and CIF-B codings of seeds 1-3 and of the published seed, small hand-made datasets for
 * the edge cases, and the published seed's ORV-BM1 cut-point data. Everything is synthetic; no
 * subject id is written out. scripts/reference/make-cif-inputs.ts writes this to cif-inputs.json;
 * a test checks the file is current.
 */
import { cifA, cifB, cutpointData, DEATH_CAUSES } from '../../src/engine/index.ts';
import { PUBLISHED_SEED, runPipeline } from '../../src/pipeline/index.ts';
import EXTRA from './cif-extra-datasets.json' with { type: 'json' };

export interface CifInput {
  id: string;
  time: number[];
  /** 0 = censored, 1, 2, ... = the cause. */
  status: number[];
  /** Integer group labels (0 = reference, 1 = experimental arm for the trial data). */
  group: number[];
  strata: string[];
  /** The cause of interest; every other positive status is a competing event. */
  cause: number;
}

export interface CutpointInput {
  id: string;
  /** ORV-BM1 (U/mL) of the ITT subjects with a value, in ADSL order. */
  value: number[];
  /** PFS days and event (1 = CNSR 0). */
  time: number[];
  event: (0 | 1)[];
  /** 1 = experimental arm, 0 = reference. */
  arm: (0 | 1)[];
  /** The percentiles of the cut. */
  percents: number[];
}

export interface CifReferenceInputs {
  note: string;
  cif: CifInput[];
  cutpoint: CutpointInput[];
}

const PERCENTS = Array.from({ length: 13 }, (_, i) => 20 + 5 * i);

function trial(seed: number): { cif: CifInput[]; cutpoint: CutpointInput } {
  const { adam } = runPipeline(seed);
  const adtte = adam.datasets['ADTTE']!;
  const adsl = adam.datasets['ADSL']!;
  const strata = new Map<unknown, string>(
    adsl.map((r) => [r['USUBJID'], [r['STRAT1R'], r['STRAT2R'], r['STRAT3R']].join('/')]),
  );
  const out = (id: string, d: ReturnType<typeof cifA>): CifInput => ({
    id: `seed${seed}-${id}`,
    time: d.time,
    status: d.status,
    group: d.arm,
    strata: d.usubjid.map((u) => strata.get(u)!),
    cause: 1,
  });
  const cif = [
    out('CIF-A', cifA(adtte)),
    ...DEATH_CAUSES.map((c) => out(`CIF-B-${c}`, cifB(adtte, adsl, c))),
  ];
  const c = cutpointData(adtte, adsl);
  return {
    cif,
    cutpoint: {
      id: `seed${seed}-ORVBM1-PFS`,
      value: c.value,
      time: c.time,
      event: c.event,
      arm: c.arm,
      percents: PERCENTS,
    },
  };
}

/** A small dataset written out by hand: [time, status, group, stratum] per subject. */
const hand = (id: string, rows: [number, number, number, string][], cause = 1): CifInput => ({
  id,
  time: rows.map((r) => r[0]),
  status: rows.map((r) => r[1]),
  group: rows.map((r) => r[2]),
  strata: rows.map((r) => r[3]),
  cause,
});

/** Deterministic made-up data with heavy ties across causes: 72 subjects on 7 distinct times,
 * three causes, three groups, two strata. */
function tied(): CifInput {
  const rows: [number, number, number, string][] = [];
  for (let i = 0; i < 72; i++)
    rows.push([
      [3, 5, 5, 8, 12, 12, 20][i % 7]! + (i % 5 === 0 ? 1 : 0),
      [1, 2, 0, 1, 3, 1, 2, 0, 1][i % 9]!,
      i % 3,
      i % 2 === 0 ? 'A' : 'B',
    ]);
  return hand('hand-ties', rows);
}

export function buildCifInputs(): CifReferenceInputs {
  const seeds = [1, 2, 3, PUBLISHED_SEED].map(trial);
  return {
    note: 'Synthetic data only (CancerLens). Competing-risk codings: status 0 censored, 1 the cause of interest, other positive codes competing; group 0 reference, 1 experimental arm.',
    cif: [
      ...seeds.flatMap((s) => s.cif),
      tied(),
      // Cause 2 is the cause of interest here.
      { ...tied(), id: 'hand-ties-cause2', cause: 2 },
      // No two events of different causes share a time (lifelines needs no jitter).
      hand('hand-no-cross-ties', [
        [1, 1, 0, 'A'],
        [2, 2, 0, 'A'],
        [3, 0, 0, 'A'],
        [4, 1, 0, 'B'],
        [4, 1, 1, 'B'],
        [5, 0, 1, 'A'],
        [6, 2, 1, 'A'],
        [7, 1, 1, 'B'],
        [8, 2, 0, 'B'],
        [9, 1, 1, 'A'],
        [10, 0, 0, 'A'],
        [11, 1, 0, 'B'],
      ]),
      // Group 1 never has the event of interest.
      hand('hand-no-events-in-group', [
        [2, 1, 0, 'A'],
        [3, 2, 1, 'A'],
        [4, 1, 0, 'A'],
        [5, 0, 1, 'A'],
        [6, 2, 1, 'A'],
        [7, 1, 0, 'A'],
        [8, 0, 1, 'A'],
      ]),
      // Every subject still at risk at the last time has an event then (variance 0 times inf).
      hand('hand-last-all-die', [
        [1, 1, 0, 'A'],
        [2, 0, 1, 'A'],
        [3, 2, 0, 'A'],
        [3, 1, 1, 'A'],
        [5, 1, 0, 'A'],
        [5, 2, 1, 'A'],
        [5, 1, 1, 'A'],
      ]),
      // Everything censored.
      hand('hand-all-censored', [
        [1, 0, 0, 'A'],
        [2, 0, 1, 'A'],
        [3, 0, 0, 'A'],
      ]),
      // Gray's test outside the data its tie corrections were matched on (cif-extra-datasets.json:
      // made-up data from an independent review; each entry says what it covers).
      ...EXTRA.map(({ id, time, status, group, strata, cause }) => ({
        id,
        time,
        status,
        group,
        strata,
        cause,
      })),
    ],
    cutpoint: seeds.map((s) => s.cutpoint),
  };
}
