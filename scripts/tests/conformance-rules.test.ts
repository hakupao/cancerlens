import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  ASSERTIONS,
  coverage,
  NOT_A_RULE,
  RULES,
  runConformance,
  type ConformanceInput,
} from '../../src/pipeline/conformance/index.ts';
import { crfDays, daysOf, isoDays, isoOf } from '../../src/pipeline/conformance/dates.ts';
import {
  civilFromDays,
  crfDate,
  daysFromCivil,
  isoDate,
} from '../../src/pipeline/generate/dates.ts';
import type { PipelineResult } from '../../src/pipeline/run.ts';
import type { Row } from '../../src/pipeline/sdtm/types.ts';
import { miniPipeline } from '../lib/conformance-fixture.ts';

/**
 * One test pair per conformance rule, on the small hand-written study of conformance-fixture.ts
 * (101-0001 treated, alive; 102-0001 randomized, never dosed, died; 103-0001 screen failure):
 * the rule passes on it as it is, and reports the one change written below for it.
 */
const A = 'ORVANTA-301-101-0001';
const B = 'ORVANTA-301-102-0001';
const C = 'ORVANTA-301-103-0001';

type P = PipelineResult;
const F = (p: P, form: string) =>
  (p.cdash.forms as unknown as Record<string, Row[]>)[form] as Row[];
const Fs = (p: P, form: string, site: string) => F(p, form).filter((r) => r['SITEID'] === site);
const S = (p: P, d: string) => p.sdtm.domains[d] as Row[];
const Ss = (p: P, d: string, u: string) => S(p, d).filter((r) => r['USUBJID'] === u);
const D = (p: P, d: string) => p.adam.datasets[d] as Row[];
const Ds = (p: P, d: string, u: string) => D(p, d).filter((r) => r['USUBJID'] === u);
const one = <T>(xs: T[], what: string): T => {
  if (xs[0] === undefined) throw new Error(`fixture has no ${what}`);
  return xs[0];
};
const adsl = (p: P, u: string) => one(Ds(p, 'ADSL', u), `ADSL ${u}`);
const dm = (p: P, u: string) => one(Ss(p, 'DM', u), `DM ${u}`);
const param = (p: P, u: string, cd: string) =>
  one(
    Ds(p, 'ADTTE', u).filter((r) => r['PARAMCD'] === cd),
    `${cd} ${u}`,
  );
const visitRows = (p: P, form: string, visit: string) =>
  Fs(p, form, '101').filter((r) => r['VISIT'] === visit);
const panelRow = (p: P, site: string, gene: string, detail: string) =>
  one(
    Fs(p, 'F20', site).filter((r) => r['GFSYM'] === gene && r['GFTSTDTL'] === detail),
    `F20 ${site} ${gene} ${detail}`,
  );

const BREAK: Record<string, (p: P) => void> = {
  // CDASH
  'CL-C001': (p) => void (one(Fs(p, 'F13', '101'), 'AE')['AESTDAT'] = '32-MAR-2023'),
  'CL-C002': (p) => void (Fs(p, 'F13', '101')[1]!['AEENDAT'] = '01-JAN-2025'),
  // born 1960-07-15: a diagnosis on 15-JUN-1960 is before birth
  'CL-C003': (p) => void (one(Fs(p, 'F04', '101'), 'MH')['MHSTDAT'] = '15-JUN-1960'),
  'CL-C004': (p) => void F(p, 'F13').push({ ...one(F(p, 'F13'), 'AE'), SITEID: '104' }),
  'CL-C005': (p) => void F(p, 'F13').push({ ...one(F(p, 'F13'), 'AE'), SITEID: '999' }),
  'CL-C006': (p) => void F(p, 'F12').push({ ...one(F(p, 'F12'), 'EX'), SITEID: '103' }),
  'CL-C007': (p) => void (one(Fs(p, 'F08', '101'), 'F08')['DSSTDAT'] = '01-MAR-2023'),
  'CL-C008': (p) => void (one(Fs(p, 'F12', '101'), 'EX')['EXTRT'] = 'FOLFIRI'),
  'CL-C009': (p) => {
    for (const r of visitRows(p, 'F12', 'CYCLE 2 DAY 1'))
      r['EXSTDAT'] = r['EXENDAT'] = '05-APR-2023';
  },
  'CL-C010': (p) => void (one(Fs(p, 'F08', '101'), 'F08')['BIOLOGIC'] = 'BEVACIZUMAB'),
  'CL-C011': (p) => {
    for (const r of Fs(p, 'F07', '101'))
      if (r['GFSYM'] === 'KRAS' || r['GFSYM'] === 'NRAS') r['GFORRES'] = 'DETECTED';
  },
  'CL-C012': (p) => void (one(Fs(p, 'F08', '101'), 'F08')['STRATECO'] = '0'),
  'CL-C013': (p) => void F(p, 'F16').push({ ...one(F(p, 'F16'), 'EOT'), SITEID: '102' }),
  'CL-C014': (p) =>
    void F(p, 'F10').push({
      ...one(Fs(p, 'F10', '102'), 'TR'),
      VISIT: 'WEEK 8 TUMOR ASSESSMENT',
      VISDAT: '05-MAY-2023',
    }),
  'CL-C015': (p) => void (one(Fs(p, 'F17', '102'), 'EOS')['DSDECOD'] = 'WITHDRAWAL BY SUBJECT'),
  'CL-C016': (p) => void (one(Fs(p, 'F13', '101'), 'AE')['AESTDAT'] = '01-MAR-2023'),
  'CL-C017': (p) => void (one(Fs(p, 'F19', '102'), 'DD')['DDORRES'] = 'ADVERSE EVENT'),
  'CL-C018': (p) => void (one(Fs(p, 'F16', '101'), 'EOT')['DSDECOD'] = 'ADVERSE EVENT'),
  'CL-C019': (p) => {
    for (const r of visitRows(p, 'F11', 'WEEK 8 TUMOR ASSESSMENT'))
      if (r['RSTEST'] === 'Overall Response') r['RSORRES'] = 'CR';
  },
  'CL-C020': (p) => {
    for (const r of visitRows(p, 'F10', 'WEEK 8 TUMOR ASSESSMENT'))
      if (r['TRLNKID'] === 'T01') r['TRORRES'] = '35';
  },
  'CL-C021': (p) => {
    for (const f of ['F10', 'F11'])
      for (const r of visitRows(p, f, 'WEEK 8 TUMOR ASSESSMENT')) r['VISDAT'] = '01-JUN-2023';
  },
  'CL-C022': (p) => void (one(Fs(p, 'F15', '101'), 'CM')['CMSTDAT'] = '20-MAR-2023'),
  'CL-C023': (p) => void (one(Fs(p, 'F15', '101'), 'CM')['CMSTDAT'] = '20-JUN-2023'),
  'CL-C024': (p) => void (one(Fs(p, 'F16', '101'), 'EOT')['DSSTDAT'] = '01-MAY-2023'),
  'CL-C025': (p) =>
    void (one(
      Fs(p, 'F14', '101').filter((r) => r['CMYN'] === 'Y'),
      'adjuvant',
    )['CMENDAT'] = 'UN-JAN-2023'),
  'CL-C026': (p) => {
    for (const r of Fs(p, 'F18', '101'))
      if (r['VISIT'] === 'SAFETY FOLLOW-UP') r['SSDAT'] = '20-APR-2023';
  },
  'CL-C027': (p) => {
    for (const r of Fs(p, 'F18', '101'))
      if (r['VISIT'] === 'SURVIVAL FOLLOW-UP 1') r['SSDAT'] = '15-AUG-2023';
  },
  'CL-C028': (p) => void F(p, 'F08').push({ ...one(Fs(p, 'F08', '101'), 'F08') }),
  'CL-C029': (p) => void (one(Fs(p, 'F01', '101'), 'F01')['SEX'] = 'X'),
  'CL-C030': (p) => {
    const f = p.cdash.forms as unknown as Record<string, Row[]>;
    f['F20'] = F(p, 'F20').filter(
      (r) => !(r['GFSYM'] === 'TP53' && r['GFTSTDTL'] === 'PREDICTED AMINO ACID CHANGE'),
    );
  },
  'CL-C031': (p) =>
    void (panelRow(p, '101', 'APC', 'PREDICTED AMINO ACID CHANGE')['GFORRES'] = 'p.Q1450*'),
  'CL-C032': (p) => {
    for (const r of Fs(p, 'F07', '102')) if (r['GFSYM'] === 'KRAS') r['GFORRES'] = 'DETECTED';
  },
  'CL-C033': (p) => {
    const f = p.cdash.forms as unknown as Record<string, Row[]>;
    f['F21'] = F(p, 'F21').filter((r) => r['SITEID'] !== '102');
  },
  // SDTM
  'CL-S001': (p) => void (one(S(p, 'AE'), 'AE')['USUBJID'] = 'ORVANTA-301-999-0001'),
  'CL-S002': (p) => void S(p, 'AE').push({ ...one(S(p, 'AE'), 'AE') }),
  'CL-S003': (p) => void (S(p, 'EX').at(-1)!['EXSEQ'] = 7),
  'CL-S004': (p) => void (S(p, 'AE')[1]!['AEENDTC'] = '24-MAR-2023'),
  'CL-S005': (p) => void (S(p, 'AE')[1]!['AEENDTC'] = '2025-01-01'),
  'CL-S006': (p) => void (S(p, 'AE')[1]!['AEOUT'] = 'RESOLVED'),
  'CL-S007': (p) => void (one(S(p, 'DS'), 'DS')['DSTERM'] = null),
  'CL-S008': (p) => void (dm(p, A)['RFXSTDTC'] = null),
  'CL-S009': (p) => void (dm(p, B)['DTHFL'] = null),
  'CL-S010': (p) => void (dm(p, B)['DTHDTC'] = '2023-04-01'),
  'CL-S011': (p) => void (one(S(p, 'AE'), 'AE')['AESTDTC'] = '2023-03-01'),
  'CL-S012': (p) => {
    for (const r of Ss(p, 'RS', A))
      if (r['VISITNUM'] === 1008 && r['RSTESTCD'] === 'OVRLRESP') r['RSSTRESC'] = 'CR';
  },
  'CL-S013': (p) =>
    void (one(
      S(p, 'CM').filter((r) => r['CMSCAT'] === 'LINE 2'),
      'LINE 2',
    )['CMSTDTC'] = '2023-03-20'),
  'CL-S014': (p) => {
    for (const r of Ss(p, 'SUPPDM', A)) if (r['QNAM'] === 'STRATECO') r['QVAL'] = '0';
  },
  'CL-S015': (p) => {
    for (const r of Ss(p, 'GF', B)) if (r['GFTESTCD'] === 'MICRISTB') r['GFSTRESC'] = 'MSI-High';
  },
  'CL-S016': (p) => void S(p, 'AE').push({ ...one(S(p, 'AE'), 'AE'), USUBJID: C, AESEQ: 1 }),
  'CL-S017': (p) => {
    dm(p, A)['DTHDTC'] = '2023-03-20';
    dm(p, A)['DTHFL'] = 'Y';
  },
  'CL-S018': (p) => {
    for (const r of Ss(p, 'DS', A))
      if (r['DSSCAT'] === 'STUDY TREATMENT') r['DSSTDTC'] = '2023-03-20';
  },
  'CL-S019': (p) => void (one(Ss(p, 'DD', B), 'DD')['DDSTRESC'] = 'ADVERSE EVENT'),
  'CL-S020': (p) => {
    for (const r of Ss(p, 'DS', B))
      if (r['DSDECOD'] === 'DEATH') r['DSDECOD'] = 'LOST TO FOLLOW-UP';
  },
  'CL-S021': (p) => {
    for (const r of Ss(p, 'DS', A))
      if (r['DSSCAT'] === 'STUDY TREATMENT') r['DSDECOD'] = 'ADVERSE EVENT';
  },
  'CL-S022': (p) => void (one(Ss(p, 'MH', A), 'MH')['MHSTDTC'] = '1960-06-15'),
  'CL-S023': (p) => {
    for (const r of Ss(p, 'TR', A))
      if (r['VISITNUM'] === 1008 && r['TRLNKID'] === 'T01') r['TRLOBXFL'] = 'Y';
  },
  'CL-S024': (p) => {
    for (const r of Ss(p, 'SUPPDM', A)) if (r['QNAM'] === 'BIOLOGIC') r['QVAL'] = 'BEVACIZUMAB';
  },
  'CL-S025': (p) =>
    void (one(
      Ss(p, 'TR', A).filter((r) => r['TRLNKID'] === 'T01'),
      'T01',
    )['TRLNKID'] = 'T99'),
  'CL-S026': (p) => {
    for (const r of Ss(p, 'SV', A)) if (r['VISITNUM'] === 1008) r['SVOCCUR'] = 'N';
  },
  // ADaM
  'CL-S029': (p) => {
    const d = p.sdtm.domains as Record<string, Row[]>;
    d['GF'] = S(p, 'GF').filter(
      (r) => !(r['GFSYM'] === 'TP53' && r['GFTSTDTL'] === 'PREDICTED AMINO ACID CHANGE'),
    );
  },
  'CL-S030': (p) => void (one(Ss(p, 'LB', B), 'LB')['LBSTAT'] = null),
  'CL-A001': (p) => void (one(D(p, 'ADAE'), 'ADAE')['USUBJID'] = 'ORVANTA-301-999-0001'),
  'CL-A002': (p) => void D(p, 'ADTTE').push({ ...one(D(p, 'ADTTE'), 'ADTTE') }),
  'CL-A003': (p) => void (adsl(p, A)['TRTSDT'] = null),
  'CL-A004': (p) => void (param(p, A, 'PFS')['AVAL'] = 200),
  'CL-A005': (p) => void (adsl(p, A)['DTHFL'] = 'Y'),
  'CL-A006': (p) => void (adsl(p, A)['DTHDT'] = 19460),
  'CL-A007': (p) => void (one(Ds(p, 'ADAE', A), 'ADAE')['ASTDT'] = 19420),
  'CL-A008': (p) =>
    void (one(
      Ds(p, 'ADTR', A).filter((r) => r['DTYPE'] === 'MINIMUM'),
      'MINIMUM',
    )['PCHG'] = -10),
  'CL-A009': (p) => void (param(p, A, 'PFS')['CNSR'] = 2),
  'CL-A010': (p) => void (param(p, A, 'OS')['CNSR'] = 0),
  'CL-A011': (p) => void (param(p, A, 'PFS')['AVAL'] = 0),
  'CL-A012': (p) => {
    p.adam.datasets['ADTTE'] = D(p, 'ADTTE').filter((r) => r['PARAMCD'] !== 'DOR');
  },
  'CL-A013': (p) => void (adsl(p, A)['NACTDT'] = adsl(p, A)['TRTEDT'] ?? null),
  'CL-A014': (p) => void (adsl(p, A)['NACTDT'] = 19500),
  'CL-A015': (p) => void (adsl(p, A)['RANDFL'] = 'N'),
  'CL-A016': (p) => void (adsl(p, A)['STRAT3R'] = '0'),
  'CL-A017': (p) => void (adsl(p, A)['MSISTAT'] = 'MSI-H'),
  'CL-A018': (p) => void (adsl(p, C)['TRT01P'] = 'Chemotherapy + Biologic'),
  'CL-A019': (p) => void (adsl(p, A)['DCSREAS'] = 'DEATH'),
  'CL-A020': (p) => void (adsl(p, B)['TRTEDT'] = 19500),
  'CL-A021': (p) => void (adsl(p, B)['DTHCAUS'] = 'ADVERSE EVENT'),
  'CL-A022': (p) => void (adsl(p, A)['LSTALVDT'] = 20100),
  'CL-A023': (p) => void (adsl(p, A)['DCTREAS'] = 'ADVERSE EVENT'),
  'CL-A024': (p) => void (adsl(p, A)['NACTDT'] = 19549),
  'CL-A025': (p) => void (adsl(p, A)['BIOLCAT'] = 'ANTI-VEGF'),
  'CL-A026': (p) => {
    const r = one(Ds(p, 'ADAE', A), 'ADAE');
    r['TRTEMFL'] = r['TRTEMFL'] === 'Y' ? null : 'Y';
  },
  'CL-A027': (p) => {
    for (const r of Ds(p, 'ADAE', A)) r['AOCCIFL'] = 'Y';
  },
  // across layers
  'CL-X001': (p) => {
    p.adam.datasets['ADSL'] = D(p, 'ADSL').filter((r) => r['USUBJID'] !== C);
  },
  'CL-X002': (p) => void (adsl(p, A)['LSTALVDT'] = 19539),
  'CL-X003': (p) => void (adsl(p, A)['BSLD'] = 41),
  'CL-A028': (p) => void (param(p, A, 'PFS')['PARAMCD'] = null),
  'CL-A029': (p) => void (adsl(p, A)['TRT01P'] = null),
  'CL-A030': (p) => void (param(p, A, 'OS')['EVNTDESC'] = 'ALIVE'),
  'CL-A031': (p) => {
    const d = p.adam.datasets as Record<string, Row[]>;
    d['ADGF'] = D(p, 'ADGF').filter((r) => !(r['USUBJID'] === A && r['PARAMCD'] === 'ERBB2'));
  },
  'CL-X004': (p) => void (adsl(p, B)['DTHDT'] = 19468),
  'CL-X005': (p) => void (adsl(p, A)['ORVBM1BL'] = 120.4),
};

/** A second break per rule, on another branch or at a boundary (value / one beyond it). */
const BREAK2: Record<string, (p: P) => void> = {
  // CDASH
  'CL-C001': (p) => void (one(Fs(p, 'F12', '101'), 'EX')['EXSTDAT'] = null),
  'CL-C002': (p) => void (one(Fs(p, 'F18', '101'), 'SS')['SSDAT'] = '06-DEC-2024'),
  'CL-C003': (p) => void (one(Fs(p, 'F01', '101'), 'F01')['BRTHMO'] = 13),
  'CL-C004': (p) => {
    const f = p.cdash.forms as unknown as Record<string, Row[]>;
    f['F02'] = F(p, 'F02').filter((r) => r['SITEID'] !== '102');
  },
  'CL-C005': (p) => void F(p, 'F18').push({ ...one(Fs(p, 'F18', '101'), 'SS'), SUBJID: '12' }),
  'CL-C006': (p) => void (one(Fs(p, 'F17', '103'), 'EOS')['DSDECOD'] = 'DEATH'),
  'CL-C007': (p) => {
    for (const r of visitRows(p, 'F12', 'CYCLE 1 DAY 1')) r['EXENDAT'] = '13-MAR-2023';
  },
  'CL-C008': (p) =>
    void F(p, 'F12').push({
      ...one(visitRows(p, 'F12', 'CYCLE 2 DAY 1'), 'EX'),
      EXTRT: 'BEVACIZUMAB',
    }),
  'CL-C009': (p) => {
    // 7 days between doses: one below the allowed 8
    for (const r of visitRows(p, 'F12', 'CYCLE 2 DAY 1'))
      r['EXSTDAT'] = r['EXENDAT'] = '19-MAR-2023';
  },
  'CL-C010': (p) => {
    for (const r of Fs(p, 'F04', '102')) r['MHLOC'] = 'CECUM';
  },
  'CL-C011': (p) => void (Fs(p, 'F07', '102').at(-1)!['GFORRES'] = 'MSI-High'),
  'CL-C012': (p) => void (one(Fs(p, 'F08', '102'), 'F08')['STRATSID'] = 'RIGHT'),
  'CL-C013': (p) => {
    for (const r of visitRows(p, 'F12', 'CYCLE 2 DAY 1'))
      r['EXSTDAT'] = r['EXENDAT'] = '10-APR-2023';
  },
  // death on the day of the screening scan
  'CL-C014': (p) => void (one(Fs(p, 'F19', '102'), 'DD')['DTHDAT'] = '06-APR-2023'),
  'CL-C015': (p) =>
    void F(p, 'F18').push({
      ...one(Fs(p, 'F18', '101'), 'SS'),
      SITEID: '102',
      SSDAT: '21-APR-2023',
      SSORRES: 'DEAD',
    }),
  'CL-C016': (p) => {
    // last dose 26-MAR-2023: an AE starting 31 days later is outside the TEAE window
    const ae = Fs(p, 'F13', '101')[1]!;
    ae['AESTDAT'] = '26-APR-2023';
    ae['AEENDAT'] = '27-APR-2023';
  },
  'CL-C017': (p) => {
    const ae = Fs(p, 'F13', '101')[1]!;
    Object.assign(ae, { AEOUT: 'FATAL', AESDTH: 'Y', AETOXGR: '5' });
  },
  'CL-C018': (p) => void (Fs(p, 'F13', '101')[1]!['AEACN'] = 'DRUG WITHDRAWN'),
  'CL-C019': (p) => {
    for (const r of visitRows(p, 'F11', 'WEEK 16 TUMOR ASSESSMENT'))
      if (r['RSTEST'] === 'New Lesion Indicator') r['RSORRES'] = 'N';
  },
  'CL-C020': (p) => {
    // -30% exactly is still PR; -27.5% (29 mm from 40) is not, with BOR PR
    for (const r of visitRows(p, 'F10', 'WEEK 8 TUMOR ASSESSMENT'))
      if (r['TRLNKID'] === 'T01') r['TRORRES'] = '29';
  },
  'CL-C021': (p) => {
    for (const f of ['F10', 'F11', 'F09'])
      for (const r of Fs(p, f, '101')) if (r['VISIT'] === 'SCREENING') r['VISDAT'] = '05-FEB-2023';
  },
  'CL-C022': (p) =>
    void F(p, 'F15').push({
      ...one(Fs(p, 'F15', '101'), 'CM'),
      CMSCAT: 'LINE 3',
      CMSTDAT: '01-AUG-2023',
    }),
  'CL-C023': (p) =>
    void F(p, 'F15').push({
      ...one(Fs(p, 'F15', '101'), 'CM'),
      SITEID: '102',
      CMSTDAT: '15-APR-2023',
    }),
  // end of study 08-MAY-2023: a biomarker result dated the day after
  'CL-C024': (p) => void (one(Fs(p, 'F07', '103'), 'GF')['GFDAT'] = '09-MAY-2023'),
  'CL-C025': (p) => void (one(Fs(p, 'F05', '101'), 'F05')['RSORRES'] = null),
  'CL-C026': (p) => {
    for (const r of Fs(p, 'F18', '101'))
      if (r['VISIT'] === 'SAFETY FOLLOW-UP') r['SSDAT'] = '03-MAY-2023'; // 38 days: one past +7
  },
  'CL-C027': (p) => {
    for (const r of Fs(p, 'F18', '101'))
      if (r['VISIT'] === 'SURVIVAL FOLLOW-UP 2') r['VISIT'] = 'SURVIVAL FOLLOW-UP 3';
  },
  'CL-C028': (p) => void F(p, 'F10').push({ ...one(Fs(p, 'F10', '101'), 'TR') }),
  'CL-C029': (p) => void (one(Fs(p, 'F12', '101'), 'EX')['VISIT'] = 'CYCLE ONE'),
  'CL-C030': (p) =>
    void F(p, 'F20').push({
      ...panelRow(p, '102', 'ERBB2', 'DETECTION'),
      GFSYM: 'KRAS',
      GFTEST: 'Single Nucleotide Variation',
      GFTSTDTL: 'PREDICTED AMINO ACID CHANGE',
      GFORRES: 'p.G12D',
    }),
  // TP53 has 393 amino acids
  'CL-C031': (p) =>
    void (panelRow(p, '101', 'TP53', 'PREDICTED AMINO ACID CHANGE')['GFORRES'] = 'p.R475H'),
  'CL-C032': (p) => {
    for (const r of Fs(p, 'F07', '101')) if (r['GFSYM'] === 'BRAF') r['GFORRES'] = 'DETECTED';
    panelRow(p, '101', 'ERBB2', 'DETECTION')['GFORRES'] = 'DETECTED';
  },
  'CL-C033': (p) =>
    void F(p, 'F20').push({ ...panelRow(p, '101', 'APC', 'DETECTION'), SITEID: '103' }),
  // SDTM
  'CL-S001': (p) => void (one(Ss(p, 'TR', A), 'TR')['USUBJID'] = 'ORVANTA-301-999-0002'),
  'CL-S002': (p) => void S(p, 'SV').push({ ...one(Ss(p, 'SV', A), 'SV') }),
  'CL-S003': (p) => void (one(S(p, 'AE'), 'AE')['AESEQ'] = 3),
  'CL-S004': (p) => void (one(Ss(p, 'EX', A), 'EX')['EXSTDTC'] = '2023-02-29'),
  'CL-S005': (p) =>
    void (one(
      Ss(p, 'CM', A).filter((r) => r['CMSCAT'] === 'LINE 2'),
      'L2',
    )['CMSTDTC'] = '2025-01'), // a month after the cut-off month; 2024-12 itself is not after
  'CL-S006': (p) => void (dm(p, A)['SEX'] = 'X'),
  'CL-S007': (p) => void (one(Ss(p, 'TR', A), 'TR')['TRTESTCD'] = null),
  'CL-S008': (p) => void (dm(p, A)['RFXENDTC'] = '2023-03-11'),
  'CL-S009': (p) => void (one(Ss(p, 'DD', B), 'DD')['DDDTC'] = '2023-04-21'),
  'CL-S010': (p) => {
    // death on the day before the week-16 scan
    dm(p, A)['DTHDTC'] = '2023-06-29';
  },
  'CL-S011': (p) => void (one(S(p, 'AE'), 'AE')['AEENDTC'] = '2023-03-19'),
  'CL-S012': (p) => {
    for (const r of Ss(p, 'RS', A))
      if (r['VISITNUM'] === 1016 && r['RSTESTCD'] === 'NEWLIND') r['RSSTRESC'] = 'N';
  },
  'CL-S013': (p) =>
    void S(p, 'CM').push({
      ...one(
        Ss(p, 'CM', A).filter((r) => r['CMSCAT'] === 'LINE 2'),
        'L2',
      ),
      CMSEQ: 3,
      CMSCAT: 'LINE 3',
      USUBJID: B,
    }),
  'CL-S014': (p) => {
    for (const r of Ss(p, 'SUPPDM', B)) if (r['QNAM'] === 'STRATRAS') r['QVAL'] = 'RAS MUTANT';
  },
  'CL-S015': (p) => {
    for (const r of Ss(p, 'GF', A))
      if (r['GFSYM'] === 'BRAF' || r['GFSYM'] === 'KRAS') r['GFSTRESC'] = 'DETECTED';
  },
  'CL-S016': (p) => void (dm(p, C)['ARMNRS'] = null),
  'CL-S017': (p) => {
    // death on the last dose day passes; the day before does not
    dm(p, A)['DTHDTC'] = '2023-03-25';
    dm(p, A)['DTHFL'] = 'Y';
  },
  'CL-S018': (p) => {
    for (const r of Ss(p, 'DS', A))
      if (r['DSSCAT'] === 'STUDY TREATMENT') r['DSSTDTC'] = '2023-03-25';
  },
  'CL-S019': (p) => {
    const ae = one(S(p, 'AE'), 'AE');
    Object.assign(ae, { AEOUT: 'FATAL', AESDTH: 'Y' });
  },
  'CL-S020': (p) =>
    void S(p, 'DS').push({
      ...one(
        Ss(p, 'DS', B).filter((r) => r['DSDECOD'] === 'DEATH'),
        'death',
      ),
      USUBJID: A,
      DSSEQ: 4,
    }),
  'CL-S021': (p) => {
    for (const r of Ss(p, 'DS', A))
      if (r['DSSCAT'] === 'STUDY TREATMENT') r['DSDECOD'] = 'ADVERSE EVENT';
    for (const r of S(p, 'AE')) r['AEACN'] = 'DOSE REDUCED';
  },
  'CL-S022': (p) => void (one(S(p, 'AE'), 'AE')['AESTDTC'] = '1960-06-30'),
  'CL-S023': (p) => {
    for (const r of Ss(p, 'TR', A)) if (r['VISITNUM'] === 10) r['TRDTC'] = '2023-03-13';
  },
  'CL-S024': (p) => void (one(Ss(p, 'EX', A), 'EX')['EXTRT'] = 'PANITUMUMAB'),
  'CL-S025': (p) => void S(p, 'TU').push({ ...one(Ss(p, 'TU', A), 'TU'), TUSEQ: 9 }),
  'CL-S026': (p) => void (one(Ss(p, 'SV', A), 'SV')['SVPRESP'] = null),
  'CL-S029': (p) => {
    const r = one(
      Ss(p, 'GF', B).filter((x) => x['GFSYM'] === 'ERBB2'),
      'GF ERBB2',
    );
    r['GFSEQ'] = 1;
  },
  'CL-S030': (p) => void S(p, 'LB').push({ ...one(Ss(p, 'LB', A), 'LB'), USUBJID: C }),
  // ADaM
  'CL-A001': (p) => void (one(D(p, 'ADTR'), 'ADTR')['USUBJID'] = 'ORVANTA-301-999-0002'),
  'CL-A002': (p) =>
    void D(p, 'ADRS').push({
      ...one(
        Ds(p, 'ADRS', A).filter((r) => r['PARAMCD'] === 'OVR'),
        'OVR',
      ),
    }),
  'CL-A003': (p) => void (adsl(p, A)['TRTEDT'] = 20063),
  'CL-A004': (p) => {
    // equal is allowed, one day more is not
    param(p, A, 'PFS')['AVAL'] = (param(p, A, 'OS')['AVAL'] as number) + 1;
  },
  'CL-A005': (p) => void (param(p, B, 'PFS')['ADT'] = 19466),
  'CL-A006': (p) => {
    adsl(p, A)['DTHDT'] = 19537;
    adsl(p, A)['DTHFL'] = 'Y';
  },
  'CL-A007': (p) => void (one(Ds(p, 'ADAE', A), 'ADAE')['AENDT'] = 19435),
  'CL-A008': (p) =>
    void (one(
      Ds(p, 'ADTR', A).filter((r) => r['DTYPE'] === 'MINIMUM'),
      'MIN',
    )['PCHG'] = -25),
  'CL-A009': (p) => void (param(p, B, 'OS')['CNSR'] = null),
  'CL-A010': (p) => void (param(p, A, 'PFS')['EVNTDESC'] = 'LAST ADEQUATE ASSESSMENT'),
  'CL-A011': (p) => void (param(p, B, 'PFS')['AVAL'] = -3),
  'CL-A012': (p) => void (param(p, A, 'DOR')['STARTDT'] = 19426 + 41),
  'CL-A013': (p) => void (adsl(p, A)['NACTDT'] = 19442),
  'CL-A014': (p) => void (adsl(p, B)['NACTDT'] = 19460),
  'CL-A015': (p) => void (adsl(p, C)['SAFFL'] = 'Y'),
  'CL-A016': (p) => void (adsl(p, B)['STRAT2R'] = 'RIGHT'),
  'CL-A017': (p) => {
    adsl(p, A)['BRAFSTAT'] = 'MUTANT';
    adsl(p, A)['RASSTAT'] = 'MUTANT';
  },
  'CL-A018': (p) => void D(p, 'ADAE').push({ ...one(D(p, 'ADAE'), 'ADAE'), USUBJID: C, AESEQ: 1 }),
  'CL-A019': (p) => void (adsl(p, B)['DCSREAS'] = 'WITHDRAWAL BY SUBJECT'),
  'CL-A020': (p) => {
    adsl(p, A)['DTHDT'] = 19441;
    adsl(p, A)['DTHFL'] = 'Y';
  },
  'CL-A021': (p) => {
    const ae = one(Ds(p, 'ADAE', A), 'ADAE');
    ae['AEOUT'] = 'FATAL';
  },
  'CL-A022': (p) => void (adsl(p, B)['LSTALVDT'] = 19468),
  'CL-A023': (p) => {
    adsl(p, A)['DCTREAS'] = 'ADVERSE EVENT';
    for (const r of D(p, 'ADAE')) r['AEACN'] = 'DOSE REDUCED';
  },
  'CL-A024': (p) => void (adsl(p, A)['SUBL2SDT'] = null),
  'CL-A025': (p) => void (adsl(p, B)['BIOLCAT'] = 'ANTI-VEGF'),
  'CL-A026': (p) => {
    // TEAE window: TRTEDT + 30 is in, TRTEDT + 31 is out
    const r = one(Ds(p, 'ADAE', A), 'ADAE');
    r['ASTDT'] = (adsl(p, A)['TRTEDT'] as number) + 31;
    r['AENDT'] = null;
  },
  'CL-A027': (p) => {
    for (const r of Ds(p, 'ADAE', A)) r['AOCCPIFL'] = null;
  },
  'CL-A028': (p) => void (adsl(p, C)['SITEID'] = null),
  'CL-A029': (p) => void (adsl(p, B)['ACTARM'] = 'Chemotherapy + Biologic'),
  'CL-A030': (p) => void (adsl(p, A)['SAFFL'] = 'YES'),
  'CL-A031': (p) => {
    const r = one(
      Ds(p, 'ADGF', A).filter((x) => x['PARAMCD'] === 'KRAS'),
      'ADGF KRAS',
    );
    r['AVALC'] = 'MISSENSE';
  },
  // across layers
  'CL-X001': (p) => void D(p, 'ADSL').push({ ...adsl(p, A), USUBJID: 'ORVANTA-301-999-0003' }),
  'CL-X002': (p) => void (adsl(p, A)['LSTALVDT'] = 19624), // the date of SS = UNKNOWN only
  'CL-X003': (p) =>
    void (one(
      Ds(p, 'ADTR', A).filter((r) => r['ABLFL'] === 'Y'),
      'BL',
    )['ADT'] = 19417),
  'CL-X004': (p) => void (adsl(p, A)['DTHFL'] = 'Y'),
  'CL-X005': (p) => void (adsl(p, B)['ORVBM1BL'] = 50),
};

/** Where an issue points: dataset | subject (without the study prefix) | record key | variable. */
const where = (i: {
  dataset: string | null;
  usubjid: string | null;
  key: string | null;
  variable: string | null;
}) =>
  [i.dataset, i.usubjid?.replace('ORVANTA-301-', '') ?? null, i.key, i.variable]
    .map(String)
    .join(' | ');
/**
 * Where each break must be reported, and nowhere else (dataset | subject | record key | variable).
 * Worked out from the break and the fixture; a rule that reports a different record, subject or
 * variable fails.
 */
const AT: Record<string, string[]> = {
  'CL-A001#1': ['ADAE | 999-0001 | AESEQ=1 | USUBJID'],
  'CL-A001#2': ['ADTR | 999-0002 | PARAMCD=SUMDIAM, ADT=19418, DTYPE=null | USUBJID'],
  'CL-A002#1': ['ADTTE | 101-0001 | PARAMCD=PFS | PARAMCD'],
  'CL-A002#2': ['ADRS | 101-0001 | PARAMCD=OVR, ADT=19482 | ADT'],
  'CL-A003#1': ['ADSL | 101-0001 | null | TRTSDT'],
  'CL-A003#2': ['ADSL | 101-0001 | null | TRTEDT'],
  'CL-A004#1': ['ADTTE | 101-0001 | PARAMCD=PFS | AVAL'],
  'CL-A004#2': ['ADTTE | 101-0001 | PARAMCD=PFS | AVAL'],
  'CL-A005#1': ['ADSL | 101-0001 | null | DTHFL'],
  'CL-A005#2': ['ADTTE | 102-0001 | PARAMCD=PFS | ADT'],
  'CL-A006#1': [
    'ADRS | 101-0001 | PARAMCD=BOR | ADT',
    'ADRS | 101-0001 | PARAMCD=CBOR | ADT',
    'ADRS | 101-0001 | PARAMCD=OVR, ADT=19482 | ADT',
    'ADRS | 101-0001 | PARAMCD=OVR, ADT=19538 | ADT',
    'ADSL | 101-0001 | null | DTHDT',
  ],
  'CL-A006#2': ['ADRS | 101-0001 | PARAMCD=OVR, ADT=19538 | ADT', 'ADSL | 101-0001 | null | DTHDT'],
  'CL-A007#1': ['ADAE | 101-0001 | AESEQ=1 | ASTDT'],
  'CL-A007#2': ['ADAE | 101-0001 | AESEQ=1 | AENDT'],
  'CL-A008#1': ['ADTR | 101-0001 | PARAMCD=SUMDIAM, ADT=19482, DTYPE=MINIMUM | PCHG'],
  'CL-A008#2': ['ADTR | 101-0001 | PARAMCD=SUMDIAM, ADT=19482, DTYPE=MINIMUM | PCHG'],
  'CL-A009#1': ['ADTTE | 101-0001 | PARAMCD=PFS | CNSR'],
  'CL-A009#2': ['ADTTE | 102-0001 | PARAMCD=OS | CNSR'],
  'CL-A010#1': ['ADTTE | 101-0001 | PARAMCD=OS | EVNTDESC'],
  'CL-A010#2': ['ADTTE | 101-0001 | PARAMCD=PFS | EVNTDESC'],
  'CL-A011#1': ['ADTTE | 101-0001 | PARAMCD=PFS | AVAL'],
  'CL-A011#2': ['ADTTE | 102-0001 | PARAMCD=PFS | AVAL'],
  'CL-A012#1': ['ADTTE | 101-0001 | null | PARAMCD'],
  'CL-A012#2': ['ADTTE | 101-0001 | PARAMCD=DOR | STARTDT'],
  'CL-A013#1': ['ADSL | 101-0001 | null | NACTDT'],
  'CL-A013#2': ['ADSL | 101-0001 | null | NACTDT'],
  'CL-A014#1': ['ADSL | null | null | NACTDT'],
  'CL-A014#2': ['ADSL | null | null | NACTDT'],
  'CL-A015#1': ['ADSL | 101-0001 | null | ITTFL'],
  'CL-A015#2': ['ADSL | 103-0001 | null | SAFFL'],
  'CL-A016#1': ['ADSL | null | null | STRAT1R'],
  'CL-A016#2': ['ADSL | null | null | STRAT1R'],
  'CL-A017#1': ['ADSL | 101-0001 | null | MSISTAT'],
  'CL-A017#2': ['ADSL | 101-0001 | null | BRAFSTAT'],
  'CL-A018#1': ['ADSL | 103-0001 | null | TRT01P'],
  'CL-A018#2': ['ADAE | 103-0001 | AESEQ=1 | null'],
  'CL-A019#1': ['ADSL | 101-0001 | null | DCSREAS'],
  'CL-A019#2': ['ADSL | 102-0001 | null | DCSREAS'],
  'CL-A020#1': ['ADSL | 102-0001 | null | TRTEDT'],
  'CL-A020#2': ['ADSL | 101-0001 | null | TRTEDT'],
  'CL-A021#1': ['ADSL | 102-0001 | null | DTHCAUS'],
  'CL-A021#2': ['ADSL | 101-0001 | null | DTHCAUS'],
  'CL-A022#1': ['ADSL | 101-0001 | null | LSTALVDT'],
  'CL-A022#2': ['ADSL | 102-0001 | null | LSTALVDT'],
  'CL-A023#1': ['ADSL | 101-0001 | null | DCTREAS'],
  'CL-A023#2': ['ADSL | 101-0001 | null | DCTREAS'],
  'CL-A024#1': ['ADSL | 101-0001 | null | NACTDT'],
  'CL-A024#2': ['ADSL | 101-0001 | null | NACTDT'],
  'CL-A025#1': ['ADSL | 101-0001 | null | BIOLCAT'],
  'CL-A025#2': ['ADSL | 102-0001 | null | BIOLCAT'],
  'CL-A026#1': ['ADAE | 101-0001 | AESEQ=1 | TRTEMFL'],
  'CL-A026#2': ['ADAE | 101-0001 | AESEQ=1 | TRTEMFL'],
  'CL-A027#1': ['ADAE | 101-0001 | null | AOCCIFL'],
  'CL-A027#2': ['ADAE | 101-0001 | null | AOCCPIFL', 'ADAE | 101-0001 | null | AOCCPIFL'],
  'CL-A028#1': ['ADTTE | 101-0001 | PARAMCD=null | PARAMCD'],
  'CL-A028#2': ['ADSL | 103-0001 | null | SITEID'],
  'CL-A029#1': ['ADSL | 101-0001 | null | TRT01P'],
  'CL-A029#2': ['ADSL | 102-0001 | null | ACTARM'],
  'CL-A030#1': ['ADTTE | 101-0001 | PARAMCD=OS | EVNTDESC'],
  'CL-A030#2': ['ADSL | 101-0001 | null | SAFFL'],
  'CL-C001#1': ['F13 | 101-0001 | AETERM=Nausea, AESTDAT=32-MAR-2023 | AESTDAT'],
  'CL-C001#2': ['F12 | 101-0001 | VISIT=CYCLE 1 DAY 1, EXTRT=KVR-3318 | EXSTDAT'],
  'CL-C002#1': ['F13 | 101-0001 | AETERM=Diarrhoea, AESTDAT=20-MAR-2023 | AEENDAT'],
  'CL-C002#2': ['F18 | 101-0001 | VISIT=SAFETY FOLLOW-UP | SSDAT'],
  'CL-C003#1': ['F04 | 101-0001 | MHTERM=ADENOCARCINOMA OF THE COLON | MHSTDAT'],
  'CL-C003#2': ['F01 | 101-0001 | null | BRTHMO'],
  'CL-C004#1': ['F13 | 104-0001 | AETERM=Nausea, AESTDAT=20-MAR-2023 | SUBJID'],
  'CL-C004#2': ['F02 | 102-0001 | null | null'],
  'CL-C005#1': ['F13 | 999-0001 | AETERM=Nausea, AESTDAT=20-MAR-2023 | SITEID'],
  'CL-C005#2': ['F18 | 101-12 | VISIT=SAFETY FOLLOW-UP | SITEID'],
  'CL-C006#1': ['F12 | 103-0001 | VISIT=CYCLE 1 DAY 1, EXTRT=KVR-3318 | null'],
  'CL-C006#2': ['F17 | 103-0001 | null | DSDECOD', 'F17 | 103-0001 | null | DSDECOD'],
  'CL-C007#1': ['F12 | 101-0001 | null | EXSTDAT'],
  'CL-C007#2': [
    'F12 | 101-0001 | VISIT=CYCLE 1 DAY 1, EXTRT=CETUXIMAB | EXENDAT',
    'F12 | 101-0001 | VISIT=CYCLE 1 DAY 1, EXTRT=FOLFOX | EXENDAT',
    'F12 | 101-0001 | VISIT=CYCLE 1 DAY 1, EXTRT=KVR-3318 | EXENDAT',
  ],
  'CL-C008#1': ['F12 | 101-0001 | VISIT=CYCLE 1 DAY 1, EXTRT=FOLFIRI | EXTRT'],
  'CL-C008#2': ['F12 | 101-0001 | VISIT=CYCLE 2 DAY 1, EXTRT=BEVACIZUMAB | EXTRT'],
  'CL-C009#1': ['F12 | 101-0001 | null | EXSTDAT'],
  'CL-C009#2': ['F12 | 101-0001 | null | EXSTDAT'],
  'CL-C010#1': ['F08 | 101-0001 | null | BIOLOGIC'],
  'CL-C010#2': ['F08 | 102-0001 | null | BIOLOGIC'],
  'CL-C011#1': ['F07 | 101-0001 | null | GFORRES'],
  'CL-C011#2': ['F07 | 102-0001 | null | GFORRES'],
  'CL-C012#1': ['F08 | null | null | null'],
  'CL-C012#2': ['F08 | null | null | null'],
  'CL-C013#1': ['F16 | 102-0001 | null | null'],
  'CL-C013#2': [
    'F12 | 101-0001 | VISIT=CYCLE 2 DAY 1, EXTRT=CETUXIMAB | EXSTDAT',
    'F12 | 101-0001 | VISIT=CYCLE 2 DAY 1, EXTRT=FOLFOX | EXSTDAT',
    'F12 | 101-0001 | VISIT=CYCLE 2 DAY 1, EXTRT=KVR-3318 | EXSTDAT',
  ],
  'CL-C014#1': ['F10 | 102-0001 | VISIT=WEEK 8 TUMOR ASSESSMENT, TRLNKID=T01 | VISDAT'],
  'CL-C014#2': [
    'F08 | 102-0001 | null | DSSTDAT',
    'F10 | 102-0001 | VISIT=SCREENING, TRLNKID=T01 | VISDAT',
    'F17 | 102-0001 | null | DSSTDAT',
  ],
  'CL-C015#1': ['F17 | 102-0001 | null | DSDECOD'],
  'CL-C015#2': ['F18 | 102-0001 | VISIT=SAFETY FOLLOW-UP | SSORRES'],
  'CL-C016#1': ['F13 | 101-0001 | AETERM=Nausea, AESTDAT=01-MAR-2023 | AESTDAT'],
  'CL-C016#2': ['F13 | 101-0001 | AETERM=Diarrhoea, AESTDAT=26-APR-2023 | AESTDAT'],
  'CL-C017#1': ['F19 | 102-0001 | null | DDORRES'],
  'CL-C017#2': ['F19 | 101-0001 | null | DDORRES'],
  'CL-C018#1': ['F16 | 101-0001 | null | DSDECOD'],
  'CL-C018#2': ['F13 | 101-0001 | AETERM=Diarrhoea, AESTDAT=20-MAR-2023 | AEACN'],
  'CL-C019#1': [
    'F11 | 101-0001 | VISIT=WEEK 8 TUMOR ASSESSMENT, RSTEST=Overall Response | RSORRES',
  ],
  'CL-C019#2': [
    'F11 | 101-0001 | VISIT=WEEK 16 TUMOR ASSESSMENT, RSTEST=New Lesion Indicator | RSORRES',
  ],
  'CL-C020#1': ['F11 | 101-0001 | null | RSORRES'],
  'CL-C020#2': ['F11 | 101-0001 | null | RSORRES'],
  'CL-C021#1': ['F10 | 101-0001 | null | VISIT'],
  'CL-C021#2': ['F10 | 101-0001 | null | VISDAT'],
  'CL-C022#1': ['F15 | 101-0001 | CMSCAT=LINE 2 | CMSTDAT'],
  'CL-C022#2': ['F15 | 101-0001 | CMSCAT=LINE 3 | CMSTDAT'],
  'CL-C023#1': ['F15 | null | null | CMSTDAT'],
  'CL-C023#2': ['F15 | null | null | CMSTDAT'],
  'CL-C024#1': ['F18 | 101-0001 | VISIT=SAFETY FOLLOW-UP | SSDAT'],
  'CL-C024#2': ['F07 | 103-0001 | GFSYM=KRAS, GFTEST=Single Nucleotide Variation | GFDAT'],
  'CL-C025#1': ['F14 | 101-0001 | null | CMENDAT'],
  'CL-C025#2': ['F05 | 101-0001 | null | RSORRES'],
  'CL-C026#1': ['F18 | 101-0001 | VISIT=SAFETY FOLLOW-UP | SSDAT'],
  'CL-C026#2': ['F18 | 101-0001 | VISIT=SAFETY FOLLOW-UP | SSDAT'],
  'CL-C027#1': ['F18 | 101-0001 | VISIT=SURVIVAL FOLLOW-UP 1 | SSDAT'],
  'CL-C027#2': [
    'F18 | 101-0001 | VISIT=SURVIVAL FOLLOW-UP 3 | SSDAT',
    'F18 | 101-0001 | VISIT=SURVIVAL FOLLOW-UP 3 | VISIT',
  ],
  'CL-C028#1': ['F08 | 101-0001 | null | null'],
  'CL-C028#2': ['F10 | 101-0001 | VISIT=SCREENING, TRLNKID=T01 | null'],
  'CL-C029#1': ['F01 | 101-0001 | null | SEX'],
  'CL-C029#2': ['F12 | 101-0001 | VISIT=CYCLE ONE, EXTRT=KVR-3318 | VISIT'],
  'CL-S001#1': ['AE | 999-0001 | AESEQ=1 | USUBJID'],
  'CL-S001#2': ['TR | 999-0002 | TRSEQ=1 | USUBJID'],
  'CL-S002#1': ['AE | 101-0001 | AESEQ=1 | AESEQ'],
  'CL-S002#2': ['SV | 101-0001 | VISITNUM=10 | VISITNUM'],
  'CL-S003#1': ['EX | 101-0001 | EXSEQ=7 | EXSEQ'],
  'CL-S003#2': ['AE | 101-0001 | AESEQ=2 | AESEQ'],
  'CL-S004#1': ['AE | 101-0001 | AESEQ=2 | AEENDTC'],
  'CL-S004#2': ['EX | 101-0001 | EXSEQ=1 | EXSTDTC'],
  'CL-S005#1': ['AE | 101-0001 | AESEQ=2 | AEENDTC'],
  'CL-S005#2': ['CM | 101-0001 | CMSEQ=2 | CMSTDTC'],
  'CL-S006#1': ['AE | 101-0001 | AESEQ=2 | AEOUT'],
  'CL-S006#2': ['DM | 101-0001 | null | SEX'],
  'CL-S007#1': ['DS | 101-0001 | DSSEQ=1 | DSTERM'],
  'CL-S007#2': ['TR | 101-0001 | TRSEQ=1 | TRTESTCD'],
  'CL-S008#1': ['DM | 101-0001 | null | RFXSTDTC'],
  'CL-S008#2': ['DM | 101-0001 | null | RFXENDTC'],
  'CL-S009#1': ['DM | 102-0001 | null | DTHFL'],
  'CL-S009#2': ['DD | 102-0001 | DDSEQ=1 | DDDTC'],
  'CL-S010#1': [
    'RS | 102-0001 | RSSEQ=1 | RSDTC',
    'RS | 102-0001 | RSSEQ=2 | RSDTC',
    'TR | 102-0001 | TRSEQ=1 | TRDTC',
  ],
  'CL-S010#2': [
    'RS | 101-0001 | RSSEQ=10 | RSDTC',
    'RS | 101-0001 | RSSEQ=7 | RSDTC',
    'RS | 101-0001 | RSSEQ=8 | RSDTC',
    'RS | 101-0001 | RSSEQ=9 | RSDTC',
    'TR | 101-0001 | TRSEQ=5 | TRDTC',
    'TR | 101-0001 | TRSEQ=6 | TRDTC',
    'TR | 101-0001 | TRSEQ=7 | TRDTC',
  ],
  'CL-S011#1': ['AE | 101-0001 | AESEQ=1 | AESTDTC'],
  'CL-S011#2': ['AE | 101-0001 | AESEQ=1 | AEENDTC'],
  'CL-S012#1': ['RS | 101-0001 | RSSEQ=5 | RSSTRESC'],
  'CL-S012#2': ['RS | 101-0001 | RSSEQ=7 | RSSTRESC'],
  'CL-S013#1': ['CM | 101-0001 | CMSEQ=2 | CMSTDTC'],
  'CL-S013#2': ['CM | 102-0001 | null | CMSCAT'],
  'CL-S014#1': ['SUPPDM | null | null | QVAL'],
  'CL-S014#2': ['SUPPDM | null | null | QVAL'],
  'CL-S015#1': ['GF | 102-0001 | GFSEQ=1 | GFSTRESC'],
  'CL-S015#2': ['GF | 101-0001 | GFSEQ=2 | GFSTRESC'],
  'CL-S016#1': ['AE | 103-0001 | AESEQ=1 | null'],
  'CL-S016#2': ['DM | 103-0001 | null | ARMNRS'],
  'CL-S017#1': ['DM | 101-0001 | null | RFXENDTC'],
  'CL-S017#2': ['DM | 101-0001 | null | RFXENDTC'],
  'CL-S018#1': [
    'EX | 101-0001 | EXSEQ=4 | EXSTDTC',
    'EX | 101-0001 | EXSEQ=5 | EXSTDTC',
    'EX | 101-0001 | EXSEQ=6 | EXSTDTC',
  ],
  'CL-S018#2': [
    'EX | 101-0001 | EXSEQ=4 | EXSTDTC',
    'EX | 101-0001 | EXSEQ=5 | EXSTDTC',
    'EX | 101-0001 | EXSEQ=6 | EXSTDTC',
  ],
  'CL-S019#1': ['DD | 102-0001 | DDSEQ=1 | DDSTRESC'],
  'CL-S019#2': ['DD | 101-0001 | null | DDSTRESC'],
  'CL-S020#1': ['DM | 102-0001 | null | DTHFL'],
  'CL-S020#2': ['DM | 101-0001 | null | DTHFL'],
  'CL-S021#1': ['DS | 101-0001 | DSSEQ=3 | DSDECOD'],
  'CL-S021#2': ['DS | 101-0001 | DSSEQ=3 | DSDECOD'],
  'CL-S022#1': ['MH | 101-0001 | MHSEQ=1 | MHSTDTC'],
  'CL-S022#2': ['AE | 101-0001 | AESEQ=1 | AESTDTC'],
  'CL-S023#1': [
    'TR | 101-0001 | TRSEQ=4 | TRLOBXFL',
    'TR | 101-0001 | TRSEQ=4 | TRLOBXFL',
    'TR | 101-0001 | null | TRLOBXFL',
  ],
  'CL-S023#2': ['TR | 101-0001 | TRSEQ=1 | TRLOBXFL', 'TR | 101-0001 | TRSEQ=2 | TRLOBXFL'],
  'CL-S024#1': [
    'EX | 101-0001 | EXSEQ=1 | EXTRT',
    'EX | 101-0001 | EXSEQ=4 | EXTRT',
    'SUPPDM | 101-0001 | QNAM=BIOLOGIC | QVAL',
  ],
  'CL-S024#2': ['EX | 101-0001 | EXSEQ=1 | EXTRT'],
  'CL-S025#1': ['TR | 101-0001 | TRSEQ=2 | TRLNKID'],
  'CL-S025#2': ['TU | 101-0001 | TUSEQ=9 | TULNKID'],
  'CL-S026#1': [
    'SV | 101-0001 | VISITNUM=1008 | SVOCCUR',
    'SV | 101-0001 | VISITNUM=1008 | SVOCCUR',
  ],
  'CL-S026#2': ['SV | 101-0001 | VISITNUM=10 | SVPRESP'],
  'CL-X001#1': ['ADSL | 103-0001 | null | USUBJID'],
  'CL-X001#2': ['ADSL | 999-0003 | null | USUBJID'],
  'CL-X002#1': ['ADSL | 101-0001 | null | LSTALVDT'],
  'CL-X002#2': ['ADSL | 101-0001 | null | LSTALVDT'],
  'CL-X003#1': ['ADSL | 101-0001 | null | BSLD'],
  'CL-X003#2': ['ADTR | 101-0001 | PARAMCD=SUMDIAM, ADT=19417, DTYPE=null | ADT'],
  'CL-X004#1': ['ADSL | 102-0001 | null | DTHDT'],
  'CL-X004#2': ['ADSL | 101-0001 | null | DTHFL'],
  'CL-C030#1': ['F20 | 101-0001 | null | GFSYM'],
  'CL-C030#2': ['F20 | 102-0001 | null | GFSYM'],
  'CL-C031#1': [
    'F20 | 101-0001 | GFSYM=APC, GFTEST=Short Variation, GFTSTDTL=PREDICTED AMINO ACID CHANGE | GFORRES',
  ],
  'CL-C031#2': [
    'F20 | 101-0001 | GFSYM=TP53, GFTEST=Short Variation, GFTSTDTL=PREDICTED AMINO ACID CHANGE | GFORRES',
  ],
  'CL-C032#1': [
    'F20 | 102-0001 | GFSYM=ERBB2, GFTEST=Copy Number Amplification, GFTSTDTL=DETECTION | GFORRES',
  ],
  'CL-C032#2': [
    'F20 | 101-0001 | GFSYM=ERBB2, GFTEST=Copy Number Amplification, GFTSTDTL=DETECTION | GFORRES',
  ],
  'CL-C033#1': ['F21 | 102-0001 | null | null'],
  'CL-C033#2': ['F20 | 103-0001 | null | null'],
  'CL-S029#1': ['GF | 101-0001 | null | GFSYM'],
  'CL-S029#2': ['GF | 102-0001 | GFSEQ=1 | GFSEQ'],
  'CL-S030#1': ['LB | 102-0001 | LBSEQ=1 | LBSTRESN'],
  'CL-S030#2': ['LB | 103-0001 | LBSEQ=1 | LBTESTCD'],
  'CL-A031#1': ['ADGF | 101-0001 | null | PARAMCD'],
  'CL-A031#2': ['ADSL | 101-0001 | null | RASSTAT'],
  'CL-X005#1': ['ADSL | 101-0001 | null | ORVBM1BL'],
  'CL-X005#2': ['ADSL | 102-0001 | null | ORVBM1BL'],
};

/**
 * Further breaks, one per branch that the two above do not reach (each condition, each
 * threshold), with the places they must be reported at.
 */
const MORE: Record<string, { name: string; brk: (p: P) => void; at: string[] }[]> = {
  'CL-S008': [
    {
      name: 'first dose one day before randomization',
      brk: (p) => void (dm(p, A)['RFXSTDTC'] = '2023-03-09'),
      at: ['DM | 101-0001 | null | RFXSTDTC'],
    },
  ],
  'CL-S016': [
    {
      name: 'a screen failure with a response after screening',
      brk: (p) =>
        void S(p, 'RS').push({
          ...one(Ss(p, 'RS', A), 'RS'),
          USUBJID: C,
          RSSEQ: 9,
          VISITNUM: 1008,
        }),
      at: ['RS | 103-0001 | RSSEQ=9 | VISITNUM'],
    },
  ],
  'CL-C007': [
    {
      name: 'first dose 4 days after randomization (3 is the limit)',
      brk: (p) => void (one(Fs(p, 'F08', '101'), 'F08')['DSSTDAT'] = '08-MAR-2023'),
      at: ['F12 | 101-0001 | null | EXSTDAT'],
    },
  ],
  'CL-C022': [
    {
      name: 'LINE 3 on the day LINE 2 ended',
      brk: (p) => {
        Object.assign(one(Fs(p, 'F15', '101'), 'L2'), { CMENDAT: '31-JUL-2023', CMONGO: 'N' });
        F(p, 'F15').push({
          ...one(Fs(p, 'F15', '101'), 'L2'),
          CMSCAT: 'LINE 3',
          CMSTDAT: '31-JUL-2023',
        });
      },
      at: ['F15 | 101-0001 | CMSCAT=LINE 3 | CMSTDAT'],
    },
  ],
  'CL-A027': [
    {
      name: 'AOCCIFL on the lower-grade record',
      brk: (p) => {
        const [g3, g1] = Ds(p, 'ADAE', A) as [Row, Row];
        g3['AOCCIFL'] = null;
        g1['AOCCIFL'] = 'Y';
      },
      at: ['ADAE | 101-0001 | null | AOCCIFL'],
    },
  ],
  'CL-A018': [
    {
      name: 'a screen failure with an ARM',
      brk: (p) => void (adsl(p, C)['ARM'] = 'Chemotherapy + Biologic'),
      at: ['ADSL | 103-0001 | null | ARM'],
    },
  ],
  'CL-A029': [
    {
      name: 'ARMNRS for a treated subject',
      brk: (p) => void (adsl(p, A)['ARMNRS'] = 'ASSIGNED, NOT TREATED'),
      at: ['ADSL | 101-0001 | null | ARMNRS'],
    },
  ],
  'CL-X004': [
    {
      name: 'a death without its DD record',
      brk: (p) => {
        p.sdtm.domains['DD'] = S(p, 'DD').filter((r) => r['USUBJID'] !== B);
      },
      at: ['ADSL | 102-0001 | null | DTHDT'],
    },
    {
      name: 'a partial DTHDTC (2023-05) that DTHDT (2023-04-20) does not fall in',
      brk: (p) => void (dm(p, B)['DTHDTC'] = '2023-05'),
      at: ['ADSL | 102-0001 | null | DTHDT'],
    },
  ],
};

/** Copies of subject 101-0001 (k = 1..n) in one layer, in place of the whole study. */
const copiesOf = (p: P, layer: 'cdash' | 'sdtm' | 'adam', n: number) => {
  const sets = (layer === 'cdash'
    ? p.cdash.forms
    : layer === 'sdtm'
      ? p.sdtm.domains
      : p.adam.datasets) as unknown as Record<string, Row[]>;
  for (const [d, rows] of Object.entries(sets)) {
    const mine =
      layer === 'cdash'
        ? rows.filter((r) => r['SITEID'] === '101')
        : rows.filter((r) => r['USUBJID'] === A || (d === 'RELREC' && r['USUBJID'] === null));
    if (d === 'RELREC') continue;
    sets[d] = Array.from({ length: n }, (_, k) =>
      mine.map((r) =>
        layer === 'cdash'
          ? { ...r, SUBJID: String(k + 1).padStart(4, '0') }
          : { ...r, USUBJID: `${A}-${k + 1}` },
      ),
    ).flat();
  }
  return (k: number) => `${A}-${k}`;
};
const firstOf = (rows: Row[], where: (r: Row) => boolean, what: string) =>
  one(rows.filter(where), what);

const BRANCHES: Record<string, { name: string; brk: (p: P) => void; at: string[] }[]> = {
  // the genomic panel and ORV-BM1: every finding branch of the new rules
  'CL-C030': [
    {
      name: 'a detected BRAF whose change is not p.V600E',
      brk: (p) => {
        for (const r of Fs(p, 'F07', '101')) if (r['GFSYM'] === 'BRAF') r['GFORRES'] = 'DETECTED';
        F(p, 'F20').push({
          ...panelRow(p, '101', 'TP53', 'PREDICTED AMINO ACID CHANGE'),
          GFSYM: 'BRAF',
          GFTEST: 'Single Nucleotide Variation',
          GFORRES: 'p.V600K',
        });
      },
      at: [
        'F20 | 101-0001 | GFSYM=BRAF, GFTEST=Single Nucleotide Variation, GFTSTDTL=PREDICTED AMINO ACID CHANGE | GFORRES',
      ],
    },
    {
      name: 'a detected KRAS whose change is not at codon 12, 13, 61 or 146',
      brk: (p) => {
        for (const r of Fs(p, 'F07', '101')) if (r['GFSYM'] === 'KRAS') r['GFORRES'] = 'DETECTED';
        F(p, 'F20').push({
          ...panelRow(p, '101', 'TP53', 'PREDICTED AMINO ACID CHANGE'),
          GFSYM: 'KRAS',
          GFTEST: 'Single Nucleotide Variation',
          GFORRES: 'p.G14D',
        });
      },
      at: [
        'F20 | 101-0001 | GFSYM=KRAS, GFTEST=Single Nucleotide Variation, GFTSTDTL=PREDICTED AMINO ACID CHANGE | GFORRES',
      ],
    },
  ],
  'CL-C031': [
    {
      name: 'a result that is not a protein change',
      brk: (p) =>
        void (panelRow(p, '101', 'APC', 'PREDICTED AMINO ACID CHANGE')['GFORRES'] = 'R1450*'),
      at: [
        'F20 | 101-0001 | GFSYM=APC, GFTEST=Short Variation, GFTSTDTL=PREDICTED AMINO ACID CHANGE | GFORRES',
      ],
    },
  ],
  'CL-C033': [
    {
      name: 'an ORV-BM1 result of 0',
      brk: (p) => void (one(Fs(p, 'F21', '101'), 'F21')['LBORRES'] = '0.0'),
      at: ['F21 | 101-0001 | LBTEST=ORV-BM1 Serum Level | LBORRES'],
    },
    {
      name: 'ORV-BM1 for a subject not randomized',
      brk: (p) => void F(p, 'F21').push({ ...one(Fs(p, 'F21', '101'), 'F21'), SITEID: '103' }),
      at: ['F21 | 103-0001 | null | null'],
    },
    {
      name: 'a missing detection record',
      brk: (p) => {
        const f = p.cdash.forms as unknown as Record<string, Row[]>;
        f['F20'] = F(p, 'F20').filter((r) => !(r['SITEID'] === '102' && r['GFSYM'] === 'SMAD4'));
      },
      at: ['F20 | 102-0001 | null | GFSYM'],
    },
  ],
  'CL-S029': [
    {
      name: 'a panel record for a subject not randomized',
      brk: (p) =>
        void S(p, 'GF').push({
          ...one(
            Ss(p, 'GF', A).filter((r) => r['GFSYM'] === 'APC' && r['GFTSTDTL'] === 'DETECTION'),
            'GF APC',
          ),
          USUBJID: C,
        }),
      at: ['GF | 103-0001 | GFSEQ=6 | GFSYM'],
    },
    {
      name: 'a missing detection record',
      brk: (p) => {
        const d = p.sdtm.domains as Record<string, Row[]>;
        d['GF'] = S(p, 'GF').filter((r) => !(r['USUBJID'] === B && r['GFSYM'] === 'ERBB2'));
      },
      at: ['GF | 102-0001 | null | GFSYM'],
    },
  ],
  'CL-S030': [
    {
      name: 'two ORV-BM1 records',
      brk: (p) => void S(p, 'LB').push({ ...one(Ss(p, 'LB', A), 'LB'), LBSEQ: 2 }),
      at: ['LB | 101-0001 | null | LBTESTCD'],
    },
  ],
  'CL-A031': [
    {
      name: 'an ADGF record outside ITT',
      brk: (p) => void D(p, 'ADGF').push({ ...one(Ds(p, 'ADGF', A), 'ADGF'), USUBJID: C }),
      at: ['ADSL | 103-0001 | null | ITTFL'],
    },
    {
      name: 'a BRAF alteration with BRAFSTAT = WILD-TYPE',
      brk: (p) => {
        const r = one(
          Ds(p, 'ADGF', A).filter((x) => x['PARAMCD'] === 'BRAF'),
          'ADGF BRAF',
        );
        r['AVALC'] = 'MISSENSE';
      },
      at: ['ADSL | 101-0001 | null | BRAFSTAT'],
    },
  ],
  // ADaM
  'CL-A003': [
    { name: 'RANDDT = TRTSDT passes', brk: (p) => void (adsl(p, A)['RANDDT'] = 19428), at: [] },
    { name: 'TRTEDT = TRTSDT passes', brk: (p) => void (adsl(p, A)['TRTEDT'] = 19428), at: [] },
    { name: 'TRTEDT = DCUTDT passes', brk: (p) => void (adsl(p, A)['TRTEDT'] = 20062), at: [] },
  ],
  'CL-A005': [
    {
      name: 'an OS event for a subject alive',
      brk: (p) => void (param(p, A, 'OS')['CNSR'] = 0),
      at: ['ADTTE | 101-0001 | PARAMCD=OS | CNSR'],
    },
  ],
  'CL-A006': [
    {
      name: 'PD and response on the death day pass',
      brk: (p) => Object.assign(adsl(p, A), { DTHDT: 19538, DTHFL: 'Y' }),
      at: [],
    },
  ],
  'CL-A007': [
    {
      name: 'an AE without ASTDT',
      brk: (p) => void (one(Ds(p, 'ADAE', A), 'AE')['ASTDT'] = null),
      at: ['ADAE | 101-0001 | AESEQ=1 | ASTDT'],
    },
    {
      name: 'an AE on the first dose day, ending the day it starts, passes',
      brk: (p) => Object.assign(one(Ds(p, 'ADAE', A), 'AE'), { ASTDT: 19428, AENDT: 19428 }),
      at: [],
    },
    {
      name: 'AESDTH = Y on a non-fatal AE',
      brk: (p) => void (one(Ds(p, 'ADAE', A), 'AE')['AESDTH'] = 'Y'),
      at: ['ADAE | 101-0001 | AESEQ=1 | AESDTH'],
    },
    {
      name: 'a fatal AE for a subject alive',
      brk: (p) => Object.assign(one(Ds(p, 'ADAE', A), 'AE'), { AEOUT: 'FATAL', AESDTH: 'Y' }),
      at: ['ADAE | 101-0001 | AESEQ=1 | AENDT'],
    },
  ],
  'CL-A008': [
    {
      name: 'BOR CR without a -100% best change',
      brk: (p) =>
        void (firstOf(D(p, 'ADRS'), (r) => r['PARAMCD'] === 'BOR' && r['USUBJID'] === A, 'BOR')[
          'AVALC'
        ] = 'CR'),
      at: ['ADTR | 101-0001 | PARAMCD=SUMDIAM, ADT=19482, DTYPE=MINIMUM | PCHG'],
    },
    {
      name: 'a -100% best change with BOR SD',
      brk: (p) => {
        firstOf(D(p, 'ADRS'), (r) => r['PARAMCD'] === 'BOR' && r['USUBJID'] === A, 'BOR')['AVALC'] =
          'SD';
        firstOf(D(p, 'ADTR'), (r) => r['DTYPE'] === 'MINIMUM', 'MIN')['PCHG'] = -100;
      },
      at: [
        'ADTR | 101-0001 | PARAMCD=SUMDIAM, ADT=19482, DTYPE=MINIMUM | PCHG',
        'ADTR | 101-0001 | PARAMCD=SUMDIAM, ADT=19482, DTYPE=null | PCHG',
      ],
    },
    {
      name: 'BOR SD with a -30% scan (exactly the limit) before PD',
      brk: (p) => {
        firstOf(D(p, 'ADRS'), (r) => r['PARAMCD'] === 'BOR' && r['USUBJID'] === A, 'BOR')['AVALC'] =
          'SD';
        for (const r of Ds(p, 'ADTR', A)) if (r['ADT'] === 19482) r['PCHG'] = -30;
      },
      at: ['ADTR | 101-0001 | PARAMCD=SUMDIAM, ADT=19482, DTYPE=null | PCHG'],
    },
    {
      name: 'BOR SD with a -32.5% scan on the day new therapy starts',
      brk: (p) => {
        firstOf(D(p, 'ADRS'), (r) => r['PARAMCD'] === 'BOR' && r['USUBJID'] === A, 'BOR')['AVALC'] =
          'SD';
        adsl(p, A)['NACTDT'] = 19482;
      },
      at: ['ADTR | 101-0001 | PARAMCD=SUMDIAM, ADT=19482, DTYPE=null | PCHG'],
    },
  ],
  'CL-A011': [
    { name: 'AVAL = 1 passes', brk: (p) => void (param(p, A, 'PFS')['AVAL'] = 1), at: [] },
  ],
  'CL-A012': [
    {
      name: 'DOR from RANDDT + 42 passes',
      brk: (p) => void (param(p, A, 'DOR')['STARTDT'] = 19468),
      at: [],
    },
  ],
  'CL-A014': [
    {
      name: 'new therapy on the PD day is not before PD',
      brk: (p) => void (adsl(p, A)['NACTDT'] = 19538),
      at: [],
    },
    {
      name: '1 of 10 before PD (exactly 10%) passes',
      brk: (p) => {
        const u = copiesOf(p, 'adam', 10);
        firstOf(D(p, 'ADSL'), (r) => r['USUBJID'] === u(1), 'copy')['NACTDT'] = 19500;
      },
      at: [],
    },
    {
      name: '2 of 10 before PD is reported',
      brk: (p) => {
        const u = copiesOf(p, 'adam', 10);
        for (const k of [1, 2])
          firstOf(D(p, 'ADSL'), (r) => r['USUBJID'] === u(k), 'copy')['NACTDT'] = 19500;
      },
      at: ['ADSL | null | null | NACTDT'],
    },
  ],
  'CL-A015': [
    {
      name: 'RSEVALFL = Y outside ITT',
      brk: (p) => void (adsl(p, C)['RSEVALFL'] = 'Y'),
      at: ['ADSL | 103-0001 | null | RSEVALFL'],
    },
  ],
  'CL-A016': [
    {
      name: '3 of 100 mis-stratified (exactly 3%) passes, 4 is reported',
      brk: (p) => {
        const u = copiesOf(p, 'adam', 100);
        for (const k of [1, 2, 3])
          firstOf(D(p, 'ADSL'), (r) => r['USUBJID'] === u(k), 'copy')['STRAT3R'] = '0';
      },
      at: [],
    },
    {
      name: '4 of 100 mis-stratified',
      brk: (p) => {
        const u = copiesOf(p, 'adam', 100);
        for (const k of [1, 2, 3, 4])
          firstOf(D(p, 'ADSL'), (r) => r['USUBJID'] === u(k), 'copy')['STRAT3R'] = '0';
      },
      at: ['ADSL | null | null | STRAT1R'],
    },
  ],
  'CL-A017': [
    {
      name: 'a randomized, never-dosed ITT subject (SAFFL = N) who is not MSS',
      brk: (p) => void (adsl(p, B)['MSISTAT'] = 'MSI-H'),
      at: ['ADSL | 102-0001 | null | MSISTAT'],
    },
  ],
  'CL-A020': [
    {
      name: 'last dose on the death day passes',
      brk: (p) => Object.assign(adsl(p, A), { DTHDT: 19442, DTHFL: 'Y' }),
      at: [],
    },
  ],
  'CL-A022': [
    {
      name: 'no LSTALVDT',
      brk: (p) => void (adsl(p, A)['LSTALVDT'] = null),
      at: ['ADSL | 101-0001 | null | LSTALVDT'],
    },
    {
      name: 'LSTALVDT on the cut-off passes',
      brk: (p) => void (adsl(p, A)['LSTALVDT'] = 20062),
      at: [],
    },
  ],
  'CL-A026': [
    {
      name: 'an AE on the first dose day is a TEAE',
      brk: (p) => void (one(Ds(p, 'ADAE', A), 'AE')['ASTDT'] = 19428),
      at: [],
    },
  ],
  'CL-A027': [
    {
      name: 'AOCCPIFL on a record that is not a TEAE',
      brk: (p) => void (Ds(p, 'ADAE', A)[1]!['TRTEMFL'] = null),
      at: ['ADAE | 101-0001 | AESEQ=2 | AOCCPIFL'],
    },
  ],
  'CL-A029': [
    {
      name: 'a safety subject without ACTARM',
      brk: (p) => void (adsl(p, A)['ACTARM'] = null),
      at: ['ADSL | 101-0001 | null | ACTARM'],
    },
    {
      name: 'a screen failure without ARMNRS',
      brk: (p) => void (adsl(p, C)['ARMNRS'] = null),
      at: ['ADSL | 103-0001 | null | ARMNRS'],
    },
  ],
  'CL-A030': [
    {
      name: 'an unknown PARAMCD',
      brk: (p) => void (param(p, A, 'PFS')['PARAMCD'] = 'TTP'),
      at: ['ADTTE | 101-0001 | PARAMCD=TTP | PARAMCD'],
    },
    {
      name: 'a PARAM that does not match its PARAMCD',
      brk: (p) => void (param(p, A, 'PFS')['PARAM'] = 'PFS'),
      at: ['ADTTE | 101-0001 | PARAMCD=PFS | PARAM'],
    },
  ],
  // across layers
  'CL-X003': [
    {
      name: 'two baseline records',
      brk: (p) =>
        void (firstOf(Ds(p, 'ADTR', A), (r) => r['ADT'] === 19482 && r['DTYPE'] === null, 'W8')[
          'ABLFL'
        ] = 'Y'),
      at: ['ADTR | 101-0001 | PARAMCD=SUMDIAM, ADT=19482, DTYPE=null | ABLFL'],
    },
  ],
  // CDASH
  'CL-C001': [
    {
      name: 'a date field that is not text',
      brk: (p) => void (one(Fs(p, 'F12', '101'), 'EX')['EXSTDAT'] = 20230312),
      at: ['F12 | 101-0001 | VISIT=CYCLE 1 DAY 1, EXTRT=KVR-3318 | EXSTDAT'],
    },
  ],
  'CL-C002': [
    {
      name: 'a cut-off that is not the planned one',
      brk: (p) => void ((p.cdash.meta as { DCUTDT: string }).DCUTDT = '2024-12-06'),
      at: ['null | null | null | DCUTDT'],
    },
    {
      name: 'a date on the cut-off passes',
      brk: (p) => void (one(Fs(p, 'F18', '101'), 'SS')['SSDAT'] = '05-DEC-2024'),
      at: [],
    },
  ],
  'CL-C003': [
    {
      name: 'a date on the birth day passes',
      brk: (p) => void (one(Fs(p, 'F04', '101'), 'MH')['MHSTDAT'] = '15-JUL-1960'),
      at: [],
    },
    {
      name: 'a date the day before the birth day is reported',
      brk: (p) => void (one(Fs(p, 'F04', '101'), 'MH')['MHSTDAT'] = '14-JUL-1960'),
      at: ['F04 | 101-0001 | MHTERM=ADENOCARCINOMA OF THE COLON | MHSTDAT'],
    },
    {
      name: 'a missing birth day is reported',
      brk: (p) => void (one(Fs(p, 'F01', '101'), 'F01')['BRTHDD'] = null),
      at: ['F01 | 101-0001 | null | BRTHDD'],
    },
    {
      name: 'a missing birth month is reported on the month',
      brk: (p) => void (one(Fs(p, 'F01', '101'), 'F01')['BRTHMO'] = null),
      at: ['F01 | 101-0001 | null | BRTHMO'],
    },
    {
      name: 'a birth day the month does not have (30 February) is reported on the day',
      brk: (p) => {
        const dm = one(Fs(p, 'F01', '101'), 'F01');
        dm['BRTHMO'] = 2;
        dm['BRTHDD'] = 30;
      },
      at: ['F01 | 101-0001 | null | BRTHDD'],
    },
  ],
  'CL-C005': [
    {
      name: 'site 148 is allowed',
      brk: (p) => void F(p, 'F13').push({ ...one(F(p, 'F13'), 'AE'), SITEID: '148' }),
      at: [],
    },
  ],
  'CL-C006': [
    {
      name: 'a randomized subject who failed a criterion',
      brk: (p) => void (one(Fs(p, 'F03', '101'), 'IE')['IEYN'] = 'Y'),
      at: ['F03 | 101-0001 | IETESTCD=null | IEYN'],
    },
  ],
  'CL-C007': [
    {
      name: 'a dose for someone never randomized',
      brk: (p) => void F(p, 'F12').push({ ...one(F(p, 'F12'), 'EX'), SITEID: '103' }),
      at: ['F12 | 103-0001 | null | null'],
    },
    {
      name: 'first dose on the randomization day passes',
      brk: (p) => void (one(Fs(p, 'F08', '101'), 'F08')['DSSTDAT'] = '12-MAR-2023'),
      at: [],
    },
  ],
  'CL-C011': [
    {
      name: 'BRAF with KRAS',
      brk: (p) => {
        for (const r of Fs(p, 'F07', '101'))
          if (r['GFSYM'] === 'BRAF' || r['GFSYM'] === 'KRAS') r['GFORRES'] = 'DETECTED';
      },
      at: ['F07 | 101-0001 | null | GFORRES'],
    },
    {
      name: 'a randomized subject with 3 of the 4 results',
      brk: (p) => {
        const f = p.cdash.forms as unknown as Record<string, Row[]>;
        const drop = Fs(p, 'F07', '101')[0];
        f['F07'] = F(p, 'F07').filter((r) => r !== drop);
      },
      at: ['F07 | 101-0001 | null | null'],
    },
  ],
  'CL-C012': [
    {
      name: '3 of 100 mis-stratified (exactly 3%) passes',
      brk: (p) => {
        copiesOf(p, 'cdash', 100);
        for (const r of F(p, 'F08').slice(0, 3)) r['STRATECO'] = '0';
      },
      at: [],
    },
    {
      name: '4 of 100 mis-stratified',
      brk: (p) => {
        copiesOf(p, 'cdash', 100);
        for (const r of F(p, 'F08').slice(0, 4)) r['STRATECO'] = '0';
      },
      at: ['F08 | null | null | null'],
    },
  ],
  'CL-C013': [
    {
      name: 'a dose after death',
      brk: (p) =>
        void F(p, 'F19').push({ ...one(F(p, 'F19'), 'DD'), SITEID: '101', DTHDAT: '25-MAR-2023' }),
      at: [
        'F12 | 101-0001 | VISIT=CYCLE 2 DAY 1, EXTRT=CETUXIMAB | EXSTDAT',
        'F12 | 101-0001 | VISIT=CYCLE 2 DAY 1, EXTRT=FOLFOX | EXSTDAT',
        'F12 | 101-0001 | VISIT=CYCLE 2 DAY 1, EXTRT=KVR-3318 | EXSTDAT',
      ],
    },
    {
      name: 'the last dose on the death day and on the end-of-treatment day passes',
      brk: (p) => {
        F(p, 'F19').push({ ...one(F(p, 'F19'), 'DD'), SITEID: '101', DTHDAT: '26-MAR-2023' });
        one(Fs(p, 'F16', '101'), 'EOT')['DSSTDAT'] = '26-MAR-2023';
      },
      at: [],
    },
  ],
  'CL-C015': [
    {
      name: 'the end-of-study death on another day',
      brk: (p) => void (one(Fs(p, 'F17', '102'), 'EOS')['DSSTDAT'] = '21-APR-2023'),
      at: ['F17 | 102-0001 | null | DSSTDAT'],
    },
    {
      name: 'ALIVE on the death day',
      brk: (p) =>
        void F(p, 'F18').push({
          ...one(Fs(p, 'F18', '101'), 'SS'),
          SITEID: '102',
          VISIT: 'SURVIVAL FOLLOW-UP 1',
          SSDAT: '20-APR-2023',
          SSORRES: 'ALIVE',
        }),
      at: ['F18 | 102-0001 | VISIT=SURVIVAL FOLLOW-UP 1 | SSORRES'],
    },
    {
      name: 'two death records',
      brk: (p) => void F(p, 'F19').push({ ...one(F(p, 'F19'), 'DD') }),
      at: ['F19 | 102-0001 | null | null'],
    },
  ],
  'CL-C016': [
    {
      name: 'an AE form for someone never treated',
      brk: (p) => void F(p, 'F13').push({ ...one(F(p, 'F13'), 'AE'), SITEID: '102' }),
      at: ['F13 | 102-0001 | AETERM=Nausea, AESTDAT=20-MAR-2023 | null'],
    },
    {
      name: 'an AE on the first dose day that ends the day it starts passes',
      brk: (p) =>
        Object.assign(Fs(p, 'F13', '101')[1]!, { AESTDAT: '12-MAR-2023', AEENDAT: '12-MAR-2023' }),
      at: [],
    },
    {
      name: 'an AE that ends before it starts',
      brk: (p) => void (Fs(p, 'F13', '101')[1]!['AEENDAT'] = '19-MAR-2023'),
      at: ['F13 | 101-0001 | AETERM=Diarrhoea, AESTDAT=20-MAR-2023 | AEENDAT'],
    },
    {
      name: 'AEONGO = N without an end date',
      brk: (p) => void (Fs(p, 'F13', '101')[0]!['AEONGO'] = 'N'),
      at: ['F13 | 101-0001 | AETERM=Nausea, AESTDAT=20-MAR-2023 | AEONGO'],
    },
    {
      name: 'AESDTH = Y on a non-fatal AE',
      brk: (p) => void (Fs(p, 'F13', '101')[1]!['AESDTH'] = 'Y'),
      at: ['F13 | 101-0001 | AETERM=Diarrhoea, AESTDAT=20-MAR-2023 | AEOUT'],
    },
    {
      name: 'a fatal AE for someone alive',
      brk: (p) =>
        Object.assign(Fs(p, 'F13', '101')[1]!, { AEOUT: 'FATAL', AESDTH: 'Y', AETOXGR: '5' }),
      at: ['F13 | 101-0001 | AETERM=Diarrhoea, AESTDAT=20-MAR-2023 | AEENDAT'],
    },
  ],
  'CL-C018': [
    {
      name: 'a dose the day after a DRUG WITHDRAWN AE started',
      brk: (p) =>
        Object.assign(Fs(p, 'F13', '101')[1]!, {
          AEACN: 'DRUG WITHDRAWN',
          AESTDAT: '25-MAR-2023',
          AEENDAT: '27-MAR-2023',
        }),
      at: ['F13 | 101-0001 | AETERM=Diarrhoea, AESTDAT=25-MAR-2023 | AEACN'],
    },
  ],
  'CL-C019': [
    {
      name: 'no baseline scan',
      brk: (p) => {
        const f = p.cdash.forms as unknown as Record<string, Row[]>;
        for (const k of ['F09', 'F10', 'F11'])
          f[k] = F(p, k).filter((r) => !(r['SITEID'] === '101' && r['VISIT'] === 'SCREENING'));
      },
      at: ['F10 | 101-0001 | null | VISIT'],
    },
  ],
  'CL-C020': [
    {
      name: 'a CR without a -100% change',
      brk: (p) => {
        for (const r of visitRows(p, 'F11', 'WEEK 8 TUMOR ASSESSMENT'))
          if (r['RSTEST'] === 'Overall Response') r['RSORRES'] = 'CR';
      },
      at: ['F11 | 101-0001 | null | RSORRES'],
    },
    {
      name: 'a scan on the day new therapy starts counts',
      brk: (p) => void (one(Fs(p, 'F15', '101'), 'L2')['CMSTDAT'] = '05-MAY-2023'),
      at: [],
    },
    {
      name: '-30% exactly is a PR',
      brk: (p) => {
        for (const r of visitRows(p, 'F10', 'WEEK 8 TUMOR ASSESSMENT'))
          if (r['TRLNKID'] === 'T01') r['TRORRES'] = '28';
      },
      at: [],
    },
    {
      name: '-100% with BOR SD',
      brk: (p) => {
        for (const r of visitRows(p, 'F10', 'WEEK 8 TUMOR ASSESSMENT'))
          if (r['TRLNKID'] === 'T01') r['TRORRES'] = '0';
        for (const r of visitRows(p, 'F11', 'WEEK 8 TUMOR ASSESSMENT'))
          if (r['RSTEST'] === 'Overall Response') r['RSORRES'] = 'SD';
      },
      at: ['F11 | 101-0001 | null | RSORRES', 'F11 | 101-0001 | null | RSORRES'],
    },
    {
      name: '-30% exactly at a non-PD scan with BOR SD',
      brk: (p) => {
        for (const r of visitRows(p, 'F10', 'WEEK 8 TUMOR ASSESSMENT'))
          if (r['TRLNKID'] === 'T01') r['TRORRES'] = '28';
        for (const r of visitRows(p, 'F11', 'WEEK 8 TUMOR ASSESSMENT'))
          if (r['RSTEST'] === 'Overall Response') r['RSORRES'] = 'SD';
      },
      at: ['F11 | 101-0001 | null | RSORRES'],
    },
  ],
  'CL-C021': [
    {
      name: 'a baseline scan on the randomization day',
      brk: (p) => {
        for (const f of ['F09', 'F10', 'F11'])
          for (const r of Fs(p, f, '101'))
            if (r['VISIT'] === 'SCREENING') r['VISDAT'] = '10-MAR-2023';
      },
      at: ['F10 | 101-0001 | null | VISDAT'],
    },
    {
      name: 'a baseline scan 28 days before randomization passes',
      brk: (p) => {
        for (const f of ['F09', 'F10', 'F11'])
          for (const r of Fs(p, f, '101'))
            if (r['VISIT'] === 'SCREENING') r['VISDAT'] = '10-FEB-2023';
      },
      at: [],
    },
    {
      name: 'a scan after PD',
      brk: (p) =>
        void F(p, 'F10').push({
          ...one(Fs(p, 'F10', '101'), 'TR'),
          VISIT: 'WEEK 24 TUMOR ASSESSMENT',
          VISDAT: '25-AUG-2023',
        }),
      at: ['F10 | 101-0001 | null | VISIT'],
    },
    {
      name: 'week 8 on study day 63 (+7) passes',
      brk: (p) => {
        for (const f of ['F10', 'F11'])
          for (const r of visitRows(p, f, 'WEEK 8 TUMOR ASSESSMENT')) r['VISDAT'] = '11-MAY-2023';
      },
      at: [],
    },
    {
      name: 'a scan on the first dose day (off schedule, but not before the dose)',
      brk: (p) => {
        for (const f of ['F10', 'F11'])
          for (const r of visitRows(p, f, 'WEEK 8 TUMOR ASSESSMENT')) r['VISDAT'] = '12-MAR-2023';
      },
      at: ['F10 | 101-0001 | null | VISIT'],
    },
    {
      name: 'a scan between randomization and the first dose',
      brk: (p) => {
        for (const f of ['F10', 'F11'])
          for (const r of visitRows(p, f, 'WEEK 8 TUMOR ASSESSMENT')) r['VISDAT'] = '11-MAR-2023';
      },
      at: ['F10 | 101-0001 | null | VISIT', 'F10 | 101-0001 | null | VISIT'],
    },
  ],
  'CL-C022': [
    {
      name: 'CMONGO = N without an end date',
      brk: (p) => void (one(Fs(p, 'F15', '101'), 'L2')['CMONGO'] = 'N'),
      at: ['F15 | 101-0001 | CMSCAT=LINE 2 | CMONGO'],
    },
    {
      name: 'subsequent therapy that ends before it starts',
      brk: (p) =>
        Object.assign(one(Fs(p, 'F15', '101'), 'L2'), { CMENDAT: '01-JUL-2023', CMONGO: 'N' }),
      at: ['F15 | 101-0001 | CMSCAT=LINE 2 | CMENDAT'],
    },
    {
      name: 'LINE 3 without LINE 2',
      brk: (p) => void (one(Fs(p, 'F15', '101'), 'L2')['CMSCAT'] = 'LINE 3'),
      at: ['F15 | 101-0001 | CMSCAT=LINE 3 | CMSCAT'],
    },
    {
      name: 'LINE 2 on the last dose day',
      brk: (p) => void (one(Fs(p, 'F15', '101'), 'L2')['CMSTDAT'] = '26-MAR-2023'),
      at: ['F15 | 101-0001 | CMSCAT=LINE 2 | CMSTDAT'],
    },
  ],
  'CL-C023': [
    {
      name: 'LINE 2 on the PD day is not before PD',
      brk: (p) => void (one(Fs(p, 'F15', '101'), 'L2')['CMSTDAT'] = '30-JUN-2023'),
      at: [],
    },
    {
      name: '1 of 10 before PD (exactly 10%) passes',
      brk: (p) => {
        copiesOf(p, 'cdash', 10);
        one(F(p, 'F15'), 'L2')['CMSTDAT'] = '20-JUN-2023';
      },
      at: [],
    },
    {
      name: '2 of 10 before PD',
      brk: (p) => {
        copiesOf(p, 'cdash', 10);
        for (const r of F(p, 'F15').slice(0, 2)) r['CMSTDAT'] = '20-JUN-2023';
      },
      at: ['F15 | null | null | CMSTDAT'],
    },
  ],
  'CL-C024': [
    {
      name: 'lost to follow-up after exactly two failed contacts passes',
      brk: (p) => {
        F(p, 'F17').push({
          ...one(Fs(p, 'F17', '102'), 'EOS'),
          SITEID: '101',
          DSDECOD: 'LOST TO FOLLOW-UP',
          DSTERM: 'LOST TO FOLLOW-UP',
          DSSTDAT: '25-OCT-2023',
        });
        for (const r of Fs(p, 'F18', '101'))
          if (r['VISIT'] === 'SURVIVAL FOLLOW-UP 1') r['SSORRES'] = 'UNKNOWN';
      },
      at: [],
    },
    {
      name: 'lost to follow-up after one failed contact',
      brk: (p) =>
        void F(p, 'F17').push({
          ...one(Fs(p, 'F17', '102'), 'EOS'),
          SITEID: '101',
          DSDECOD: 'LOST TO FOLLOW-UP',
          DSTERM: 'LOST TO FOLLOW-UP',
          DSSTDAT: '25-OCT-2023',
        }),
      at: ['F17 | 101-0001 | null | DSDECOD'],
    },
    {
      name: 'the first contact on the end-of-treatment day passes',
      brk: (p) => void (one(Fs(p, 'F16', '101'), 'EOT')['DSSTDAT'] = '25-APR-2023'),
      at: [],
    },
  ],
  'CL-C025': [
    {
      name: 'only one diagnosis record',
      brk: (p) => {
        const f = p.cdash.forms as unknown as Record<string, Row[]>;
        const drop = Fs(p, 'F04', '101')[1];
        f['F04'] = F(p, 'F04').filter((r) => r !== drop);
      },
      at: ['F04 | 101-0001 | null | null'],
    },
    {
      name: 'stage IV with two diagnosis dates, and adjuvant therapy',
      brk: (p) => void (one(Fs(p, 'F05', '101'), 'stage')['RSORRES'] = 'STAGE IVA'),
      at: [
        'F04 | 101-0001 | MHTERM=METASTATIC COLORECTAL ADENOCARCINOMA | MHSTDAT',
        'F14 | 101-0001 | null | CMYN',
      ],
    },
    {
      name: 'adjuvant ending exactly at the limit (16-SEP-2022 for a 15-FEB-2023 recurrence) passes',
      brk: (p) =>
        void (firstOf(Fs(p, 'F14', '101'), (r) => r['CMYN'] === 'Y', 'adj')['CMENDAT'] =
          '16-SEP-2022'),
      at: [],
    },
  ],
  'CL-C027': [
    {
      name: 'survival follow-up without an end of treatment',
      brk: (p) => {
        const f = p.cdash.forms as unknown as Record<string, Row[]>;
        f['F16'] = F(p, 'F16').filter((r) => r['SITEID'] !== '101');
      },
      at: ['F16 | 101-0001 | null | null'],
    },
    {
      name: 'follow-up 1 at EOT + 84 + 7 passes',
      brk: (p) => {
        for (const r of Fs(p, 'F18', '101'))
          if (r['VISIT'] === 'SURVIVAL FOLLOW-UP 1') r['SSDAT'] = '09-JUL-2023';
      },
      at: [],
    },
  ],
  'CL-C029': [
    {
      name: 'a response value outside the list',
      brk: (p) => void (one(Fs(p, 'F11', '101'), 'RS')['RSORRES'] = 'GOOD'),
      at: ['F11 | 101-0001 | VISIT=WEEK 8 TUMOR ASSESSMENT, RSTEST=Target Response | RSORRES'],
    },
    {
      name: 'an F20 detection result outside the list',
      brk: (p) => void (panelRow(p, '101', 'APC', 'DETECTION')['GFORRES'] = 'POSITIVE'),
      at: ['F20 | 101-0001 | GFSYM=APC, GFTEST=Short Variation, GFTSTDTL=DETECTION | GFORRES'],
    },
    {
      name: 'an F20 protein change in the short form passes',
      brk: (p) =>
        void (panelRow(p, '101', 'APC', 'PREDICTED AMINO ACID CHANGE')['GFORRES'] = 'p.E1309fs'),
      at: [],
    },
    {
      name: 'an F20 result that is neither a detection result nor a protein change',
      brk: (p) =>
        void (panelRow(p, '101', 'APC', 'PREDICTED AMINO ACID CHANGE')['GFORRES'] = 'R1450*'),
      at: [
        'F20 | 101-0001 | GFSYM=APC, GFTEST=Short Variation, GFTSTDTL=PREDICTED AMINO ACID CHANGE | GFORRES',
      ],
    },
    {
      name: 'an F07 result keeps its own list (a protein change is not allowed there)',
      brk: (p) => {
        const r = Fs(p, 'F07', '101').find((x) => x['GFSYM'] === 'KRAS')!;
        r['GFORRES'] = 'p.G12D';
      },
      at: ['F07 | 101-0001 | GFSYM=KRAS, GFTEST=Single Nucleotide Variation | GFORRES'],
    },
  ],
  // SDTM
  'CL-S003': [
    {
      name: 'a --SEQ that is not a number',
      brk: (p) => void (one(S(p, 'AE'), 'AE')['AESEQ'] = '1'),
      at: ['AE | 101-0001 | AESEQ=1 | AESEQ', 'AE | 101-0001 | AESEQ=2 | AESEQ'],
    },
  ],
  'CL-S005': [
    {
      name: 'a date on the cut-off passes',
      brk: (p) => void (S(p, 'AE')[1]!['AEENDTC'] = '2024-12-05'),
      at: [],
    },
    {
      name: 'YYYY---DD in the cut-off year passes',
      brk: (p) => void (S(p, 'AE')[1]!['AEENDTC'] = '2024---31'),
      at: [],
    },
    {
      name: 'YYYY---DD after the cut-off year',
      brk: (p) => void (S(p, 'AE')[1]!['AEENDTC'] = '2025---01'),
      at: ['AE | 101-0001 | AESEQ=2 | AEENDTC'],
    },
  ],
  'CL-S008': [
    {
      name: 'ACTARMCD for someone never treated',
      brk: (p) => void (dm(p, B)['ACTARMCD'] = 'SOC'),
      at: ['DM | 102-0001 | null | ACTARMCD'],
    },
    {
      name: 'randomized on the consent day passes',
      brk: (p) => void (dm(p, A)['RFICDTC'] = '2023-03-10'),
      at: [],
    },
    {
      name: 'randomized before consent',
      brk: (p) => void (dm(p, A)['RFICDTC'] = '2023-03-11'),
      at: ['DM | 101-0001 | null | RFICDTC'],
    },
    {
      name: 'last dose on the cut-off passes',
      brk: (p) => void (dm(p, A)['RFXENDTC'] = '2024-12-05'),
      at: [],
    },
    {
      name: 'a single dose (RFXENDTC = RFXSTDTC) passes',
      brk: (p) => void (dm(p, A)['RFXENDTC'] = '2023-03-12'),
      at: [],
    },
  ],
  'CL-S009': [
    {
      name: 'DTHFL = Y and DTHDTC agree, but the DD record is missing',
      brk: (p) => void (p.sdtm.domains['DD'] = S(p, 'DD').filter((r) => r['USUBJID'] !== B)),
      at: ['DM | 102-0001 | null | DTHFL'],
    },
    {
      name: 'a DD record while DTHFL and DTHDTC are both empty',
      brk: (p) => Object.assign(dm(p, B), { DTHFL: null, DTHDTC: null }),
      at: ['DD | 102-0001 | DDSEQ=1 | DDDTC', 'DM | 102-0001 | null | DTHFL'],
    },
    {
      name: 'a DD record and DTHFL = Y, but DTHDTC empty',
      brk: (p) => void (dm(p, B)['DTHDTC'] = null),
      at: ['DD | 102-0001 | DDSEQ=1 | DDDTC', 'DM | 102-0001 | null | DTHFL'],
    },
  ],
  'CL-S010': [
    {
      name: 'a scan on the death day passes',
      brk: (p) => void (dm(p, A)['DTHDTC'] = '2023-06-30'),
      at: [],
    },
  ],
  'CL-S011': [
    {
      name: 'an AE without a start date',
      brk: (p) => void (one(S(p, 'AE'), 'AE')['AESTDTC'] = null),
      at: ['AE | 101-0001 | AESEQ=1 | AESTDTC'],
    },
    {
      name: 'an AE on the first dose day that ends the day it starts passes',
      brk: (p) =>
        Object.assign(one(S(p, 'AE'), 'AE'), { AESTDTC: '2023-03-12', AEENDTC: '2023-03-12' }),
      at: [],
    },
    {
      name: 'AESDTH = Y on a non-fatal AE',
      brk: (p) => void (one(S(p, 'AE'), 'AE')['AESDTH'] = 'Y'),
      at: ['AE | 101-0001 | AESEQ=1 | AESDTH'],
    },
    {
      name: 'a fatal AE for someone alive',
      brk: (p) => Object.assign(one(S(p, 'AE'), 'AE'), { AEOUT: 'FATAL', AESDTH: 'Y' }),
      at: ['AE | 101-0001 | AESEQ=1 | AEENDTC'],
    },
  ],
  'CL-S013': [
    {
      name: 'LINE 2 without a start date',
      brk: (p) =>
        void (firstOf(S(p, 'CM'), (r) => r['CMSCAT'] === 'LINE 2', 'L2')['CMSTDTC'] = null),
      at: ['CM | 101-0001 | CMSEQ=2 | CMSTDTC'],
    },
    {
      name: 'LINE 2 for someone never randomized or dosed',
      brk: (p) =>
        void S(p, 'CM').push({
          ...firstOf(S(p, 'CM'), (r) => r['CMSCAT'] === 'LINE 2', 'L2'),
          USUBJID: C,
          CMSEQ: 1,
        }),
      at: ['CM | 103-0001 | CMSEQ=1 | CMSTDTC'],
    },
    {
      name: 'LINE 2 on the last dose day',
      brk: (p) =>
        void (firstOf(S(p, 'CM'), (r) => r['CMSCAT'] === 'LINE 2', 'L2')['CMSTDTC'] = '2023-03-26'),
      at: ['CM | 101-0001 | CMSEQ=2 | CMSTDTC'],
    },
  ],
  'CL-S014': [
    {
      name: '3 of 100 mis-stratified (exactly 3%) passes',
      brk: (p) => {
        const u = copiesOf(p, 'sdtm', 100);
        for (const k of [1, 2, 3])
          firstOf(S(p, 'SUPPDM'), (r) => r['USUBJID'] === u(k) && r['QNAM'] === 'STRATECO', 'q')[
            'QVAL'
          ] = '0';
      },
      at: [],
    },
    {
      name: '4 of 100 mis-stratified',
      brk: (p) => {
        const u = copiesOf(p, 'sdtm', 100);
        for (const k of [1, 2, 3, 4])
          firstOf(S(p, 'SUPPDM'), (r) => r['USUBJID'] === u(k) && r['QNAM'] === 'STRATECO', 'q')[
            'QVAL'
          ] = '0';
      },
      at: ['SUPPDM | null | null | QVAL'],
    },
  ],
  'CL-S018': [
    {
      name: 'a dose on the end-of-treatment day passes',
      brk: (p) => {
        for (const r of Ss(p, 'DS', A))
          if (r['DSSCAT'] === 'STUDY TREATMENT') r['DSSTDTC'] = '2023-03-26';
      },
      at: [],
    },
  ],
  'CL-S022': [
    {
      name: 'a date on the birth day passes',
      brk: (p) => void (one(Ss(p, 'MH', A), 'MH')['MHSTDTC'] = '1960-07-15'),
      at: [],
    },
  ],
  'CL-S023': [
    {
      name: 'a baseline scan on the first dose day passes',
      brk: (p) => {
        for (const r of Ss(p, 'TR', A)) if (r['VISITNUM'] === 10) r['TRDTC'] = '2023-03-12';
      },
      at: [],
    },
  ],
  'CL-S025': [
    {
      name: 'a relationship whose link variable does not exist',
      brk: (p) =>
        void (firstOf(
          S(p, 'RELREC'),
          (r) => r['RELID'] === 'TU-TR' && r['RDOMAIN'] === 'TU',
          'rel',
        )['IDVAR'] = 'TUREFID'),
      // and every TR link value then has no match
      at: [
        'RELREC | null | RELID=TU-TR, RDOMAIN=TU | IDVAR',
        'TR | 101-0001 | TRSEQ=1 | TRLNKID',
        'TR | 101-0001 | TRSEQ=2 | TRLNKID',
        'TR | 101-0001 | TRSEQ=5 | TRLNKID',
        'TR | 102-0001 | TRSEQ=1 | TRLNKID',
      ],
    },
    {
      name: 'RELREC empty',
      brk: (p) => void (p.sdtm.domains['RELREC'] = []),
      at: ['RELREC | null | null | null'],
    },
    {
      name: 'a relationship with one record',
      brk: (p) => {
        p.sdtm.domains['RELREC'] = S(p, 'RELREC').filter(
          (r) => !(r['RELID'] === 'TU-TR' && r['RDOMAIN'] === 'TR'),
        );
      },
      at: ['RELREC | null | null | RELID'],
    },
    {
      name: 'a subject-level RELREC record',
      brk: (p) =>
        void (firstOf(S(p, 'RELREC'), (r) => r['RELID'] === 'TU-TR', 'rel')['USUBJID'] = A),
      at: ['RELREC | 101-0001 | RELID=TU-TR, RDOMAIN=TU | IDVARVAL'],
    },
  ],
  'CL-S026': [
    {
      name: 'a visit that took place without a date',
      brk: (p) =>
        void (firstOf(Ss(p, 'SV', A), (r) => r['VISITNUM'] === 1008, 'sv')['SVSTDTC'] = null),
      at: ['SV | 101-0001 | VISITNUM=1008 | SVSTDTC'],
    },
    {
      name: 'a missed scan after the last one (end of treatment is not a scan)',
      brk: (p) =>
        void S(p, 'SV').push({
          ...firstOf(Ss(p, 'SV', A), (r) => r['VISITNUM'] === 1016, 'sv'),
          VISITNUM: 1024,
          SVSTDTC: null,
          SVOCCUR: 'N',
        }),
      at: ['SV | 101-0001 | VISITNUM=1024 | SVOCCUR'],
    },
    {
      name: 'a missed scan before the first one (week 0 is not a scan)',
      brk: (p) => {
        S(p, 'SV').push({
          ...firstOf(Ss(p, 'SV', A), (r) => r['VISITNUM'] === 1016, 'sv'),
          VISITNUM: 1000,
        });
        S(p, 'SV').push({
          ...firstOf(Ss(p, 'SV', A), (r) => r['VISITNUM'] === 1016, 'sv'),
          VISITNUM: 1004,
          SVSTDTC: null,
          SVOCCUR: 'N',
        });
      },
      at: ['SV | 101-0001 | VISITNUM=1004 | SVOCCUR'],
    },
    {
      name: 'missed at week 0',
      brk: (p) =>
        void S(p, 'SV').push({
          ...firstOf(Ss(p, 'SV', A), (r) => r['VISITNUM'] === 1016, 'sv'),
          VISITNUM: 1000,
          SVSTDTC: null,
          SVOCCUR: 'N',
        }),
      at: ['SV | 101-0001 | VISITNUM=1000 | SVOCCUR'],
    },
    {
      name: 'the end of treatment marked missed',
      brk: (p) =>
        Object.assign(
          firstOf(Ss(p, 'SV', A), (r) => r['VISITNUM'] === 8000, 'sv'),
          { SVSTDTC: null, SVOCCUR: 'N' },
        ),
      at: ['SV | 101-0001 | VISITNUM=8000 | SVOCCUR', 'SV | 101-0001 | VISITNUM=8000 | SVOCCUR'],
    },
    {
      name: 'week 8 marked missed though it took place',
      brk: (p) =>
        void S(p, 'SV').push({
          ...firstOf(Ss(p, 'SV', A), (r) => r['VISITNUM'] === 1008, 'sv'),
          SVSTDTC: null,
          SVOCCUR: 'N',
        }),
      at: ['SV | 101-0001 | VISITNUM=1008 | SVOCCUR', 'SV | 101-0001 | VISITNUM=1008 | SVOCCUR'],
    },
    {
      name: 'week 16 marked missed though it took place',
      brk: (p) =>
        void S(p, 'SV').push({
          ...firstOf(Ss(p, 'SV', A), (r) => r['VISITNUM'] === 1016, 'sv'),
          SVSTDTC: null,
          SVOCCUR: 'N',
        }),
      at: ['SV | 101-0001 | VISITNUM=1016 | SVOCCUR', 'SV | 101-0001 | VISITNUM=1016 | SVOCCUR'],
    },
  ],
};

/** The input each rule is run on: only the layer(s) it reads. */
const inputFor = (p: P, needs: readonly string[]): ConformanceInput =>
  Object.fromEntries(needs.map((l) => [l, p[l as keyof P]]));

describe('every conformance rule: passes on the clean fixture, reports each of its breaks', () => {
  const clean = miniPipeline();
  for (const rule of RULES) {
    const run = (p: P) => runConformance(inputFor(p, rule.needs), [rule]);
    if (rule.severity === 'INFO') continue;
    it(`${rule.id} (${rule.layer}, ${rule.severity}) passes on the clean fixture`, () => {
      const r = run(clean);
      expect(r.issues).toEqual([]);
      expect(r.rules[0]).toMatchObject({ ran: true, crashed: false, issues: 0 });
    });
    [BREAK, BREAK2].forEach((cases, n) => {
      it(`${rule.id} reports break ${n + 1} exactly where it was made`, () => {
        const p = structuredClone(clean);
        const brk = cases[rule.id];
        if (!brk) throw new Error(`no break ${n + 1} for ${rule.id}`);
        brk(p);
        const r = run(p);
        expect(r.rules[0]?.crashed).toBe(false);
        expect(r.issues.length).toBeGreaterThan(0);
        for (const i of r.issues) expect(i.rule).toBe(rule.id);
        const got = r.issues.map(where).sort();
        expect(got).toEqual([...(AT[`${rule.id}#${n + 1}`] ?? ['(no expectation)'])].sort());
      });
    });
  }

  for (const [id, cases] of [...Object.entries(MORE), ...Object.entries(BRANCHES)]) {
    const rule = RULES.find((r) => r.id === id)!;
    for (const c of cases)
      it(`${id} reports ${c.name}, exactly there`, () => {
        const p = structuredClone(clean);
        c.brk(p);
        const r = runConformance(inputFor(p, rule.needs), [rule]);
        expect(r.issues.map(where).sort()).toEqual([...c.at].sort());
      });
  }

  it('CL-X004: a partial DTHDTC that DTHDT falls in is not reported', () => {
    const rule = RULES.find((r) => r.id === 'CL-X004')!;
    for (const v of ['2023-04', '2023', '2023---20']) {
      const p = structuredClone(clean);
      dm(p, B)['DTHDTC'] = v;
      expect(runConformance(inputFor(p, rule.needs), [rule]).issues, v).toEqual([]);
    }
  });

  it('CL-S027 (INFO) reports the retired codelists, and nothing once no value is bound to them', () => {
    const rule = RULES.find((r) => r.id === 'CL-S027')!;
    expect(runConformance({ sdtm: clean.sdtm }, [rule]).issues.map((i) => i.variable)).toEqual([
      'RACE',
      'ETHNIC',
    ]);
    const p = structuredClone(clean);
    for (const r of S(p, 'DM')) r['RACE'] = r['ETHNIC'] = null;
    expect(runConformance({ sdtm: p.sdtm }, [rule]).issues).toEqual([]);
  });

  it('CL-S028 (INFO) reports the sponsor extension of the AJCC 8th edition, and nothing without it', () => {
    const rule = RULES.find((r) => r.id === 'CL-S028')!;
    expect(
      runConformance({ sdtm: clean.sdtm }, [rule]).issues.map((i) => `${i.dataset}.${i.variable}`),
    ).toEqual(['RS.RSTESTCD', 'RS.RSTEST', 'RS.RSORRES', 'RS.RSSTRESC']);
    const p = structuredClone(clean);
    p.sdtm.domains['RS'] = S(p, 'RS').filter((r) => r['RSTESTCD'] !== 'AJCC8STG');
    expect(runConformance({ sdtm: p.sdtm }, [rule]).issues).toEqual([]);
  });

  it('CL-S004 also rejects an ISO date that is not in the calendar; partial dates pass', () => {
    const rule = RULES.find((r) => r.id === 'CL-S004')!;
    const p = structuredClone(clean);
    const ae = S(p, 'AE')[1]!;
    for (const [v, n] of [
      ['2023-02-30', 1],
      ['2023-02-28', 0],
      ['2023-02', 0],
      ['2023', 0],
      ['2023---28', 0],
      ['2023-13', 1],
    ] as const) {
      ae['AEENDTC'] = v;
      expect(runConformance({ sdtm: p.sdtm }, [rule]).issues, v).toHaveLength(n);
    }
  });

  it('every ERROR / WARNING rule has two breaks and their expected places', () => {
    expect(Object.keys(BREAK2).sort()).toEqual(Object.keys(BREAK).sort());
    expect(Object.keys(AT).sort()).toEqual(
      Object.keys(BREAK)
        .flatMap((id) => [`${id}#1`, `${id}#2`])
        .sort(),
    );
    expect(Object.keys(BREAK).sort()).toEqual(
      RULES.filter((r) => r.severity !== 'INFO')
        .map((r) => r.id)
        .sort(),
    );
  });
});

describe('the catalog', () => {
  it('ids are unique and follow CL-<C|S|A|X><3 digits>, numbered in order per layer', () => {
    const ids = RULES.map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
    const letter = { CDASH: 'C', SDTM: 'S', ADaM: 'A', CROSS: 'X' } as const;
    for (const [layer, l] of Object.entries(letter)) {
      const mine = RULES.filter((r) => r.layer === layer).map((r) => r.id);
      expect(mine).toEqual(mine.map((_, i) => `CL-${l}${String(i + 1).padStart(3, '0')}`));
    }
  });
  it('every rule has a description, a basis, a reserved dictionary key and the layers it needs', () => {
    for (const r of RULES) {
      expect(r.description).toMatch(/^[A-Z0-9-].*\.$/);
      expect(r.basis.length).toBeGreaterThan(0);
      expect(r.i18nKey).toBe(`conformance.rules.${r.id}`);
      expect(r.needs.length).toBeGreaterThan(0);
      for (const a of r.assertions) expect(ASSERTIONS).toContain(a);
    }
  });
  it('every data-spec §5.5 assertion is implemented by a rule, or listed as not a rule', () => {
    for (const c of coverage()) {
      if (c.assertion in NOT_A_RULE) expect(c.rules, c.assertion).toEqual([]);
      else expect(c.rules.length, c.assertion).toBeGreaterThan(0);
    }
    expect(Object.keys(NOT_A_RULE).sort()).toEqual(['A20', 'A30']);
  });
  it('the result is plain JSON, also for an input with only one layer', () => {
    const p = miniPipeline();
    for (const input of [p, { sdtm: p.sdtm }, { cdash: p.cdash }, {}] as ConformanceInput[]) {
      const r = runConformance(input);
      expect(JSON.parse(JSON.stringify(r))).toEqual(r);
      expect(r.rules).toHaveLength(RULES.length);
    }
    expect(
      runConformance({ sdtm: p.sdtm })
        .rules.filter((r) => r.ran)
        .map((r) => r.layer),
    ).toEqual(RULES.filter((r) => r.layer === 'SDTM').map((r) => r.layer));
  });
  it('its own calendar arithmetic agrees with the generator on every day of 1900-2100', () => {
    for (let t = daysFromCivil(1900, 1, 1); t <= daysFromCivil(2100, 12, 31); t += 1) {
      const { y, m, d } = civilFromDays(t);
      if (
        daysOf(y, m, d) !== t ||
        isoDays(isoDate(t)) !== t ||
        crfDays(crfDate(t)) !== t ||
        isoOf(t) !== isoDate(t)
      )
        throw new Error(`day ${t}`);
    }
    expect([
      daysOf(2023, 2, 29),
      daysOf(2024, 2, 29),
      daysOf(1900, 2, 29),
      daysOf(2000, 2, 29),
    ]).toEqual([null, daysFromCivil(2024, 2, 29), null, daysFromCivil(2000, 2, 29)]);
    expect([crfDays('UN-MAR-2023'), crfDays('32-MAR-2023'), crfDays('01-XYZ-2023')]).toEqual([
      daysFromCivil(2023, 3, 1),
      null,
      null,
    ]);
  });
  it('a rule that throws is reported as one ERROR, not hidden', () => {
    const bad = {
      ...RULES[0]!,
      check: () => {
        throw new Error('boom');
      },
    };
    const r = runConformance(miniPipeline(), [bad]);
    expect(r.rules[0]).toMatchObject({ crashed: true, issues: 1, severity: 'ERROR' });
    expect(r.totals.ERROR).toBe(1);
  });
});

describe('boundaries: the value itself passes, one step beyond it is reported', () => {
  const clean = miniPipeline();
  const count = (id: string, brk: (p: P) => void) => {
    const rule = RULES.find((r) => r.id === id)!;
    const p = structuredClone(clean);
    brk(p);
    return runConformance(inputFor(p, rule.needs), [rule]).issues.length;
  };
  const minimum = (p: P) =>
    one(
      Ds(p, 'ADTR', A).filter((r) => r['DTYPE'] === 'MINIMUM'),
      'MINIMUM',
    );
  it('CL-A008: a PR needs a best change of -30% or less', () => {
    expect(count('CL-A008', (p) => void (minimum(p)['PCHG'] = -30))).toBe(0);
    expect(count('CL-A008', (p) => void (minimum(p)['PCHG'] = -29.9))).toBe(1);
  });
  it('CL-A026: the TEAE window ends at TRTEDT + 30', () => {
    const at = (d: number) => (p: P) => {
      const r = one(Ds(p, 'ADAE', A), 'ADAE');
      r['ASTDT'] = (adsl(p, A)['TRTEDT'] as number) + d;
      r['TRTEMFL'] = 'Y';
    };
    expect(count('CL-A026', at(30))).toBe(0);
    expect(count('CL-A026', at(31))).toBe(1);
  });
  it('CL-C016: an AE may start up to 30 days after the last dose (26-MAR-2023)', () => {
    const at = (d: string) => (p: P) => {
      const ae = Fs(p, 'F13', '101')[1]!;
      ae['AESTDAT'] = d;
      ae['AEENDAT'] = '30-APR-2023';
    };
    expect(count('CL-C016', at('25-APR-2023'))).toBe(0);
    expect(count('CL-C016', at('26-APR-2023'))).toBe(1);
  });
  it('CL-X002: LSTALVDT on an SS = ALIVE contact is backed, on SS = UNKNOWN alone it is not', () => {
    expect(count('CL-X002', (p) => void (adsl(p, A)['LSTALVDT'] = 19540))).toBe(0);
    expect(count('CL-X002', (p) => void (adsl(p, A)['LSTALVDT'] = 19624))).toBe(1);
  });
  it('CL-A004: PFS equal to OS passes', () => {
    expect(
      count(
        'CL-A004',
        (p) => void (param(p, A, 'PFS')['AVAL'] = param(p, A, 'OS')['AVAL'] ?? null),
      ),
    ).toBe(0);
  });
  it('CL-S017: death on the day of the last dose passes, the day before does not', () => {
    const death = (d: string) => (p: P) => {
      dm(p, A)['DTHDTC'] = d;
      dm(p, A)['DTHFL'] = 'Y';
    };
    expect(count('CL-S017', death('2023-03-26'))).toBe(0);
    expect(count('CL-S017', death('2023-03-25'))).toBe(1);
  });
  it('CL-C009: after an interruption, whole skipped cycles pass (28, 42 days); 21 and 35 do not', () => {
    // cycle 1 on 12-MAR-2023; the interruption starts on `start`; cycle 2 on `next`
    const delayed = (start: string, next: string) => (p: P) => {
      const ae = Fs(p, 'F13', '101').find((r) => r['AETERM'] === 'Nausea')!;
      ae['AEACN'] = 'DRUG INTERRUPTED';
      ae['AESTDAT'] = start;
      for (const r of visitRows(p, 'F12', 'CYCLE 2 DAY 1')) r['EXSTDAT'] = r['EXENDAT'] = next;
    };
    expect(
      [
        ['20-MAR-2023', '09-APR-2023'], // 28 days: one skipped cycle, 14 left
        ['20-MAR-2023', '23-APR-2023'], // 42 days: two skipped cycles, 14 left
        ['20-MAR-2023', '02-APR-2023'], // 21 days: 7 left after one cycle
        ['20-MAR-2023', '16-APR-2023'], // 35 days: 21 or 7 left
        ['12-MAR-2023', '09-APR-2023'], // the interruption on the earlier dose day counts
        ['09-APR-2023', '09-APR-2023'], // on the later dose day it does not
        ['11-MAR-2023', '09-APR-2023'], // nor before the earlier dose
      ].map(([s, n]) => count('CL-C009', delayed(s!, n!))),
    ).toEqual([0, 0, 1, 1, 0, 1, 1]);
  });
  it('CL-C009: 8 and 20 days between doses pass, 7 and 21 do not', () => {
    const gap = (d: string) => (p: P) => {
      for (const r of visitRows(p, 'F12', 'CYCLE 2 DAY 1')) r['EXSTDAT'] = r['EXENDAT'] = d;
    };
    expect(
      ['20-MAR-2023', '19-MAR-2023', '01-APR-2023', '02-APR-2023'].map((d) =>
        count('CL-C009', gap(d)),
      ),
    ).toEqual([0, 1, 0, 1]);
  });
  it('CL-C026: the safety follow-up 37 days after the last dose passes, 38 does not', () => {
    const at = (d: string) => (p: P) => {
      for (const r of Fs(p, 'F18', '101')) if (r['VISIT'] === 'SAFETY FOLLOW-UP') r['SSDAT'] = d;
    };
    expect(count('CL-C026', at('02-MAY-2023'))).toBe(0);
    expect(count('CL-C026', at('03-MAY-2023'))).toBe(1);
  });
  it('CL-C007: first dose 3 days after randomization passes, 4 does not', () => {
    const rand = (d: string) => (p: P) => void (one(Fs(p, 'F08', '101'), 'F08')['DSSTDAT'] = d);
    expect([count('CL-C007', rand('09-MAR-2023')), count('CL-C007', rand('08-MAR-2023'))]).toEqual([
      0, 1,
    ]);
  });
  it('CL-C022: LINE 3 the day after LINE 2 ended passes, on that day it does not', () => {
    const l3 = (d: string) => (p: P) => {
      Object.assign(one(Fs(p, 'F15', '101'), 'L2'), { CMENDAT: '31-JUL-2023', CMONGO: 'N' });
      F(p, 'F15').push({
        ...one(Fs(p, 'F15', '101'), 'L2'),
        CMSCAT: 'LINE 3',
        CMSTDAT: d,
        CMENDAT: null,
        CMONGO: 'Y',
      });
    };
    expect([count('CL-C022', l3('01-AUG-2023')), count('CL-C022', l3('31-JUL-2023'))]).toEqual([
      0, 1,
    ]);
  });
  it('CL-S008: first dose on the day of randomization passes, the day before does not', () => {
    const at = (d: string) => (p: P) => void (dm(p, A)['RFXSTDTC'] = d);
    expect([count('CL-S008', at('2023-03-10')), count('CL-S008', at('2023-03-09'))]).toEqual([
      0, 1,
    ]);
  });
  it('CL-S005: a partial date in the cut-off month is not after it', () => {
    const at = (v: string) => (p: P) =>
      void (one(
        Ss(p, 'CM', A).filter((r) => r['CMSCAT'] === 'LINE 2'),
        'L2',
      )['CMSTDTC'] = v);
    expect([count('CL-S005', at('2024-12')), count('CL-S005', at('2024-12-05'))]).toEqual([0, 0]);
    expect([count('CL-S005', at('2025-01')), count('CL-S005', at('2024-12-06'))]).toEqual([1, 1]);
  });
});

describe('every basis a rule cites exists in the documents', () => {
  const doc = (name: string) =>
    readFileSync(new URL(`../../docs/${name}.md`, import.meta.url), 'utf8').split('\n');
  const DOCS: Record<string, string[]> = {
    'data-spec': doc('data-spec'),
    'study-design': doc('study-design'),
  };
  /** The lines of section `num` (from its heading to the next heading of the same or a higher level). */
  const section = (lines: string[], num: string): string[] | null => {
    const start = lines.findIndex((l) => new RegExp(`^#+ ${num.replace('.', '\\.')}[ .]`).test(l));
    if (start < 0) return null;
    const level = /^#+/.exec(lines[start] as string)![0].length;
    const end = lines.findIndex(
      (l, i) => i > start && /^#+ /.test(l) && /^#+/.exec(l)![0].length <= level,
    );
    return lines.slice(start, end < 0 ? undefined : end);
  };
  for (const rule of RULES)
    it(`${rule.id}: ${rule.basis.join('; ')}`, () => {
      for (const b of rule.basis) {
        if (b.startsWith('spec/')) {
          expect(existsSync(new URL(`../../${b.split(' ')[0]}`, import.meta.url)), b).toBe(true);
          continue;
        }
        const m = /^(data-spec|study-design) §(\d+(?:\.\d+)?)(?: (.*))?$/.exec(b);
        expect(m, `basis "${b}" has the form "<doc> §<n>[ items]"`).not.toBeNull();
        const [, name, num, rest] = m as RegExpExecArray;
        const sec = section(DOCS[name as string] as string[], num as string);
        expect(sec, `${b}: no section ${num} in ${name}.md`).not.toBeNull();
        const text = (sec as string[]).join('\n');
        const tokens = (rest ?? '').split(' ').filter(Boolean);
        for (let i = 0; i < tokens.length; i += 1) {
          const t = tokens[i] as string;
          if (t === 'item') {
            const n = tokens[(i += 1)];
            expect(text, `${b}: no item ${n}`).toMatch(new RegExp(`^${n}\\. `, 'm'));
          } else if (/^A\d\d$/.test(t))
            expect(text, `${b}: no ${t}`).toMatch(new RegExp(`^\\| ${t} \\|`, 'm'));
          else if (/^F\d\d$/.test(t))
            expect(text, `${b}: no form ${t}`).toMatch(new RegExp(`^#+ .*\\b${t}\\b`, 'm'));
          else expect(text, `${b}: "${t}" not in the section`).toContain(t);
        }
      }
    });
});
