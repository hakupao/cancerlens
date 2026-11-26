import { beforeAll, describe, expect, it } from 'vitest';
import { generate } from '../../src/pipeline/generate/index.ts';
import { SDTM_SPEC, toSdtm, type Row, type SdtmData } from '../../src/pipeline/sdtm/index.ts';
import { SDTM_CHECKS, SDTM_INFO } from '../lib/sdtm-checks.ts';

const rows = (d: SdtmData, dom: string) => d.domains[dom] as Row[];
const first = <T>(xs: T[], what: string): T => {
  const x = xs[0];
  if (x === undefined) throw new Error(`no ${what} in the dataset`);
  return x;
};
const of = (d: SdtmData, dom: string, u: unknown) => rows(d, dom).filter((r) => r['USUBJID'] === u);
const dmOf = (d: SdtmData, u: unknown) => first(of(d, 'DM', u), 'DM');
const treated = (d: SdtmData) => rows(d, 'DM').filter((r) => r['RFXSTDTC'] !== null);
const dead = (d: SdtmData) => rows(d, 'DM').filter((r) => r['DTHFL'] === 'Y');
const sf = (d: SdtmData) => rows(d, 'DM').filter((r) => r['ARMNRS'] === 'SCREEN FAILURE');

/**
 * Guard tests ("拆守卫"): for every SDTM check, break the SDTM data in exactly the way the check
 * exists to catch, and require the check to fail. A check that passes on broken data tests nothing.
 */
const BREAK: Record<string, (d: SdtmData) => void> = {
  'every USUBJID in every domain is in DM': (d) => {
    first(rows(d, 'AE'), 'AE')['USUBJID'] = 'ORVANTA-301-999-0001';
  },
  'keys are unique: DM USUBJID; SV (USUBJID, VISITNUM); SUPPDM (USUBJID, QNAM); RELREC (RELID, RDOMAIN); others (USUBJID, --SEQ)':
    (d) => {
      rows(d, 'TR').push({ ...first(rows(d, 'TR'), 'TR') });
    },
  '--SEQ is 1..n without gaps within each subject': (d) => {
    const u = first(rows(d, 'EX'), 'EX')['USUBJID'];
    const ex = of(d, 'EX', u);
    (ex[ex.length - 1] as Row)['EXSEQ'] = ex.length + 1;
  },
  'every --DTC is ISO 8601 (complete or partial) and on or before the cut-off': (d) => {
    first(rows(d, 'AE'), 'AE')['AESTDTC'] = '05-MAR-2023';
  },
  'CT-controlled values are in the subset of data-spec §7 (or a documented sponsor list)': (d) => {
    first(rows(d, 'AE'), 'AE')['AEOUT'] = 'RESOLVED';
  },
  'Required variables are never null': (d) => {
    first(rows(d, 'DS'), 'DS')['DSTERM'] = null;
  },
  'treatment dates: consent <= randomization <= RFXSTDTC <= RFXENDTC <= cut-off; RFXSTDTC null iff not treated':
    (d) => {
      first(treated(d), 'treated')['RFXSTDTC'] = null;
    },
  'death: DTHFL = Y iff DTHDTC iff a DD record, with the same date': (d) => {
    first(dead(d), 'dead')['DTHFL'] = null;
  },
  'nothing in TR / RS / EX after the death date': (d) => {
    const u = first(
      dead(d).filter((r) => r['RFXSTDTC'] !== null),
      'treated death',
    )['USUBJID'];
    dmOf(d, u)['DTHDTC'] = '2022-09-01'; // before the first randomization of the study
  },
  'AE timing: start >= first dose, end >= start; AEOUT = FATAL iff AESDTH = Y, then end = death': (
    d,
  ) => {
    first(
      rows(d, 'AE').filter((r) => r['AEOUT'] === 'FATAL'),
      'fatal AE',
    )['AESDTH'] = 'N';
  },
  'investigator response in RS equals RECIST 1.1 applied to TR / TU at every scan': (d) => {
    const pr = first(
      rows(d, 'RS').filter((r) => r['RSTESTCD'] === 'OVRLRESP' && r['RSSTRESC'] === 'PR'),
      'PR scan',
    );
    pr['RSSTRESC'] = 'CR';
  },
  'first subsequent therapy (LINE 2) starts after the last dose (after randomization if never dosed)':
    (d) => {
      const l2 = first(
        rows(d, 'CM').filter((r) => r['CMSCAT'] === 'LINE 2'),
        'line 2',
      );
      l2['CMSTDTC'] = dmOf(d, l2['USUBJID'])['RFXSTDTC'] ?? '2022-01-01';
    },
  'strata in SUPPDM agree with GF / MH / RS source data for >= 97% of randomized subjects': (d) => {
    for (const r of rows(d, 'SUPPDM').filter((x) => x['QNAM'] === 'STRATECO'))
      r['QVAL'] = r['QVAL'] === '0' ? '1' : '0';
  },
  'biomarkers: BRAF mutant only in RAS wild-type; randomized subjects are MSI-Stable': (d) => {
    const u = first(
      rows(d, 'DM').filter((r) => r['ARMCD'] !== null),
      'randomized',
    )['USUBJID'];
    first(
      of(d, 'GF', u).filter((r) => r['GFTESTCD'] === 'MICRISTB'),
      'MSI row',
    )['GFSTRESC'] = 'MSI-High';
  },
  'screen failures: ARMNRS = SCREEN FAILURE, no EX / TR / RS beyond screening / AE / SUPPDM': (
    d,
  ) => {
    const u = first(sf(d), 'SF')['USUBJID'] as string;
    rows(d, 'AE').push({ ...first(rows(d, 'AE'), 'AE'), USUBJID: u });
  },
  'last dose on or before death': (d) => {
    const u = first(
      dead(d).filter((r) => r['RFXENDTC'] !== null),
      'treated death',
    );
    u['RFXENDTC'] = '2024-12-05';
    u['DTHDTC'] = '2024-12-01';
  },
  'every dose on or before the end-of-treatment disposition date': (d) => {
    const eot = first(
      rows(d, 'DS').filter((r) => r['DSSCAT'] === 'STUDY TREATMENT'),
      'EOT',
    );
    eot['DSSTDTC'] = '2020-01-01';
  },
  'cause of death ADVERSE EVENT iff an AE with AEOUT = FATAL': (d) => {
    first(
      rows(d, 'DD').filter((r) => r['DDSTRESC'] === 'PROGRESSIVE DISEASE'),
      'PD death',
    )['DDSTRESC'] = 'ADVERSE EVENT';
  },
  'DS DEATH (STUDY PARTICIPATION) iff DTHFL = Y': (d) => {
    first(
      rows(d, 'DS').filter(
        (r) => r['DSDECOD'] === 'DEATH' && r['DSSCAT'] === 'STUDY PARTICIPATION',
      ),
      'DS death',
    )['DSDECOD'] = 'LOST TO FOLLOW-UP';
  },
  'treatment stopped for ADVERSE EVENT has an AE with AEACN = DRUG WITHDRAWN': (d) => {
    const eot = first(
      rows(d, 'DS').filter(
        (r) => r['DSSCAT'] === 'STUDY TREATMENT' && r['DSDECOD'] === 'ADVERSE EVENT',
      ),
      'AE discontinuation',
    );
    for (const r of of(d, 'AE', eot['USUBJID']))
      if (r['AEACN'] === 'DRUG WITHDRAWN') r['AEACN'] = 'DOSE NOT CHANGED';
  },
  'no date before the birth year-month (compared at the precision of BRTHDTC)': (d) => {
    first(treated(d), 'treated')['BRTHDTC'] = '2030-01';
  },
  'baseline flags: all TRLOBXFL = Y records of a subject come from one scan, one per lesion and test':
    (d) => {
      first(
        rows(d, 'TR').filter((r) => r['VISITNUM'] !== 10 && r['TRORRES'] !== null),
        'post-baseline TR',
      )['TRLOBXFL'] = 'Y';
    },
  'biologic rule: anti-EGFR iff RAS wild-type, BRAF wild-type and left-sided; EX biologic = SUPPDM BIOLOGIC':
    (d) => {
      first(
        rows(d, 'SUPPDM').filter((r) => r['QNAM'] === 'BIOLOGIC' && r['QVAL'] === 'CETUXIMAB'),
        'cetuximab',
      )['QVAL'] = 'BEVACIZUMAB';
    },
  'RELREC: every relationship has two datasets whose link variable exists; ONE side unique; linked values exist':
    (d) => {
      first(
        rows(d, 'TR').filter((r) => r['TRLNKID'] === 'T01'),
        'T01',
      )['TRLNKID'] = 'T99';
    },
  'SV: every visit is planned (SVPRESP = Y); SVOCCUR = N only for a scan with no date and no TR, between two scans':
    (d) => {
      const sv = first(
        rows(d, 'SV').filter((r) => r['VISITNUM'] === 1008 && r['SVOCCUR'] === 'Y'),
        'week-8 visit',
      );
      sv['SVOCCUR'] = 'N';
    },
};

describe('SDTM consistency assertions (data-spec §5.5, SDTM level)', () => {
  const data: Record<number, SdtmData> = {};
  beforeAll(() => {
    for (const seed of [1, 2, 3]) data[seed] = toSdtm(generate(seed));
  });

  for (const [name, { ref, check }] of Object.entries(SDTM_CHECKS)) {
    it(`${ref}: ${name} (seeds 1-3)`, () => {
      for (const seed of [1, 2, 3]) expect(check(data[seed] as SdtmData, SDTM_SPEC)).toEqual([]);
    });
    it(`${ref}: ${name} fails on broken data`, () => {
      const broken = structuredClone(data[1] as SdtmData);
      const brk = BREAK[name];
      if (!brk) throw new Error(`no BREAK for ${name}`);
      brk(broken);
      expect(check(broken, SDTM_SPEC).length).toBeGreaterThan(0);
    });
  }

  it('every check has exactly one BREAK', () => {
    expect(Object.keys(BREAK).sort()).toEqual(Object.keys(SDTM_CHECKS).sort());
  });
});

describe('information-level findings', () => {
  it('RACE / ETHNIC: the retired codelist is INFO; a value outside its frozen list is an A05 error', () => {
    const data = toSdtm(generate(1));
    const info = (
      SDTM_INFO['values bound to a codelist that the current CT package has retired'] as {
        check: (d: SdtmData, s: typeof SDTM_SPEC) => string[];
      }
    ).check(data, SDTM_SPEC);
    expect(info).toHaveLength(2);
    expect(info[0]).toMatch(
      /^INFO DM\.RACE: codelist C74457 \(CT 2025-09-26\) retired in CT 2026-03-27; 579 values, 0 outside it$/,
    );
    expect(info[1]).toMatch(/^INFO DM\.ETHNIC: codelist C66790 /);
    const a05 =
      SDTM_CHECKS[
        'CT-controlled values are in the subset of data-spec §7 (or a documented sponsor list)'
      ]!;
    expect(a05.check(data, SDTM_SPEC)).toEqual([]);
    // A value outside the frozen CT 2025-09-26 list fails A05 (so pnpm verify fails), and the
    // retired-codelist note is still given.
    const broken = structuredClone(data);
    (broken.domains['DM'] as Row[])[0]!['RACE'] = 'MULTIPLE';
    (broken.domains['DM'] as Row[])[1]!['ETHNIC'] = 'UNKNOWN';
    expect(a05.check(broken, SDTM_SPEC)).toEqual(['DM.RACE = MULTIPLE', 'DM.ETHNIC = UNKNOWN']);
    const info2 = SDTM_INFO[
      'values bound to a codelist that the current CT package has retired'
    ]!.check(broken, SDTM_SPEC);
    expect(info2[0]).toMatch(/1 outside it$/);
  });
});
