import { describe, expect, it } from 'vitest';
import { crfToIso } from '../../src/pipeline/sdtm/dates.ts';
import {
  DERIVES,
  mapToSdtm,
  SDTM_SPEC,
  type Row,
  type SdtmData,
} from '../../src/pipeline/sdtm/index.ts';
import { miniCdash } from '../lib/sdtm-fixture.ts';

/**
 * One test per data-spec §5.1 rule, per op and per derive function, on the hand-written CDASH
 * fragment in scripts/lib/sdtm-fixture.ts. The expected values are worked out by hand from the
 * rule text (study days worked out with Python's datetime), never pasted from engine
 * output. The last block requires that every rule id, op and derive name has a test here.
 */
const A = 'ORVANTA-301-101-0001';
const B = 'ORVANTA-301-102-0001';
const C = 'ORVANTA-301-103-0001';

const run = (mutate?: (c: ReturnType<typeof miniCdash>) => void): SdtmData => {
  const c = miniCdash();
  mutate?.(c);
  return mapToSdtm(c, SDTM_SPEC);
};
const S = run();
const rows = (d: string, usubjid?: string, s: SdtmData = S): Row[] =>
  (s.domains[d] ?? []).filter((r) => usubjid === undefined || r['USUBJID'] === usubjid);
const one = (d: string, usubjid: string, where: Row = {}, s: SdtmData = S): Row => {
  const hit = rows(d, usubjid, s).filter((r) =>
    Object.entries(where).every(([k, v]) => r[k] === v),
  );
  if (hit.length !== 1)
    throw new Error(`${d} ${usubjid} ${JSON.stringify(where)}: ${hit.length} rows`);
  return hit[0] as Row;
};
const col = (d: string, usubjid: string, v: string) => rows(d, usubjid).map((r) => r[v]);
const dm = (u: string) => one('DM', u);

const RULE_TESTS: Record<string, () => void> = {
  'M-DTC': () => {
    expect(one('MH', A, { MHSEQ: 1 })['MHSTDTC']).toBe('2021-06'); // UN-JUN-2021
    expect(one('MH', A, { MHSEQ: 2 })['MHSTDTC']).toBe('2023-02-15');
    expect(one('CM', A, { CMSEQ: 1 })['CMENDTC']).toBe('2022-01'); // UN-JAN-2022
    const s = run((c) => {
      const mh = c.forms['F04'] as Row[];
      (mh[0] as Row)['MHSTDAT'] = 'UN-UNK-2021';
      (mh[1] as Row)['MHSTDAT'] = '31-FEB-2023';
    });
    expect(col('MH', A, 'MHSTDTC').length).toBe(2);
    expect(one('MH', A, { MHTERM: 'ADENOCARCINOMA OF THE COLON' }, s)['MHSTDTC']).toBe('2021');
    // Invalid: kept as collected (not silently fixed) so the ISO 8601 check reports it.
    expect(one('MH', A, { MHTERM: 'METASTATIC COLORECTAL ADENOCARCINOMA' }, s)['MHSTDTC']).toBe(
      '31-FEB-2023',
    );
  },
  'M-USUBJID': () => {
    expect(rows('DM').map((r) => r['USUBJID'])).toEqual([A, B, C]);
    for (const d of SDTM_SPEC.domains) {
      if (d.domain === 'RELREC') continue; // dataset-level: no subject
      for (const r of rows(d.domain)) expect(r['USUBJID']).toMatch(/^ORVANTA-301-10[123]-0001$/);
    }
  },
  'M-SEQ': () => {
    expect(rows('EX', A).map((r) => [r['EXSEQ'], r['EXSTDTC'], r['EXTRT']])).toEqual([
      [1, '2023-03-12', 'BEVACIZUMAB'],
      [2, '2023-03-12', 'FOLFOX'],
      [3, '2023-03-12', 'KVR-3318'],
      [4, '2023-03-26', 'BEVACIZUMAB'],
      [5, '2023-03-26', 'FOLFOX'],
      [6, '2023-03-26', 'KVR-3318'],
    ]);
    expect(rows('AE', A).map((r) => [r['AESEQ'], r['AETERM']])).toEqual([
      [1, 'Diarrhoea'],
      [2, 'Nausea'],
    ]);
    expect(rows('DS', A).map((r) => [r['DSSEQ'], r['DSDECOD']])).toEqual([
      [1, 'INFORMED CONSENT OBTAINED'],
      [2, 'RANDOMIZED'],
      [3, 'PROGRESSIVE DISEASE'],
    ]);
    expect(rows('TR', A).map((r) => [r['TRSEQ'], r['VISITNUM'], r['TRLNKID']])).toEqual([
      [1, 10, 'NT01'],
      [2, 10, 'T01'],
      [3, 1008, 'NT01'],
      [4, 1008, 'T01'],
      [5, 1016, 'NEW01'],
      [6, 1016, 'NT01'],
      [7, 1016, 'T01'],
    ]);
    expect(rows('RS', A).map((r) => r['RSTESTCD'])).toEqual([
      'AJCC8STG',
      'ECOG101',
      'NEWLIND',
      'NTRGRESP',
      'OVRLRESP',
      'TRGRESP',
      'NEWLIND',
      'NTRGRESP',
      'OVRLRESP',
      'TRGRESP',
    ]);
    // A null sort key sorts last: subsequent therapy with no start date after the prior one.
    const nul = run((c) => {
      ((c.forms['F15'] as Row[])[0] as Row)['CMSTDAT'] = null;
      ((c.forms['F14'] as Row[])[0] as Row)['CMSTDAT'] = '01-JAN-2099';
    });
    expect(rows('CM', A, nul).map((r) => [r['CMSEQ'], r['CMSTDTC']])).toEqual([
      [1, '2099-01-01'],
      [2, null],
    ]);
    // End of treatment and end of study on the same day: CRF order, F16 before F17.
    const both = run((c) => {
      (c.forms['F17'] as Row[]).push({
        SITEID: '101',
        SUBJID: '0001',
        DSCAT: 'DISPOSITION EVENT',
        DSSCAT: 'STUDY PARTICIPATION',
        DSDECOD: 'WITHDRAWAL BY SUBJECT',
        DSTERM: 'WITHDRAWAL BY SUBJECT',
        DSSTDAT: '05-JUL-2023',
      });
    });
    expect(rows('DS', A, both).map((r) => [r['DSSEQ'], r['DSSCAT']])).toEqual([
      [1, null],
      [2, null],
      [3, 'STUDY TREATMENT'],
      [4, 'STUDY PARTICIPATION'],
    ]);
    // Partial dates sort before full dates of a later year; same-date ties fall to the topic.
    expect(rows('MH', B).map((r) => r['MHTERM'])).toEqual([
      'ADENOCARCINOMA OF THE RECTUM',
      'METASTATIC COLORECTAL ADENOCARCINOMA',
    ]);
    expect(rows('GF', A).map((r) => [r['GFTESTCD'], r['GFSYM']])).toEqual([
      ['MICRISTB', null],
      ['SNV', 'BRAF'],
      ['SNV', 'KRAS'],
      ['SNV', 'NRAS'],
    ]);
  },
  'M-DY': () => {
    expect(dm(A)['DMDY']).toBe(-10); // 2023-03-02 vs RFSTDTC 2023-03-12
    expect(one('EX', A, { EXSEQ: 1 })['EXSTDY']).toBe(1);
    expect(one('EX', A, { EXSEQ: 4 })['EXENDY']).toBe(15);
    expect(one('AE', A, { AETERM: 'Diarrhoea' })['AEENDY']).toBe(13);
    expect(one('DS', A, { DSSEQ: 3 })['DSSTDY']).toBe(116);
    expect(one('DS', A, { DSSEQ: 1 })['DSSTDY']).toBe(-11);
    expect(one('DD', B)['DDDY']).toBeNull(); // never dosed: no RFSTDTC, so no study day
    expect(dm(B)['DMDY']).toBeNull();
    expect(rows('SS', B).map((r) => r['SSDY'])).toEqual([null]);
    expect(dm(C)['DMDY']).toBeNull(); // screen failure: no RFSTDTC
    expect(one('AE', A, { AETERM: 'Nausea' })['AEENDY']).toBeNull(); // no end date
    // No day 0: the day before RFSTDTC is -1, RFSTDTC itself is 1.
    const s = run((c) => {
      ((c.forms['F01'] as Row[])[0] as Row)['DMDAT'] = '11-MAR-2023';
    });
    expect(dm(A)['RFSTDTC']).toBe('2023-03-12');
    expect(one('DM', A, {}, s)['DMDY']).toBe(-1);
  },
  'M-RFSTDTC': () => {
    expect(dm(A)['RFSTDTC']).toBe('2023-03-12');
    expect(dm(B)['RFSTDTC']).toBeNull(); // randomized, never dosed (SDTMIG DM assumption 9)
    expect(dm(C)['RFSTDTC']).toBeNull();
  },
  'M-RF': () => {
    expect([dm(A)['RFXSTDTC'], dm(A)['RFXENDTC']]).toEqual(['2023-03-12', '2023-03-26']);
    expect([dm(B)['RFXSTDTC'], dm(B)['RFXENDTC']]).toEqual([null, null]);
    expect(rows('DM').map((r) => r['RFICDTC'])).toEqual(['2023-03-01', '2023-04-05', '2023-05-01']);
    // Still in the study: last contact; the failed contact of 20-OCT does not count.
    expect(dm(A)['RFENDTC']).toBe('2023-08-01');
    expect(dm(B)['RFENDTC']).toBe('2023-04-20'); // end-of-study date
    expect(dm(C)['RFENDTC']).toBeNull();
    expect(rows('DM').map((r) => r['RFPENDTC'])).toEqual([
      '2023-10-20',
      '2023-04-20',
      '2023-05-08',
    ]);
    expect([dm(A)['DTHDTC'], dm(A)['DTHFL']]).toEqual([null, null]);
    expect([dm(B)['DTHDTC'], dm(B)['DTHFL']]).toEqual(['2023-04-20', 'Y']);
  },
  'M-ARM': () => {
    expect(rows('DM').map((r) => [r['ARMCD'], r['ACTARMCD'], r['ARMNRS']])).toEqual([
      ['KVR', 'KVR', null],
      ['SOC', null, 'ASSIGNED, NOT TREATED'],
      [null, null, 'SCREEN FAILURE'],
    ]);
    expect(dm(A)['ARM']).toBe('KVR-3318 + Chemotherapy + Biologic');
    expect(dm(A)['ACTARM']).toBe('KVR-3318 + Chemotherapy + Biologic');
    expect([dm(B)['ARM'], dm(B)['ACTARM']]).toEqual(['Chemotherapy + Biologic', null]);
    expect([dm(C)['ARM'], dm(C)['ACTARM']]).toEqual([null, null]);
  },
  'M-AGE': () => {
    // Consent 2023-03-01 vs birth 1960-07-15: birthday not reached yet -> 62.
    expect(rows('DM').map((r) => [r['BRTHDTC'], r['AGE'], r['AGEU']])).toEqual([
      ['1960-07-15', 62, 'YEARS'],
      ['1950-04-05', 73, 'YEARS'], // consent 2023-04-05, on the birthday: reached
      ['1971-05-01', 52, 'YEARS'], // consent 2023-05-01, on the birthday: reached
    ]);
  },
  'M-EPOCH': () => {
    // DS by CRF structure: randomization SCREENING, end of treatment TREATMENT (after last dose).
    expect(col('DS', A, 'EPOCH')).toEqual(['SCREENING', 'SCREENING', 'TREATMENT']);
    expect(col('EX', A, 'EPOCH').every((e) => e === 'TREATMENT')).toBe(true);
    expect(col('AE', A, 'EPOCH')).toEqual(['TREATMENT', 'TREATMENT']);
    expect(col('TR', A, 'EPOCH')).toEqual([
      'SCREENING',
      'SCREENING',
      'FOLLOW-UP',
      'FOLLOW-UP',
      'FOLLOW-UP',
      'FOLLOW-UP',
      'FOLLOW-UP',
    ]);
    expect(col('CM', A, 'EPOCH')).toEqual([null, 'FOLLOW-UP']); // prior therapy: before consent
    // Never dosed: before / after the randomization day; the randomization record itself is SCREENING.
    expect(col('DS', B, 'EPOCH')).toEqual(['SCREENING', 'SCREENING', 'FOLLOW-UP']);
    // Screen failure: SCREENING from consent on.
    expect(col('DS', C, 'EPOCH')).toEqual(['SCREENING', 'SCREENING']);
    expect(one('IE', C)['EPOCH']).toBe('SCREENING');
    // A non-DS record on the randomization day of a subject never dosed stays null.
    const r = run((c) => {
      ((c.forms['F18'] as Row[])[3] as Row)['SSDAT'] = '10-APR-2023';
    });
    expect(one('SS', B, {}, r)['EPOCH']).toBeNull();
    // Before consent: null, also for a screen failure.
    const pre = run((c) => {
      const tr0 = (c.forms['F10'] as Row[])[0] as Row;
      tr0['TRDAT'] = '28-FEB-2023'; // A consented on 01-MAR-2023
      ((c.forms['F17'] as Row[])[1] as Row)['DSSTDAT'] = '30-APR-2023'; // C consented on 01-MAY-2023
    });
    expect(one('TR', A, { TRLNKID: 'T01', VISITNUM: 10 }, pre)['EPOCH']).toBeNull();
    expect(one('DS', C, { DSDECOD: 'SCREEN FAILURE' }, pre)['EPOCH']).toBeNull();
    // Last dose day is still TREATMENT, the next day FOLLOW-UP.
    const s = run((c) => {
      const ae = c.forms['F13'] as Row[];
      (ae[0] as Row)['AESTDAT'] = '26-MAR-2023';
      (ae[1] as Row)['AESTDAT'] = '27-MAR-2023';
    });
    expect(col('AE', A, 'EPOCH').length).toBe(2);
    expect(rows('AE', A, s).map((r) => [r['AESTDTC'], r['EPOCH']])).toEqual([
      ['2023-03-26', 'TREATMENT'],
      ['2023-03-27', 'FOLLOW-UP'],
    ]);
  },
  '§4 VISITNUM': () => {
    expect(rows('SV', A).map((r) => [r['VISITNUM'], r['VISIT']])).toEqual([
      [10, 'SCREENING'],
      [101, 'CYCLE 1 DAY 1'],
      [102, 'CYCLE 2 DAY 1'],
      [1008, 'WEEK 8 TUMOR ASSESSMENT'],
      [1016, 'WEEK 16 TUMOR ASSESSMENT'],
      [8000, 'END OF TREATMENT'],
      [8100, 'SAFETY FOLLOW-UP'],
      [9001, 'SURVIVAL FOLLOW-UP 1'],
    ]);
    expect(col('SS', A, 'VISITNUM')).toEqual([8100, 9001, 9002]);
    expect(() =>
      run((c) => {
        ((c.forms['F18'] as Row[])[0] as Row)['VISIT'] = 'UNPLANNED';
      }),
    ).toThrow(/unknown visit/);
  },
  'M-TESTCD': () => {
    expect(col('TR', A, 'TRTESTCD').slice(0, 2)).toEqual(['TUMSTATE', 'LDIAM']);
    expect(col('TU', A, 'TUTESTCD')).toEqual(['TUMIDENT', 'TUMIDENT', 'TUMIDENT']);
    expect(col('SS', A, 'SSTESTCD')).toEqual(['SURVSTAT', 'SURVSTAT', 'SURVSTAT']);
    expect(one('DD', B)['DDTESTCD']).toBe('PRCDTH');
    expect(one('IE', C)['IETESTCD']).toBe('EX01');
    expect(() =>
      run((c) => {
        ((c.forms['F10'] as Row[])[0] as Row)['TRTEST'] = 'Shortest Diameter';
      }),
    ).toThrow(/not in lookup trTestcd/);
  },
  'M-STRES': () => {
    const t = one('TR', A, { TRSEQ: 2 });
    expect([t['TRORRES'], t['TRSTRESC'], t['TRSTRESN'], t['TRSTRESU']]).toEqual([
      '40',
      '40',
      40,
      'mm',
    ]);
    const nt = one('TR', A, { TRSEQ: 1 });
    expect([nt['TRSTRESC'], nt['TRSTRESN'], nt['TRSTRESU']]).toEqual(['PRESENT', null, null]);
    const ecog = one('RS', A, { RSTESTCD: 'ECOG101' });
    expect([ecog['RSSTRESC'], ecog['RSSTRESN']]).toEqual(['1', 1]);
    expect([
      one('RS', B, { RSTESTCD: 'ECOG101' })['RSSTRESC'],
      one('RS', B, { RSTESTCD: 'ECOG101' })['RSSTRESN'],
    ]).toEqual(['0', 0]);
    const stage = one('RS', A, { RSTESTCD: 'AJCC8STG' });
    expect([stage['RSSTRESC'], stage['RSSTRESN']]).toEqual(['STAGE IIIB', null]);
    expect(one('RS', A, { RSTESTCD: 'OVRLRESP', VISITNUM: 1008 })['RSSTRESC']).toBe('PR');
    expect(one('GF', C, { GFTESTCD: 'MICRISTB' })['GFSTRESC']).toBe('MSI-High');
    expect(one('SS', B)['SSSTRESC']).toBe('DEAD');
    expect(one('DD', B)['DDSTRESC']).toBe('PROGRESSIVE DISEASE');
    expect(one('IE', C)['IESTRESC']).toBe('Y');
  },
  'M-EX': () => {
    expect(
      rows('EX', A)
        .slice(0, 3)
        .map((r) => [r['EXDOSE'], r['EXDOSTXT'], r['EXDOSU']]),
    ).toEqual([
      [5, null, 'mg/kg'],
      [null, '1 CYCLE', null],
      [10, null, 'mg/kg'],
    ]);
    expect(rows('EX', A).every((r) => r['EXSTDTC'] === r['EXENDTC'])).toBe(true);
    expect(col('EX', A, 'EXADJ')).toEqual([null, null, null, null, 'ADVERSE EVENT', null]);
  },
  'M-AE': () => {
    const d = one('AE', A, { AETERM: 'Diarrhoea' });
    const n = one('AE', A, { AETERM: 'Nausea' });
    expect([d['AEDECOD'], d['AEBODSYS']]).toEqual(['Diarrhoea', 'Digestive system']);
    expect([n['AEENDTC'], n['AEENRTPT'], n['AEENTPT']]).toEqual([null, 'ONGOING', '2023-12-01']);
    expect([d['AEENDTC'], d['AEENRTPT'], d['AEENTPT']]).toEqual(['2023-03-24', null, null]);
    expect(d['AELLT']).toBeNull();
    expect(() =>
      run((c) => {
        ((c.forms['F13'] as Row[])[0] as Row)['AETERM'] = 'Nausea and vomiting';
      }),
    ).toThrow(/not in lookup aeDictionary/);
  },
  'M-CM': () => {
    expect(
      rows('CM', A).map((r) => [r['CMCAT'], r['CMSCAT'], r['CMENRTPT'], r['CMENTPT']]),
    ).toEqual([
      ['PRIOR ANTICANCER THERAPY', null, null, null],
      ['SUBSEQUENT ANTICANCER THERAPY', 'LINE 2', 'ONGOING', '2023-12-01'],
    ]);
    expect(rows('CM', B)).toEqual([]); // CMYN = N: no record
  },
  'M-MH': () => {
    expect(col('MH', A, 'MHEVDTYP')).toEqual(['INITIAL DIAGNOSIS', 'DIAGNOSIS']);
    expect(col('MH', A, 'MHLOC')).toEqual(['COLON, SIGMOID', 'COLON, SIGMOID']);
  },
  'M-GF': () => {
    expect(
      rows('GF', A).map((r) => [r['GFTESTCD'], r['GFTSTDTL'], r['GFSYM'], r['GFGENSR']]),
    ).toEqual([
      ['MICRISTB', 'MICROSATELLITE INSTABILITY OVERALL STATUS', null, null],
      ['SNV', 'DETECTION', 'BRAF', 'V600'],
      ['SNV', 'DETECTION', 'KRAS', 'EXONS 2-4'],
      ['SNV', 'DETECTION', 'NRAS', 'EXONS 2-4'],
    ]);
    expect(rows('GF').every((r) => r['GFSPEC'] === 'DNA')).toBe(true);
    expect(rows('GF').every((r) => r['GFMETHOD'] === 'TARGETED GENOME SEQUENCING')).toBe(true);
    expect(rows('GF')).toHaveLength(12);
    // The panel (F20) of A: KRAS detected on F07 with its protein change, APC with a stop, ERBB2
    // not amplified. The F07 records keep GFSEQ 1-4; the F20 records follow, by GFTESTCD, GFSYM,
    // GFTSTDTL.
    const P = run((c) => {
      for (const r of c.forms['F07']!)
        if (r['SITEID'] === '101' && r['GFSYM'] === 'KRAS') r['GFORRES'] = 'DETECTED';
      const v = { SITEID: '101', SUBJID: '0001', VISIT: 'SCREENING', VISDAT: '02-MAR-2023' };
      const gf = (GFSYM: string, GFTEST: string, GFTSTDTL: string, GFORRES: string) => ({
        ...v,
        GFSYM,
        GFTEST,
        GFTSTDTL,
        GFORRES,
        GFDAT: '02-MAR-2023',
      });
      c.forms['F20'] = [
        gf('KRAS', 'Single Nucleotide Variation', 'PREDICTED AMINO ACID CHANGE', 'p.G12D'),
        gf('APC', 'Short Variation', 'DETECTION', 'DETECTED'),
        gf('APC', 'Short Variation', 'PREDICTED AMINO ACID CHANGE', 'p.R1450*'),
        gf('ERBB2', 'Copy Number Amplification', 'DETECTION', 'NOT DETECTED'),
      ];
    });
    expect(
      rows('GF', A, P).map((r) => [
        r['GFSEQ'],
        r['GFTESTCD'],
        r['GFTSTDTL'],
        r['GFSYM'],
        r['GFSTRESC'],
        r['GFGENSR'],
      ]),
    ).toEqual([
      [1, 'MICRISTB', 'MICROSATELLITE INSTABILITY OVERALL STATUS', null, 'MSI-Stable', null],
      [2, 'SNV', 'DETECTION', 'BRAF', 'NOT DETECTED', 'V600'],
      [3, 'SNV', 'DETECTION', 'KRAS', 'DETECTED', 'EXONS 2-4'],
      [4, 'SNV', 'DETECTION', 'NRAS', 'NOT DETECTED', 'EXONS 2-4'],
      [5, 'CPNUMAMP', 'DETECTION', 'ERBB2', 'NOT DETECTED', 'WHOLE GENE'],
      [6, 'SHRTVAR', 'DETECTION', 'APC', 'DETECTED', 'CODING REGION'],
      [7, 'SHRTVAR', 'PREDICTED AMINO ACID CHANGE', 'APC', 'p.R1450*', 'CODING REGION'],
      [8, 'SNV', 'PREDICTED AMINO ACID CHANGE', 'KRAS', 'p.G12D', 'EXONS 2-4'],
    ]);
  },
  'M-LB': () => {
    // F21 of A (a result) and B (not done), at their screening visits.
    const L = run((c) => {
      const lb = (SITEID: string, VISDAT: string, LBORRES: string | null) => ({
        SITEID,
        SUBJID: '0001',
        VISIT: 'SCREENING',
        VISDAT,
        LBTEST: 'ORV-BM1 Serum Level',
        LBORRES,
        LBORRESU: LBORRES === null ? null : 'U/mL',
        LBSTAT: LBORRES === null ? 'NOT DONE' : null,
        LBDAT: VISDAT,
      });
      c.forms['F21'] = [lb('101', '02-MAR-2023', '87.3'), lb('102', '06-APR-2023', null)];
    });
    const a = one('LB', A, {}, L);
    expect([a['LBSEQ'], a['LBTESTCD'], a['LBCAT'], a['LBSPEC'], a['LBMETHOD']]).toEqual([
      1,
      'ORVBM1',
      'EXPLORATORY BIOMARKER',
      'SERUM',
      'ELISA',
    ]);
    expect([a['LBORRES'], a['LBSTRESC'], a['LBSTRESN'], a['LBORRESU'], a['LBSTRESU']]).toEqual([
      '87.3',
      '87.3',
      87.3,
      'U/mL',
      'U/mL',
    ]);
    // screening 2023-03-02 is before RFSTDTC 2023-03-12: the baseline result, study day -10
    expect([a['LBLOBXFL'], a['VISITNUM'], a['LBDTC'], a['LBDY'], a['LBSTAT']]).toEqual([
      'Y',
      10,
      '2023-03-02',
      -10,
      null,
    ]);
    for (const v of ['LBORNRLO', 'LBORNRHI', 'LBSTNRLO', 'LBSTNRHI', 'LBNRIND'])
      expect(a[v], v).toBeNull();
    // not done: no result, no baseline flag; never dosed, so no study day
    const b = one('LB', B, {}, L);
    expect([b['LBSTAT'], b['LBSTRESN'], b['LBSTRESC'], b['LBLOBXFL'], b['LBDY']]).toEqual([
      'NOT DONE',
      null,
      null,
      null,
      null,
    ]);
    expect(rows('LB', C, L)).toEqual([]);
  },
  'M-TRLNK': () => {
    expect(col('TR', A, 'TRLNKGRP')).toEqual(['A1', 'A1', 'A2', 'A2', 'A3', 'A3', 'A3']);
    expect(col('RS', A, 'RSLNKGRP')).toEqual([
      null,
      null,
      'A2',
      'A2',
      'A2',
      'A2',
      'A3',
      'A3',
      'A3',
      'A3',
    ]);
    expect(col('TR', B, 'TRLNKGRP')).toEqual(['A1']);
  },
  'M-SV': () => {
    expect(rows('SV', A)).toHaveLength(8); // SURVIVAL FOLLOW-UP 2 was only SS = UNKNOWN
    expect(rows('SV', B).map((r) => r['VISIT'])).toEqual(['SCREENING', 'SURVIVAL FOLLOW-UP 1']);
    expect(rows('SV', C).map((r) => r['VISIT'])).toEqual(['SCREENING']);
    const sv = one('SV', A, { VISITNUM: 1008 });
    expect([sv['SVSTDTC'], sv['SVENDTC'], sv['SVSTDY'], sv['SVENDY']]).toEqual([
      '2023-05-05',
      '2023-05-05',
      55,
      55,
    ]);
    expect([sv['SVPRESP'], sv['SVOCCUR']]).toEqual(['Y', 'Y']);
    expect(rows('SV').every((x) => x['SVPRESP'] === 'Y' && x['SVOCCUR'] === 'Y')).toBe(true);
    // A planned scan skipped between two scans that took place: SVOCCUR = N, no date.
    const gap = run((c) => {
      for (const f of ['F09', 'F10', 'F11'])
        for (const x of c.forms[f] as Row[])
          if (x['VISIT'] === 'WEEK 16 TUMOR ASSESSMENT') x['VISIT'] = 'WEEK 32 TUMOR ASSESSMENT';
    });
    expect(
      rows('SV', A, gap)
        .filter((x) => (x['VISITNUM'] as number) > 1000 && (x['VISITNUM'] as number) < 8000)
        .map((x) => [x['VISITNUM'], x['SVOCCUR'], x['SVSTDTC'], x['SVSTDY']]),
    ).toEqual([
      [1008, 'Y', '2023-05-05', 55],
      [1016, 'N', null, null],
      [1024, 'N', null, null],
      [1032, 'Y', '2023-06-30', 111],
    ]);
    // A miss after the last scan is not reported: week 8 alone gives no N record.
    const tail = run((c) => {
      for (const f of ['F09', 'F10', 'F11'])
        c.forms[f] = (c.forms[f] as Row[]).filter((x) => x['VISIT'] !== 'WEEK 16 TUMOR ASSESSMENT');
    });
    expect(rows('SV', A, tail).filter((x) => x['SVOCCUR'] === 'N')).toEqual([]);
  },
  'M-RELREC': () => {
    expect(
      rows('RELREC').map((r) => [
        r['RELID'],
        r['RDOMAIN'],
        r['IDVAR'],
        r['RELTYPE'],
        r['USUBJID'],
        r['IDVARVAL'],
      ]),
    ).toEqual([
      ['TU-TR', 'TU', 'TULNKID', 'ONE', null, null],
      ['TU-TR', 'TR', 'TRLNKID', 'MANY', null, null],
      ['TR-RS', 'TR', 'TRLNKGRP', 'MANY', null, null],
      ['TR-RS', 'RS', 'RSLNKGRP', 'MANY', null, null],
    ]);
  },
  'M-SUPP': () => {
    expect(rows('SUPPDM', A).map((r) => [r['QNAM'], r['QVAL']])).toEqual([
      ['STRATRAS', 'RAS WILD-TYPE'],
      ['STRATSID', 'LEFT'],
      ['STRATECO', '1'],
      ['CHEMOBB', 'FOLFOX'],
      ['BIOLOGIC', 'BEVACIZUMAB'],
    ]);
    expect(rows('SUPPDM', B)).toHaveLength(4); // an empty value gives no record (QVAL is Required)
    expect(rows('SUPPDM', C)).toHaveLength(0);
    for (const r of rows('SUPPDM')) {
      expect([r['RDOMAIN'], r['IDVAR'], r['IDVARVAL'], r['QORIG'], r['QEVAL']]).toEqual([
        'DM',
        null,
        null,
        'Collected',
        null,
      ]);
    }
  },
  'M-DSTERM': () => {
    expect(col('DS', A, 'DSTERM')).toEqual([
      'INFORMED CONSENT OBTAINED',
      'RANDOMIZED',
      'PROGRESSIVE DISEASE',
    ]);
    expect(col('DS', A, 'DSCAT')).toEqual([
      'PROTOCOL MILESTONE',
      'PROTOCOL MILESTONE',
      'DISPOSITION EVENT',
    ]);
    expect(col('DS', A, 'DSSCAT')).toEqual([null, null, 'STUDY TREATMENT']);
    // The collected verbatim is used where the CRF has it.
    const s = run((c) => {
      ((c.forms['F16'] as Row[])[0] as Row)['DSTERM'] = 'Radiological progression';
    });
    expect(one('DS', A, { DSSEQ: 3 }, s)['DSTERM']).toBe('Radiological progression');
  },
  'M-TRDER': () => {
    // Two results for one lesion on the same day before first dose: the later CRF row is baseline.
    const twice = run((c) => {
      const t = c.forms['F10'] as Row[];
      t.splice(1, 0, { ...(t[0] as Row), TRORRES: '41' });
    });
    expect(
      rows('TR', A, twice)
        .filter((r) => r['TRLNKID'] === 'T01' && r['VISITNUM'] === 10)
        .map((r) => [r['TRORRES'], r['TRLOBXFL']]),
    ).toEqual([
      ['40', null],
      ['41', 'Y'],
    ]);
    expect(col('TR', A, 'TRMETHOD').every((m) => m === 'CT SCAN')).toBe(true);
    expect(col('TR', A, 'TREVAL').every((m) => m === 'INVESTIGATOR')).toBe(true);
    expect(col('TR', A, 'TRLOBXFL')).toEqual(['Y', 'Y', null, null, null, null, null]);
    expect(col('TU', A, 'TULOBXFL')).toEqual(['Y', 'Y', null]); // NEW01 is after first dose
    expect(col('TR', B, 'TRLOBXFL')).toEqual(['Y']); // never dosed: up to randomization
    // A missing result never gets the flag; the last result on or before first dose does.
    const s = run((c) => {
      const t = c.forms['F10'] as Row[];
      (t[2] as Row)['TRDAT'] = '12-MAR-2023'; // week-8 T01 measured on the first-dose day
    });
    expect(
      rows('TR', A, s)
        .filter((r) => r['TRLOBXFL'] === 'Y')
        .map((r) => r['TRLNKID'] + '@' + r['TRDTC']),
    ).toEqual(['NT01@2023-03-02', 'T01@2023-03-12']);
  },
};

describe('CDASH -> SDTM rules (data-spec §5.1), hand-written input', () => {
  for (const [id, fn] of Object.entries(RULE_TESTS)) it(id, fn);
});

const OP_TESTS: Record<string, () => void> = {
  const: () =>
    expect(rows('DM').every((r) => r['STUDYID'] === 'ORVANTA-301' && r['DOMAIN'] === 'DM')).toBe(
      true,
    ),
  copy: () => expect(dm(A)['SEX']).toBe('F'),
  usubjid: () => expect(dm(B)['USUBJID']).toBe(B),
  ct_map: () => expect(one('TU', A, { TULNKID: 'T01' })['TUTESTCD']).toBe('TUMIDENT'),
  dtc: () => {
    expect(crfToIso('05-MAY-2023')).toEqual({ ok: true, iso: '2023-05-05' });
    expect(crfToIso('UN-MAY-2023')).toEqual({ ok: true, iso: '2023-05' });
    expect(crfToIso('UN-UNK-2023')).toEqual({ ok: true, iso: '2023' });
    expect(crfToIso('15-UNK-2003')).toEqual({ ok: true, iso: '2003---15' }); // SDTMIG §4.4.2
    expect(crfToIso('UN-UNK-UNKN')).toEqual({ ok: true, iso: null });
    expect(crfToIso('29-FEB-2024')).toEqual({ ok: true, iso: '2024-02-29' });
    for (const bad of [
      '29-FEB-2023',
      '32-JAN-2023',
      '01-XXX-2023',
      '2023-01-01',
      '1-JAN-2023',
      '00-JAN-2023',
    ])
      expect(crfToIso(bad)).toEqual({ ok: false });
  },
  dy: () => expect(one('SS', A, { SSSEQ: 1 })['SSDY']).toBe(45),
  epoch: () => expect(one('SS', A, { SSSEQ: 1 })['EPOCH']).toBe('FOLLOW-UP'),
  visitnum: () => expect(one('SS', B)['VISITNUM']).toBe(9001),
  num: () => expect(one('TR', B)['TRSTRESN']).toBe(18),
  seq: () => expect(col('SS', A, 'SSSEQ')).toEqual([1, 2, 3]),
  derive: () => expect(dm(C)['COUNTRY']).toBe('DEU'),
};

describe('every op', () => {
  for (const [op, fn] of Object.entries(OP_TESTS)) it(op, fn);
});

const DERIVE_TESTS: Record<string, () => void> = {
  referenceStart: () =>
    expect(rows('DM').map((r) => r['RFSTDTC'])).toEqual(['2023-03-12', null, null]),
  referenceEnd: () =>
    expect(rows('DM').map((r) => r['RFENDTC'])).toEqual(['2023-08-01', '2023-04-20', null]),
  firstExposure: () =>
    expect(rows('DM').map((r) => r['RFXSTDTC'])).toEqual(['2023-03-12', null, null]),
  lastExposure: () =>
    expect(rows('DM').map((r) => r['RFXENDTC'])).toEqual(['2023-03-26', null, null]),
  lastSubjectDate: () => expect(dm(A)['RFPENDTC']).toBe('2023-10-20'),
  deathFlag: () => expect(rows('DM').map((r) => r['DTHFL'])).toEqual([null, 'Y', null]),
  birthDate: () => {
    expect(dm(B)['BRTHDTC']).toBe('1950-04-05');
    const s = run((c) => {
      ((c.forms['F01'] as Row[])[1] as Row)['BRTHDD'] = null; // the day is required
    });
    expect(one('DM', B, {}, s)['BRTHDTC']).toBeNull();
    const noMonth = run((c) => {
      ((c.forms['F01'] as Row[])[1] as Row)['BRTHMO'] = null;
    });
    expect(one('DM', B, {}, noMonth)['BRTHDTC']).toBeNull();
  },
  ageAtConsent: () => {
    expect(dm(A)['AGE']).toBe(62);
    const birthday = (month: number, day: number) =>
      run((c) => {
        const f01 = (c.forms['F01'] as Row[])[0] as Row;
        f01['BRTHMO'] = month;
        f01['BRTHDD'] = day;
      });
    // Consent 2023-03-01: born 1960-03-01 has reached 63, born 1960-03-02 is one day short.
    expect(one('DM', A, {}, birthday(3, 1))['AGE']).toBe(63);
    expect(one('DM', A, {}, birthday(3, 2))['AGE']).toBe(62);
    expect(one('DM', A, {}, birthday(2, 28))['AGE']).toBe(63);
    // a missing birth day or month leaves AGE empty (data-spec M-AGE), not counted from the 1st
    const missing = (field: string) =>
      run((c) => {
        ((c.forms['F01'] as Row[])[0] as Row)[field] = null;
      });
    expect(one('DM', A, {}, missing('BRTHDD'))['AGE']).toBeNull();
    expect(one('DM', A, {}, missing('BRTHMO'))['AGE']).toBeNull();
  },
  actualArm: () => {
    expect(dm(A)['ACTARMCD']).toBe('KVR');
    const s = run((c) => {
      c.forms['F12'] = (c.forms['F12'] as Row[]).filter((r) => r['EXTRT'] !== 'KVR-3318');
    });
    expect(one('DM', A, {}, s)['ACTARMCD']).toBe('SOC');
    expect(() =>
      run((c) => {
        c.forms['F12'] = (c.forms['F12'] as Row[]).filter((r) => r['EXTRT'] === 'FOLFOX');
      }),
    ).toThrow(/actualArm/);
  },
  armNullReason: () =>
    expect(rows('DM').map((r) => r['ARMNRS'])).toEqual([
      null,
      'ASSIGNED, NOT TREATED',
      'SCREEN FAILURE',
    ]),
  siteCountry: () => {
    expect(rows('DM').map((r) => r['COUNTRY'])).toEqual(['USA', 'JPN', 'DEU']);
    expect(() =>
      run((c) => {
        c.meta.sites = [];
      }),
    ).toThrow(/unknown site/);
  },
  cutoffIfOngoing: () => expect(one('CM', A, { CMSEQ: 2 })['CMENTPT']).toBe('2023-12-01'),
  textIfNotNumeric: () =>
    expect(col('EX', A, 'EXDOSTXT')).toEqual([null, '1 CYCLE', null, null, '1 CYCLE', null]),
  scanLinkGroup: () =>
    expect(one('RS', A, { RSTESTCD: 'OVRLRESP', VISITNUM: 1016 })['RSLNKGRP']).toBe('A3'),
  linkedLesion: () => {
    const s = run((c) => {
      ((c.forms['F09'] as Row[])[2] as Row)['TUMETHOD'] = 'MRI'; // NEW01 seen on MRI
    });
    expect(one('TR', A, { TRLNKID: 'NEW01' }, s)['TRMETHOD']).toBe('MRI');
    expect(one('TR', A, { TRLNKID: 'T01', VISITNUM: 10 }, s)['TRMETHOD']).toBe('CT SCAN');
  },
  lastBeforeExposure: () => expect(col('TU', B, 'TULOBXFL')).toEqual(['Y']),
};

describe('M-AGE: born on 29 February, the birthday is 1 March in a common year', () => {
  const ageAt = (consent: string): unknown =>
    one(
      'DM',
      A,
      {},
      run((c) => {
        const f01 = (c.forms['F01'] as Row[])[0] as Row;
        f01['BRTHYY'] = 2000;
        f01['BRTHMO'] = 2;
        f01['BRTHDD'] = 29;
        ((c.forms['F02'] as Row[])[0] as Row)['DSSTDAT'] = consent;
      }),
    )['AGE'];
  it('2023-02-28 (common year): 22', () => expect(ageAt('28-FEB-2023')).toBe(22));
  it('2023-03-01 (common year): 23', () => expect(ageAt('01-MAR-2023')).toBe(23));
  it('2024-02-28 (leap year): 23', () => expect(ageAt('28-FEB-2024')).toBe(23));
  it('2024-02-29 (leap year): 24', () => expect(ageAt('29-FEB-2024')).toBe(24));
});

describe('every derive function', () => {
  for (const [name, fn] of Object.entries(DERIVE_TESTS)) it(name, fn);
});

describe('coverage: every rule id, op and derive has a test above', () => {
  it('rule ids in spec/sdtm.json == RULE_TESTS', () => {
    const ids = new Set(SDTM_SPEC.rules.map((r) => r.rule).filter((r): r is string => r !== null));
    expect([...ids].sort()).toEqual(Object.keys(RULE_TESTS).sort());
  });
  it('ops == OP_TESTS', () => {
    expect(Object.keys(SDTM_SPEC.ops).sort()).toEqual(Object.keys(OP_TESTS).sort());
  });
  it('derive registry == DERIVE_TESTS', () => {
    expect(Object.keys(DERIVES).sort()).toEqual(Object.keys(DERIVE_TESTS).sort());
  });
});
