/**
 * The inputs of the response section's reference values (scripts/reference/response_reference.py):
 * the published seed's ITT subjects in ADSL order (a subject is its position in the lists; ADSL is
 * in subject id order, so a tie broken by id is a tie broken by position), without subject ids.
 * `idsSha256` is the SHA-256 of the ids in that order, one per line: a test checks it, so the
 * positions name the same subjects the page draws, and no id is published here.
 *
 * Per subject: the arm, BOR and CBOR, the dates of the swimmer lane (whole days since 1970-01-01),
 * the target-lesion sums (ADTR SUMDIAM: baseline flag, analysis flag, derived type, date, value,
 * baseline value; the percentage change is left for the reference to compute), the overall
 * responses (OVR: date, value) and the duration of response (ADTTE DOR). Everything is synthetic.
 *
 * scripts/reference/make-response-inputs.ts writes this to response-inputs.json.
 */
import type { Row } from '../../src/pipeline/adam/types.ts';
import { PUBLISHED_SEED, runPipeline, sha256Text } from '../../src/pipeline/index.ts';

type Cell = string | number | null;
export const LANE_VARS = [
  'TRT01P',
  'RANDDT',
  'TRTSDT',
  'TRTEDT',
  'EOTSTT',
  'DTHDT',
  'LSTALVDT',
  'NACTDT',
  'SUBL2C',
  'SUBL2SDT',
  'SUBL2EDT',
  'SUBL3C',
  'SUBL3SDT',
  'SUBL3EDT',
] as const;

export interface ResponseInputs {
  note: string;
  seed: number;
  idsSha256: string;
  dcutdt: number;
  control: string;
  adsl: Record<string, Cell[]>;
  bor: Cell[];
  cbor: Cell[];
  /** Per subject: [ABLFL, ANL01FL, DTYPE, ADT, AVAL, BASE] of each SUMDIAM record. */
  sumdiam: Cell[][][];
  /** Per subject: [ADT, AVALC] of each OVR record. */
  ovr: Cell[][][];
  /** Per subject: [AVAL, CNSR] of ADTTE DOR, or null. */
  dor: ([number, number] | null)[];
}

const cell = (x: unknown): Cell =>
  x === undefined || x === null ? null : typeof x === 'number' || typeof x === 'string' ? x : null;

export async function buildResponseInputs(): Promise<ResponseInputs> {
  const { adam } = runPipeline(PUBLISHED_SEED);
  const d = adam.datasets;
  const itt = d['ADSL']!.filter((r) => r['ITTFL'] === 'Y');
  const ids = itt.map((r) => String(r['USUBJID']));
  const group = <T>(rows: Row[], pick: (r: Row) => T | null) => {
    const m = new Map<string, T[]>();
    for (const r of rows) {
      const v = pick(r);
      if (v === null) continue;
      const u = String(r['USUBJID']);
      (m.get(u) ?? m.set(u, []).get(u)!).push(v);
    }
    return m;
  };
  const par = (p: string) => {
    const m = new Map<string, Cell>();
    for (const r of d['ADRS']!)
      if (r['PARAMCD'] === p) m.set(String(r['USUBJID']), cell(r['AVALC']));
    return ids.map((u) => m.get(u) ?? null);
  };
  const sum = group(d['ADTR']!, (r) =>
    r['PARAMCD'] === 'SUMDIAM'
      ? ['ABLFL', 'ANL01FL', 'DTYPE', 'ADT', 'AVAL', 'BASE'].map((k) => cell(r[k]))
      : null,
  );
  const ovr = group(d['ADRS']!, (r) =>
    r['PARAMCD'] === 'OVR' ? [cell(r['ADT']), cell(r['AVALC'])] : null,
  );
  const dor = new Map<string, [number, number]>();
  for (const r of d['ADTTE']!)
    if (r['PARAMCD'] === 'DOR' && typeof r['AVAL'] === 'number')
      dor.set(String(r['USUBJID']), [r['AVAL'] as number, r['CNSR'] as number]);
  return {
    note: 'Synthetic data: the published seed of this repository, no subject ids. No real patient data.',
    seed: PUBLISHED_SEED,
    idsSha256: await sha256Text(ids.join('\n')),
    dcutdt: itt[0]!['DCUTDT'] as number,
    control: 'Chemotherapy + Biologic',
    adsl: Object.fromEntries(LANE_VARS.map((v) => [v, itt.map((r) => cell(r[v]))])),
    bor: par('BOR'),
    cbor: par('CBOR'),
    sumdiam: ids.map((u) => sum.get(u) ?? []),
    ovr: ids.map((u) => ovr.get(u) ?? []),
    dor: ids.map((u) => dor.get(u) ?? null),
  };
}
