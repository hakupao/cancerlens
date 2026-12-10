import type { Row, SdtmData } from '../../src/pipeline/sdtm/types.ts';

/**
 * Hand-written SDTM fragments for the ADaM rule tests (scripts/tests/adam-rules.test.ts).
 * Independent of the generator and the SDTM mapping: every record is typed here, and the expected
 * ADaM values in the tests are worked out by hand from data-spec §5.0-§5.4.
 *
 * Dates are given as study days from randomization (day 1 = RANDDT = 2023-01-02), so the
 * worked examples of data-spec §5.2 read the same as in the document. Every subject is randomized
 * and treated from day 3 unless its options say otherwise.
 */
export const DCUT = '2024-12-05';
const RAND_DAYS = Date.UTC(2023, 0, 2) / 864e5;
/** ISO date of study day d (day 1 = RANDDT). */
export const iso = (d: number): string =>
  new Date((RAND_DAYS + d - 1) * 864e5).toISOString().slice(0, 10);
/** Numeric ADaM date (days since 1970-01-01) of study day d. */
export const dt = (d: number): number => RAND_DAYS + d - 1;

const KVR = 'KVR-3318 + Chemotherapy + Biologic';
const SOC = 'Chemotherapy + Biologic';

export interface Options {
  arm?: 'KVR' | 'SOC';
  /** Not randomized (screen failure): only DM, DS consent / screen failure, IE, GF. */
  screenFailure?: boolean;
  /** Randomized but never dosed. */
  untreated?: boolean;
  /** Dosing days (default 3 and 17). */
  doses?: number[];
  /** Overall responses: [study day, response]. */
  ovr?: [number, string][];
  /** Target sums at scans: study day -> per-lesion mm (null = NOT DONE); day 0 = screening. */
  tr?: [number, (number | null)[]][];
  deathDay?: number;
  deathCause?: string;
  /** Subsequent lines: [line, regimen, start day, end day or null]. */
  lines?: [number, string, number, number | null][];
  /** Survival contacts: [day, ALIVE / UNKNOWN / DEAD]. */
  ss?: [number, string][];
  /** AEs: [term, group, start day, end day or null, grade]. */
  ae?: [string, string, number, number | null, string][];
  eot?: [number, string];
  eos?: [number, string];
  mh?: { site: string; initial: string; metastatic: string };
  genes?: { KRAS?: string; NRAS?: string; BRAF?: string; MSI?: string };
  /** Panel records (F20) after the local test: [gene, GFTESTCD, GFTSTDTL, GFSTRESC]. */
  panel?: [string, string, string, string][];
  /** ORV-BM1 (LB): a value in U/mL, or NOT DONE. */
  orvbm1?: number | 'NOT DONE';
  country?: string;
  age?: number;
  sites?: string[];
  /** Location of the one non-target lesion (default LYMPH NODE). */
  ntSite?: string;
  priorAdjuvant?: boolean;
  biologic?: string;
  ie?: string[];
}

const base = (u: string, domain: string): Row => ({
  STUDYID: 'ORVANTA-301',
  DOMAIN: domain,
  USUBJID: u,
});

/** The SDTM records of one subject (only the variables the ADaM rules read). */
export function subject(n: number, o: Options = {}): Record<string, Row[]> {
  const u = `ORVANTA-301-101-${String(n).padStart(4, '0')}`;
  const out: Record<string, Row[]> = {};
  const add = (d: string, r: Row) => (out[d] ??= []).push({ ...base(u, d), ...r });
  const rand = !o.screenFailure;
  const treated = rand && !o.untreated;
  const arm = o.arm === 'SOC' ? SOC : KVR;
  const doses = treated ? (o.doses ?? [3, 17]) : [];
  add('DM', {
    SUBJID: String(n).padStart(4, '0'),
    SITEID: '101',
    AGE: o.age ?? 60,
    AGEU: 'YEARS',
    SEX: 'F',
    RACE: 'WHITE',
    ETHNIC: 'NOT HISPANIC OR LATINO',
    ARM: rand ? arm : null,
    ACTARM: treated ? arm : null,
    ARMNRS: !rand ? 'SCREEN FAILURE' : !treated ? 'ASSIGNED, NOT TREATED' : null,
    COUNTRY: o.country ?? 'JPN',
    DTHFL: o.deathDay !== undefined ? 'Y' : null,
    DTHDTC: o.deathDay !== undefined ? iso(o.deathDay) : null,
  });
  let ds = 0;
  const dsRec = (day: number, decod: string, cat: string, scat: string | null) =>
    add('DS', {
      DSSEQ: ++ds,
      DSTERM: decod,
      DSDECOD: decod,
      DSCAT: cat,
      DSSCAT: scat,
      DSSTDTC: iso(day),
    });
  dsRec(-20, 'INFORMED CONSENT OBTAINED', 'PROTOCOL MILESTONE', null);
  if (rand) dsRec(1, 'RANDOMIZED', 'PROTOCOL MILESTONE', null);
  if (o.eot) dsRec(o.eot[0], o.eot[1], 'DISPOSITION EVENT', 'STUDY TREATMENT');
  if (o.screenFailure) dsRec(-5, 'SCREEN FAILURE', 'DISPOSITION EVENT', 'STUDY PARTICIPATION');
  if (o.eos) dsRec(o.eos[0], o.eos[1], 'DISPOSITION EVENT', 'STUDY PARTICIPATION');
  (o.ie ?? []).forEach((t, i) => add('IE', { IESEQ: i + 1, IETEST: t }));
  doses.forEach((d, i) =>
    add('EX', { EXSEQ: i + 1, EXTRT: 'KVR-3318', EXSTDTC: iso(d), EXENDTC: iso(d) }),
  );
  const g = o.genes ?? {};
  let gs = 0;
  for (const gene of ['KRAS', 'NRAS', 'BRAF'] as const) {
    add('GF', {
      GFSEQ: ++gs,
      GFTESTCD: 'SNV',
      GFTSTDTL: 'DETECTION',
      GFSYM: gene,
      GFSTRESC: g[gene] ?? 'NOT DETECTED',
    });
  }
  add('GF', { GFSEQ: ++gs, GFTESTCD: 'MICRISTB', GFSYM: null, GFSTRESC: g.MSI ?? 'MSI-Stable' });
  for (const [GFSYM, GFTESTCD, GFTSTDTL, GFSTRESC] of o.panel ?? [])
    add('GF', { GFSEQ: ++gs, GFTESTCD, GFTSTDTL, GFSYM, GFSTRESC });
  if (o.orvbm1 !== undefined) {
    const nd = o.orvbm1 === 'NOT DONE';
    add('LB', {
      LBSEQ: 1,
      LBTESTCD: 'ORVBM1',
      LBSTRESN: nd ? null : o.orvbm1,
      LBSTAT: nd ? 'NOT DONE' : null,
    });
  }
  if (!rand) return out;
  const mh = o.mh ?? { site: 'COLON, SIGMOID', initial: '2022-11', metastatic: '2022-12-01' };
  add('MH', { MHSEQ: 1, MHEVDTYP: 'INITIAL DIAGNOSIS', MHLOC: mh.site, MHSTDTC: mh.initial });
  add('MH', { MHSEQ: 2, MHEVDTYP: 'DIAGNOSIS', MHLOC: mh.site, MHSTDTC: mh.metastatic });
  const scr = { VISIT: 'SCREENING', VISITNUM: 10 };
  let rs = 0;
  add('RS', {
    ...scr,
    RSSEQ: ++rs,
    RSCAT: 'AJCC V8',
    RSTESTCD: 'AJCC8STG',
    RSORRES: 'STAGE IIIB',
    RSSTRESC: 'STAGE IIIB',
    RSSTRESN: null,
    RSDTC: iso(-10),
  });
  add('RS', {
    ...scr,
    RSSEQ: ++rs,
    RSCAT: 'ECOG',
    RSTESTCD: 'ECOG101',
    RSORRES: 'x',
    RSSTRESC: '1',
    RSSTRESN: 1,
    RSDTC: iso(-10),
  });
  for (const [day, resp] of o.ovr ?? []) {
    const w = Math.round(day / 7);
    add('RS', {
      VISIT: `WEEK ${w} TUMOR ASSESSMENT`,
      VISITNUM: 1000 + w,
      RSSEQ: ++rs,
      RSCAT: 'RECIST 1.1',
      RSTESTCD: 'OVRLRESP',
      RSORRES: resp,
      RSSTRESC: resp,
      RSSTRESN: null,
      RSDTC: iso(day),
    });
  }
  const sites = o.sites ?? ['LIVER', 'LUNG'];
  const scans = o.tr ?? [[0, [30, 20]]];
  const nTargets = (scans[0]?.[1] ?? []).length;
  let tu = 0;
  for (let i = 0; i < nTargets; i += 1) {
    add('TU', {
      TUSEQ: ++tu,
      TULNKID: `T0${i + 1}`,
      TUORRES: 'TARGET',
      TULOC: sites[i % sites.length] ?? null,
      TULOBXFL: 'Y',
    });
  }
  add('TU', {
    TUSEQ: ++tu,
    TULNKID: 'NT01',
    TUORRES: 'NON-TARGET',
    TULOC: o.ntSite ?? 'LYMPH NODE',
    TULOBXFL: 'Y',
  });
  let tr = 0;
  scans.forEach(([day, mm], k) => {
    const visit =
      day === 0
        ? scr
        : {
            VISIT: `WEEK ${Math.round(day / 7)} TUMOR ASSESSMENT`,
            VISITNUM: 1000 + Math.round(day / 7),
          };
    mm.forEach((v, i) =>
      add('TR', {
        ...visit,
        TRSEQ: ++tr,
        TRLNKID: `T0${i + 1}`,
        TRLNKGRP: `A${k + 1}`,
        TRTESTCD: 'LDIAM',
        TRORRES: v === null ? null : String(v),
        TRSTRESN: v,
        TRSTAT: v === null ? 'NOT DONE' : null,
        TRLOBXFL: day === 0 ? 'Y' : null,
        TRDTC: iso(day === 0 ? -10 : day),
      }),
    );
  });
  add('SUPPDM', { QNAM: 'STRATRAS', QVAL: 'RAS WILD-TYPE' });
  add('SUPPDM', { QNAM: 'STRATSID', QVAL: 'LEFT' });
  add('SUPPDM', { QNAM: 'STRATECO', QVAL: '1' });
  add('SUPPDM', { QNAM: 'CHEMOBB', QVAL: 'FOLFOX' });
  add('SUPPDM', { QNAM: 'BIOLOGIC', QVAL: o.biologic ?? 'BEVACIZUMAB' });
  let cm = 0;
  if (o.priorAdjuvant)
    add('CM', {
      CMSEQ: ++cm,
      CMCAT: 'PRIOR ANTICANCER THERAPY',
      CMSCAT: null,
      CMTRT: 'CAPECITABINE',
      CMSTDTC: '2021-03',
      CMENDTC: '2021-08',
    });
  for (const [line, trt, s, e] of o.lines ?? []) {
    add('CM', {
      CMSEQ: ++cm,
      CMCAT: 'SUBSEQUENT ANTICANCER THERAPY',
      CMSCAT: `LINE ${line}`,
      CMTRT: trt,
      CMSTDTC: iso(s),
      CMENDTC: e === null ? null : iso(e),
      CMENRTPT: e === null ? 'ONGOING' : null,
    });
  }
  (o.ss ?? []).forEach(([d, st], i) => add('SS', { SSSEQ: i + 1, SSSTRESC: st, SSDTC: iso(d) }));
  if (o.deathDay !== undefined)
    add('DD', {
      DDSEQ: 1,
      DDTESTCD: 'PRCDTH',
      DDSTRESC: o.deathCause ?? 'PROGRESSIVE DISEASE',
      DDDTC: iso(o.deathDay),
    });
  (o.ae ?? []).forEach(([term, grp, s, e, gr], i) =>
    add('AE', {
      AESEQ: i + 1,
      AETERM: term,
      AEDECOD: term,
      AEBODSYS: grp,
      AESER: 'N',
      AEACN: 'DOSE NOT CHANGED',
      AEREL: 'RELATED',
      AEOUT: e === null ? 'NOT RECOVERED/NOT RESOLVED' : 'RECOVERED/RESOLVED',
      AESDTH: 'N',
      AETOXGR: gr,
      AESTDTC: iso(s),
      AEENDTC: e === null ? null : iso(e),
    }),
  );
  return out;
}

/** An SDTM dataset made of the given subjects (domains in a fixed order). */
export function sdtmOf(...subjects: Record<string, Row[]>[]): SdtmData {
  const domains: Record<string, Row[]> = {};
  for (const d of [
    'DM',
    'CM',
    'EX',
    'AE',
    'DS',
    'MH',
    'DD',
    'GF',
    'IE',
    'LB',
    'RS',
    'SS',
    'TR',
    'TU',
    'SUPPDM',
  ]) {
    domains[d] = subjects.flatMap((s) => s[d] ?? []);
  }
  return {
    meta: {
      STUDYID: 'ORVANTA-301',
      standard: 'fixture',
      specVersion: 3,
      cdash: { seed: null, generatorVersion: null },
      DCUTDT: DCUT,
      domains: Object.keys(domains),
    },
    domains,
  };
}
