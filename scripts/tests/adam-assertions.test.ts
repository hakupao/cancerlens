import { beforeAll, describe, expect, it } from 'vitest';
import type { AdamData } from '../../src/pipeline/adam/index.ts';
import { runPipeline } from '../../src/pipeline/index.ts';
import type { Row, SdtmData } from '../../src/pipeline/sdtm/types.ts';
import { ADAM_CHECKS } from '../lib/adam-checks.ts';

const ds = (a: AdamData, d: string) => a.datasets[d] as Row[];
const first = <T>(xs: T[], what: string): T => {
  const x = xs[0];
  if (x === undefined) throw new Error(`no ${what} in the dataset`);
  return x;
};
const param = (a: AdamData, d: string, p: string) => ds(a, d).filter((r) => r['PARAMCD'] === p);

/**
 * Guard tests: for every ADaM check, break the ADaM data in exactly the way the check exists to
 * catch, and require the check to fail. A check that passes on broken data tests nothing.
 */
const BREAK: Record<string, (a: AdamData) => void> = {
  'ADSL and DM: one ADSL record per DM subject, and no other': (a) => {
    ds(a, 'ADSL').pop();
  },
  'every ADaM record has a USUBJID in ADSL': (a) => {
    first(ds(a, 'ADAE'), 'AE')['USUBJID'] = 'ORVANTA-301-999-0001';
  },
  'unique keys: ADSL USUBJID; ADTTE (USUBJID, PARAMCD); ADRS BOR / CBOR once per subject; ADAE (USUBJID, AESEQ)':
    (a) => {
      ds(a, 'ADTTE').push({ ...first(ds(a, 'ADTTE'), 'TTE') });
    },
  'treatment dates: RANDDT <= TRTSDT <= TRTEDT <= DCUTDT; TRTSDT null iff SAFFL = N': (a) => {
    const r = first(
      ds(a, 'ADSL').filter((x) => x['SAFFL'] === 'Y'),
      'treated',
    );
    r['TRTSDT'] = (r['RANDDT'] as number) - 1;
  },
  'PFS <= OS (AVAL) for every ITT subject': (a) => {
    const p = first(param(a, 'ADTTE', 'PFS'), 'PFS');
    p['AVAL'] = 99999;
  },
  'death: PFS death event on the OS date = DTHDT; DTHFL = Y iff DTHDT; OS event iff death': (a) => {
    const p = first(
      param(a, 'ADTTE', 'PFS').filter((r) => r['EVNTDESC'] === 'DEATH'),
      'PFS death',
    );
    p['ADT'] = (p['ADT'] as number) - 1;
  },
  'first PD on or before death; no response assessment after death': (a) => {
    const r = first(
      ds(a, 'ADSL').filter((x) => x['DTHFL'] === 'Y' && x['RSEVALFL'] === 'Y'),
      'dead',
    );
    r['DTHDT'] = r['RANDDT'] ?? null;
  },
  'AE timing: ASTDT >= TRTSDT; AENDT >= ASTDT; AEOUT = FATAL iff AESDTH = Y, then AENDT = DTHDT': (
    a,
  ) => {
    first(
      ds(a, 'ADAE').filter((r) => r['AEOUT'] === 'FATAL'),
      'fatal',
    )['AESDTH'] = 'N';
  },
  'BOR agrees with the best % change (ADTR DTYPE = MINIMUM)': (a) => {
    const b = first(
      param(a, 'ADRS', 'BOR').filter((r) => r['AVALC'] === 'PR'),
      'PR',
    );
    b['AVALC'] = 'SD';
  },
  'CNSR is 0 or 1; CNSR = 0 only for DISEASE PROGRESSION / DEATH; AVAL >= 1': (a) => {
    first(ds(a, 'ADTTE'), 'TTE')['CNSR'] = 2;
  },
  'DOR exists iff BOR is CR or PR; DOR starts >= RANDDT + 42': (a) => {
    first(
      param(a, 'ADRS', 'BOR').filter((r) => r['AVALC'] === 'SD'),
      'SD',
    )['AVALC'] = 'PR';
  },
  'new therapy after the last dose (after RANDDT if not treated); before PD in <= 10% of ITT': (
    a,
  ) => {
    const r = first(
      ds(a, 'ADSL').filter((x) => x['NACTDT'] !== null && x['TRTEDT'] !== null),
      'NACT',
    );
    r['NACTDT'] = r['TRTEDT'] ?? null;
  },
  'populations: SAFFL = Y => ITTFL = Y; ITTFL = RANDFL; RSEVALFL = Y => ITTFL = Y': (a) => {
    first(
      ds(a, 'ADSL').filter((x) => x['ITTFL'] === 'N'),
      'screen failure',
    )['SAFFL'] = 'Y';
  },
  'strata as randomized agree with RASSTAT / PRIMSIDE / ECOGBL for >= 97% of ITT': (a) => {
    for (const r of ds(a, 'ADSL')
      .filter((x) => x['ITTFL'] === 'Y')
      .slice(0, 30))
      r['STRAT3R'] = '9';
  },
  'biomarkers: BRAF MUTANT => RAS WILD-TYPE; ITT => MSS': (a) => {
    first(
      ds(a, 'ADSL').filter((x) => x['ITTFL'] === 'Y'),
      'ITT',
    )['MSISTAT'] = 'MSI-H';
  },
  'screen failures (RANDFL = N): no TRT01P and no ADTTE / ADRS / ADTR / ADAE records': (a) => {
    const sf = first(
      ds(a, 'ADSL').filter((x) => x['RANDFL'] === 'N'),
      'screen failure',
    );
    ds(a, 'ADTTE').push({ ...first(ds(a, 'ADTTE'), 'TTE'), USUBJID: sf['USUBJID'] ?? null });
  },
  'DCSREAS = DEATH iff DTHFL = Y': (a) => {
    first(
      ds(a, 'ADSL').filter((x) => x['DCSREAS'] === 'DEATH'),
      'death',
    )['DCSREAS'] = 'LOST TO FOLLOW-UP';
  },
  'last dose on or before death': (a) => {
    const r = first(
      ds(a, 'ADSL').filter((x) => x['DTHDT'] !== null && x['TRTEDT'] !== null),
      'dead',
    );
    r['TRTEDT'] = (r['DTHDT'] as number) + 1;
  },
  'DTHCAUS = ADVERSE EVENT iff an ADAE record with AEOUT = FATAL': (a) => {
    first(
      ds(a, 'ADSL').filter((x) => x['DTHCAUS'] === 'ADVERSE EVENT'),
      'AE death',
    )['DTHCAUS'] = 'OTHER';
  },
  'LSTALVDT <= DTHDT when dead, <= DCUTDT, and backed by a record that proves the subject alive': (
    a,
  ) => {
    // an alive subject whose last-known-alive date moves to a day with no supporting record
    const r = first(
      ds(a, 'ADSL').filter((x) => x['DTHFL'] === null && x['ITTFL'] === 'Y'),
      'alive',
    );
    r['LSTALVDT'] = (r['LSTALVDT'] as number) - 1;
  },
  'treatment stopped for ADVERSE EVENT has an ADAE record with AEACN = DRUG WITHDRAWN': (a) => {
    const r = first(
      ds(a, 'ADSL').filter((x) => x['DCTREAS'] === 'ADVERSE EVENT'),
      'AE stop',
    );
    for (const ae of ds(a, 'ADAE').filter((x) => x['USUBJID'] === r['USUBJID']))
      ae['AEACN'] = 'DOSE NOT CHANGED';
  },
  'single baseline: the ADTR ABLFL record is the TR TRLOBXFL scan, and BSLD = ADTR BASE': (a) => {
    const r = first(
      ds(a, 'ADTR').filter((x) => x['ABLFL'] === null && x['DTYPE'] === null),
      'post-baseline',
    );
    r['ABLFL'] = 'Y';
  },
  'first subsequent line: NACTDT = SUBL2SDT': (a) => {
    const r = first(
      ds(a, 'ADSL').filter((x) => x['NACTDT'] !== null),
      'NACT',
    );
    r['SUBL2SDT'] = (r['NACTDT'] as number) + 1;
  },
  'biologic rule: BIOLCAT = ANTI-EGFR iff RAS and BRAF wild-type and left-sided (source data)': (
    a,
  ) => {
    first(
      ds(a, 'ADSL').filter((x) => x['BIOLCAT'] === 'ANTI-EGFR'),
      'anti-EGFR',
    )['PRIMSIDE'] = 'RIGHT';
  },
  'TEAE flag: Y exactly when SAFFL = Y and TRTSDT <= ASTDT <= TRTEDT + 30': (a) => {
    first(
      ds(a, 'ADAE').filter((x) => x['TRTEMFL'] === 'Y'),
      'TEAE',
    )['TRTEMFL'] = null;
  },
  'worst-grade flags: one AOCCIFL per subject, one AOCCPIFL per term, one AOCCSIFL per group, each on a record with the worst TEAE grade':
    (a) => {
      first(
        ds(a, 'ADAE').filter((x) => x['AOCCIFL'] === 'Y'),
        'AOCCIFL',
      )['AOCCIFL'] = null;
    },
};

describe('ADaM consistency assertions (data-spec §5.5, ADaM level)', () => {
  const data: Record<number, { sdtm: SdtmData; adam: AdamData }> = {};
  beforeAll(() => {
    for (const seed of [1, 2, 3]) data[seed] = runPipeline(seed);
  });

  for (const [name, { ref, check }] of Object.entries(ADAM_CHECKS)) {
    it(`${ref}: ${name} (seeds 1-3)`, () => {
      for (const seed of [1, 2, 3]) {
        const d = data[seed] as { sdtm: SdtmData; adam: AdamData };
        expect(check(d.adam, d.sdtm)).toEqual([]);
      }
    });
    it(`${ref}: ${name} fails on broken data`, () => {
      const d = data[1] as { sdtm: SdtmData; adam: AdamData };
      const broken = structuredClone(d.adam);
      const brk = BREAK[name];
      if (!brk) throw new Error(`no BREAK for ${name}`);
      brk(broken);
      expect(check(broken, d.sdtm).length).toBeGreaterThan(0);
    });
  }

  it('every check has exactly one BREAK', () => {
    expect(Object.keys(BREAK).sort()).toEqual(Object.keys(ADAM_CHECKS).sort());
  });
});
