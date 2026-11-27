/**
 * The inputs of the statistics reference (scripts/reference/): survival data of seeds 1-3 and of
 * the published seed from this repository's pipeline, small hand-made datasets for the edge cases, contingency tables,
 * samples and distribution points. Everything is synthetic; no subject id is written out.
 * scripts/reference/make-inputs.ts writes this to inputs.json; a test checks the file is current.
 */
import { PUBLISHED_SEED, runPipeline } from '../../src/pipeline/index.ts';
import type { Row } from '../../src/pipeline/adam/types.ts';

export interface SurvivalInput {
  id: string;
  time: number[];
  event: (0 | 1)[];
  /** Integer group labels (0 = control, 1 = experimental arm for the trial data). */
  group: number[];
  strata: string[];
  /** The reference fits Cox models only where the estimate exists. */
  cox: boolean;
}

export interface ReferenceInputs {
  note: string;
  survival: SurvivalInput[];
  proportions: { x: number; n: number }[];
  differences: { x1: number; n1: number; x2: number; n2: number }[];
  chisq: number[][][];
  fisher: number[][][];
  samples: { id: string; a: number[]; b: number[] }[];
  dist: {
    normal: number[];
    normalQuantile: number[];
    chisq: [number, number][];
    t: [number, number][];
    beta: [number, number, number][];
    betaInv: [number, number, number][];
  };
}

const CONTROL = 'Chemotherapy + Biologic';

function trial(seed: number) {
  const { adam } = runPipeline(seed);
  const adsl = new Map<unknown, Row>(adam.datasets['ADSL']!.map((r) => [r['USUBJID'], r]));
  const tte = (param: string): SurvivalInput => {
    const rows = adam.datasets['ADTTE']!.filter((r) => r['PARAMCD'] === param);
    return {
      id: `seed${seed}-${param}`,
      time: rows.map((r) => r['AVAL'] as number),
      event: rows.map((r) => (r['CNSR'] === 0 ? 1 : 0)),
      group: rows.map((r) => (adsl.get(r['USUBJID'])!['TRT01P'] === CONTROL ? 0 : 1)),
      strata: rows.map((r) => [r['STRAT1R'], r['STRAT2R'], r['STRAT3R']].join('/')),
      cox: true,
    };
  };
  const itt = adam.datasets['ADSL']!.filter((r) => r['ITTFL'] === 'Y');
  const rseval = itt.filter((r) => r['RSEVALFL'] === 'Y');
  const bor = new Map<unknown, unknown>();
  for (const r of adam.datasets['ADRS']!)
    if (r['PARAMCD'] === 'BOR') bor.set(r['USUBJID'], r['AVALC']);
  const orr = (arm: boolean) => {
    const s = rseval.filter((r) => (r['TRT01P'] !== CONTROL) === arm);
    const x = s.filter((r) => bor.get(r['USUBJID']) === 'CR' || bor.get(r['USUBJID']) === 'PR');
    return { x: x.length, n: s.length };
  };
  const pfs = tte('PFS');
  // Three groups: the region of each PFS record.
  const regions = ['NORTH AMERICA', 'EUROPE', 'ASIA-PACIFIC'];
  const pfsRows = adam.datasets['ADTTE']!.filter((r) => r['PARAMCD'] === 'PFS');
  const byRegion: SurvivalInput = {
    ...pfs,
    id: `seed${seed}-PFS-region`,
    group: pfsRows.map((r) => regions.indexOf(adsl.get(r['USUBJID'])!['REGION1'] as string)),
    cox: false,
  };
  const arm = (r: Row) => (r['TRT01P'] === CONTROL ? 0 : 1);
  const tab = (v: string, levels: unknown[]) =>
    levels.map((l) => [1, 0].map((a) => itt.filter((r) => arm(r) === a && r[v] === l).length));
  const num = (v: string, a: number) =>
    itt.filter((r) => arm(r) === a && typeof r[v] === 'number').map((r) => r[v] as number);
  return {
    survival: [pfs, tte('OS'), byRegion],
    orr: [orr(true), orr(false)],
    chisq: [tab('SEX', ['F', 'M']), tab('REGION1', regions), tab('ECOGBL', [0, 1])],
    fisher: [tab('BRAFSTAT', ['WILD-TYPE', 'MUTANT']), tab('MSISTAT', ['MSI-H', 'MSS'])],
    samples: [
      { id: `seed${seed}-AGE`, a: num('AGE', 1), b: num('AGE', 0) },
      { id: `seed${seed}-BSLD`, a: num('BSLD', 1), b: num('BSLD', 0) },
    ],
  };
}

/** A small dataset written out by hand: [time, event, group, stratum] per subject. */
const hand = (id: string, rows: [number, 0 | 1, number, string][], cox = true): SurvivalInput => ({
  id,
  time: rows.map((r) => r[0]),
  event: rows.map((r) => r[1]),
  group: rows.map((r) => r[2]),
  strata: rows.map((r) => r[3]),
  cox,
});

/** Deterministic made-up data with heavy ties: 60 subjects on 6 distinct times. */
function tied(): SurvivalInput {
  const rows: [number, 0 | 1, number, string][] = [];
  for (let i = 0; i < 60; i++)
    rows.push([
      [3, 5, 5, 8, 12, 12, 20][i % 7]! + (i % 5 === 0 ? 1 : 0),
      i % 4 === 3 ? 0 : 1,
      i % 3 === 0 ? 1 : 0,
      i % 2 === 0 ? 'A' : 'B',
    ]);
  return hand('hand-ties', rows);
}

export function buildInputs(): ReferenceInputs {
  const seeds = [1, 2, 3, PUBLISHED_SEED].map(trial);
  const survival: SurvivalInput[] = [
    ...seeds.flatMap((s) => s.survival),
    tied(),
    // Stratum B has only group 1; stratum A both.
    hand('hand-one-group-stratum', [
      [2, 1, 0, 'A'],
      [4, 1, 1, 'A'],
      [5, 0, 0, 'A'],
      [6, 1, 1, 'A'],
      [7, 1, 0, 'A'],
      [3, 1, 1, 'B'],
      [8, 0, 1, 'B'],
      [9, 1, 1, 'B'],
    ]),
    // Group 1 has no event: monotone likelihood (no Cox reference).
    hand(
      'hand-no-events-in-group',
      [
        [2, 1, 0, 'A'],
        [3, 1, 0, 'A'],
        [4, 0, 1, 'A'],
        [5, 1, 0, 'A'],
        [6, 0, 1, 'A'],
        [7, 0, 1, 'A'],
      ],
      false,
    ),
    hand(
      'hand-all-censored',
      [
        [1, 0, 0, 'A'],
        [2, 0, 1, 'A'],
        [3, 0, 0, 'A'],
        [4, 0, 1, 'A'],
      ],
      false,
    ),
    hand('hand-n1', [[5, 1, 0, 'A']], false),
    hand(
      'hand-n2',
      [
        [5, 1, 0, 'A'],
        [7, 1, 1, 'A'],
      ],
      false,
    ),
    hand('hand-same-day', [
      [10, 1, 0, 'A'],
      [10, 1, 1, 'A'],
      [10, 1, 0, 'A'],
      [10, 1, 1, 'A'],
      [10, 0, 0, 'A'],
      [10, 1, 1, 'A'],
    ]),
    // An event and a censoring at the same time (t = 4, 6); S reaches exactly 0.5 in group 0.
    hand('hand-event-censor-tie', [
      [1, 1, 0, 'A'],
      [2, 1, 0, 'A'],
      [4, 1, 0, 'A'],
      [4, 0, 0, 'A'],
      [6, 1, 0, 'A'],
      [8, 0, 0, 'A'],
      [2, 1, 1, 'A'],
      [4, 0, 1, 'A'],
      [6, 1, 1, 'A'],
      [6, 0, 1, 'A'],
      [9, 1, 1, 'A'],
      [11, 0, 1, 'A'],
    ]),
  ];
  return {
    note: `Synthetic data: seeds 1-3 and ${PUBLISHED_SEED} of this repository and hand-made datasets. No real patient data.`,
    survival,
    proportions: [
      ...seeds.flatMap((s) => s.orr),
      { x: 0, n: 1 },
      { x: 1, n: 1 },
      { x: 0, n: 25 },
      { x: 25, n: 25 },
      { x: 1, n: 2 },
      { x: 3, n: 17 },
      { x: 499, n: 1000 },
    ],
    differences: [
      ...seeds.map((s) => ({ x1: s.orr[0]!.x, n1: s.orr[0]!.n, x2: s.orr[1]!.x, n2: s.orr[1]!.n })),
      { x1: 0, n1: 10, x2: 3, n2: 12 },
      { x1: 7, n1: 7, x2: 2, n2: 9 },
    ],
    chisq: [
      ...seeds.flatMap((s) => s.chisq),
      [
        [3, 1],
        [1, 3],
      ],
      [
        [12, 5, 7],
        [3, 9, 2],
        [4, 4, 10],
      ],
      [
        [1, 0],
        [0, 1],
      ],
    ],
    fisher: [
      ...seeds.flatMap((s) => s.fisher),
      [
        [3, 1],
        [1, 3],
      ],
      [
        [0, 5],
        [5, 0],
      ],
      [
        [10, 2],
        [3, 15],
      ],
      [
        [2, 2],
        [2, 2],
      ],
      [
        [7, 0],
        [0, 0],
      ],
    ],
    samples: [
      ...seeds.flatMap((s) => s.samples),
      { id: 'hand-ties', a: [1, 2, 2, 3, 3, 3, 5], b: [2, 3, 3, 4, 4, 6, 6, 6] },
      { id: 'hand-small', a: [4.2, 5.1, 3.3], b: [6.0, 5.5, 7.1, 6.6] },
      { id: 'hand-near-null', a: [1, 2, 3, 4], b: [1.5, 2.5, 3.5, 3.5] },
    ],
    dist: {
      normal: [
        -8, -3, -1.959963984540054, -0.5, 0, 0.1, 1, 1.959963984540054, 2.5, 5, 7, 8, 10, 15, 20,
        30, 37,
      ],
      normalQuantile: [
        1e-300,
        1e-100,
        1e-12,
        1e-6,
        0.001,
        0.025,
        0.1,
        0.5,
        0.75,
        0.975,
        0.999,
        1 - 1e-9,
      ],
      chisq: [
        [0.001, 1],
        [0.5, 1],
        [3.841458820694124, 1],
        [10, 1],
        [50, 1],
        [100, 1],
        [400, 1],
        [1, 2],
        [7, 2],
        [60, 2],
        [3, 3],
        [30, 3],
        [10, 5],
        [100, 10],
        [0.2, 0.5],
        [25, 7.5],
      ],
      t: [
        [0.5, 1],
        [2, 1],
        [1000, 1],
        [2.2, 3.4],
        [-1.5, 5],
        [3, 10],
        [10, 10],
        [40, 10],
        [1.96, 100],
        [6, 200],
        [0.01, 30],
      ],
      beta: [
        [0.3, 2, 5],
        [0.01, 1, 465],
        [0.5, 0.5, 0.5],
        [0.999, 30, 2],
        [0.2, 150, 300],
        [0.6, 233, 120],
        [1e-5, 3, 50],
        [0.9, 0.5, 40],
      ],
      betaInv: [
        [0.025, 1, 25],
        [0.025, 3, 15],
        [0.025, 148, 86],
        [0.975, 149, 85],
        [0.025, 499, 502],
        [1e-12, 4, 10],
        [0.5, 0.5, 0.5],
        [0.999, 2, 300],
      ],
    },
  };
}
