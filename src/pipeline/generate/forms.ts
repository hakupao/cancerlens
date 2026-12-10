import { CRITERIA, ECOG_TEXT, EX_DOSE, FAIL_CRITERION } from './constants.ts';
import type { Course } from './course.ts';
import { civilFromDays, crfDate, crfDateNoDay } from './dates.ts';
import { fixedText } from './fixed.ts';
import type { Candidate, Randomized } from './population.ts';
import type { Biomarker } from './biomarker.ts';
import type { PanelResult } from './genomics.ts';
import type { AdverseEvent } from './safety.ts';
import type { ScanResult } from './tumor.ts';

export type Value = string | number | null;
export type Row = Record<string, Value>;

export const FORM_NAMES = {
  F01: 'Demographics (DM)',
  F02: 'Informed consent (DS)',
  F03: 'Eligibility (IE)',
  F04: 'Primary diagnosis (MH)',
  F05: 'Stage at initial diagnosis (RS)',
  F06: 'ECOG performance status (RS)',
  F07: 'Tumour biomarkers (GF)',
  F08: 'Randomization (IRT)',
  F09: 'Tumour identification (TU)',
  F10: 'Tumour measurements (TR)',
  F11: 'Time-point response (RS)',
  F12: 'Study treatment administration (EX)',
  F13: 'Adverse events (AE)',
  F14: 'Prior anticancer therapy (CM)',
  F15: 'Subsequent anticancer therapy (CM)',
  F16: 'End of treatment (DS)',
  F17: 'End of study (DS)',
  F18: 'Survival follow-up (SS)',
  F19: 'Death (DD)',
  F20: 'Tumour genomic panel (GF)',
  F21: 'Exploratory serum biomarker (LB)',
} as const;
export type FormKey = keyof typeof FORM_NAMES;
export type Forms = Record<FormKey, Row[]>;

export const emptyForms = (): Forms =>
  Object.fromEntries(Object.keys(FORM_NAMES).map((k) => [k, []])) as unknown as Forms;

const SCREENING = 'SCREENING';
const yn = (b: boolean) => (b ? 'Y' : 'N');

/** Forms every screened person has: F01, F02, F03, F07 (if tested); F17 for screen failures. */
export function renderScreening(forms: Forms, c: Candidate): void {
  const id = { SITEID: c.site.SITEID, SUBJID: c.subjid };
  const visit = { ...id, VISIT: SCREENING, VISDAT: crfDate(c.screen) };
  const { y, m } = birthYearMonth(c.birth);
  forms.F01.push({
    ...visit,
    BRTHYY: y,
    BRTHMO: m,
    SEX: c.sex,
    RACE: c.race,
    ETHNIC: c.ethnic,
    DMDAT: crfDate(c.screen),
  });
  forms.F02.push({
    ...visit,
    DSCAT: 'PROTOCOL MILESTONE',
    DSDECOD: 'INFORMED CONSENT OBTAINED',
    DSSTDAT: crfDate(c.consent),
  });
  const code = c.fail ? FAIL_CRITERION[c.fail] : null;
  if (code) {
    const crit = CRITERIA[code] as (typeof CRITERIA)[string];
    forms.F03.push({
      ...visit,
      IEYN: 'Y',
      IECAT: crit.cat,
      IETESTCD: code,
      IETEST: crit.text,
      IEORRES: crit.cat === 'INCLUSION' ? 'N' : 'Y',
    });
  } else {
    forms.F03.push({
      ...visit,
      IEYN: 'N',
      IECAT: null,
      IETESTCD: null,
      IETEST: null,
      IEORRES: null,
    });
  }
  if (c.gfTested) {
    const gf = (sym: string | null, test: string, res: string) =>
      forms.F07.push({
        ...visit,
        GFSYM: sym,
        GFTEST: test,
        GFORRES: res,
        GFDAT: crfDate(c.gfDate),
      });
    const snv = 'Single Nucleotide Variation';
    gf('KRAS', snv, c.kras ? 'DETECTED' : 'NOT DETECTED');
    gf('NRAS', snv, c.nras ? 'DETECTED' : 'NOT DETECTED');
    gf('BRAF', snv, c.braf ? 'DETECTED' : 'NOT DETECTED');
    gf(null, 'Microsatellite Instability', c.msiHigh ? 'MSI-High' : 'MSI-Stable');
  }
  if (c.fail) {
    const reason = c.fail === 'WITHDREW' ? 'WITHDRAWAL BY SUBJECT' : 'SCREEN FAILURE';
    forms.F17.push(disposition(id, 'STUDY PARTICIPATION', reason, c.failDate));
  }
}

const SNV = 'Single Nucleotide Variation';
/** Test name per panel gene: KRAS, NRAS and BRAF as on F07; the new genes by variant class. */
const PANEL_TEST: Readonly<Record<string, string>> = {
  KRAS: SNV,
  NRAS: SNV,
  BRAF: SNV,
  APC: 'Short Variation',
  TP53: 'Short Variation',
  PIK3CA: 'Short Variation',
  SMAD4: 'Short Variation',
  FBXW7: 'Short Variation',
  ERBB2: 'Copy Number Amplification',
};

/**
 * F20, the central panel ORV-Seq9 (randomized subjects): the same specimen and screening visit as
 * F07. KRAS / NRAS / BRAF already have their detection row on F07, so F20 adds only the protein
 * change of a detected variant; every other gene has a detection row, plus the protein change
 * when a short variant was detected.
 */
export function renderPanel(forms: Forms, s: Randomized, panel: readonly PanelResult[]): void {
  const visit = {
    SITEID: s.site.SITEID,
    SUBJID: s.subjid,
    VISIT: SCREENING,
    VISDAT: crfDate(s.screen),
  };
  const row = (gene: string, detail: string, res: string) =>
    forms.F20.push({
      ...visit,
      GFSYM: gene,
      GFTEST: PANEL_TEST[gene] as string,
      GFTSTDTL: detail,
      GFORRES: res,
      GFDAT: crfDate(s.gfDate),
    });
  for (const p of panel) {
    if (PANEL_TEST[p.gene] !== SNV)
      row(p.gene, 'DETECTION', p.detected ? 'DETECTED' : 'NOT DETECTED');
    if (p.protein !== null) row(p.gene, 'PREDICTED AMINO ACID CHANGE', p.protein);
  }
}

/** F21, the screening ORV-BM1 result (randomized subjects), at the screening visit of F07. */
export function renderBiomarker(forms: Forms, s: Randomized, bm: Biomarker): void {
  forms.F21.push({
    SITEID: s.site.SITEID,
    SUBJID: s.subjid,
    VISIT: SCREENING,
    VISDAT: crfDate(s.screen),
    LBTEST: 'ORV-BM1 Serum Level',
    LBORRES: bm.value === null ? null : fixedText('LBORRES_UML', bm.value),
    LBORRESU: bm.value === null ? null : 'U/mL',
    LBSTAT: bm.value === null ? 'NOT DONE' : null,
    LBDAT: crfDate(s.screen),
  });
}

function birthYearMonth(days: number): { y: number; m: number } {
  const { y, m } = civilFromDays(days);
  return { y, m };
}

function disposition(id: Row, scat: string, reason: string, date: number): Row {
  return {
    ...id,
    DSCAT: 'DISPOSITION EVENT',
    DSSCAT: scat,
    DSDECOD: reason,
    DSTERM: reason,
    DSSTDAT: crfDate(date),
  };
}

/** All forms of a randomized subject beyond the screening ones. */
export function renderRandomized(
  forms: Forms,
  s: Randomized,
  course: Course,
  scans: ScanResult[],
  aes: AdverseEvent[],
): void {
  const id = { SITEID: s.site.SITEID, SUBJID: s.subjid };
  const scr = { ...id, VISIT: SCREENING, VISDAT: crfDate(s.screen) };
  const mhTerm =
    s.primarySite === 'RECTUM' ? 'ADENOCARCINOMA OF THE RECTUM' : 'ADENOCARCINOMA OF THE COLON';
  forms.F04.push({
    ...scr,
    MHCAT: 'PRIMARY DIAGNOSIS',
    MHTERM: mhTerm,
    MHSTDAT: s.initialDxPartial ? crfDateNoDay(s.initialDx) : crfDate(s.initialDx),
    MHLOC: s.primarySite,
  });
  forms.F04.push({
    ...scr,
    MHCAT: 'PRIMARY DIAGNOSIS',
    MHTERM: 'METASTATIC COLORECTAL ADENOCARCINOMA',
    MHSTDAT: crfDate(s.metastaticDx),
    MHLOC: s.primarySite,
  });
  forms.F05.push({
    ...scr,
    RSCAT: 'AJCC V8',
    RSTEST: 'AJCC V8 Anatomic Stage Group',
    RSORRES: s.stage,
  });
  forms.F06.push({
    ...scr,
    RSCAT: 'ECOG',
    RSTEST: 'ECOG1-Performance Status',
    RSORRES: ECOG_TEXT[s.ecog] as string,
  });
  forms.F08.push({
    ...id,
    DSDECOD: 'RANDOMIZED',
    DSSTDAT: crfDate(s.rand),
    ARMCD: s.arm,
    STRATRAS: s.irt.ras,
    STRATSID: s.irt.side,
    STRATECO: s.irt.ecog,
    CHEMOBB: s.chemo,
    BIOLOGIC: s.biologic,
  });
  if (s.adjuvant) {
    const a = s.adjuvant;
    const d = a.partial ? crfDateNoDay : crfDate;
    forms.F14.push({
      ...scr,
      CMYN: 'Y',
      CMCAT: 'PRIOR ANTICANCER THERAPY',
      CMTRT: a.trt,
      CMSTDAT: d(a.start),
      CMENDAT: d(a.end),
    });
  } else {
    forms.F14.push({ ...scr, CMYN: 'N', CMCAT: null, CMTRT: null, CMSTDAT: null, CMENDAT: null });
  }

  // Tumour: baseline lesions at screening, then every scan.
  const tu = (visit: Row, lnk: string, res: string, loc: string, date: number) =>
    forms.F09.push({
      ...visit,
      TULNKID: lnk,
      TUTEST: 'Tumor Identification',
      TUORRES: res,
      TULOC: loc,
      TUMETHOD: s.method,
      TUEVAL: 'INVESTIGATOR',
      TUDAT: crfDate(date),
    });
  const tr = (
    visit: Row,
    lnk: string,
    test: string,
    res: string | null,
    unit: string | null,
    date: number,
  ) =>
    forms.F10.push({
      ...visit,
      TRLNKID: lnk,
      TRTEST: test,
      TRORRES: res,
      TRORRESU: unit,
      TRSTAT: res === null ? 'NOT DONE' : null,
      TRDAT: crfDate(date),
    });
  const targets = s.lesions.filter((l) => l.target);
  const nonTargets = s.lesions.filter((l) => !l.target);
  for (const l of s.lesions) tu(scr, l.id, l.target ? 'TARGET' : 'NON-TARGET', l.organ, s.screen);
  for (const l of targets)
    tr(scr, l.id, 'Longest Diameter', fixedText('TRORRES_MM', l.size), 'mm', s.screen);
  for (const l of nonTargets) tr(scr, l.id, 'Tumor State', 'PRESENT', null, s.screen);
  for (const sc of scans) {
    const v = { ...id, VISIT: sc.visit, VISDAT: crfDate(sc.date) };
    for (const n of sc.newLesions) tu(v, n.id, 'NEW', n.organ, sc.date);
    targets.forEach((l, i) => {
      const mm = sc.targets[i] ?? null;
      tr(
        v,
        l.id,
        'Longest Diameter',
        mm === null ? null : fixedText('TRORRES_MM', mm),
        mm === null ? null : 'mm',
        sc.date,
      );
    });
    nonTargets.forEach((l, i) =>
      tr(v, l.id, 'Tumor State', sc.nonTargets[i] as string, null, sc.date),
    );
    for (const n of sc.newLesions) tr(v, n.id, 'Tumor State', 'PRESENT', null, sc.date);
    const rs = (test: string, res: string) =>
      forms.F11.push({
        ...v,
        RSCAT: 'RECIST 1.1',
        RSTEST: test,
        RSORRES: res,
        RSEVAL: 'INVESTIGATOR',
      });
    rs('Target Response', sc.target);
    if (sc.nonTarget !== null) rs('Non-target Response', sc.nonTarget);
    rs('New Lesion Indicator', sc.newLesion);
    rs('Overall Response', sc.overall);
  }

  // Study treatment: one record per agent per cycle (data-spec F12).
  const agents = [...(s.arm === 'KVR' ? ['KVR-3318'] : []), s.chemo, s.biologic];
  const reduced = aes.filter((a) => a.action === 'DOSE REDUCED').map((a) => a.start);
  course.cycles.forEach((date, k) => {
    const prev = k === 0 ? -Infinity : (course.cycles[k - 1] as number);
    // The doublet dose is reduced at the first cycle after an AE with action DOSE REDUCED.
    const adjusted = k > 0 && reduced.some((d) => d > prev && d <= date);
    for (const trt of agents) {
      const dose = EX_DOSE[trt] as { text: string; unit: string | null };
      const adj = adjusted && (trt === 'FOLFOX' || trt === 'FOLFIRI');
      forms.F12.push({
        ...id,
        VISIT: `CYCLE ${k + 1} DAY 1`,
        VISDAT: crfDate(date),
        EXTRT: trt,
        EXSTDAT: crfDate(date),
        EXENDAT: crfDate(date),
        EXDSTXT: dose.text,
        EXDOSU: dose.unit,
        EXDOSFRM: 'INJECTION, SOLUTION',
        EXROUTE: 'INTRAVENOUS',
        EXDOSADJ: yn(adj),
        EXADJ: adj ? 'ADVERSE EVENT' : null,
      });
    }
  });

  // Adverse events (treated subjects only; AEYN = N when there were none).
  if (course.cycles.length > 0) {
    if (aes.length === 0) {
      forms.F13.push({
        ...id,
        AEYN: 'N',
        AETERM: null,
        AESTDAT: null,
        AEENDAT: null,
        AEONGO: null,
        AETOXGR: null,
        AESER: null,
        AEREL: null,
        AEACN: null,
        AEOUT: null,
        AESDTH: null,
      });
    }
    for (const a of aes) {
      forms.F13.push({
        ...id,
        AEYN: 'Y',
        AETERM: a.term.term,
        AESTDAT: crfDate(a.start),
        AEENDAT: a.end === null ? null : crfDate(a.end),
        AEONGO: yn(a.end === null),
        AETOXGR: String(a.grade),
        AESER: yn(a.serious),
        AEREL: a.related ? 'RELATED' : 'NOT RELATED',
        AEACN: a.action,
        AEOUT: a.outcome,
        AESDTH: yn(a.outcome === 'FATAL'),
      });
    }
  }

  for (const l of course.lines) {
    forms.F15.push({
      ...id,
      CMCAT: 'SUBSEQUENT ANTICANCER THERAPY',
      CMSCAT: `LINE ${l.line}`,
      CMTRT: l.regimen,
      CMSTDAT: crfDate(l.start),
      CMENDAT: l.end === null ? null : crfDate(l.end),
      CMONGO: yn(l.end === null),
    });
  }
  if (course.eot) {
    forms.F16.push({
      ...disposition(id, 'STUDY TREATMENT', course.eot.reason, course.eot.date),
      VISIT: 'END OF TREATMENT',
      VISDAT: crfDate(course.eot.date),
    });
  }
  if (course.eos)
    forms.F17.push(disposition(id, 'STUDY PARTICIPATION', course.eos.reason, course.eos.date));
  for (const ct of course.contacts) {
    forms.F18.push({
      ...id,
      VISIT: ct.visit,
      VISDAT: crfDate(ct.date),
      SSTEST: 'Survival Status',
      SSORRES: ct.result,
      SSDAT: crfDate(ct.date),
    });
  }
  if (course.death !== null) {
    forms.F19.push({
      ...id,
      DTHDAT: crfDate(course.death),
      DDTEST: 'Primary Cause of Death',
      DDORRES: course.deathCause as string,
    });
  }
}
