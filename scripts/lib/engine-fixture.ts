import type { Row } from '../../src/pipeline/adam/types.ts';

/**
 * A hand-written ADaM fragment for the query engine tests: 10 subjects, a few records per
 * dataset, only the variables the tests read (a variable left out of a row reads as missing).
 * Not produced by the pipeline: every expected subject set in engine-query.test.ts is worked out
 * by hand from these rows.
 *
 * | id  | pop        | AGE | SEX | RASSTAT   | ECOGBL | STAGEDX | LIVMETFL | DTHFL | RANDDT     | BSLD |
 * | T01 | ITT SAF RS | 45  | F   | WILD-TYPE | 0      | IV      | Y        | -     | 2023-01-10 | 50   |
 * | T02 | ITT SAF RS | 65  | M   | MUTANT    | 1      | III     | N        | Y     | 2023-03-01 | 80.5 |
 * | T03 | ITT SAF -  | 70  | M   | WILD-TYPE | 1      | II      | Y        | -     | 2023-06-30 | -    |
 * | T04 | ITT -   RS | 64  | F   | -         | 0      | I       | N        | Y     | 2022-12-31 | 30   |
 * | T05 | ITT SAF RS | 80  | F   | MUTANT    | 1      | IV      | N        | -     | 2024-02-29 | 120  |
 * | T06 | ITT SAF RS | 18  | M   | WILD-TYPE | 0      | -       | Y        | -     | 2023-01-01 | 10   |
 * | T07 | screen f.  | 55  | F   | WILD-TYPE | -      | -       | -        | -     | -          | -    |
 * | T08 | screen f.  | 66  | M   | -         | -      | -       | -        | -     | -          | -    |
 * | T09 | ITT SAF RS | 50  | M   | MUTANT    | 0      | IV      | Y        | -     | 2023-09-15 | 65   |
 * | T10 | ITT SAF RS | 40  | F   | WILD-TYPE | 1      | III     | N        | Y     | 2023-01-10 | 50   |
 *
 * T03: ITT and dosed, but RSEVALFL = N. T04: randomized, never dosed (SAFFL = N). T07, T08:
 * screen failures (RSEVALFL null, most variables null). DTHFL is Y or null; LIVMETFL is Y / N.
 * ADAE (AEDECOD grade TRTEMFL): T01 Diarrhoea 2 Y, Nausea 3 Y; T02 Diarrhoea 3 Y, Diarrhoea 4 Y,
 * Nausea 1 Y; T03 Diarrhoea 1 Y, Fever 5 null (not treatment-emergent, the subject's highest
 * grade); T05 Nausea 3 Y, Diarrhoea 2 Y; T09 Diarrhoea 3 Y; T10 Anaemia 2 Y, Anaemia (no grade) Y;
 * plus one Diarrhoea 5 of T99, a subject who is not in ADSL. T04, T06, T07, T08 have no AE.
 */
export const id = (n: number) => `T${String(n).padStart(2, '0')}`;

const subject = (n: number, extra: Row): Row => ({
  USUBJID: id(n),
  SITEID: n < 6 ? '101' : '102',
  ...extra,
});
const itt = { RANDFL: 'Y', ITTFL: 'Y', SAFFL: 'Y', RSEVALFL: 'Y' };
const sf = { RANDFL: 'N', ITTFL: 'N', SAFFL: 'N', RSEVALFL: null };

const ADSL: Row[] = [
  subject(1, {
    ...itt,
    AGE: 45,
    SEX: 'F',
    RASSTAT: 'WILD-TYPE',
    ECOGBL: 0,
    STAGEDX: 'IV',
    LIVMETFL: 'Y',
    DTHFL: null,
    RANDDT: 19367,
    BSLD: 50,
  }),
  subject(2, {
    ...itt,
    AGE: 65,
    SEX: 'M',
    RASSTAT: 'MUTANT',
    ECOGBL: 1,
    STAGEDX: 'III',
    LIVMETFL: 'N',
    DTHFL: 'Y',
    RANDDT: 19417,
    BSLD: 80.5,
  }),
  subject(3, {
    ...itt,
    RSEVALFL: 'N',
    AGE: 70,
    SEX: 'M',
    RASSTAT: 'WILD-TYPE',
    ECOGBL: 1,
    STAGEDX: 'II',
    LIVMETFL: 'Y',
    DTHFL: null,
    RANDDT: 19538,
    BSLD: null,
  }),
  subject(4, {
    ...itt,
    SAFFL: 'N',
    AGE: 64,
    SEX: 'F',
    RASSTAT: null,
    ECOGBL: 0,
    STAGEDX: 'I',
    LIVMETFL: 'N',
    DTHFL: 'Y',
    RANDDT: 19357,
    BSLD: 30,
  }),
  subject(5, {
    ...itt,
    AGE: 80,
    SEX: 'F',
    RASSTAT: 'MUTANT',
    ECOGBL: 1,
    STAGEDX: 'IV',
    LIVMETFL: 'N',
    DTHFL: null,
    RANDDT: 19782,
    BSLD: 120,
  }),
  subject(6, {
    ...itt,
    AGE: 18,
    SEX: 'M',
    RASSTAT: 'WILD-TYPE',
    ECOGBL: 0,
    STAGEDX: null,
    LIVMETFL: 'Y',
    DTHFL: null,
    RANDDT: 19358,
    BSLD: 10,
  }),
  subject(7, {
    ...sf,
    AGE: 55,
    SEX: 'F',
    RASSTAT: 'WILD-TYPE',
    ECOGBL: null,
    STAGEDX: null,
    LIVMETFL: null,
    DTHFL: null,
    RANDDT: null,
    BSLD: null,
  }),
  subject(8, {
    ...sf,
    AGE: 66,
    SEX: 'M',
    RASSTAT: null,
    ECOGBL: null,
    STAGEDX: null,
    LIVMETFL: null,
    DTHFL: null,
    RANDDT: null,
    BSLD: null,
  }),
  subject(9, {
    ...itt,
    AGE: 50,
    SEX: 'M',
    RASSTAT: 'MUTANT',
    ECOGBL: 0,
    STAGEDX: 'IV',
    LIVMETFL: 'Y',
    DTHFL: null,
    RANDDT: 19615,
    BSLD: 65,
  }),
  subject(10, {
    ...itt,
    AGE: 40,
    SEX: 'F',
    RASSTAT: 'WILD-TYPE',
    ECOGBL: 1,
    STAGEDX: 'III',
    LIVMETFL: 'N',
    DTHFL: 'Y',
    RANDDT: 19367,
    BSLD: 50,
  }),
];

const ae = (
  n: number,
  AEDECOD: string,
  ATOXGRN: number | null,
  TRTEMFL: 'Y' | null,
  AESER = 'N',
): Row => ({
  USUBJID: id(n),
  AEDECOD,
  ATOXGRN,
  TRTEMFL,
  AESER,
});

const ADAE: Row[] = [
  ae(1, 'Diarrhoea', 2, 'Y'),
  ae(1, 'Nausea', 3, 'Y'),
  ae(2, 'Diarrhoea', 3, 'Y', 'Y'),
  ae(2, 'Diarrhoea', 4, 'Y'),
  ae(2, 'Nausea', 1, 'Y'),
  ae(3, 'Diarrhoea', 1, 'Y'),
  ae(3, 'Fever', 5, null),
  ae(5, 'Nausea', 3, 'Y'),
  ae(5, 'Diarrhoea', 2, 'Y'),
  ae(9, 'Diarrhoea', 3, 'Y'),
  ae(10, 'Anaemia', 2, 'Y'),
  ae(10, 'Anaemia', null, 'Y'),
  ae(99, 'Diarrhoea', 5, 'Y'),
];

/** BOR / CBOR for the RSEVALFL = Y subjects, plus OVR scans of T01 and T02. */
const rs = (n: number, PARAMCD: string, AVALC: string, more: Row = {}): Row => ({
  USUBJID: id(n),
  PARAMCD,
  AVALC,
  ...more,
});
const ADRS: Row[] = [
  rs(1, 'OVR', 'SD', { AVISIT: 'WEEK 8 TUMOR ASSESSMENT', ADT: 19423, ANL01FL: 'Y' }),
  rs(1, 'OVR', 'PR', { AVISIT: 'WEEK 16 TUMOR ASSESSMENT', ADT: 19479, ANL01FL: 'Y' }),
  rs(1, 'BOR', 'PR'),
  rs(1, 'CBOR', 'SD'),
  rs(2, 'OVR', 'PD', { AVISIT: 'WEEK 8 TUMOR ASSESSMENT', ADT: 19473, ANL01FL: 'Y' }),
  rs(2, 'BOR', 'PD'),
  rs(2, 'CBOR', 'PD'),
  rs(4, 'BOR', 'SD'),
  rs(4, 'CBOR', 'SD'),
  rs(5, 'BOR', 'CR'),
  rs(5, 'CBOR', 'CR'),
  rs(6, 'BOR', 'NE'),
  rs(6, 'CBOR', 'NE'),
  rs(9, 'BOR', 'PR'),
  rs(9, 'CBOR', 'PR'),
  rs(10, 'BOR', 'SD'),
  rs(10, 'CBOR', 'SD'),
];

/** PFS and OS for the ITT subjects (CNSR 0 = event). */
const tte = (n: number, pfs: number, os: number): Row[] => [
  { USUBJID: id(n), PARAMCD: 'PFS', CNSR: pfs, AVAL: 100 + n },
  { USUBJID: id(n), PARAMCD: 'OS', CNSR: os, AVAL: 200 + n },
];
const ADTTE: Row[] = [
  ...tte(1, 1, 1),
  ...tte(2, 0, 0),
  ...tte(3, 0, 1),
  ...tte(4, 0, 0),
  ...tte(5, 1, 1),
  ...tte(6, 1, 1),
  ...tte(9, 0, 1),
  ...tte(10, 0, 0),
];

/** Sum of diameters: baseline and one scan for T01, T02, T05. */
const ADTR: Row[] = [
  { USUBJID: id(1), PARAMCD: 'SUMDIAM', AVISIT: 'SCREENING', AVAL: 50, PCHG: null, ABLFL: 'Y' },
  {
    USUBJID: id(1),
    PARAMCD: 'SUMDIAM',
    AVISIT: 'WEEK 8 TUMOR ASSESSMENT',
    AVAL: 35,
    PCHG: -30,
    ABLFL: null,
  },
  { USUBJID: id(2), PARAMCD: 'SUMDIAM', AVISIT: 'SCREENING', AVAL: 80.5, PCHG: null, ABLFL: 'Y' },
  {
    USUBJID: id(2),
    PARAMCD: 'SUMDIAM',
    AVISIT: 'WEEK 8 TUMOR ASSESSMENT',
    AVAL: 100,
    PCHG: 24.2,
    ABLFL: null,
  },
  { USUBJID: id(5), PARAMCD: 'SUMDIAM', AVISIT: 'SCREENING', AVAL: 120, PCHG: null, ABLFL: 'Y' },
  {
    USUBJID: id(5),
    PARAMCD: 'SUMDIAM',
    AVISIT: 'WEEK 8 TUMOR ASSESSMENT',
    AVAL: 0,
    PCHG: -100,
    ABLFL: null,
  },
];

export function engineFixture(): { datasets: Record<string, Row[]> } {
  return structuredClone({ datasets: { ADSL, ADAE, ADRS, ADTTE, ADTR } });
}
