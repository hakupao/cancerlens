import { RULES, runConformance } from '../../src/pipeline/conformance/index.ts';
import type { SdtmData, SdtmSpec } from '../../src/pipeline/sdtm/types.ts';

/**
 * The SDTM-level consistency assertions (data-spec §5.5 plus structural checks), as the tests
 * name them. Each entry runs the conformance rules it lists (src/pipeline/conformance) on the
 * SDTM output and returns their messages; empty means it holds. The rules read the committed
 * specification themselves, so `spec` is not used.
 */
export type SdtmCheck = (data: SdtmData, spec: SdtmSpec) => string[];

const via =
  (...ids: string[]): SdtmCheck =>
  (data) =>
    runConformance(
      { sdtm: data },
      RULES.filter((r) => ids.includes(r.id)),
    ).issues.map((i) => i.message);

export const SDTM_CHECKS: Record<string, { ref: string; rules: string[]; check: SdtmCheck }> = {};
const add = (name: string, ref: string, ...rules: string[]) => {
  SDTM_CHECKS[name] = { ref, rules, check: via(...rules) };
};
add('every USUBJID in every domain is in DM', 'A01', 'CL-S001');
add(
  'keys are unique: DM USUBJID; SV (USUBJID, VISITNUM); SUPPDM (USUBJID, QNAM); RELREC (RELID, RDOMAIN); others (USUBJID, --SEQ)',
  'A02',
  'CL-S002',
);
add('--SEQ is 1..n without gaps within each subject', 'A03', 'CL-S003');
add(
  'every --DTC is ISO 8601 (complete or partial) and on or before the cut-off',
  'A04',
  'CL-S004',
  'CL-S005',
);
add(
  'CT-controlled values are in the subset of data-spec §7 (or a documented sponsor list)',
  'A05',
  'CL-S006',
);
add('Required variables are never null', 'Core', 'CL-S007');
add(
  'treatment dates: consent <= randomization <= RFXSTDTC <= RFXENDTC <= cut-off; RFXSTDTC null iff not treated',
  'A06',
  'CL-S008',
);
add('death: DTHFL = Y iff DTHDTC iff a DD record, with the same date', 'A08', 'CL-S009');
add('nothing in TR / RS / EX after the death date', 'A09', 'CL-S010');
add(
  'AE timing: start >= first dose, end >= start; AEOUT = FATAL iff AESDTH = Y, then end = death',
  'A10',
  'CL-S011',
);
add(
  'investigator response in RS equals RECIST 1.1 applied to TR / TU at every scan',
  'A12',
  'CL-S012',
);
add(
  'first subsequent therapy (LINE 2) starts after the last dose (after randomization if never dosed)',
  'A15',
  'CL-S013',
);
add(
  'strata in SUPPDM agree with GF / MH / RS source data for >= 97% of randomized subjects',
  'A17',
  'CL-S014',
);
add(
  'biomarkers: BRAF mutant only in RAS wild-type; randomized subjects are MSI-Stable',
  'A18',
  'CL-S015',
);
add(
  'screen failures: ARMNRS = SCREEN FAILURE, no EX / TR / RS beyond screening / AE / SUPPDM',
  'A19',
  'CL-S016',
);
add('last dose on or before death', 'A21', 'CL-S017');
add('every dose on or before the end-of-treatment disposition date', 'A22', 'CL-S018');
add('cause of death ADVERSE EVENT iff an AE with AEOUT = FATAL', 'A23', 'CL-S019');
add('DS DEATH (STUDY PARTICIPATION) iff DTHFL = Y', 'A24', 'CL-S020');
add('treatment stopped for ADVERSE EVENT has an AE with AEACN = DRUG WITHDRAWN', 'A26', 'CL-S021');
add('no date before the birth year-month (compared at the precision of BRTHDTC)', 'A27', 'CL-S022');
add(
  'baseline flags: all TRLOBXFL = Y records of a subject come from one scan, one per lesion and test',
  'A28',
  'CL-S023',
);
add(
  'biologic rule: anti-EGFR iff RAS wild-type, BRAF wild-type and left-sided; EX biologic = SUPPDM BIOLOGIC',
  'A32',
  'CL-S024',
);
add(
  'RELREC: every relationship has two datasets whose link variable exists; ONE side unique; linked values exist',
  'RELREC',
  'CL-S025',
);
add(
  'SV: every visit is planned (SVPRESP = Y); SVOCCUR = N only for a scan with no date and no TR, between two scans',
  'SV',
  'CL-S026',
);

/** Information-level findings: true of the data, worth showing, never a failure. */
export const SDTM_INFO: Record<string, { ref: string; rules: string[]; check: SdtmCheck }> = {
  'values bound to a codelist that the current CT package has retired': {
    ref: 'A05 (info)',
    rules: ['CL-S027'],
    check: via('CL-S027'),
  },
};
