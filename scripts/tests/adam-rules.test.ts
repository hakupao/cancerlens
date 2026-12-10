import { beforeAll, describe, expect, it } from 'vitest';
import {
  ADAM_SPEC,
  BUILDERS,
  DERIVES,
  percent,
  plannedDay,
  slotOf,
  toAdam,
  type AdamData,
} from '../../src/pipeline/adam/index.ts';
import type { Row } from '../../src/pipeline/sdtm/types.ts';
import { DCUT, dt, sdtmOf, subject } from '../lib/adam-fixture.ts';

/**
 * One test per derivation rule group of spec/adam.json, per op, per derive function and per
 * record builder, on hand-written SDTM fragments (scripts/lib/adam-fixture.ts). Expected values
 * are worked out by hand from data-spec §5.0-§5.4; the worked examples A-D of §5.2 are cases 1-4.
 * The last block requires that every rule group, op, derive and builder has a test here.
 */
const SD = (...d: number[]): [number, string][] => d.map((x) => [x, 'SD']);
const FIXTURE = sdtmOf(
  // 1-4: data-spec §5.2 worked examples A-D
  subject(1, {
    ovr: [...SD(56, 112, 168, 224, 280), [420, 'PD']],
    panel: [['ERBB2', 'CPNUMAMP', 'DETECTION', 'DETECTED']],
  }),
  subject(2, { arm: 'SOC', ovr: [...SD(56, 112, 168, 224, 280, 336), [504, 'PD']] }),
  subject(3, { ovr: [...SD(56, 112, 168, 224, 280), [504, 'PD']] }),
  subject(4, { ovr: SD(56, 112), deathDay: 230 }),
  // 5-6: death with no assessment at all: the limit is day 112 + 7 = 119
  subject(5, { deathDay: 119, deathCause: 'ADVERSE EVENT' }),
  subject(6, { deathDay: 120 }),
  // 7: new anticancer therapy (day 150) before PD (day 168)
  subject(7, { ovr: [...SD(56, 112), [168, 'PD']], lines: [[2, 'REGORAFENIB', 150, null]] }),
  // 8: responder, confirmed CR, still alive; a failed contact after the last ALIVE one
  subject(8, {
    panel: [
      ['APC', 'SHRTVAR', 'DETECTION', 'DETECTED'],
      ['APC', 'SHRTVAR', 'PREDICTED AMINO ACID CHANGE', 'p.R1450*'],
      ['ERBB2', 'CPNUMAMP', 'DETECTION', 'NOT DETECTED'],
    ],
    orvbm1: 87.3,
    ovr: [
      [56, 'PR'],
      [112, 'PR'],
      [168, 'CR'],
      [224, 'CR'],
    ],
    tr: [
      [0, [30, 20]],
      [56, [18, 12]],
      [112, [10, 6]],
      [168, [0, 0]],
      [224, [0, 0]],
    ],
    ss: [
      [300, 'ALIVE'],
      [400, 'UNKNOWN'],
    ],
  }),
  // 9: unconfirmed PR followed by PD
  subject(9, {
    ovr: [
      [56, 'PR'],
      [112, 'PD'],
    ],
  }),
  // 10-11: SD before day 42 only; then PD
  subject(10, { ovr: SD(30) }),
  subject(11, { ovr: [...SD(30), [56, 'PD']] }),
  // 12: screen failure
  subject(12, { screenFailure: true, ie: ['dMMR / MSI-H tumour'], genes: { MSI: 'MSI-High' } }),
  // 13: randomized, never treated
  subject(13, { untreated: true }),
  // 14: adverse events around the TEAE window (last dose day 17, window ends day 47)
  subject(14, {
    ae: [
      ['Nausea', 'Digestive system', 5, 10, '2'],
      ['Nausea', 'Digestive system', 20, 25, '3'],
      ['Diarrhoea', 'Digestive system', 30, null, '3'],
      ['Fever', 'Whole body', 47, 50, '1'],
      ['Cough', 'Breathing', 48, 49, '4'],
    ],
  }),
  // 15: baseline / subgroup variables
  subject(15, {
    country: 'USA',
    age: 65,
    genes: { KRAS: 'DETECTED' },
    panel: [
      ['KRAS', 'SNV', 'PREDICTED AMINO ACID CHANGE', 'p.G12D'],
      ['TP53', 'SHRTVAR', 'DETECTION', 'DETECTED'],
      ['TP53', 'SHRTVAR', 'PREDICTED AMINO ACID CHANGE', 'p.R175H'],
    ],
    orvbm1: 'NOT DONE',
    mh: { site: 'CECUM', initial: '2021-05-10', metastatic: '2022-12-01' },
    priorAdjuvant: true,
    biologic: 'CETUXIMAB',
    sites: ['LIVER'],
    ntSite: 'LIVER',
    tr: [[0, [40]]],
    eot: [200, 'ADVERSE EVENT'],
    eos: [300, 'WITHDRAWAL BY SUBJECT'],
    lines: [
      [2, 'FOLFIRI + BEVACIZUMAB', 210, 260],
      [3, 'INVESTIGATIONAL AGENT', 280, null],
    ],
  }),
  // 16: a scan with a target NOT DONE
  subject(16, {
    ovr: [
      [56, 'NE'],
      [112, 'PR'],
    ],
    tr: [
      [0, [30, 20]],
      [56, [25, null]],
      [112, [20, 10]],
    ],
  }),
);

let adam: AdamData;
beforeAll(() => {
  adam = toAdam(FIXTURE);
});
const U = (n: number) => `ORVANTA-301-101-${String(n).padStart(4, '0')}`;
const rows = (ds: string, n: number, where: Record<string, unknown> = {}): Row[] =>
  (adam.datasets[ds] ?? []).filter(
    (r) => r['USUBJID'] === U(n) && Object.entries(where).every(([k, v]) => r[k] === v),
  );
const one = (ds: string, n: number, where: Record<string, unknown> = {}): Row => {
  const r = rows(ds, n, where);
  if (r.length !== 1) throw new Error(`${ds} ${n} ${JSON.stringify(where)}: ${r.length} records`);
  return r[0] as Row;
};
const adsl = (n: number) => one('ADSL', n);
const tte = (n: number, p: string) => one('ADTTE', n, { PARAMCD: p });
const bor = (n: number, p = 'BOR') => one('ADRS', n, { PARAMCD: p });
const pick = (r: Row, ...k: string[]) => Object.fromEntries(k.map((x) => [x, r[x]]));

const RULE_TESTS: Record<string, () => void> = {
  'ADSL-ID': () => {
    expect(pick(adsl(15), 'COUNTRY', 'REGION1', 'AGE', 'AGEGR1', 'AGEGR1N')).toEqual({
      COUNTRY: 'USA',
      REGION1: 'NORTH AMERICA',
      AGE: 65,
      AGEGR1: '>=65',
      AGEGR1N: 2,
    });
    expect(pick(adsl(1), 'REGION1', 'AGEGR1', 'AGEGR1N', 'SITEID', 'SUBJID')).toEqual({
      REGION1: 'ASIA-PACIFIC',
      AGEGR1: '<65',
      AGEGR1N: 1,
      SITEID: '101',
      SUBJID: '0001',
    });
  },
  'ADSL-POP': () => {
    expect(pick(adsl(1), 'RANDFL', 'ITTFL', 'SAFFL', 'RSEVALFL')).toEqual({
      RANDFL: 'Y',
      ITTFL: 'Y',
      SAFFL: 'Y',
      RSEVALFL: 'Y',
    });
    expect(pick(adsl(12), 'RANDFL', 'ITTFL', 'SAFFL', 'RSEVALFL')).toEqual({
      RANDFL: 'N',
      ITTFL: 'N',
      SAFFL: 'N',
      RSEVALFL: null,
    });
    expect(pick(adsl(13), 'ITTFL', 'SAFFL')).toEqual({ ITTFL: 'Y', SAFFL: 'N' });
  },
  'ADSL-TRT': () => {
    expect(pick(adsl(2), 'TRT01P', 'TRT01PN', 'TRT01A', 'TRT01AN')).toEqual({
      TRT01P: 'Chemotherapy + Biologic',
      TRT01PN: 2,
      TRT01A: 'Chemotherapy + Biologic',
      TRT01AN: 2,
    });
    expect(pick(adsl(13), 'TRT01PN', 'TRT01A', 'TRT01AN')).toEqual({
      TRT01PN: 1,
      TRT01A: null,
      TRT01AN: null,
    });
    expect(adsl(12)['TRT01P']).toBeNull();
    // ARM / ACTARM stay null as in DM; ARMNRS, copied from DM, says why.
    expect([2, 13, 12].map((n) => pick(adsl(n), 'ARM', 'ACTARM', 'ARMNRS'))).toEqual([
      { ARM: 'Chemotherapy + Biologic', ACTARM: 'Chemotherapy + Biologic', ARMNRS: null },
      { ARM: 'KVR-3318 + Chemotherapy + Biologic', ACTARM: null, ARMNRS: 'ASSIGNED, NOT TREATED' },
      { ARM: null, ACTARM: null, ARMNRS: 'SCREEN FAILURE' },
    ]);
  },
  'ADSL-DATES': () => {
    expect(pick(adsl(1), 'RANDDT', 'TRTSDT', 'TRTEDT', 'TRTDURD')).toEqual({
      RANDDT: dt(1),
      TRTSDT: dt(3),
      TRTEDT: dt(17),
      TRTDURD: 15,
    });
    expect(pick(adsl(13), 'TRTSDT', 'TRTEDT', 'TRTDURD')).toEqual({
      TRTSDT: null,
      TRTEDT: null,
      TRTDURD: null,
    });
  },
  'ADSL-STRAT': () => {
    expect(pick(adsl(1), 'STRAT1R', 'STRAT2R', 'STRAT3R')).toEqual({
      STRAT1R: 'RAS WILD-TYPE',
      STRAT2R: 'LEFT',
      STRAT3R: '1',
    });
  },
  'ADSL-BASE': () => {
    expect(
      pick(adsl(15), 'RASSTAT', 'BRAFSTAT', 'MSISTAT', 'PRIMSITE', 'PRIMSIDE', 'DIAGDT', 'DIAGDTF'),
    ).toEqual({
      RASSTAT: 'MUTANT',
      BRAFSTAT: 'WILD-TYPE',
      MSISTAT: 'MSS',
      PRIMSITE: 'CECUM',
      PRIMSIDE: 'RIGHT',
      DIAGDT: Date.UTC(2021, 4, 10) / 864e5,
      DIAGDTF: null,
    });
    // initial diagnosis 2022-11 (day imputed to 15), metastatic 2022-12-01: 16 days -> synchronous
    expect(pick(adsl(1), 'DIAGDT', 'DIAGDTF', 'SYNMETFL', 'ECOGBL', 'STAGEDX')).toEqual({
      DIAGDT: Date.UTC(2022, 10, 15) / 864e5,
      DIAGDTF: 'D',
      SYNMETFL: 'Y',
      ECOGBL: 1,
      STAGEDX: 'III',
    });
    expect(adsl(15)['SYNMETFL']).toBe('N');
    expect(pick(adsl(15), 'LIVMETFL', 'LIVONLFL', 'METORGN', 'METORGGR', 'BSLD')).toEqual({
      LIVMETFL: 'Y',
      LIVONLFL: 'Y',
      METORGN: 1,
      METORGGR: '1',
      BSLD: 40,
    });
    expect(pick(adsl(1), 'LIVMETFL', 'LIVONLFL', 'METORGN', 'METORGGR', 'BSLD')).toEqual({
      LIVMETFL: 'Y',
      LIVONLFL: 'N',
      METORGN: 3,
      METORGGR: '>=2',
      BSLD: 50,
    });
    expect(pick(adsl(15), 'PRADJFL', 'CHEMOBB', 'BIOLOGIC', 'BIOLCAT')).toEqual({
      PRADJFL: 'Y',
      CHEMOBB: 'FOLFOX',
      BIOLOGIC: 'CETUXIMAB',
      BIOLCAT: 'ANTI-EGFR',
    });
    expect(pick(adsl(1), 'PRADJFL', 'BIOLCAT')).toEqual({ PRADJFL: 'N', BIOLCAT: 'ANTI-VEGF' });
    // ORV-BM1 from LB: a value, not done, no record
    expect([adsl(8), adsl(15), adsl(1)].map((r) => r['ORVBM1BL'])).toEqual([87.3, null, null]);
    // a protein change of an SNV (KRAS p.G12D, after the detection record) leaves RASSTAT alone
    expect(adsl(15)['RASSTAT']).toBe('MUTANT');
    expect(pick(adsl(12), 'PRADJFL', 'MSISTAT', 'RASSTAT', 'PRIMSITE', 'LIVMETFL')).toEqual({
      PRADJFL: null,
      MSISTAT: 'MSI-H',
      RASSTAT: 'WILD-TYPE',
      PRIMSITE: null,
      LIVMETFL: null,
    });
  },
  'ADSL-DISP': () => {
    expect(pick(adsl(12), 'SCRFREAS', 'EOTSTT', 'EOSSTT', 'DCSREAS')).toEqual({
      SCRFREAS: 'dMMR / MSI-H tumour',
      EOTSTT: null,
      EOSSTT: 'DISCONTINUED',
      DCSREAS: 'SCREEN FAILURE',
    });
    expect(pick(adsl(15), 'EOTSTT', 'DCTREAS', 'EOSSTT', 'DCSREAS', 'SCRFREAS')).toEqual({
      EOTSTT: 'DISCONTINUED',
      DCTREAS: 'ADVERSE EVENT',
      EOSSTT: 'DISCONTINUED',
      DCSREAS: 'WITHDRAWAL BY SUBJECT',
      SCRFREAS: null,
    });
    expect(pick(adsl(1), 'EOTSTT', 'DCTREAS', 'EOSSTT')).toEqual({
      EOTSTT: 'ONGOING',
      DCTREAS: null,
      EOSSTT: 'ONGOING',
    });
    expect(adsl(13)['EOTSTT']).toBeNull();
  },
  'ADSL-DEATH': () => {
    expect(pick(adsl(4), 'DTHFL', 'DTHDT', 'DTHCAUS', 'LSTALVDT')).toEqual({
      DTHFL: 'Y',
      DTHDT: dt(230),
      DTHCAUS: 'PROGRESSIVE DISEASE',
      LSTALVDT: dt(230),
    });
    // ALIVE on day 300 counts; the UNKNOWN contact on day 400 does not
    expect(adsl(8)['LSTALVDT']).toBe(dt(300));
    expect(adsl(1)['LSTALVDT']).toBe(dt(420));
    expect(adsl(13)['LSTALVDT']).toBe(dt(1));
  },
  'ADSL-LINES': () => {
    expect(pick(adsl(7), 'NACTDT', 'SUBL2C', 'SUBL2SDT', 'SUBL2EDT', 'SUBL3C')).toEqual({
      NACTDT: dt(150),
      SUBL2C: 'ORAL LATER-LINE AGENT',
      SUBL2SDT: dt(150),
      SUBL2EDT: null,
      SUBL3C: 'NONE',
    });
    expect(pick(adsl(15), 'SUBL2C', 'SUBL2EDT', 'SUBL3C', 'SUBL3SDT')).toEqual({
      SUBL2C: 'DOUBLET CHEMOTHERAPY ± ANTI-VEGF',
      SUBL2EDT: dt(260),
      SUBL3C: 'CLINICAL TRIAL',
      SUBL3SDT: dt(280),
    });
    expect(pick(adsl(8), 'NACTDT', 'SUBL2C')).toEqual({ NACTDT: null, SUBL2C: null });
  },
  'ADSL-DCUT': () => {
    expect(adsl(1)['DCUTDT']).toBe(Date.UTC(2024, 11, 5) / 864e5);
    expect(DCUT).toBe(ADAM_SPEC.constants.DCUTDT);
  },
  'GF-PANEL': () => {
    const view = (n: number) =>
      rows('ADGF', n).map((r) => [
        r['PARAMCD'],
        r['PARAMN'],
        r['AVALC'],
        r['AACHG'],
        r['AAPOS'],
        r['SRCSEQ'],
      ]);
    // 8: local test 1-3 (KRAS, NRAS, BRAF), MSI 4, then APC 5-6 and ERBB2 7
    expect(view(8)).toEqual([
      ['KRAS', 1, 'NONE', null, null, 1],
      ['NRAS', 2, 'NONE', null, null, 2],
      ['BRAF', 3, 'NONE', null, null, 3],
      ['APC', 4, 'TRUNCATING', 'p.R1450*', 1450, 6],
      ['ERBB2', 9, 'NONE', null, null, 7],
    ]);
    // 15: KRAS detected (1) with its change (5); TP53 detected (6) with a missense change (7)
    expect(view(15)).toEqual([
      ['KRAS', 1, 'MISSENSE', 'p.G12D', 12, 5],
      ['NRAS', 2, 'NONE', null, null, 2],
      ['BRAF', 3, 'NONE', null, null, 3],
      ['TP53', 5, 'MISSENSE', 'p.R175H', 175, 7],
    ]);
    expect(one('ADGF', 1, { PARAMCD: 'ERBB2' })['AVALC']).toBe('AMPLIFICATION');
    const r = one('ADGF', 8, { PARAMCD: 'APC' });
    expect([r['PARAM'], r['TRTP'], r['SRCDOM'], r['SRCVAR']]).toEqual([
      'APC Alteration',
      'KVR-3318 + Chemotherapy + Biologic',
      'GF',
      'GFSTRESC',
    ]);
    // outside ITT (screen failure 12): no record, although GF has its local test
    expect(rows('ADGF', 12)).toEqual([]);
    expect(rows('ADGF', 13)).toHaveLength(3);
  },
  'TTE-PFS': () => {
    const r = (n: number) => pick(tte(n, 'PFS'), 'AVAL', 'CNSR', 'EVNTDESC');
    // A: LAAD wk 40 (slot 5), limit wk 60 = 420 + 7; PD on day 420 -> event
    expect(r(1)).toEqual({ AVAL: 420, CNSR: 0, EVNTDESC: 'DISEASE PROGRESSION' });
    // B: LAAD wk 48 (slot 6), limit wk 72 = 504 + 7; PD on day 504 -> event
    expect(r(2)).toEqual({ AVAL: 504, CNSR: 0, EVNTDESC: 'DISEASE PROGRESSION' });
    // C: LAAD wk 40, wk 48 and 60 missed; limit 427 < 504 -> censored at the wk 40 date
    expect(r(3)).toEqual({ AVAL: 280, CNSR: 1, EVNTDESC: 'EVENT AFTER >= 2 MISSED ASSESSMENTS' });
    expect(tte(3, 'PFS')['ADT']).toBe(dt(280));
    // D: LAAD wk 16 (slot 2), limit wk 32 = 224 + 7 = 231; death on day 230 -> event
    expect(r(4)).toEqual({ AVAL: 230, CNSR: 0, EVNTDESC: 'DEATH' });
    expect(pick(tte(4, 'PFS'), 'SRCDOM', 'SRCVAR', 'SRCSEQ')).toEqual({
      SRCDOM: 'DD',
      SRCVAR: 'DDDTC',
      SRCSEQ: 1,
    });
    // no assessment: death on day 119 is an event, on day 120 censored at randomization
    expect(r(5)).toEqual({ AVAL: 119, CNSR: 0, EVNTDESC: 'DEATH' });
    expect(pick(tte(6, 'PFS'), 'AVAL', 'CNSR', 'CNSDTDSC', 'SRCDOM', 'SRCVAR')).toEqual({
      AVAL: 1,
      CNSR: 1,
      CNSDTDSC: 'RANDOMIZATION',
      SRCDOM: 'ADSL',
      SRCVAR: 'RANDDT',
    });
    // rule 1: new therapy on day 150 before PD on day 168 -> censored at the day-112 scan
    expect(r(7)).toEqual({ AVAL: 112, CNSR: 1, EVNTDESC: 'NEW ANTICANCER THERAPY BEFORE PD' });
    // rule 5 and rule 6
    expect(pick(tte(8, 'PFS'), 'AVAL', 'CNSR', 'EVNTDESC', 'CNSDTDSC', 'SRCDOM')).toEqual({
      AVAL: 224,
      CNSR: 1,
      EVNTDESC: 'LAST ADEQUATE ASSESSMENT',
      CNSDTDSC: 'LAST ADEQUATE ASSESSMENT',
      SRCDOM: 'RS',
    });
    expect(r(13)).toEqual({ AVAL: 1, CNSR: 1, EVNTDESC: 'NO POST-BASELINE ASSESSMENT' });
  },
  'TTE-OS': () => {
    expect(pick(tte(6, 'OS'), 'AVAL', 'CNSR', 'EVNTDESC')).toEqual({
      AVAL: 120,
      CNSR: 0,
      EVNTDESC: 'DEATH',
    });
    expect(pick(tte(8, 'OS'), 'ADT', 'CNSR', 'CNSDTDSC', 'SRCDOM', 'SRCVAR')).toEqual({
      ADT: dt(300),
      CNSR: 1,
      CNSDTDSC: 'LAST KNOWN ALIVE',
      SRCDOM: 'ADSL',
      SRCVAR: 'LSTALVDT',
    });
    expect(rows('ADTTE', 12)).toEqual([]);
  },
  'TTE-DOR': () => {
    // first response day 56; confirmed CR to day 224, no event -> censored at day 224
    expect(pick(tte(8, 'DOR'), 'STARTDT', 'ADT', 'AVAL', 'CNSR')).toEqual({
      STARTDT: dt(56),
      ADT: dt(224),
      AVAL: 169,
      CNSR: 1,
    });
    // PR day 56, PD day 112 -> event, 57 days
    expect(pick(tte(9, 'DOR'), 'AVAL', 'CNSR', 'EVNTDESC')).toEqual({
      AVAL: 57,
      CNSR: 0,
      EVNTDESC: 'DISEASE PROGRESSION',
    });
    // only responders have DOR
    expect(rows('ADTTE', 1, { PARAMCD: 'DOR' })).toEqual([]);
  },
  'TTE-COMMON': () => {
    const r = tte(2, 'PFS');
    expect(pick(r, 'PARAM', 'PARAMN', 'TRTP', 'STRAT1R', 'STARTDT')).toEqual({
      PARAM: 'Progression-Free Survival (days)',
      PARAMN: 1,
      TRTP: 'Chemotherapy + Biologic',
      STRAT1R: 'RAS WILD-TYPE',
      STARTDT: dt(1),
    });
    expect(rows('ADTTE', 1).map((x) => x['PARAMCD'])).toEqual(['PFS', 'OS']);
  },
  'RS-OVR': () => {
    const o = rows('ADRS', 8, { PARAMCD: 'OVR' });
    expect(o.map((x) => [x['ADT'], x['AVALC'], x['AVAL'], x['ADY']])).toEqual([
      [dt(56), 'PR', 2, 54],
      [dt(112), 'PR', 2, 110],
      [dt(168), 'CR', 1, 166],
      [dt(224), 'CR', 1, 222],
    ]);
    expect(pick(o[0] as Row, 'AVISIT', 'AVISITN', 'SRCDOM', 'SRCVAR', 'PARAMN')).toEqual({
      AVISIT: 'WEEK 8 TUMOR ASSESSMENT',
      AVISITN: 1008,
      SRCDOM: 'RS',
      SRCVAR: 'RSSTRESC',
      PARAMN: 1,
    });
  },
  'RS-BOR': () => {
    expect(pick(bor(8), 'AVALC', 'ADT', 'AVAL', 'AVISIT')).toEqual({
      AVALC: 'CR',
      ADT: dt(168),
      AVAL: 1,
      AVISIT: null,
    });
    expect(bor(9)['AVALC']).toBe('PR');
    expect(bor(7)['AVALC']).toBe('SD'); // window ends the day before new therapy (149)
    expect(pick(bor(10), 'AVALC', 'ADT', 'SRCDOM', 'SRCSEQ')).toEqual({
      AVALC: 'NE',
      ADT: null,
      SRCDOM: null,
      SRCSEQ: null,
    });
    expect(bor(11)['AVALC']).toBe('PD');
    expect(bor(16)['AVALC']).toBe('PR');
    expect(rows('ADRS', 12)).toEqual([]);
    // CBOR (confirmed, >= 28 days)
    expect(pick(bor(8, 'CBOR'), 'AVALC', 'ADT')).toEqual({ AVALC: 'CR', ADT: dt(168) });
    // the PR on day 56 is not confirmed; it is >= 42 days, so it counts as SD
    expect(pick(bor(9, 'CBOR'), 'AVALC', 'ADT')).toEqual({ AVALC: 'SD', ADT: dt(56) });
    expect(bor(16, 'CBOR')['AVALC']).toBe('SD');
  },
  'RS-ANL': () => {
    expect(rows('ADRS', 7, { PARAMCD: 'OVR' }).map((x) => x['ANL01FL'])).toEqual(['Y', 'Y', null]);
    expect(rows('ADRS', 1, { PARAMCD: 'OVR' }).every((x) => x['ANL01FL'] === 'Y')).toBe(true);
    expect(bor(1)['ANL01FL']).toBeNull();
  },
  'TR-SLD': () => {
    const t = rows('ADTR', 8, { DTYPE: null });
    expect(t.map((x) => x['AVAL'])).toEqual([50, 30, 16, 0, 0]);
    expect(pick(t[1] as Row, 'AVISIT', 'AVISITN', 'ADT', 'ADY', 'ANL01FL', 'PARAMCD')).toEqual({
      AVISIT: 'WEEK 8 TUMOR ASSESSMENT',
      AVISITN: 1008,
      ADT: dt(56),
      ADY: 54,
      ANL01FL: 'Y',
      PARAMCD: 'SUMDIAM',
    });
    // a target NOT DONE: no sum, not an analysis record
    expect(rows('ADTR', 16, { DTYPE: null }).map((x) => [x['AVAL'], x['ANL01FL']])).toEqual([
      [50, 'Y'],
      [null, null],
      [30, 'Y'],
    ]);
  },
  'TR-BASE': () => {
    const t = rows('ADTR', 8, { DTYPE: null });
    expect(t.map((x) => x['ABLFL'])).toEqual(['Y', null, null, null, null]);
    expect(t.every((x) => x['BASE'] === 50)).toBe(true);
    // never treated: baseline on or before RANDDT, no relative day
    expect(pick(one('ADTR', 13, { DTYPE: null }), 'ABLFL', 'ADY')).toEqual({
      ABLFL: 'Y',
      ADY: null,
    });
  },
  'TR-CHG': () => {
    const t = rows('ADTR', 8, { DTYPE: null });
    expect(t.map((x) => [x['CHG'], x['PCHG']])).toEqual([
      [null, null],
      [-20, -40],
      [-34, -68],
      [-50, -100],
      [-50, -100],
    ]);
  },
  'TR-NADIR': () => {
    const t = rows('ADTR', 8, { DTYPE: null });
    expect(t.map((x) => [x['NADIR'], x['PCHGNAD']])).toEqual([
      [null, null],
      [50, -40],
      [30, -46.7],
      [16, -100],
      [0, null],
    ]);
  },
  'TR-BEST': () => {
    expect(pick(one('ADTR', 8, { DTYPE: 'MINIMUM' }), 'PCHG', 'AVAL', 'ADT', 'AVISIT')).toEqual({
      PCHG: -100,
      AVAL: 0,
      ADT: dt(168),
      AVISIT: null,
    });
    // only a baseline value: no best-change record
    expect(rows('ADTR', 1, { DTYPE: 'MINIMUM' })).toEqual([]);
    expect(one('ADTR', 16, { DTYPE: 'MINIMUM' })['PCHG']).toBe(-40);
  },
  'AE-COPY': () => {
    const a = rows('ADAE', 14);
    expect(a.map((x) => x['AESEQ'])).toEqual([1, 2, 3, 4, 5]);
    expect(pick(a[0] as Row, 'AETERM', 'AEDECOD', 'AEBODSYS', 'AESER', 'TRTA')).toEqual({
      AETERM: 'Nausea',
      AEDECOD: 'Nausea',
      AEBODSYS: 'Digestive system',
      AESER: 'N',
      TRTA: 'KVR-3318 + Chemotherapy + Biologic',
    });
  },
  'AE-DATES': () => {
    const a = rows('ADAE', 14);
    expect(pick(a[0] as Row, 'ASTDT', 'ASTDY', 'AENDT', 'AENDY', 'ADURN', 'ADURU')).toEqual({
      ASTDT: dt(5),
      ASTDY: 3,
      AENDT: dt(10),
      AENDY: 8,
      ADURN: 6,
      ADURU: 'DAYS',
    });
    expect(pick(a[2] as Row, 'AENDT', 'ADURN', 'ADURU')).toEqual({
      AENDT: null,
      ADURN: null,
      ADURU: null,
    });
  },
  'AE-TEAE': () => {
    // last dose day 17: day 47 is the last day of the window
    expect(rows('ADAE', 14).map((x) => x['TRTEMFL'])).toEqual(['Y', 'Y', 'Y', 'Y', null]);
  },
  'AE-GRADE': () => {
    expect(rows('ADAE', 14).map((x) => [x['ATOXGR'], x['ATOXGRN']])).toEqual([
      ['2', 2],
      ['3', 3],
      ['3', 3],
      ['1', 1],
      ['4', 4],
    ]);
  },
  'AE-OCC': () => {
    const a = rows('ADAE', 14);
    // worst TEAE grade 3: first on day 20 (Nausea); the grade-4 cough is outside the window
    expect(a.map((x) => x['AOCCIFL'])).toEqual([null, 'Y', null, null, null]);
    expect(a.map((x) => x['AOCCPIFL'])).toEqual([null, 'Y', 'Y', 'Y', null]);
    expect(a.map((x) => x['AOCCSIFL'])).toEqual([null, 'Y', null, 'Y', null]);
  },
};

const OP_TESTS: Record<string, () => void> = {
  const: () => expect(one('ADTR', 8, { DTYPE: 'MINIMUM' })['PARAMCD']).toBe('SUMDIAM'),
  copy: () => expect(adsl(1)['SEX']).toBe('F'),
  lookup: () => expect(adsl(15)['PRIMSIDE']).toBe('RIGHT'),
  date: () => expect(adsl(4)['DTHDT']).toBe(dt(230)),
  day: () => {
    // before the first dose there is no day 0: the baseline scan (RANDDT - 11 days, first dose
    // RANDDT + 2 days) is day -13
    expect(one('ADTR', 8, { ABLFL: 'Y' })['ADY']).toBe(-13);
    expect(rows('ADAE', 14)[0]?.['ASTDY']).toBe(3);
  },
  param: () => expect(bor(8, 'CBOR')['PARAM']).toBe('Best Overall Response (confirmed)'),
};

const DERIVE_TESTS: Record<string, () => void> = {
  pick: () => expect(adsl(1)['STRAT2R']).toBe('LEFT'),
  exists: () => expect([adsl(1)['SAFFL'], adsl(13)['SAFFL']]).toEqual(['Y', 'N']),
  minDate: () => expect(adsl(1)['TRTSDT']).toBe(dt(3)),
  maxDate: () => expect(adsl(1)['TRTEDT']).toBe(dt(17)),
  alteration: () =>
    expect(
      [
        one('ADGF', 8, { PARAMCD: 'APC' }),
        one('ADGF', 15, { PARAMCD: 'TP53' }),
        one('ADGF', 1, { PARAMCD: 'ERBB2' }),
        one('ADGF', 1, { PARAMCD: 'KRAS' }),
      ].map((r) => r['AVALC']),
    ).toEqual(['TRUNCATING', 'MISSENSE', 'AMPLIFICATION', 'NONE']),
  geneStatus: () =>
    expect([adsl(15)['RASSTAT'], adsl(1)['RASSTAT']]).toEqual(['MUTANT', 'WILD-TYPE']),
  imputedDate: () => expect(adsl(1)['DIAGDTF']).toBe('D'),
  synchronous: () => expect([adsl(1)['SYNMETFL'], adsl(15)['SYNMETFL']]).toEqual(['Y', 'N']),
  baselineSites: () => expect(adsl(1)['METORGN']).toBe(3),
  cutPoints: () => expect([adsl(15)['AGEGR1'], adsl(1)['METORGGR']]).toEqual(['>=65', '>=2']),
  baselineSld: () => expect(adsl(8)['BSLD']).toBe(50),
  screenFailReason: () => expect(adsl(12)['SCRFREAS']).toBe('dMMR / MSI-H tumour'),
  disposition: () => expect(adsl(15)['DCTREAS']).toBe('ADVERSE EVENT'),
  lastKnownAlive: () => expect(adsl(8)['LSTALVDT']).toBe(dt(300)),
  lineClass: () => expect(adsl(15)['SUBL3C']).toBe('CLINICAL TRIAL'),
  cutoff: () => expect(adsl(13)['DCUTDT']).toBe(adsl(1)['DCUTDT']),
  duration: () => expect(tte(9, 'DOR')['AVAL']).toBe(57),
  unitIfValue: () =>
    expect(rows('ADAE', 14).map((x) => x['ADURU'])).toEqual(['DAYS', 'DAYS', null, 'DAYS', 'DAYS']),
  toNumber: () => expect(rows('ADAE', 14)[4]?.['ATOXGRN']).toBe(4),
  timeToEvent: () => expect(tte(3, 'PFS')['CNSR']).toBe(1),
  bestResponse: () => expect(bor(11)['ADT']).toBe(dt(56)),
  beforePdOrNewTherapy: () =>
    expect(rows('ADRS', 7, { PARAMCD: 'OVR' })[2]?.['ANL01FL']).toBeNull(),
  sumOfDiameters: () => expect(rows('ADTR', 8, { DTYPE: null })[2]?.['PCHG']).toBe(-68),
  treatmentEmergent: () => expect(rows('ADAE', 14)[3]?.['TRTEMFL']).toBe('Y'),
  firstMaxOccurrence: () => expect(rows('ADAE', 14)[1]?.['AOCCIFL']).toBe('Y'),
};

const BUILDER_TESTS: Record<string, () => void> = {
  subjects: () => expect(adam.datasets['ADSL']).toHaveLength(16),
  genes: () =>
    expect(rows('ADGF', 1).map((x) => x['PARAMCD'])).toEqual(['KRAS', 'NRAS', 'BRAF', 'ERBB2']),
  responses: () =>
    expect(rows('ADRS', 8).map((x) => x['PARAMCD'])).toEqual([
      'OVR',
      'OVR',
      'OVR',
      'OVR',
      'BOR',
      'CBOR',
    ]),
  sumOfDiameters: () => expect(rows('ADTR', 8)).toHaveLength(6),
  parameters: () => expect(rows('ADTTE', 8).map((x) => x['PARAMCD'])).toEqual(['PFS', 'OS', 'DOR']),
  adverseEvents: () => expect(rows('ADAE', 14)).toHaveLength(5),
};

describe('SDTM -> ADaM rules (data-spec §5.0-§5.4), hand-written input', () => {
  for (const [id, fn] of Object.entries(RULE_TESTS)) it(id, fn);
});
describe('every op', () => {
  for (const [op, fn] of Object.entries(OP_TESTS)) it(op, fn);
});
describe('every derive function', () => {
  for (const [name, fn] of Object.entries(DERIVE_TESTS)) it(name, fn);
});
describe('every record builder', () => {
  for (const [name, fn] of Object.entries(BUILDER_TESTS)) it(name, fn);
});

// Whole records, worked out by hand: every variable of every dataset and record kind is
// asserted at least once (subject 8: ADSL, ADRS OVR / BOR / CBOR, ADTR scan / best change,
// ADTTE PFS / OS / DOR; subject 14: ADAE).
const K = 'KVR-3318 + Chemotherapy + Biologic';
const ID8 = { STUDYID: 'ORVANTA-301', USUBJID: U(8) };
const STRAT = { STRAT1R: 'RAS WILD-TYPE', STRAT2R: 'LEFT', STRAT3R: '1' };
const FULL: Record<string, () => [Row, Row]> = {
  'ADSL (subject 8)': () => [
    adsl(8),
    {
      ...ID8,
      SUBJID: '0008',
      SITEID: '101',
      COUNTRY: 'JPN',
      REGION1: 'ASIA-PACIFIC',
      AGE: 60,
      AGEU: 'YEARS',
      AGEGR1: '<65',
      AGEGR1N: 1,
      SEX: 'F',
      RACE: 'WHITE',
      ETHNIC: 'NOT HISPANIC OR LATINO',
      RANDFL: 'Y',
      ITTFL: 'Y',
      SAFFL: 'Y',
      RSEVALFL: 'Y',
      ARM: K,
      ACTARM: K,
      ARMNRS: null,
      TRT01P: K,
      TRT01PN: 1,
      TRT01A: K,
      TRT01AN: 1,
      RANDDT: dt(1),
      TRTSDT: dt(3),
      TRTEDT: dt(17),
      TRTDURD: 15,
      ...STRAT,
      ECOGBL: 1,
      RASSTAT: 'WILD-TYPE',
      BRAFSTAT: 'WILD-TYPE',
      MSISTAT: 'MSS',
      PRIMSITE: 'COLON, SIGMOID',
      PRIMSIDE: 'LEFT',
      DIAGDT: Date.UTC(2022, 10, 15) / 864e5,
      DIAGDTF: 'D',
      STAGEDX: 'III',
      SYNMETFL: 'Y',
      LIVMETFL: 'Y',
      LIVONLFL: 'N',
      METORGN: 3,
      METORGGR: '>=2',
      PRADJFL: 'N',
      CHEMOBB: 'FOLFOX',
      BIOLOGIC: 'BEVACIZUMAB',
      BIOLCAT: 'ANTI-VEGF',
      BSLD: 50,
      SCRFREAS: null,
      EOTSTT: 'ONGOING',
      DCTREAS: null,
      EOSSTT: 'ONGOING',
      DCSREAS: null,
      DTHFL: null,
      DTHDT: null,
      DTHCAUS: null,
      LSTALVDT: dt(300),
      NACTDT: null,
      SUBL2C: null,
      SUBL2SDT: null,
      SUBL2EDT: null,
      SUBL3C: null,
      SUBL3SDT: null,
      SUBL3EDT: null,
      DCUTDT: Date.UTC(2024, 11, 5) / 864e5,
      ORVBM1BL: 87.3,
    },
  ],
  'ADGF (subject 8, APC)': () => [
    one('ADGF', 8, { PARAMCD: 'APC' }),
    {
      ...ID8,
      TRTP: K,
      PARAMCD: 'APC',
      PARAM: 'APC Alteration',
      PARAMN: 4,
      AVALC: 'TRUNCATING',
      AACHG: 'p.R1450*',
      AAPOS: 1450,
      SRCDOM: 'GF',
      SRCVAR: 'GFSTRESC',
      SRCSEQ: 6,
    },
  ],
  'ADRS OVR (subject 8, week 8)': () => [
    rows('ADRS', 8, { PARAMCD: 'OVR' })[0] as Row,
    {
      ...ID8,
      TRTP: K,
      PARAMCD: 'OVR',
      PARAM: 'Overall Response by Investigator',
      PARAMN: 1,
      AVISIT: 'WEEK 8 TUMOR ASSESSMENT',
      AVISITN: 1008,
      ADT: dt(56),
      ADY: 54,
      AVALC: 'PR',
      AVAL: 2,
      ANL01FL: 'Y',
      SRCDOM: 'RS',
      SRCVAR: 'RSSTRESC',
      SRCSEQ: 3,
    },
  ],
  'ADRS BOR (subject 8)': () => [
    bor(8),
    {
      ...ID8,
      TRTP: K,
      PARAMCD: 'BOR',
      PARAM: 'Best Overall Response (unconfirmed)',
      PARAMN: 2,
      AVISIT: null,
      AVISITN: null,
      ADT: dt(168),
      ADY: 166,
      AVALC: 'CR',
      AVAL: 1,
      ANL01FL: null,
      SRCDOM: 'RS',
      SRCVAR: 'RSSTRESC',
      SRCSEQ: 5,
    },
  ],
  'ADRS CBOR (subject 9)': () => [
    bor(9, 'CBOR'),
    {
      STUDYID: 'ORVANTA-301',
      USUBJID: U(9),
      TRTP: K,
      PARAMCD: 'CBOR',
      PARAM: 'Best Overall Response (confirmed)',
      PARAMN: 3,
      AVISIT: null,
      AVISITN: null,
      ADT: dt(56),
      ADY: 54,
      AVALC: 'SD',
      AVAL: 3,
      ANL01FL: null,
      SRCDOM: 'RS',
      SRCVAR: 'RSSTRESC',
      SRCSEQ: 3,
    },
  ],
  'ADTR scan (subject 8, week 8)': () => [
    rows('ADTR', 8, { DTYPE: null })[1] as Row,
    {
      ...ID8,
      TRTP: K,
      PARAMCD: 'SUMDIAM',
      PARAM: 'Sum of Diameters of Target Lesions (mm)',
      AVISIT: 'WEEK 8 TUMOR ASSESSMENT',
      AVISITN: 1008,
      ADT: dt(56),
      ADY: 54,
      AVAL: 30,
      BASE: 50,
      CHG: -20,
      PCHG: -40,
      NADIR: 50,
      PCHGNAD: -40,
      ABLFL: null,
      ANL01FL: 'Y',
      DTYPE: null,
    },
  ],
  'ADTR best change (subject 8)': () => [
    one('ADTR', 8, { DTYPE: 'MINIMUM' }),
    {
      ...ID8,
      TRTP: K,
      PARAMCD: 'SUMDIAM',
      PARAM: 'Sum of Diameters of Target Lesions (mm)',
      AVISIT: null,
      AVISITN: null,
      ADT: dt(168),
      ADY: 166,
      AVAL: 0,
      BASE: 50,
      CHG: -50,
      PCHG: -100,
      NADIR: null,
      PCHGNAD: null,
      ABLFL: null,
      ANL01FL: null,
      DTYPE: 'MINIMUM',
    },
  ],
  'ADTTE PFS (subject 8)': () => [
    tte(8, 'PFS'),
    {
      ...ID8,
      TRTP: K,
      ...STRAT,
      PARAMCD: 'PFS',
      PARAM: 'Progression-Free Survival (days)',
      PARAMN: 1,
      STARTDT: dt(1),
      ADT: dt(224),
      AVAL: 224,
      CNSR: 1,
      EVNTDESC: 'LAST ADEQUATE ASSESSMENT',
      CNSDTDSC: 'LAST ADEQUATE ASSESSMENT',
      SRCDOM: 'RS',
      SRCVAR: 'RSDTC',
      SRCSEQ: 6,
    },
  ],
  'ADTTE OS (subject 8)': () => [
    tte(8, 'OS'),
    {
      ...ID8,
      TRTP: K,
      ...STRAT,
      PARAMCD: 'OS',
      PARAM: 'Overall Survival (days)',
      PARAMN: 2,
      STARTDT: dt(1),
      ADT: dt(300),
      AVAL: 300,
      CNSR: 1,
      EVNTDESC: 'LAST KNOWN ALIVE',
      CNSDTDSC: 'LAST KNOWN ALIVE',
      SRCDOM: 'ADSL',
      SRCVAR: 'LSTALVDT',
      SRCSEQ: null,
    },
  ],
  'ADTTE DOR (subject 8)': () => [
    tte(8, 'DOR'),
    {
      ...ID8,
      TRTP: K,
      ...STRAT,
      PARAMCD: 'DOR',
      PARAM: 'Duration of Response (days)',
      PARAMN: 3,
      STARTDT: dt(56),
      ADT: dt(224),
      AVAL: 169,
      CNSR: 1,
      EVNTDESC: 'LAST ADEQUATE ASSESSMENT',
      CNSDTDSC: 'LAST ADEQUATE ASSESSMENT',
      SRCDOM: 'RS',
      SRCVAR: 'RSDTC',
      SRCSEQ: 6,
    },
  ],
  'ADAE (subject 14, ongoing diarrhoea)': () => [
    one('ADAE', 14, { AESEQ: 3 }),
    {
      STUDYID: 'ORVANTA-301',
      USUBJID: U(14),
      AESEQ: 3,
      TRTA: K,
      AETERM: 'Diarrhoea',
      AEDECOD: 'Diarrhoea',
      AEBODSYS: 'Digestive system',
      AESER: 'N',
      AEACN: 'DOSE NOT CHANGED',
      AEREL: 'RELATED',
      AEOUT: 'NOT RECOVERED/NOT RESOLVED',
      AESDTH: 'N',
      AETOXGR: '3',
      ATOXGR: '3',
      ATOXGRN: 3,
      ASTDT: dt(30),
      ASTDY: 28,
      AENDT: null,
      AENDY: null,
      ADURN: null,
      ADURU: null,
      TRTEMFL: 'Y',
      AOCCIFL: null,
      AOCCPIFL: 'Y',
      AOCCSIFL: null,
    },
  ],
};

describe('whole records: every variable of every dataset and record kind, by hand', () => {
  for (const [name, fn] of Object.entries(FULL)) {
    it(name, () => {
      const [got, want] = fn();
      expect(got).toEqual(want);
    });
  }
  it('together they assert every variable of spec/adam.json', () => {
    const seen = new Set<string>();
    const ds = (n: string) => n.split(' ')[0] as string;
    for (const [name, fn] of Object.entries(FULL))
      for (const k of Object.keys(fn()[1])) seen.add(`${ds(name)}.${k}`);
    const all = ADAM_SPEC.rules.map((r) => `${r.dataset}.${r.variable}`);
    expect(all.filter((v) => !seen.has(v))).toEqual([]);
  });
});

describe('schedule, slots and rounding (data-spec §5.2, §5.3)', () => {
  const sc = ADAM_SPEC.schedule;
  it('planned days: every 56 days to day 336, then every 84', () => {
    expect([0, 1, 6, 7, 8, 9].map((k) => plannedDay(sc, k))).toEqual([1, 56, 336, 420, 504, 588]);
  });
  it('slots: nearest planned day, a tie takes the earlier, unscheduled takes the floor', () => {
    expect(slotOf(sc, 280)).toBe(5);
    expect(slotOf(sc, 287)).toBe(5); // within 14 days of 280
    expect(slotOf(sc, 266)).toBe(5);
    expect(slotOf(sc, 308)).toBe(5); // half-way between 280 and 336 and > 14 from both: floor
    expect(slotOf(sc, 378)).toBe(6); // half-way between 336 and 420: floor (> 14 days)
    expect(slotOf(sc, 20)).toBe(0);
  });
  it('percent: rounded to 0.1 in integers, halves away from zero, never -0', () => {
    expect(percent(-7, 30)).toBe(-23.3);
    expect(percent(-1, 2000)).toBe(-0.1); // -0.05 -> -0.1
    expect(percent(-1, 20001)).toBe(0);
    expect(Object.is(percent(-1, 20001), -0)).toBe(false);
    expect(percent(63, 90)).toBe(70);
    expect(percent(1, 0)).toBeNull();
  });
});

// Boundaries the specification states, each at the boundary value and one day either side.
describe('boundaries of data-spec §5.2 / §5.3 (value, one day before, one day after)', () => {
  const LINE = (d: number): [number, string, number, number | null][] => [
    [2, 'REGORAFENIB', d, null],
  ];
  const SDPD: [number, string][] = [
    [56, 'SD'],
    [112, 'PD'],
  ];
  const B = toAdam(
    sdtmOf(
      // PD (day 112) and death on day 111 / 112 / 113: PD wins when PD <= death
      subject(31, { ovr: SDPD, deathDay: 111 }),
      subject(32, { ovr: SDPD, deathDay: 112 }),
      subject(33, { ovr: SDPD, deathDay: 113 }),
      // one SD on day 41 / 42 / 43: SD counts from day 42
      subject(41, { ovr: [[41, 'SD']] }),
      subject(42, { ovr: [[42, 'SD']] }),
      subject(43, { ovr: [[43, 'SD']] }),
      // PR on day 56, confirmed 27 / 28 / 29 days later: confirmation needs >= 28 days
      subject(51, {
        ovr: [
          [56, 'PR'],
          [83, 'PR'],
        ],
      }),
      subject(52, {
        ovr: [
          [56, 'PR'],
          [84, 'PR'],
        ],
      }),
      subject(53, {
        ovr: [
          [56, 'PR'],
          [85, 'PR'],
        ],
      }),
      // PD on day 112, new therapy on day 111 / 112 / 113: an assessment on NACTDT counts
      subject(61, { ovr: SDPD, lines: LINE(111) }),
      subject(62, { ovr: SDPD, lines: LINE(112) }),
      subject(63, { ovr: SDPD, lines: LINE(113) }),
      // the first scan is PD and new therapy starts the same day
      subject(64, { ovr: [[56, 'PD']], lines: LINE(56) }),
      // an SD on the day new therapy starts is the last assessment of rule 1
      subject(65, {
        ovr: [
          [56, 'SD'],
          [112, 'SD'],
          [168, 'PD'],
        ],
        lines: LINE(112),
      }),
      // the smallest sum is on the day new therapy starts: it is the best % change
      subject(66, {
        ovr: [
          [56, 'SD'],
          [112, 'PR'],
          [168, 'PD'],
        ],
        tr: [
          [0, [50]],
          [56, [45]],
          [112, [30]],
          [168, [60]],
        ],
        lines: LINE(112),
      }),
    ),
  );
  const get = (ds: string, n: number, p: string) =>
    (B.datasets[ds] ?? []).find((r) => r['USUBJID'] === U(n) && r['PARAMCD'] === p) as Row;
  const pfs = (n: number) => pick(get('ADTTE', n, 'PFS'), 'AVAL', 'CNSR', 'EVNTDESC');
  const avalc = (n: number, p = 'BOR') => get('ADRS', n, p)['AVALC'];

  it('PD and death on the same day: PD (rule 3 needs PD <= death)', () => {
    expect(pfs(31)).toEqual({ AVAL: 111, CNSR: 0, EVNTDESC: 'DEATH' });
    expect(pfs(32)).toEqual({ AVAL: 112, CNSR: 0, EVNTDESC: 'DISEASE PROGRESSION' });
    expect(pfs(33)).toEqual({ AVAL: 112, CNSR: 0, EVNTDESC: 'DISEASE PROGRESSION' });
  });
  it('SD minimum: day 41 NE, day 42 and 43 SD', () => {
    expect([41, 42, 43].map((n) => avalc(n))).toEqual(['NE', 'SD', 'SD']);
  });
  it('confirmation: 27 days SD, 28 and 29 days PR (CBOR); BOR is PR in all three', () => {
    expect([51, 52, 53].map((n) => avalc(n, 'CBOR'))).toEqual(['SD', 'PR', 'PR']);
    expect([51, 52, 53].map((n) => avalc(n))).toEqual(['PR', 'PR', 'PR']);
  });
  it('new therapy the day before PD: rule 1; on the PD day or after: the PD is an event', () => {
    expect(pfs(61)).toEqual({ AVAL: 56, CNSR: 1, EVNTDESC: 'NEW ANTICANCER THERAPY BEFORE PD' });
    expect(pfs(62)).toEqual({ AVAL: 112, CNSR: 0, EVNTDESC: 'DISEASE PROGRESSION' });
    expect(pfs(63)).toEqual({ AVAL: 112, CNSR: 0, EVNTDESC: 'DISEASE PROGRESSION' });
    // the PD on the NACTDT day is in the BOR window and is an analysis record
    const ovr = (B.datasets['ADRS'] ?? []).filter(
      (r) => r['USUBJID'] === U(62) && r['PARAMCD'] === 'OVR',
    );
    expect(ovr.map((r) => r['ANL01FL'])).toEqual(['Y', 'Y']);
    expect(avalc(62)).toBe('SD');
  });
  it('first scan PD and new therapy the same day: PFS is a PD event and BOR is PD', () => {
    expect(pfs(64)).toEqual({ AVAL: 56, CNSR: 0, EVNTDESC: 'DISEASE PROGRESSION' });
    expect([avalc(64), avalc(64, 'CBOR')]).toEqual(['PD', 'PD']);
  });
  it('rule 1 censors at an adequate assessment on the NACTDT day', () => {
    expect(pfs(65)).toEqual({ AVAL: 112, CNSR: 1, EVNTDESC: 'NEW ANTICANCER THERAPY BEFORE PD' });
  });
  it('best % change counts a scan on the NACTDT day', () => {
    const best = (B.datasets['ADTR'] ?? []).filter(
      (r) => r['USUBJID'] === U(66) && r['DTYPE'] === 'MINIMUM',
    );
    expect(best.map((r) => pick(r, 'PCHG', 'ADT'))).toEqual([{ PCHG: -40, ADT: dt(112) }]);
  });
  it('slot tie rule, on a made-up schedule where a tie is within the unscheduled limit', () => {
    const sc = { firstDays: [56, 112], thenEvery: 56, window: 7, unscheduled: 30 };
    // day 84 is 28 days from 56 and from 112: the earlier slot
    expect([83, 84, 85].map((d) => slotOf(sc, d))).toEqual([1, 1, 2]);
  });
});

describe('DoR: a death on the day of the first-response scan (data-spec §5.2)', () => {
  const D = toAdam(
    sdtmOf(
      // PR on day 168 (after the day-119 limit of an empty slot 0), death the same day
      subject(71, { ovr: [...SD(56, 112), [168, 'PR']], deathDay: 168 }),
      // PR on day 56 (inside the limit), death the same day
      subject(72, { ovr: [[56, 'PR']], deathDay: 56 }),
      // PR on day 56, the scans of day 112 and 168 missed, death on day 230: rule 2
      subject(73, { ovr: [[56, 'PR']], deathDay: 230 }),
      // PR on day 168, death the next day
      subject(74, { ovr: [...SD(56, 112), [168, 'PR']], deathDay: 169 }),
      // data that break CL-A006: a response dated after death (day 160): the fallback remains
      subject(75, { ovr: [...SD(56, 112), [168, 'PR']], deathDay: 160 }),
      // data that break CL-A002: a PR and a PD on the same day (168), alive: the fallback remains
      subject(76, { ovr: [...SD(56, 112), [168, 'PR'], [168, 'PD']] }),
    ),
  );
  const dor = (n: number) =>
    pick(
      (D.datasets['ADTTE'] ?? []).find(
        (r) => r['USUBJID'] === U(n) && r['PARAMCD'] === 'DOR',
      ) as Row,
      'STARTDT',
      'ADT',
      'AVAL',
      'CNSR',
      'EVNTDESC',
      'CNSDTDSC',
    );
  it('after day 119: an event on STARTDT, AVAL 1 (no assessment was missed)', () => {
    expect(dor(71)).toEqual({
      STARTDT: dt(168),
      ADT: dt(168),
      AVAL: 1,
      CNSR: 0,
      EVNTDESC: 'DEATH',
      CNSDTDSC: null,
    });
  });
  it('before day 119: an event on STARTDT, AVAL 1, as before', () => {
    expect(dor(72)).toEqual({
      STARTDT: dt(56),
      ADT: dt(56),
      AVAL: 1,
      CNSR: 0,
      EVNTDESC: 'DEATH',
      CNSDTDSC: null,
    });
  });
  it('two missed scans after the first response, then death: rule 2 still censors', () => {
    // slot of day 56 is 1, limit = planned day of slot 3 (168) + 7 = 175 < 230
    expect(dor(73)).toEqual({
      STARTDT: dt(56),
      ADT: dt(56),
      AVAL: 1,
      CNSR: 1,
      EVNTDESC: 'EVENT AFTER >= 2 MISSED ASSESSMENTS',
      CNSDTDSC: 'LAST ADEQUATE ASSESSMENT',
    });
  });
  it('death the day after the first response: an event, AVAL 2', () => {
    expect(dor(74)).toEqual({
      STARTDT: dt(168),
      ADT: dt(169),
      AVAL: 2,
      CNSR: 0,
      EVNTDESC: 'DEATH',
      CNSDTDSC: null,
    });
  });
  it('a death before the first response (non-conformant data): censored at STARTDT, FIRST RESPONSE', () => {
    expect(dor(75)).toEqual({
      STARTDT: dt(168),
      ADT: dt(168),
      AVAL: 1,
      CNSR: 1,
      EVNTDESC: 'EVENT AFTER >= 2 MISSED ASSESSMENTS',
      CNSDTDSC: 'FIRST RESPONSE',
    });
  });
  it('a PD on the day of the first response (non-conformant data): censored at STARTDT, FIRST RESPONSE', () => {
    expect(dor(76)).toEqual({
      STARTDT: dt(168),
      ADT: dt(168),
      AVAL: 1,
      CNSR: 1,
      EVNTDESC: 'EVENT AFTER >= 2 MISSED ASSESSMENTS',
      CNSDTDSC: 'FIRST RESPONSE',
    });
  });
  it('PFS of the same subjects is unchanged by the rule (deaths on day 168 / 56 / 230 / 169)', () => {
    const pfs = (n: number) =>
      pick(
        (D.datasets['ADTTE'] ?? []).find(
          (r) => r['USUBJID'] === U(n) && r['PARAMCD'] === 'PFS',
        ) as Row,
        'AVAL',
        'CNSR',
      );
    expect([71, 72, 73, 74].map(pfs)).toEqual([
      { AVAL: 168, CNSR: 0 },
      { AVAL: 56, CNSR: 0 },
      { AVAL: 56, CNSR: 1 },
      { AVAL: 169, CNSR: 0 },
    ]);
  });
});

describe('coverage: every rule group, op, derive and builder has a test above', () => {
  it('rule groups in spec/adam.json == RULE_TESTS', () => {
    const ids = [...new Set(ADAM_SPEC.rules.map((r) => r.rule))].sort();
    expect(ids).toEqual(Object.keys(RULE_TESTS).sort());
  });
  it('ops == OP_TESTS', () => {
    expect(
      Object.keys(ADAM_SPEC.ops)
        .filter((o) => o !== 'derive')
        .sort(),
    ).toEqual(Object.keys(OP_TESTS).sort());
  });
  it('derive registry == DERIVE_TESTS; builders == BUILDER_TESTS', () => {
    expect(Object.keys(DERIVES).sort()).toEqual(Object.keys(DERIVE_TESTS).sort());
    expect(Object.keys(BUILDERS).sort()).toEqual(Object.keys(BUILDER_TESTS).sort());
  });
});
