/**
 * The inputs of the analysis page's reference values (scripts/reference/page_reference.py): the
 * published seed's subjects as plain columns, without subject ids, so that established libraries
 * can recompute every number the analysis page shows from the same data, independently of the
 * engine. Everything is synthetic.
 *
 * - `screened`: every ADSL subject (screen failures included): the CONSORT variables.
 * - `itt`: the ITT subjects: the arm, the strata, the subgroup and baseline variables, and per
 *   endpoint the time (days) and event (1) or censoring (0), null without a record.
 * - `levels`: the registry's order of the values of each variable (the page lists levels in it).
 *
 * scripts/reference/make-page-inputs.ts writes this to page-inputs.json; a test checks that the
 * file is current.
 */
import { FIELDS } from '../../src/engine/fields.ts';
import type { Row } from '../../src/pipeline/adam/types.ts';
import { PUBLISHED_SEED, runPipeline } from '../../src/pipeline/index.ts';

export const CONSORT_VARS = [
  'RANDFL',
  'ITTFL',
  'SAFFL',
  'RSEVALFL',
  'TRT01P',
  'TRT01A',
  'SCRFREAS',
  'EOTSTT',
  'DCTREAS',
  'EOSSTT',
  'DCSREAS',
] as const;
export const ITT_VARS = [
  'TRT01P',
  'STRAT1R',
  'STRAT2R',
  'STRAT3R',
  // forest subgroups (study-design §3)
  'AGEGR1',
  'SEX',
  'REGION1',
  'ECOGBL',
  'RASSTAT',
  'BRAFSTAT',
  'PRIMSIDE',
  'LIVMETFL',
  'METORGGR',
  'CHEMOBB',
  'BIOLCAT',
  'PRADJFL',
  // Table 1 (data-spec §2.1 V2) not listed above
  'AGE',
  'RACE',
  'ETHNIC',
  'PRIMSITE',
  'STAGEDX',
  'SYNMETFL',
  'BIOLOGIC',
  'BSLD',
] as const;
export const ENDPOINTS = ['PFS', 'OS', 'DOR'] as const;

type Cell = string | number | null;
export interface PageInputs {
  note: string;
  seed: number;
  screened: Record<string, Cell[]>;
  itt: Record<string, Cell[]>;
  tte: Record<string, { time: (number | null)[]; event: (0 | 1 | null)[] }>;
  levels: Record<string, Cell[]>;
  /** Flags whose "no" is null (Y / null): null counts as N, never missing. */
  yNullFlags: string[];
}

export function buildPageInputs(): PageInputs {
  const { adam } = runPipeline(PUBLISHED_SEED);
  const adsl = adam.datasets['ADSL']!;
  const col = (rows: Row[], v: string): Cell[] =>
    rows.map((r) => {
      const x = r[v];
      return x === undefined || x === null ? null : (x as string | number);
    });
  const screened = Object.fromEntries(CONSORT_VARS.map((v) => [v, col(adsl, v)]));
  const ittRows = adsl.filter((r) => r['ITTFL'] === 'Y');
  const itt = Object.fromEntries(ITT_VARS.map((v) => [v, col(ittRows, v)]));
  const tte: PageInputs['tte'] = {};
  for (const p of ENDPOINTS) {
    const rec = new Map<unknown, Row>();
    for (const r of adam.datasets['ADTTE']!)
      if (r['PARAMCD'] === p && !rec.has(r['USUBJID'])) rec.set(r['USUBJID'], r);
    const rows = ittRows.map((s) => rec.get(s['USUBJID']));
    tte[p] = {
      time: rows.map((r) => (r ? (r['AVAL'] as number) : null)),
      event: rows.map((r) => (r ? (r['CNSR'] === 0 ? 1 : 0) : null)),
    };
  }
  const levels: Record<string, Cell[]> = {};
  const yNullFlags: string[] = [];
  for (const f of FIELDS.fields) {
    if (f.dataset !== 'ADSL') continue;
    const v = f.variable;
    if (
      !(ITT_VARS as readonly string[]).includes(v) &&
      !(CONSORT_VARS as readonly string[]).includes(v)
    )
      continue;
    if (f.kind === 'flag') {
      levels[v] = ['Y', 'N'];
      if ((f.no ?? null) === null) yNullFlags.push(v);
    } else if (f.values) levels[v] = [...f.values] as Cell[];
  }
  return {
    note: 'Synthetic data: the published seed of this repository, no subject ids. No real patient data.',
    seed: PUBLISHED_SEED,
    screened,
    itt,
    tte,
    levels,
    yNullFlags,
  };
}
