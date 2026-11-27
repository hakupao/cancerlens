import { beforeAll, describe, expect, it } from 'vitest';
import { crfDate, parseCrfDate } from '../../src/pipeline/generate/dates.ts';
import { generate, type CdashData } from '../../src/pipeline/generate/index.ts';
import { CHECKS } from '../lib/cdash-checks.ts';

type Row = Record<string, string | number | null>;
const day = (s: unknown) => parseCrfDate(s as string) as number;
const key = (r: Row) => `${r['SITEID']}-${r['SUBJID']}`;
const rows = (d: CdashData, f: string) => (d.forms as unknown as Record<string, Row[]>)[f] as Row[];
const of = (d: CdashData, f: string, k: string) => rows(d, f).filter((r) => key(r) === k);
const first = <T>(xs: T[], what: string): T => {
  const x = xs[0];
  if (x === undefined) throw new Error(`no ${what} in the dataset`);
  return x;
};
const randomizedKeys = (d: CdashData) => rows(d, 'F08').map(key);
const lastDose = (d: CdashData, k: string) =>
  Math.max(...of(d, 'F12', k).map((r) => day(r['EXSTDAT'])));

/**
 * Guard tests ("拆守卫"): for every check, break the data in exactly the way the check exists to
 * catch, and require the check to fail. A check that still passes on broken data tests nothing.
 */
const BREAK: Record<string, (d: CdashData) => void> = {
  'dates are valid CRF dates on or before DCUTDT': (d) => {
    first(rows(d, 'F12'), 'EX')['EXSTDAT'] = '03-JAN-2025';
  },
  'no full date before the birth year-month': (d) => {
    const k = first(randomizedKeys(d), 'subject');
    first(of(d, 'F01', k), 'DM')['BRTHYY'] = 2023;
  },
  'identity: site 101-148, 4-digit subject, one F01/F02/F03 and every record has a DM': (d) => {
    rows(d, 'F13').push({ ...first(rows(d, 'F13'), 'AE'), SITEID: '999' });
  },
  'screen failures have only F01, F02, F03, F07 and F17': (d) => {
    const sf = first(
      rows(d, 'F01')
        .map(key)
        .filter((k) => !randomizedKeys(d).includes(k)),
      'screen failure',
    );
    const [site, subj] = sf.split('-');
    rows(d, 'F12').push({
      ...first(rows(d, 'F12'), 'EX'),
      SITEID: site as string,
      SUBJID: subj as string,
    });
  },
  'treatment dates: rand <= first dose (<= rand + 3) <= last dose; EX only when randomized': (
    d,
  ) => {
    const k = first(rows(d, 'F12'), 'EX');
    const r = first(of(d, 'F08', key(k)), 'F08');
    r['DSSTDAT'] = crfDate(day(r['DSSTDAT']) - 10);
  },
  'study treatment matches arm, CHEMOBB and BIOLOGIC; cycles 14 +- 3 days apart': (d) => {
    const soc = first(
      rows(d, 'F08')
        .filter((r) => r['ARMCD'] === 'SOC')
        .map(key),
      'SOC subject',
    );
    first(of(d, 'F12', soc), 'EX')['EXTRT'] = 'KVR-3318';
  },
  'biologic rule: anti-EGFR iff RAS wt, BRAF wt and left-sided (source data)': (d) => {
    first(
      rows(d, 'F08').filter((r) => r['BIOLOGIC'] === 'CETUXIMAB'),
      'cetuximab subject',
    )['BIOLOGIC'] = 'BEVACIZUMAB';
  },
  'biomarkers: BRAF only in RAS wild-type; randomized are MSS with a full panel': (d) => {
    const kras = first(
      rows(d, 'F07').filter((r) => r['GFSYM'] === 'KRAS' && r['GFORRES'] === 'DETECTED'),
      'KRAS mutant',
    );
    first(
      of(d, 'F07', key(kras)).filter((r) => r['GFSYM'] === 'BRAF'),
      'BRAF row',
    )['GFORRES'] = 'DETECTED';
  },
  'strata as randomized agree with source data for >= 97% of ITT': (d) => {
    rows(d, 'F08').forEach((r, i) => {
      if (i % 20 === 0) r['STRATECO'] = r['STRATECO'] === '0' ? '1' : '0';
    });
  },
  'no dosing after death or after the end-of-treatment date': (d) => {
    const eot = first(rows(d, 'F16'), 'EOT');
    const ex = first(of(d, 'F12', key(eot)), 'EX');
    rows(d, 'F12').push({
      ...ex,
      EXSTDAT: crfDate(day(eot['DSSTDAT']) + 1),
      EXENDAT: crfDate(day(eot['DSSTDAT']) + 1),
    });
  },
  'nothing is recorded after death; first PD on or before death': (d) => {
    const dead = first(
      rows(d, 'F19').filter((r) => of(d, 'F10', key(r)).length > 1),
      'death with scans',
    );
    const tr = of(d, 'F10', key(dead));
    dead['DTHDAT'] = crfDate(day(tr[tr.length - 1]?.['VISDAT']) - 1);
  },
  'death is consistent across DD, EOS and survival status': (d) => {
    const i = rows(d, 'F17').findIndex((r) => r['DSDECOD'] === 'DEATH');
    rows(d, 'F17').splice(i, 1);
  },
  'AE timing: treated only, first dose <= start <= last dose + 30, end >= start, FATAL rules': (
    d,
  ) => {
    const ae = first(
      rows(d, 'F13').filter((r) => r['AEYN'] === 'Y'),
      'AE',
    );
    const firstDose = Math.min(...of(d, 'F12', key(ae)).map((r) => day(r['EXSTDAT'])));
    ae['AESTDAT'] = crfDate(firstDose - 1);
  },
  'cause of death ADVERSE EVENT iff a fatal AE': (d) => {
    first(
      rows(d, 'F19').filter((r) => r['DDORRES'] === 'ADVERSE EVENT'),
      'AE death',
    )['DDORRES'] = 'OTHER';
  },
  'treatment stopped for AE has an AE with DRUG WITHDRAWN, and no dose after it': (d) => {
    const eot = first(
      rows(d, 'F16').filter((r) => r['DSDECOD'] === 'ADVERSE EVENT'),
      'AE discontinuation',
    );
    for (const r of of(d, 'F13', key(eot)))
      if (r['AEACN'] === 'DRUG WITHDRAWN') r['AEACN'] = 'DOSE NOT CHANGED';
  },
  'investigator response equals RECIST 1.1 applied to TR / TU at every scan': (d) => {
    first(
      rows(d, 'F11').filter((r) => r['RSTEST'] === 'Overall Response' && r['RSORRES'] === 'PR'),
      'PR',
    )['RSORRES'] = 'SD';
  },
  'BOR agrees with % change (CR = -100, PR <= -30, -100 or <= -30 at a non-PD scan => CR / PR)': (
    d,
  ) => {
    // A subject whose responses say CR, but one target is still measurable: BOR CR with best change > -100.
    const cr = first(
      rows(d, 'F11').filter((r) => r['RSTEST'] === 'Overall Response' && r['RSORRES'] === 'CR'),
      'CR',
    );
    for (const r of of(d, 'F10', key(cr)))
      if (r['VISIT'] !== 'SCREENING' && r['TRTEST'] === 'Longest Diameter') r['TRORRES'] = '4';
  },
  'scan schedule: baseline within 28 days before randomization, then planned day +- 7; nothing after PD':
    (d) => {
      const tr = first(
        rows(d, 'F10').filter((r) => r['VISIT'] === 'WEEK 8 TUMOR ASSESSMENT'),
        'week 8 scan',
      );
      for (const f of ['F10', 'F11']) {
        for (const r of of(d, f, key(tr)))
          if (r['VISIT'] === tr['VISIT']) r['VISDAT'] = crfDate(day(r['VISDAT']) + 20);
      }
    },
  'subsequent therapy: after the last dose, line 2 on/after PD (except new-therapy-before-PD), line 3 after line 2':
    (d) => {
      const l2 = first(
        rows(d, 'F15').filter((r) => r['CMSCAT'] === 'LINE 2' && of(d, 'F12', key(r)).length > 0),
        'line 2',
      );
      l2['CMSTDAT'] = crfDate(lastDose(d, key(l2)));
    },
  'disposition: nothing dated after EOS; LTFU follows a failed contact; contacts only after EOT': (
    d,
  ) => {
    const eos = first(
      rows(d, 'F17').filter((r) => r['DSDECOD'] === 'LOST TO FOLLOW-UP'),
      'LTFU',
    );
    const ss = of(d, 'F18', key(eos));
    rows(d, 'F18').push({
      ...(ss[ss.length - 1] as Row),
      SSORRES: 'ALIVE',
      SSDAT: crfDate(day(eos['DSSTDAT']) + 3),
    });
  },
  'history: synchronous stage IV has one diagnosis date; adjuvant ended > 6 months before recurrence':
    (d) => {
      const iv = first(
        rows(d, 'F05').filter((r) => String(r['RSORRES']).startsWith('STAGE IV')),
        'stage IV',
      );
      const mh = of(d, 'F04', key(iv));
      (mh[1] as Row)['MHSTDAT'] = crfDate(day((mh[1] as Row)['MHSTDAT']) + 30);
    },
  'safety follow-up 30 (+7) days after the last dose': (d) => {
    const sfu = first(
      rows(d, 'F18').filter((r) => r['VISIT'] === 'SAFETY FOLLOW-UP'),
      'SFU',
    );
    sfu['SSDAT'] = crfDate(day(sfu['SSDAT']) + 20);
  },
  'survival follow-up every 12 weeks (+- 7 days) after EOT': (d) => {
    const sv = first(
      rows(d, 'F18').filter(
        (r) => r['VISIT'] === 'SURVIVAL FOLLOW-UP 1' && r['SSORRES'] === 'ALIVE',
      ),
      'SV1',
    );
    sv['SSDAT'] = crfDate(day(sv['SSDAT']) - 42);
  },
  'unique keys: one record per subject / visit / item in every form': (d) => {
    rows(d, 'F11').push({ ...first(rows(d, 'F11'), 'RS') });
  },
  'coded values are in the CT subset of data-spec §7 (or the sponsor lists of §3)': (d) => {
    first(rows(d, 'F01'), 'DM')['SEX'] = 'U';
  },
};

let data: CdashData;
beforeAll(() => {
  data = generate(1);
});

describe('CDASH consistency assertions hold on seed 1 (a fixed test seed)', () => {
  for (const [name, { ref, check }] of Object.entries(CHECKS)) {
    it(`${ref}: ${name}`, () => {
      expect(check(data)).toEqual([]);
    });
  }

  it('also on other seeds', () => {
    for (const seed of [2, 3]) {
      const d = generate(seed);
      for (const [name, { check }] of Object.entries(CHECKS))
        expect([name, check(d)]).toEqual([name, []]);
    }
  });
});

describe('guard tests: each assertion fails on data broken the way it guards against', () => {
  it('every check has a guard test', () => {
    expect(Object.keys(BREAK).sort()).toEqual(Object.keys(CHECKS).sort());
  });
  for (const [name, breakIt] of Object.entries(BREAK)) {
    it(`fails when broken: ${name}`, () => {
      const broken = structuredClone(data);
      breakIt(broken);
      const check = CHECKS[name]?.check;
      expect(check).toBeDefined();
      expect((check as (d: CdashData) => string[])(broken).length).toBeGreaterThan(0);
    });
  }
});
