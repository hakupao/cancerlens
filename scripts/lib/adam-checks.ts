import type { AdamData } from '../../src/pipeline/adam/types.ts';
import { RULES, runConformance } from '../../src/pipeline/conformance/index.ts';
import type { SdtmData } from '../../src/pipeline/sdtm/types.ts';

/**
 * The ADaM-level consistency assertions (data-spec §5.5, plus ADSL <-> DM), as the tests name
 * them. Each entry runs the conformance rules it lists (src/pipeline/conformance) on the ADaM
 * output and, for the rules that compare layers, the SDTM output; empty means it holds.
 */
export type AdamCheck = (adam: AdamData, sdtm: SdtmData) => string[];

const via =
  (...ids: string[]): AdamCheck =>
  (adam, sdtm) =>
    runConformance(
      { adam, sdtm },
      RULES.filter((r) => ids.includes(r.id)),
    ).issues.map((i) => i.message);

export const ADAM_CHECKS: Record<string, { ref: string; rules: string[]; check: AdamCheck }> = {};
const add = (name: string, ref: string, ...rules: string[]) => {
  ADAM_CHECKS[name] = { ref, rules, check: via(...rules) };
};
add('ADSL and DM: one ADSL record per DM subject, and no other', 'A01', 'CL-X001');
add('every ADaM record has a USUBJID in ADSL', 'A01', 'CL-A001');
add(
  'unique keys: ADSL USUBJID; ADTTE (USUBJID, PARAMCD); ADRS BOR / CBOR once per subject; ADAE (USUBJID, AESEQ)',
  'A02',
  'CL-A002',
);
add(
  'treatment dates: RANDDT <= TRTSDT <= TRTEDT <= DCUTDT; TRTSDT null iff SAFFL = N',
  'A06',
  'CL-A003',
);
add('PFS <= OS (AVAL) for every ITT subject', 'A07', 'CL-A004');
add(
  'death: PFS death event on the OS date = DTHDT; DTHFL = Y iff DTHDT; OS event iff death',
  'A08',
  'CL-A005',
);
add('first PD on or before death; no response assessment after death', 'A09', 'CL-A006');
add(
  'AE timing: ASTDT >= TRTSDT; AENDT >= ASTDT; AEOUT = FATAL iff AESDTH = Y, then AENDT = DTHDT',
  'A10',
  'CL-A007',
);
add('BOR agrees with the best % change (ADTR DTYPE = MINIMUM)', 'A11', 'CL-A008');
add(
  'CNSR is 0 or 1; CNSR = 0 only for DISEASE PROGRESSION / DEATH; AVAL >= 1',
  'A13',
  'CL-A009',
  'CL-A010',
  'CL-A011',
);
add('DOR exists iff BOR is CR or PR; DOR starts >= RANDDT + 42', 'A14', 'CL-A012');
add(
  'new therapy after the last dose (after RANDDT if not treated); before PD in <= 10% of ITT',
  'A15',
  'CL-A013',
  'CL-A014',
);
add(
  'populations: SAFFL = Y => ITTFL = Y; ITTFL = RANDFL; RSEVALFL = Y => ITTFL = Y',
  'A16',
  'CL-A015',
);
add(
  'strata as randomized agree with RASSTAT / PRIMSIDE / ECOGBL for >= 97% of ITT',
  'A17',
  'CL-A016',
);
add('biomarkers: BRAF MUTANT => RAS WILD-TYPE; ITT => MSS', 'A18', 'CL-A017');
add(
  'screen failures (RANDFL = N): no TRT01P and no ADTTE / ADRS / ADTR / ADAE records',
  'A19',
  'CL-A018',
);
add('DCSREAS = DEATH iff DTHFL = Y', 'A24', 'CL-A019');
add('last dose on or before death', 'A21', 'CL-A020');
add('DTHCAUS = ADVERSE EVENT iff an ADAE record with AEOUT = FATAL', 'A23', 'CL-A021');
add(
  'LSTALVDT <= DTHDT when dead, <= DCUTDT, and backed by a record that proves the subject alive',
  'A25 / A29',
  'CL-A022',
  'CL-X002',
);
add(
  'treatment stopped for ADVERSE EVENT has an ADAE record with AEACN = DRUG WITHDRAWN',
  'A26',
  'CL-A023',
);
add(
  'single baseline: the ADTR ABLFL record is the TR TRLOBXFL scan, and BSLD = ADTR BASE',
  'A28',
  'CL-X003',
);
add('first subsequent line: NACTDT = SUBL2SDT', 'A31', 'CL-A024');
add(
  'biologic rule: BIOLCAT = ANTI-EGFR iff RAS and BRAF wild-type and left-sided (source data)',
  'A32',
  'CL-A025',
);
add('TEAE flag: Y exactly when SAFFL = Y and TRTSDT <= ASTDT <= TRTEDT + 30', 'TEAE', 'CL-A026');
add(
  'worst-grade flags: one AOCCIFL per subject, one AOCCPIFL per term, one AOCCSIFL per group, each on a record with the worst TEAE grade',
  'AE table',
  'CL-A027',
);
