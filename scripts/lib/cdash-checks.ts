import { RULES, runConformance } from '../../src/pipeline/conformance/index.ts';
import type { CdashData } from '../../src/pipeline/generate/index.ts';

/**
 * The CDASH-level consistency assertions (data-spec §5.5 and study-design §7, the CDASH subset),
 * as the tests name them. Each entry runs the conformance rules it lists
 * (src/pipeline/conformance) on the generated forms; empty means it holds.
 */
export type Check = (data: CdashData) => string[];

const via =
  (...ids: string[]): Check =>
  (data) =>
    runConformance(
      { cdash: data },
      RULES.filter((r) => ids.includes(r.id)),
    ).issues.map((i) => `${i.usubjid ?? ''} ${i.message}`.trim());

export const CHECKS: Record<string, { ref: string; rules: string[]; check: Check }> = {};
const add = (name: string, ref: string, ...rules: string[]) => {
  CHECKS[name] = { ref, rules, check: via(...rules) };
};
add('dates are valid CRF dates on or before DCUTDT', 'A04', 'CL-C001', 'CL-C002');
add('no full date before the birth year-month', 'A27', 'CL-C003');
add(
  'identity: site 101-148, 4-digit subject, one F01/F02/F03 and every record has a DM',
  'A01',
  'CL-C004',
  'CL-C005',
);
add('screen failures have only F01, F02, F03, F07 and F17', 'A19', 'CL-C006');
add(
  'treatment dates: rand <= first dose (<= rand + 3) <= last dose; EX only when randomized',
  'A06',
  'CL-C007',
);
add(
  'study treatment matches arm, CHEMOBB and BIOLOGIC; cycles 14 +- 3 days apart',
  'A32',
  'CL-C008',
  'CL-C009',
);
add('biologic rule: anti-EGFR iff RAS wt, BRAF wt and left-sided (source data)', 'A32', 'CL-C010');
add(
  'biomarkers: BRAF only in RAS wild-type; randomized are MSS with a full panel',
  'A18',
  'CL-C011',
);
add('strata as randomized agree with source data for >= 97% of ITT', 'A17', 'CL-C012');
add('no dosing after death or after the end-of-treatment date', 'A21 A22', 'CL-C013');
add('nothing is recorded after death; first PD on or before death', 'A09', 'CL-C014');
add('death is consistent across DD, EOS and survival status', 'A08 A24', 'CL-C015');
add(
  'AE timing: treated only, first dose <= start <= last dose + 30, end >= start, FATAL rules',
  'A10',
  'CL-C016',
);
add('cause of death ADVERSE EVENT iff a fatal AE', 'A23', 'CL-C017');
add(
  'treatment stopped for AE has an AE with DRUG WITHDRAWN, and no dose after it',
  'A26',
  'CL-C018',
);
add('investigator response equals RECIST 1.1 applied to TR / TU at every scan', 'A12', 'CL-C019');
add(
  'BOR agrees with % change (CR = -100, PR <= -30, -100 or <= -30 at a non-PD scan => CR / PR)',
  'A11',
  'CL-C020',
);
add(
  'scan schedule: baseline within 28 days before randomization, then planned day +- 7; nothing after PD',
  '§1.2 A28',
  'CL-C021',
);
add(
  'subsequent therapy: after the last dose, line 2 on/after PD (except new-therapy-before-PD), line 3 after line 2',
  'A15 A31',
  'CL-C022',
  'CL-C023',
);
add(
  'disposition: nothing dated after EOS; LTFU follows a failed contact; contacts only after EOT',
  'A25 A29',
  'CL-C024',
);
add(
  'history: synchronous stage IV has one diagnosis date; adjuvant ended > 6 months before recurrence',
  'IN03 F04 F05',
  'CL-C025',
);
add('safety follow-up 30 (+7) days after the last dose', '§1.2', 'CL-C026');
add('survival follow-up every 12 weeks (+- 7 days) after EOT', '§1.2', 'CL-C027');
add('unique keys: one record per subject / visit / item in every form', 'A02', 'CL-C028');
add(
  'coded values are in the CT subset of data-spec §7 (or the sponsor lists of §3)',
  'A05',
  'CL-C029',
);
