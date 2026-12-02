/**
 * The inputs of the safety section's reference values (scripts/reference/safety_reference.py): the
 * published seed's safety population (SAFFL = Y) in ADSL order, a subject being its position in the
 * lists (ADSL is in subject id order), without subject ids. `idsSha256` is the SHA-256 of the ids
 * in that order, one per line: a test checks it, so the positions name the same subjects the page
 * counts, and no id is published here.
 *
 * Per subject: the actual and planned arm and the RAS status (the groups the reference counts).
 * Per adverse event record (ADAE, in dataset order): the subject's position, TRTEMFL, the event
 * term and organ-system group of the CancerLens demo dictionary (data-spec §6, not MedDRA), the
 * numeric grade, relatedness and the two first-worst-occurrence flags. The dictionary's own order
 * of terms and groups (the field registry's) breaks ties in the reference's sort. Everything is
 * synthetic.
 *
 * scripts/reference/make-safety-inputs.ts writes this to safety-inputs.json.
 */
import { FIELDS } from '../../src/engine/fields.ts';
import type { Row } from '../../src/pipeline/adam/types.ts';
import { PUBLISHED_SEED, runPipeline, sha256Text } from '../../src/pipeline/index.ts';

type Cell = string | number | null;

export interface SafetyInputs {
  note: string;
  seed: number;
  idsSha256: string;
  control: string;
  experimental: string;
  /** The dictionary's order (field registry): event terms, organ-system groups. */
  termOrder: string[];
  groupOrder: string[];
  adsl: { TRT01A: Cell[]; TRT01P: Cell[]; RASSTAT: Cell[] };
  /** [position, TRTEMFL, AEDECOD, AEBODSYS, ATOXGRN, AEREL, AOCCPIFL, AOCCSIFL] per record. */
  adae: Cell[][];
}

const cell = (x: unknown): Cell =>
  x === undefined || x === null ? null : typeof x === 'number' || typeof x === 'string' ? x : null;

const valuesOf = (id: string) =>
  (FIELDS.fields.find((f) => f.id === id)?.values ?? []).map((v) => String(v));

export async function buildSafetyInputs(): Promise<SafetyInputs> {
  const { adam } = runPipeline(PUBLISHED_SEED);
  const d = adam.datasets as Record<string, Row[]>;
  const saf = d['ADSL']!.filter((r) => r['SAFFL'] === 'Y');
  const ids = saf.map((r) => String(r['USUBJID']));
  const pos = new Map(ids.map((u, i) => [u, i]));
  return {
    note: 'Synthetic data: the published seed of this repository, no subject ids. No real patient data.',
    seed: PUBLISHED_SEED,
    idsSha256: await sha256Text(ids.join('\n')),
    control: 'Chemotherapy + Biologic',
    experimental: 'KVR-3318 + Chemotherapy + Biologic',
    termOrder: valuesOf('ADAE.AEDECOD'),
    groupOrder: valuesOf('ADAE.AEBODSYS'),
    adsl: {
      TRT01A: saf.map((r) => cell(r['TRT01A'])),
      TRT01P: saf.map((r) => cell(r['TRT01P'])),
      RASSTAT: saf.map((r) => cell(r['RASSTAT'])),
    },
    // a record of a subject outside the safety population would have no position: there is none
    // (ADAE holds treated subjects only), and the test checks it
    adae: d['ADAE']!.filter((r) => pos.has(String(r['USUBJID']))).map((r) => [
      pos.get(String(r['USUBJID']))!,
      ...['TRTEMFL', 'AEDECOD', 'AEBODSYS', 'ATOXGRN', 'AEREL', 'AOCCPIFL', 'AOCCSIFL'].map((k) =>
        cell(r[k]),
      ),
    ]),
  };
}
