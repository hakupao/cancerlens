/**
 * The numbers of the OSKELAN-RW cohort's search page (Step 44c), from its analysis datasets
 * (ANL) for the cohort's current group: the distributions (age by cancer, stage, marker status,
 * testing by year of advanced diagnosis, ECOG) and the treatment-line flow (line 1 → 2 → 3 by
 * regimen class, one cancer at a time). Pure: no text, no DOM; the page's builders
 * (`src/ui/rwd/exploreBuild.ts`) only format these fields.
 *
 * Applicability comes from the cancer, never from an empty value: a marker belongs to its cancer
 * (`COMPLETENESS_ONLY`), and within that cancer an empty value is "not recorded" (the kidney
 * prognostic group) while "NOT TESTED" is a test not done (never a negative result).
 */
import type { RwdAnl } from '../../pipeline/rwd/analysis.ts';
import { CANCERS, INDEX_YEARS, type Cancer } from './rwd-overview.ts';

type Row = RwdAnl['datasets']['ADSL'][number];

export const NOT_TESTED = 'NOT TESTED';

/** Age bins of five years. The true age at index is 30 to 89 (docs/rwd-data-spec.md §2), but
 * an age from a birth year alone (one hospital system) can be one year off, so the first bin is
 * open below (every age up to 34) and the last open above (every age from 90): no age is left
 * out, whatever the seed. */
export const AGE_BIN = 5;
export const AGE_MIN = 30;
/** The lower edge of the last bin (open above). */
export const AGE_LAST = 90;

/** An age bin: [lo, hi); `lo` null: open below, `hi` null: open above. */
export interface AgeBin {
  lo: number | null;
  hi: number | null;
}

export const STAGES = ['I', 'II', 'III', 'IV'] as const;
export const ECOGS = [0, 1, 2, 3, 4] as const;

/** Each cancer's markers, in the order shown, with their variable and the values a test gives
 * (in order). `tested: false`: a clinical assessment or a group, recorded or not, never "tested"
 * (prostate hormone status, kidney prognostic group). */
export interface MarkerDef {
  key: 'egfr' | 'alk' | 'pdl1' | 'receptor' | 'hormone' | 'hrr' | 'riskGroup';
  cancer: Cancer;
  variable: string;
  values: readonly string[];
  tested: boolean;
}
export const MARKERS: readonly MarkerDef[] = [
  {
    key: 'egfr',
    cancer: 'NSCLC',
    variable: 'EGFR',
    values: ['POSITIVE', 'NEGATIVE'],
    tested: true,
  },
  { key: 'alk', cancer: 'NSCLC', variable: 'ALK', values: ['POSITIVE', 'NEGATIVE'], tested: true },
  {
    key: 'pdl1',
    cancer: 'NSCLC',
    variable: 'PDL1',
    values: ['<1%', '1-49%', '>=50%'],
    tested: true,
  },
  {
    key: 'receptor',
    cancer: 'BREAST',
    variable: 'RECEPTOR',
    values: ['HR+/HER2-', 'HER2+', 'TRIPLE-NEGATIVE'],
    tested: true,
  },
  {
    key: 'hormone',
    cancer: 'PROSTATE',
    variable: 'HORMONE',
    values: ['HORMONE-SENSITIVE', 'CASTRATION-RESISTANT'],
    tested: false,
  },
  {
    key: 'hrr',
    cancer: 'PROSTATE',
    variable: 'HRR',
    values: ['ALTERED', 'NOT ALTERED'],
    tested: true,
  },
  {
    key: 'riskGroup',
    cancer: 'RCC',
    variable: 'RISKGR',
    values: ['FAVOURABLE', 'INTERMEDIATE', 'POOR'],
    tested: false,
  },
];

/** The tests whose rate is followed by year (EGFR and ALK come from one sample: one series). */
export const RATE_TESTS = [
  { key: 'egfrAlk', cancer: 'NSCLC', variable: 'EGFR' },
  { key: 'pdl1', cancer: 'NSCLC', variable: 'PDL1' },
  { key: 'receptor', cancer: 'BREAST', variable: 'RECEPTOR' },
  { key: 'hrr', cancer: 'PROSTATE', variable: 'HRR' },
] as const satisfies readonly { key: string; cancer: Cancer; variable: string }[];
export type RateKey = (typeof RATE_TESTS)[number]['key'];

/** Counts of one cancer: `n` its patients in the group, `counts` per level (in the levels'
 * order) and `missing` the patients without a value. */
export interface CancerCounts {
  cancer: Cancer;
  n: number;
  counts: number[];
  missing: number;
}

export interface MarkerCounts {
  key: MarkerDef['key'];
  cancer: Cancer;
  variable: string;
  /** Patients of the cancer in the group (the denominator of "tested"). */
  n: number;
  /** Patients with a result (the denominator of each result's share). */
  tested: number;
  /** Per result value, in `MARKERS` order. */
  results: { value: string; n: number }[];
  /** A test not done ("NOT TESTED"), or, for an assessment, no value recorded. */
  notTested: number;
  /** Whether the marker is a test (`notTested` is "not tested") or an assessment ("not
   * recorded"). */
  test: boolean;
}

export interface RateSeries {
  key: RateKey;
  cancer: Cancer;
  /** One point per index year: the cancer's patients of the group with that year (`of`) and
   * those with a result (`tested`). */
  years: { year: number; tested: number; of: number }[];
}

export interface RwdExplore {
  /** Patients of the group. */
  n: number;
  /** Patients per cancer (CANCERS order). */
  byCancer: { cancer: Cancer; n: number }[];
  /** Age at index in five-year bins (the first open below, the last open above), per cancer
   * (CANCERS order). */
  age: { bins: AgeBin[]; cancers: CancerCounts[] };
  /** Stage group at the first diagnosis per cancer: I–IV, then not recorded. */
  stage: CancerCounts[];
  /** ECOG at index per cancer: 0–4, then not recorded. */
  ecog: CancerCounts[];
  /** Each cancer's markers (only those of cancers with patients in the group). */
  markers: MarkerCounts[];
  /** Testing rate by year of advanced diagnosis (only for cancers with patients). */
  rates: RateSeries[];
}

const str = (r: Row, k: string) => r[k] as string | null;
const num = (r: Row, k: string) => r[k] as number | null;

/** The rows of the group (every ADSL row when `subjects` is null), in ADSL order. */
export function groupRows(anl: RwdAnl, subjects: ReadonlySet<string> | null): Row[] {
  return anl.datasets.ADSL.filter((r) => !subjects || subjects.has(str(r, 'USUBJID') ?? ''));
}

function countBy<T>(
  rows: readonly Row[],
  cancer: Cancer,
  levels: readonly T[],
  read: (r: Row) => T | null,
): CancerCounts {
  const of = rows.filter((r) => r['CANCTYPE'] === cancer);
  const counts = levels.map(() => 0);
  let missing = 0;
  for (const r of of) {
    const v = read(r);
    const i = v === null ? -1 : levels.indexOf(v);
    if (i < 0) missing++;
    else counts[i]!++;
  }
  return { cancer, n: of.length, counts, missing };
}

export function explore(anl: RwdAnl, subjects: ReadonlySet<string> | null = null): RwdExplore {
  const rows = groupRows(anl, subjects);
  const byCancer = CANCERS.map((cancer) => ({
    cancer,
    n: rows.filter((r) => r['CANCTYPE'] === cancer).length,
  }));
  const present = new Set(byCancer.filter((c) => c.n > 0).map((c) => c.cancer));

  const bins: AgeBin[] = [];
  for (let lo = AGE_MIN; lo <= AGE_LAST; lo += AGE_BIN)
    bins.push({ lo: lo === AGE_MIN ? null : lo, hi: lo === AGE_LAST ? null : lo + AGE_BIN });
  const age = CANCERS.map((cancer) =>
    countBy(rows, cancer, bins, (r) => {
      const a = num(r, 'AGE');
      if (a === null) return null;
      const k = Math.min(bins.length - 1, Math.max(0, Math.floor((a - AGE_MIN) / AGE_BIN)));
      return bins[k]!;
    }),
  );

  const markers: MarkerCounts[] = MARKERS.filter((m) => present.has(m.cancer)).map((m) => {
    const of = rows.filter((r) => r['CANCTYPE'] === m.cancer);
    const results = m.values.map((value) => ({
      value,
      n: of.filter((r) => r[m.variable] === value).length,
    }));
    const tested = results.reduce((a, r) => a + r.n, 0);
    return {
      key: m.key,
      cancer: m.cancer,
      variable: m.variable,
      n: of.length,
      tested,
      results,
      notTested: of.length - tested,
      test: m.tested,
    };
  });

  const rates: RateSeries[] = RATE_TESTS.filter((s) => present.has(s.cancer)).map((s) => ({
    key: s.key,
    cancer: s.cancer,
    years: INDEX_YEARS.map((year) => {
      const of = rows.filter((r) => r['CANCTYPE'] === s.cancer && r['INDEXYR'] === year);
      const tested = of.filter((r) => {
        const v = r[s.variable];
        return v !== null && v !== NOT_TESTED;
      }).length;
      return { year, tested, of: of.length };
    }),
  }));

  return {
    n: rows.length,
    byCancer,
    age: { bins, cancers: age },
    stage: CANCERS.map((c) => countBy<string>(rows, c, STAGES, (r) => str(r, 'STAGEGR'))),
    ecog: CANCERS.map((c) => countBy<number>(rows, c, ECOGS, (r) => num(r, 'ECOG'))),
    markers,
    rates,
  };
}

// ---------- the treatment-line flow ----------

/** The lines the flow shows (line 1 → 2 → 3); what follows line 3 is one more column. */
export const FLOW_LINES = 3;

/** Without a next line, the records of an alive patient that end more than this many days
 * before the cut-off have stopped (a transfer, an unrecorded death, a loss to follow-up):
 * off-treatment visits come every 60–120 days (docs/rwd-data-spec.md §5), so a patient still
 * followed has a record within 180 days of the cut-off. */
export const RECORDS_END_DAYS = 180;

/** Where a patient goes after a line when no next line follows (mutually exclusive, in this
 * order): a recorded death; records that stopped (`RECORDS_END_DAYS`); still followed at the
 * cut-off. After line 3, a fourth line is a place of its own. */
export const FLOW_ENDS = ['DEATH', 'RECORDS_END', 'NO_NEXT', 'LINE4'] as const;
export type FlowEnd = (typeof FLOW_ENDS)[number];

/** The key of an end in the flow (never a regimen class: those have no leading underscore). */
export const endKey = (e: FlowEnd) => `__${e}`;

export interface RwdFlow {
  cancer: Cancer;
  /** The cancer's patients in the group. */
  patients: number;
  /** Of them, the patients without any derived line (not in the flow). */
  untreated: number;
  /** In the shape of the engine's flow result (`docs/request-protocol.md` §3): steps are
   * `LOT1`, `LOT2`, `LOT3` and `AFTER` (what follows line 3); node keys are regimen classes
   * (`UNCLASSIFIED` when the components match none) or an end (`endKey`). */
  group: { count: number };
  steps: { field: string; subjects: number }[];
  nodes: { step: number; key: string; subjects: number }[];
  links: { step: number; from: string; to: string; subjects: number }[];
}

export const FLOW_STEPS = ['LOT1', 'LOT2', 'LOT3', 'AFTER'] as const;

/** The end of a patient after line `k` with no line `k + 1`. */
function endOf(r: Row, lines: number, k: number): FlowEnd {
  if (k === FLOW_LINES && lines > FLOW_LINES) return 'LINE4';
  if (r['DTHFL'] === 'Y') return 'DEATH';
  const last = num(r, 'LSTRECDT');
  const cut = num(r, 'DCUTDT');
  if (last !== null && cut !== null && cut - last > RECORDS_END_DAYS) return 'RECORDS_END';
  return 'NO_NEXT';
}

/**
 * The treatment-line flow of one cancer in the group: every treated patient enters at their
 * line-1 class; after each line they go on to the next line's class or to an end. Nodes are in a
 * fixed order (`classes`, then UNCLASSIFIED, then the ends), only those with patients. Every
 * line node's patients leave it: to the next line or to an end (flow conservation).
 */
export function lineFlow(
  anl: RwdAnl,
  subjects: ReadonlySet<string> | null,
  cancer: Cancer,
  classes: readonly string[],
): RwdFlow {
  const rows = groupRows(anl, subjects).filter((r) => r['CANCTYPE'] === cancer);
  const ids = new Set(rows.map((r) => str(r, 'USUBJID')));
  const lots = new Map<string, Map<number, string>>();
  for (const l of anl.datasets.ADLOT) {
    const id = str(l, 'USUBJID');
    if (!id || !ids.has(id)) continue;
    let m = lots.get(id);
    if (!m) lots.set(id, (m = new Map()));
    m.set(num(l, 'LOT')!, str(l, 'REGCLASS') ?? 'UNCLASSIFIED');
  }
  const order = [...classes, 'UNCLASSIFIED', ...FLOW_ENDS.map(endKey)];
  const nodeCount = new Map<string, number>();
  const linkCount = new Map<string, number>();
  const bump = <K>(m: Map<K, number>, k: K) => m.set(k, (m.get(k) ?? 0) + 1);
  let treated = 0;
  for (const r of rows) {
    const m = lots.get(str(r, 'USUBJID')!);
    const lines = m ? m.size : 0;
    if (!m || lines === 0) continue;
    treated++;
    for (let k = 1; k <= FLOW_LINES; k++) {
      const cls = m.get(k);
      if (cls === undefined) break;
      bump(nodeCount, `${k - 1}|${cls}`);
      const next = k < FLOW_LINES ? m.get(k + 1) : undefined;
      const to = next ?? endKey(endOf(r, lines, k));
      bump(linkCount, `${k - 1}|${cls}|${to}`);
      if (next === undefined) {
        bump(nodeCount, `${k}|${to}`);
        break;
      }
    }
  }
  const nodes: RwdFlow['nodes'] = [];
  for (let step = 0; step < FLOW_STEPS.length; step++)
    for (const key of order) {
      const n = nodeCount.get(`${step}|${key}`) ?? 0;
      if (n > 0) nodes.push({ step, key, subjects: n });
    }
  const rank = new Map(order.map((k, i) => [k, i]));
  const links = [...linkCount]
    .map(([k, subjects]) => {
      const [s, from, to] = k.split('|') as [string, string, string];
      return { step: Number(s), from, to, subjects };
    })
    .sort(
      (a, b) =>
        a.step - b.step ||
        rank.get(a.from)! - rank.get(b.from)! ||
        rank.get(a.to)! - rank.get(b.to)!,
    );
  return {
    cancer,
    patients: rows.length,
    untreated: rows.length - treated,
    group: { count: treated },
    steps: FLOW_STEPS.map((field, step) => ({
      field,
      subjects: nodes.filter((n) => n.step === step).reduce((a, n) => a + n.subjects, 0),
    })),
    nodes,
    links,
  };
}
