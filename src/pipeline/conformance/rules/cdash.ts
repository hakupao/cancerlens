import SPEC from '../../../../spec/sdtm.json' with { type: 'json' };
import type { SdtmSpec } from '../../sdtm/types.ts';
import { cdashKey } from '../context.ts';
import { crfDays, daysOf } from '../dates.ts';
import { at, define, on, perSubject } from '../finding.ts';
import { bestOverallResponse, recist } from '../recist.ts';
import type { CdashSubject, ConformanceInput, Context, Finding, Row, RuleDef } from '../types.ts';

/**
 * CDASH rules: what can be judged on the raw case report forms (data-spec §3, §5.5 and
 * study-design §1.2, §7). They read the forms only and work out RECIST, BOR and the biologic rule
 * themselves. A finding names the form (F01 ... F19) as its dataset and the USUBJID the subject
 * gets in SDTM.
 */
const rule = define('CDASH', ['cdash']);

// Data cut-off, written here independently of the generator (study-design §4.2, revision v5).
const DCUT_ISO = '2024-12-05';
const DCUT = daysOf(2024, 12, 5) as number;
/** The genomic panel of F20 (spec/sdtm.json "panel"): genes, protein lengths, reference residues. */
const PANEL = (SPEC as unknown as SdtmSpec).panel.genes;
const RIGHT = new Set(['CECUM', 'COLON, ASCENDING', 'COLON, HEPATIC FLEXURE', 'COLON, TRANSVERSE']);
const formsOf = (c: Required<ConformanceInput>['cdash']) =>
  c.forms as unknown as Record<string, Row[]>;

/** A finding on a CDASH record: the USUBJID is the subject's, not a field of the record. */
const atc = (
  s: CdashSubject,
  form: string,
  r: Row,
  variable: string | null,
  m: string,
): Finding => ({
  ...at(form, r, variable, m),
  usubjid: s.u,
});
const onc = (s: CdashSubject, form: string, variable: string | null, value: unknown, m: string) =>
  on(form, s.u, variable, value, m);

/** Every non-empty text date of a subject's records, from the shared index. */
const dates = (ctx: Context, s: CdashSubject) =>
  ctx
    .cdashDates(s)
    .filter((c) => typeof c.v === 'string')
    .map((c) => ({ form: c.dataset, r: c.r, k: c.k, v: c.v as string, d: c.days }));

/** Whether a form always needs this date: every date field except an AE or subsequent-therapy
 * end (still ongoing), and the AE / prior-therapy dates when the form says there was none. */
function dateNeeded(form: string, field: string, r: Row): boolean {
  if (form === 'F13') return r['AEYN'] === 'Y' && field !== 'AEENDAT';
  if (form === 'F14' && (field === 'CMSTDAT' || field === 'CMENDAT')) return r['CMYN'] === 'Y';
  return !(form === 'F15' && field === 'CMENDAT');
}

/** Per scan visit of one subject: target diameters, non-target states, new lesions, responses. */
function scans(s: CdashSubject) {
  const tu = s.rows('F09');
  const targetIds = tu.filter((r) => r['TUORRES'] === 'TARGET').map((r) => r['TULNKID'] as string);
  const ntIds = tu.filter((r) => r['TUORRES'] === 'NON-TARGET').map((r) => r['TULNKID'] as string);
  const visits = new Map<string, { date: number; tr: Row[]; rs: Row[]; tu: Row[] }>();
  let readable = true;
  const visitOf = (r: Row) => {
    const v = r['VISIT'] as string;
    let x = visits.get(v);
    if (!x) {
      const d = crfDays(r['VISDAT']);
      if (d === null) readable = false;
      visits.set(v, (x = { date: d ?? 0, tr: [], rs: [], tu: [] }));
    }
    return x;
  };
  for (const r of s.rows('F10')) visitOf(r).tr.push(r);
  for (const r of s.rows('F11')) visitOf(r).rs.push(r);
  for (const r of tu) visitOf(r).tu.push(r);
  const list = [...visits.entries()]
    .map(([visit, x]) => ({ visit, ...x }))
    .sort((a, b) => a.date - b.date);
  return { targetIds, ntIds, list, readable };
}

const UNIQUE_KEYS: Record<string, string[]> = {
  F01: [],
  F02: [],
  F05: [],
  F06: [],
  F08: [],
  F14: [],
  F16: [],
  F17: [],
  F19: [],
  F04: ['MHTERM'],
  F07: ['GFSYM', 'GFTEST'],
  F09: ['VISIT', 'TULNKID'],
  F10: ['VISIT', 'TRLNKID'],
  F11: ['VISIT', 'RSTEST'],
  F12: ['VISIT', 'EXTRT'],
  F15: ['CMSCAT'],
  F18: ['VISIT'],
  F20: ['GFSYM', 'GFTEST', 'GFTSTDTL'],
  F21: ['LBTEST'],
};

/** Allowed values by field name, or by "form.field" where one form differs (that key wins). */
const ALLOWED: Readonly<Record<string, readonly (string | null)[]>> = {
  SEX: ['M', 'F'],
  RACE: ['ASIAN', 'BLACK OR AFRICAN AMERICAN', 'WHITE', 'OTHER', 'NOT REPORTED'],
  ETHNIC: ['HISPANIC OR LATINO', 'NOT HISPANIC OR LATINO', 'NOT REPORTED'],
  IEYN: ['Y', 'N'],
  IECAT: ['INCLUSION', 'EXCLUSION', null],
  IEORRES: ['Y', 'N', null],
  DSCAT: ['PROTOCOL MILESTONE', 'DISPOSITION EVENT'],
  DSSCAT: ['STUDY TREATMENT', 'STUDY PARTICIPATION'],
  DSDECOD: [
    'INFORMED CONSENT OBTAINED',
    'RANDOMIZED',
    'PROGRESSIVE DISEASE',
    'ADVERSE EVENT',
    'WITHDRAWAL BY SUBJECT',
    'PHYSICIAN DECISION',
    'DEATH',
    'LOST TO FOLLOW-UP',
    'SCREEN FAILURE',
  ],
  MHLOC: [
    'CECUM',
    'COLON, ASCENDING',
    'COLON, HEPATIC FLEXURE',
    'COLON, TRANSVERSE',
    'COLON, SPLENIC FLEXURE',
    'COLON, DESCENDING',
    'COLON, SIGMOID',
    'RECTOSIGMOID JUNCTION',
    'RECTUM',
  ],
  TULOC: ['LIVER', 'LUNG', 'PERITONEUM', 'LYMPH NODE', 'BONE', 'ADRENAL GLAND'],
  TUORRES: ['TARGET', 'NON-TARGET', 'NEW'],
  TUMETHOD: ['CT SCAN', 'MRI'],
  TUEVAL: ['INVESTIGATOR'],
  RSEVAL: ['INVESTIGATOR'],
  TRTEST: ['Longest Diameter', 'Tumor State'],
  TRORRESU: ['mm', null],
  TRSTAT: ['NOT DONE', null],
  EXDOSU: ['mg/kg', 'mg/m2', null],
  EXDOSFRM: ['INJECTION, SOLUTION'],
  EXROUTE: ['INTRAVENOUS'],
  EXDOSADJ: ['Y', 'N'],
  EXADJ: ['ADVERSE EVENT', 'OTHER', null],
  AEYN: ['Y', 'N'],
  AEONGO: ['Y', 'N', null],
  AESER: ['Y', 'N', null],
  AESDTH: ['Y', 'N', null],
  AEREL: ['RELATED', 'NOT RELATED', null],
  AETOXGR: ['1', '2', '3', '4', '5', null],
  AEACN: [
    'DOSE NOT CHANGED',
    'DOSE REDUCED',
    'DRUG INTERRUPTED',
    'DRUG WITHDRAWN',
    'NOT APPLICABLE',
    null,
  ],
  AEOUT: [
    'RECOVERED/RESOLVED',
    'RECOVERING/RESOLVING',
    'NOT RECOVERED/NOT RESOLVED',
    'RECOVERED/RESOLVED WITH SEQUELAE',
    'FATAL',
    null,
  ],
  CMYN: ['Y', 'N'],
  CMONGO: ['Y', 'N'],
  CMSCAT: ['LINE 2', 'LINE 3'],
  SSORRES: ['ALIVE', 'DEAD', 'UNKNOWN'],
  DDORRES: ['PROGRESSIVE DISEASE', 'ADVERSE EVENT', 'OTHER'],
  ARMCD: ['KVR', 'SOC'],
  CHEMOBB: ['FOLFOX', 'FOLFIRI'],
  BIOLOGIC: ['BEVACIZUMAB', 'CETUXIMAB', 'PANITUMUMAB'],
  STRATRAS: ['RAS WILD-TYPE', 'RAS MUTANT'],
  STRATSID: ['LEFT', 'RIGHT'],
  STRATECO: ['0', '1'],
  'F07.GFSYM': ['KRAS', 'NRAS', 'BRAF', null],
  'F07.GFORRES': ['DETECTED', 'NOT DETECTED', 'MSI-High', 'MSI-Stable'],
  'F20.GFSYM': PANEL.map((g) => g.symbol),
  'F20.GFTEST': ['Single Nucleotide Variation', 'Short Variation', 'Copy Number Amplification'],
  'F20.GFTSTDTL': ['DETECTION', 'PREDICTED AMINO ACID CHANGE'],
  // a detection result; a protein change is checked against PROTEIN_CHANGE below
  'F20.GFORRES': ['DETECTED', 'NOT DETECTED'],
  'F21.LBTEST': ['ORV-BM1 Serum Level'],
  'F21.LBORRESU': ['U/mL', null],
  'F21.LBSTAT': ['NOT DONE', null],
};
/** F20.GFORRES: a detection result, or a protein change in the one-letter short form. */
const PROTEIN_CHANGE = /^p\.([A-Z])(\d+)([A-Z]|\*|fs)$/;
const RS_RESULTS = ['CR', 'PR', 'SD', 'PD', 'NE', 'NON-CR/NON-PD', 'Y', 'N'];
const VISIT =
  /^(SCREENING|CYCLE [1-9]\d* DAY 1|WEEK [1-9]\d* TUMOR ASSESSMENT|END OF TREATMENT|SAFETY FOLLOW-UP|SURVIVAL FOLLOW-UP [1-9]\d*)$/;

export const CDASH_RULES: RuleDef[] = [
  rule(
    'CL-C001',
    'ERROR',
    'Every date field is a valid CRF date (DD-MON-YYYY, or UN-MON-YYYY when the day is unknown), and every date the form always needs is filled in.',
    ['data-spec §1', 'data-spec §3', 'data-spec §5.5 A04'],
    ['A04'],
    (_, ctx) =>
      perSubject(ctx.cdashSubjects(), (s, out) => {
        for (const x of dates(ctx, s))
          if (x.d === null) out.push(atc(s, x.form, x.r, x.k, `${x.form}.${x.k} invalid: ${x.v}`));
        for (const { dataset: form, r, k, v } of ctx.cdashDates(s)) {
          if (v !== null && typeof v !== 'string')
            out.push(atc(s, form, r, k, `${form}.${k} is not text`));
          if (v === null && dateNeeded(form, k, r))
            out.push(atc(s, form, r, k, `${form}.${k} is missing`));
        }
      }),
  ),
  rule(
    'CL-C002',
    'ERROR',
    'No CRF date is after the data cut-off, and the cut-off is the planned one.',
    ['study-design §4.2', 'data-spec §5.5 A04'],
    ['A04'],
    ({ cdash }, ctx) => [
      ...(cdash.meta.DCUTDT === DCUT_ISO
        ? []
        : [on(null, null, 'DCUTDT', cdash.meta.DCUTDT, `meta.DCUTDT is ${cdash.meta.DCUTDT}`)]),
      ...perSubject(ctx.cdashSubjects(), (s, out) => {
        for (const x of dates(ctx, s))
          if (x.d !== null && x.d > DCUT)
            out.push(atc(s, x.form, x.r, x.k, `${x.form}.${x.k} after DCUTDT: ${x.v}`));
      }),
    ],
  ),
  rule(
    'CL-C003',
    'ERROR',
    'The birth date (year, month and day) is given and valid, and no complete date is before it.',
    ['data-spec §5.5 A27'],
    ['A27'],
    (_, ctx) =>
      perSubject(ctx.cdashSubjects(), (s, out) => {
        const dm = s.rows('F01')[0];
        if (!dm) return; // CL-C004
        const birth = daysOf(Number(dm['BRTHYY']), Number(dm['BRTHMO']), Number(dm['BRTHDD']));
        // reported on the first part missing or not a whole number; for a date the calendar does
        // not have, on the month if it is not 1-12, else on the day
        const bad =
          ['BRTHYY', 'BRTHMO', 'BRTHDD'].find(
            (k) => dm[k] === null || !Number.isInteger(Number(dm[k])),
          ) ??
          (birth !== null
            ? null
            : Number(dm['BRTHMO']) >= 1 && Number(dm['BRTHMO']) <= 12
              ? 'BRTHDD'
              : 'BRTHMO');
        if (bad !== null || birth === null)
          return void out.push(
            atc(s, 'F01', dm, bad ?? 'BRTHDD', 'birth year / month / day missing or invalid'),
          );
        for (const x of dates(ctx, s))
          if (!x.v.startsWith('UN') && x.d !== null && x.d < birth)
            out.push(atc(s, x.form, x.r, x.k, `${x.form}.${x.k} before birth`));
      }),
  ),
  rule(
    'CL-C004',
    'ERROR',
    'Every record belongs to a subject with demographics (F01), and every subject has one F01, F02 and F03.',
    ['data-spec §3', 'data-spec §5.5 A01'],
    ['A01'],
    ({ cdash }, ctx) => {
      const out: Finding[] = [];
      const f = formsOf(cdash);
      const dm = new Set((f['F01'] ?? []).map(cdashKey));
      for (const s of ctx.cdashSubjects()) {
        if (!dm.has(s.key)) {
          for (const [form, rows] of s.forms)
            for (const r of rows)
              out.push(atc(s, form, r, 'SUBJID', `${form} record for unknown subject ${s.key}`));
          continue;
        }
        for (const form of ['F01', 'F02', 'F03'])
          if (form !== 'F03' ? s.rows(form).length !== 1 : s.rows(form).length < 1)
            out.push(
              onc(s, form, null, s.rows(form).length, `${form}: ${s.rows(form).length} records`),
            );
      }
      return out;
    },
  ),
  rule(
    'CL-C005',
    'ERROR',
    'Site and subject numbers have the planned form: site 101-148, a 4-digit subject number.',
    ['data-spec §1 SITEID SUBJID', 'data-spec §3 F01'],
    [],
    ({ cdash }, ctx) => {
      const out: Finding[] = [];
      const byKey = new Map(ctx.cdashSubjects().map((s) => [s.key, s]));
      for (const [form, rows] of Object.entries(formsOf(cdash)))
        for (const r of rows) {
          const site = Number(r['SITEID']);
          if (!(site >= 101 && site <= 148) || !/^\d{4}$/.test(String(r['SUBJID']))) {
            const s = byKey.get(cdashKey(r));
            const f = at(form, r, 'SITEID', `${form} bad identifiers ${cdashKey(r)}`);
            out.push(s ? { ...f, usubjid: s.u } : f);
          }
        }
      return out;
    },
  ),
  rule(
    'CL-C006',
    'ERROR',
    'Screen failures have only F01, F02, F03, F07 and one F17 that matches F03; randomized subjects met every criterion.',
    ['data-spec §3', 'data-spec §5.5 A19'],
    ['A19'],
    (_, ctx) =>
      perSubject(ctx.cdashSubjects(), (s, out) => {
        if (s.rand) {
          for (const r of s.rows('F03'))
            if (r['IEYN'] !== 'N')
              out.push(atc(s, 'F03', r, 'IEYN', 'randomized with a failed criterion'));
          return;
        }
        for (const [f, rows] of s.forms)
          if (!['F01', 'F02', 'F03', 'F07', 'F17'].includes(f))
            for (const r of rows) out.push(atc(s, f, r, null, `screen failure has ${f}`));
        const eos = s.rows('F17');
        if (
          eos.length !== 1 ||
          !['SCREEN FAILURE', 'WITHDRAWAL BY SUBJECT'].includes(eos[0]?.['DSDECOD'] as string)
        )
          out.push(
            onc(
              s,
              'F17',
              'DSDECOD',
              eos[0]?.['DSDECOD'],
              'screen failure without a single F17 SCREEN FAILURE / WITHDRAWAL',
            ),
          );
        const failed = s.rows('F03').some((r) => r['IEYN'] === 'Y');
        if (failed !== (eos[0]?.['DSDECOD'] === 'SCREEN FAILURE'))
          out.push(onc(s, 'F17', 'DSDECOD', eos[0]?.['DSDECOD'], 'F03 / F17 disagree'));
      }),
  ),
  rule(
    'CL-C007',
    'ERROR',
    'Dosing follows randomization: the first dose is 0-3 days after it, and each administration starts and ends on one day.',
    ['study-design §1.2', 'study-design §5', 'data-spec §5.5 A06'],
    ['A06'],
    (_, ctx) =>
      perSubject(ctx.cdashSubjects(), (s, out) => {
        if (s.firstDose === null) return;
        if (!s.rand) return void out.push(onc(s, 'F12', null, null, 'dosed but not randomized'));
        if (s.randDate === null) return;
        if (s.firstDose < s.randDate || s.firstDose > s.randDate + 3)
          out.push(
            onc(
              s,
              'F12',
              'EXSTDAT',
              null,
              `first dose ${s.firstDose - s.randDate} days after randomization`,
            ),
          );
        for (const r of s.rows('F12'))
          if (r['EXSTDAT'] !== r['EXENDAT'])
            out.push(atc(s, 'F12', r, 'EXENDAT', 'EX start != end'));
      }),
  ),
  rule(
    'CL-C008',
    'ERROR',
    'Each cycle gives exactly the agents of the arm, the chemotherapy backbone and the biologic assigned at randomization.',
    ['study-design §1', 'data-spec §3 F08 F12', 'data-spec §5.5 A32'],
    ['A32'],
    (_, ctx) =>
      perSubject(ctx.cdashSubjects(), (s, out) => {
        if (!s.rand || s.firstDose === null) return;
        const expected = new Set<unknown>([
          ...(s.rand['ARMCD'] === 'KVR' ? ['KVR-3318'] : []),
          s.rand['CHEMOBB'],
          s.rand['BIOLOGIC'],
        ]);
        const byCycle = new Map<string, Row[]>();
        for (const r of s.rows('F12')) {
          const l = byCycle.get(r['VISIT'] as string) ?? [];
          l.push(r);
          byCycle.set(r['VISIT'] as string, l);
        }
        for (const [v, rows] of byCycle) {
          const set = new Set(rows.map((r) => r['EXTRT']));
          if (set.size !== expected.size || [...set].some((x) => !expected.has(x))) {
            const odd = rows.find((r) => !expected.has(r['EXTRT']));
            const m = `${v} agents ${[...set].join('+')}`;
            out.push(odd ? atc(s, 'F12', odd, 'EXTRT', m) : onc(s, 'F12', 'VISIT', v, m));
          }
        }
      }),
  ),
  rule(
    'CL-C009',
    'WARNING',
    'Cycles are 14 days apart, within the allowed delay (8-20 days between doses); a longer gap is a delay of whole cycles after an interruption: an AE with action DRUG INTERRUPTED starts on or after the earlier dose and before the later one, and the gap less 14 days per skipped cycle is 8-20 days.',
    ['study-design §1.2', 'data-spec §3 F12'],
    [],
    (_, ctx) =>
      perSubject(ctx.cdashSubjects(), (s, out) => {
        const days = [...new Set(s.doses)];
        const interruptions = s
          .rows('F13')
          .filter((r) => r['AEACN'] === 'DRUG INTERRUPTED')
          .map((r) => crfDays(r['AESTDAT']))
          .filter((d): d is number => d !== null);
        for (let i = 1; i < days.length; i += 1) {
          const prev = days[i - 1] as number;
          const next = days[i] as number;
          const gap = next - prev;
          if (gap >= 8 && gap <= 20) continue;
          // m >= 1 skipped cycles of 14 days leave 8-20 days
          let wholeCycles = false;
          for (let m = 1; gap - 14 * m >= 8; m += 1) if (gap - 14 * m <= 20) wholeCycles = true;
          const delayed = wholeCycles && interruptions.some((d) => d >= prev && d < next);
          if (!delayed) out.push(onc(s, 'F12', 'EXSTDAT', gap, `cycle gap ${gap}`));
        }
      }),
  ),
  rule(
    'CL-C010',
    'ERROR',
    'The biologic follows the rule: anti-EGFR exactly when RAS and BRAF are wild-type and the primary is left-sided (source data).',
    ['study-design §1', 'study-design §5.1', 'study-design §7 item 21', 'data-spec §5.5 A32'],
    ['A32'],
    (_, ctx) =>
      perSubject(ctx.cdashSubjects(), (s, out) => {
        if (!s.rand) return;
        const gf = s.rows('F07');
        const det = (g: string) => gf.some((r) => r['GFSYM'] === g && r['GFORRES'] === 'DETECTED');
        const right = RIGHT.has(s.rows('F04')[0]?.['MHLOC'] as string);
        const egfr = !det('KRAS') && !det('NRAS') && !det('BRAF') && !right;
        if (egfr !== (s.rand['BIOLOGIC'] !== 'BEVACIZUMAB'))
          out.push(
            atc(
              s,
              'F08',
              s.rand,
              'BIOLOGIC',
              `biologic ${String(s.rand['BIOLOGIC'])} breaks the rule`,
            ),
          );
      }),
  ),
  rule(
    'CL-C011',
    'ERROR',
    'Biomarkers: BRAF only with RAS wild-type, never KRAS and NRAS together; randomized subjects are MSS with all four results.',
    ['study-design §1.1', 'study-design §5.1', 'data-spec §5.5 A18'],
    ['A18'],
    (_, ctx) =>
      perSubject(ctx.cdashSubjects(), (s, out) => {
        const gf = s.rows('F07');
        const det = (g: string) => gf.some((r) => r['GFSYM'] === g && r['GFORRES'] === 'DETECTED');
        if (det('BRAF') && (det('KRAS') || det('NRAS')))
          out.push(onc(s, 'F07', 'GFORRES', 'DETECTED', 'BRAF with RAS mutation'));
        if (det('KRAS') && det('NRAS'))
          out.push(onc(s, 'F07', 'GFORRES', 'DETECTED', 'KRAS and NRAS both mutated'));
        if (s.rand) {
          if (gf.length !== 4)
            out.push(onc(s, 'F07', null, gf.length, 'randomized without the 4 GF results'));
          if (!gf.some((r) => r['GFORRES'] === 'MSI-Stable'))
            out.push(onc(s, 'F07', 'GFORRES', null, 'randomized but not MSS'));
        }
      }),
  ),
  rule(
    'CL-C012',
    'WARNING',
    'The strata entered at randomization agree with the source data for at least 97% of randomized subjects.',
    ['study-design §1', 'study-design §7 item 14', 'data-spec §5.5 A17'],
    ['A17'],
    (_, ctx) => {
      const subjects = ctx.cdashSubjects().filter((s) => s.rand);
      const bad = subjects.filter((s) => {
        const gf = s.rows('F07');
        const det = (g: string) => gf.some((r) => r['GFSYM'] === g && r['GFORRES'] === 'DETECTED');
        const ras = det('KRAS') || det('NRAS') ? 'RAS MUTANT' : 'RAS WILD-TYPE';
        const side = RIGHT.has(s.rows('F04')[0]?.['MHLOC'] as string) ? 'RIGHT' : 'LEFT';
        const e = s.rows('F06')[0]?.['RSORRES'];
        const ecog = typeof e === 'string' && e.startsWith('Fully') ? '0' : '1';
        const r = s.rand as Row;
        return r['STRATRAS'] !== ras || r['STRATSID'] !== side || r['STRATECO'] !== ecog;
      });
      return subjects.length === 0 || bad.length / subjects.length > 0.03
        ? [
            on(
              'F08',
              null,
              null,
              bad.length,
              `${bad.length} of ${subjects.length} mis-stratified (> 3%)`,
            ),
          ]
        : [];
    },
  ),
  rule(
    'CL-C013',
    'ERROR',
    'No dose after death or after the end-of-treatment date; an end-of-treatment form only for treated subjects.',
    ['data-spec §5.5 A21', 'data-spec §5.5 A22'],
    ['A21', 'A22'],
    (_, ctx) =>
      perSubject(ctx.cdashSubjects(), (s, out) => {
        if (s.lastDose === null) {
          for (const r of s.rows('F16')) out.push(atc(s, 'F16', r, null, 'F16 without treatment'));
          return;
        }
        const eot = s.rows('F16')[0];
        const e = eot ? crfDays(eot['DSSTDAT']) : null;
        for (const r of s.rows('F12')) {
          const d = crfDays(r['EXSTDAT']);
          if (d === null) continue;
          if (s.death !== null && d > s.death)
            out.push(atc(s, 'F12', r, 'EXSTDAT', 'dose after death'));
          if (e !== null && d > e) out.push(atc(s, 'F12', r, 'EXSTDAT', 'dose after EOT'));
        }
      }),
  ),
  rule(
    'CL-C014',
    'ERROR',
    'Nothing is dated after death; no scan on or after the death date.',
    ['data-spec §5.5 A09'],
    ['A09'],
    (_, ctx) =>
      perSubject(ctx.cdashSubjects(), (s, out) => {
        if (s.death === null) return;
        const death = s.death;
        for (const x of dates(ctx, s))
          if (!x.v.startsWith('UN') && x.d !== null && x.d > death)
            out.push(atc(s, x.form, x.r, x.k, `${x.form}.${x.k} after death`));
        for (const f of ['F10', 'F11'])
          for (const r of s.rows(f)) {
            const d = crfDays(r['VISDAT']);
            if (d !== null && d === death)
              out.push(atc(s, f, r, 'VISDAT', 'scan on the death date'));
          }
      }),
  ),
  rule(
    'CL-C015',
    'ERROR',
    'Death is consistent across the death form, end of study and survival status.',
    ['data-spec §5.5 A08', 'data-spec §5.5 A24'],
    ['A08', 'A24'],
    (_, ctx) =>
      perSubject(ctx.cdashSubjects(), (s, out) => {
        const eosDeath = s.rows('F17').find((r) => r['DSDECOD'] === 'DEATH');
        const hasDd = s.rows('F19').length > 0;
        if (hasDd !== !!eosDeath)
          out.push(onc(s, 'F17', 'DSDECOD', null, 'DD and EOS DEATH disagree'));
        const ed = eosDeath ? crfDays(eosDeath['DSSTDAT']) : null;
        if (eosDeath && s.death !== null && ed !== null && ed !== s.death)
          out.push(atc(s, 'F17', eosDeath, 'DSSTDAT', 'EOS DEATH date != DTHDAT'));
        for (const r of s.rows('F18')) {
          const d = crfDays(r['SSDAT']);
          if (d === null) continue;
          if (r['SSORRES'] === 'DEAD' && (!hasDd || (s.death !== null && d !== s.death)))
            out.push(atc(s, 'F18', r, 'SSORRES', 'SS DEAD without matching death'));
          if (r['SSORRES'] === 'ALIVE' && s.death !== null && d >= s.death)
            out.push(atc(s, 'F18', r, 'SSORRES', 'ALIVE on/after death'));
        }
        for (const r of s.rows('F19').slice(1))
          out.push(atc(s, 'F19', r, null, 'more than one DD record'));
      }),
  ),
  rule(
    'CL-C016',
    'ERROR',
    'Adverse events: treated subjects only; start between the first dose and 30 days after the last; end on or after start; FATAL, AESDTH = Y and grade 5 go together and end on the death date.',
    ['data-spec §3 F13', 'study-design §1.2', 'data-spec §5.5 A10'],
    ['A10'],
    (_, ctx) =>
      perSubject(ctx.cdashSubjects(), (s, out) => {
        if (s.firstDose === null)
          for (const r of s.rows('F13'))
            out.push(atc(s, 'F13', r, null, 'AE form without treatment'));
        for (const r of s.rows('F13').filter((x) => x['AEYN'] === 'Y')) {
          const st = crfDays(r['AESTDAT']);
          const en = crfDays(r['AEENDAT']);
          if (st !== null && s.firstDose !== null && st < s.firstDose)
            out.push(atc(s, 'F13', r, 'AESTDAT', 'AE before first dose'));
          if (st !== null && s.lastDose !== null && st > s.lastDose + 30)
            out.push(atc(s, 'F13', r, 'AESTDAT', 'AE after the TEAE window'));
          if (en !== null && st !== null && en < st)
            out.push(atc(s, 'F13', r, 'AEENDAT', 'AE ends before it starts'));
          if ((r['AEONGO'] === 'Y') !== (r['AEENDAT'] === null))
            out.push(atc(s, 'F13', r, 'AEONGO', 'AEONGO / AEENDAT disagree'));
          const fatal = r['AEOUT'] === 'FATAL';
          if (fatal !== (r['AESDTH'] === 'Y') || fatal !== (r['AETOXGR'] === '5'))
            out.push(atc(s, 'F13', r, 'AEOUT', 'FATAL / AESDTH / grade 5 disagree'));
          if (fatal && (s.death === null || en !== s.death))
            out.push(atc(s, 'F13', r, 'AEENDAT', 'fatal AE does not end on the death date'));
        }
      }),
  ),
  rule(
    'CL-C017',
    'ERROR',
    'The cause of death is ADVERSE EVENT exactly when an AE is fatal.',
    ['data-spec §5.5 A23'],
    ['A23'],
    (_, ctx) =>
      perSubject(ctx.cdashSubjects(), (s, out) => {
        const fatal = s.rows('F13').some((r) => r['AEOUT'] === 'FATAL');
        const dd = s.rows('F19')[0];
        const cause = dd?.['DDORRES'];
        if ((cause === 'ADVERSE EVENT') !== fatal)
          out.push(
            dd
              ? atc(s, 'F19', dd, 'DDORRES', `cause ${String(cause)} vs fatal AE ${fatal}`)
              : onc(s, 'F19', 'DDORRES', null, `cause ${String(cause)} vs fatal AE ${fatal}`),
          );
      }),
  ),
  rule(
    'CL-C018',
    'ERROR',
    'Treatment stopped for an AE has an AE with DRUG WITHDRAWN, and nothing is given after a DRUG WITHDRAWN AE starts.',
    ['data-spec §5.5 A26'],
    ['A26'],
    (_, ctx) =>
      perSubject(ctx.cdashSubjects(), (s, out) => {
        const withdrawn = s.rows('F13').filter((r) => r['AEACN'] === 'DRUG WITHDRAWN');
        const eot = s.rows('F16')[0];
        if (eot?.['DSDECOD'] === 'ADVERSE EVENT' && withdrawn.length === 0)
          out.push(atc(s, 'F16', eot, 'DSDECOD', 'EOT AE without DRUG WITHDRAWN'));
        for (const r of withdrawn) {
          const st = crfDays(r['AESTDAT']);
          if (st !== null && s.lastDose !== null && s.lastDose >= st + 1)
            out.push(atc(s, 'F13', r, 'AEACN', 'dosed after DRUG WITHDRAWN'));
        }
      }),
  ),
  rule(
    'CL-C019',
    'ERROR',
    'The investigator response equals RECIST 1.1 applied to the tumour measurements at every scan.',
    ['data-spec §5.3', 'data-spec §5.5 A12'],
    ['A12'],
    (_, ctx) =>
      perSubject(ctx.cdashSubjects(), (s, out) => {
        if (!s.rand) return;
        const { targetIds, ntIds, list, readable } = scans(s);
        if (!readable) return; // CL-C001
        const base = list.find((x) => x.visit === 'SCREENING');
        if (!base) return void out.push(onc(s, 'F10', 'VISIT', 'SCREENING', 'no baseline scan'));
        const mm = (x: { tr: Row[] }, id: string) => {
          const r = x.tr.find((t) => t['TRLNKID'] === id);
          return r && r['TRORRES'] !== null ? Number(r['TRORRES']) : null;
        };
        const baseline = targetIds.reduce((a, id) => a + (mm(base, id) ?? 0), 0);
        let nadir = baseline;
        for (const x of list) {
          if (x.visit === 'SCREENING') continue;
          const t = targetIds.map((id) => mm(x, id));
          const nt = ntIds.map(
            (id) => x.tr.find((r) => r['TRLNKID'] === id)?.['TRORRES'] as string,
          );
          const isNew = x.tu.some((r) => r['TUORRES'] === 'NEW');
          const exp = recist(t, baseline, nadir, nt, isNew);
          for (const [test, w] of [
            ['Target Response', exp.target],
            ['Non-target Response', exp.nonTarget],
            ['New Lesion Indicator', isNew ? 'Y' : 'N'],
            ['Overall Response', exp.overall],
          ] as const) {
            const r = x.rs.find((y) => y['RSTEST'] === test);
            const got = r?.['RSORRES'] ?? null;
            if (got === w) continue;
            const m = `${x.visit} ${test} ${String(got)} != ${String(w)}`;
            out.push(r ? atc(s, 'F11', r, 'RSORRES', m) : onc(s, 'F11', 'RSTEST', test, m));
          }
          if (!t.some((v) => v === null))
            nadir = Math.min(
              nadir,
              (t as number[]).reduce((a, b) => a + b, 0),
            );
        }
      }),
  ),
  rule(
    'CL-C020',
    'ERROR',
    'The best overall response agrees with the % change in tumour size (CR = -100%, PR <= -30%; -100% or <= -30% at a non-PD scan means CR or PR).',
    ['data-spec §5.3', 'data-spec §5.5 A11'],
    ['A11'],
    (_, ctx) =>
      perSubject(ctx.cdashSubjects(), (s, out) => {
        if (!s.rand || s.randDate === null) return;
        const { targetIds, list, readable } = scans(s);
        if (!readable) return;
        const sumAt = (x: { tr: Row[] }) => {
          const v = targetIds.map(
            (id) => x.tr.find((r) => r['TRLNKID'] === id)?.['TRORRES'] ?? null,
          );
          return v.some((y) => y === null) ? null : v.reduce<number>((a, b) => a + Number(b), 0);
        };
        const b0 = list.find((x) => x.visit === 'SCREENING');
        const base = b0 ? sumAt(b0) : null;
        if (base === null || base === 0) return;
        const l2 = s.rows('F15').find((r) => r['CMSCAT'] === 'LINE 2');
        const nact = l2 ? crfDays(l2['CMSTDAT']) : null;
        const ovr = list
          .filter((x) => x.visit !== 'SCREENING')
          .map((x) => ({
            date: x.date,
            res: x.rs.find((r) => r['RSTEST'] === 'Overall Response')?.['RSORRES'] as string,
            sum: sumAt(x),
          }));
        const bor = bestOverallResponse(ovr, s.randDate, nact);
        const pd = ovr.find((o) => o.res === 'PD')?.date ?? Infinity;
        const lim = Math.min(pd, nact === null ? Infinity : nact);
        const pchg = ovr
          .filter((o) => o.sum !== null && o.date <= lim)
          .map((o) => ({ ...o, p: (100 * ((o.sum as number) - base)) / base }));
        const best = pchg.length ? Math.min(...pchg.map((o) => o.p)) : null;
        const f = (m: string) => onc(s, 'F11', 'RSORRES', bor, m);
        if (bor === 'CR' && best !== -100) out.push(f(`CR with best change ${best}`));
        if (bor === 'PR' && (best === null || best > -30))
          out.push(f(`PR with best change ${best}`));
        if (best === -100 && !['CR', 'PR'].includes(bor)) out.push(f(`-100% with BOR ${bor}`));
        if (pchg.some((o) => o.p <= -30 && o.res !== 'PD') && !['CR', 'PR'].includes(bor))
          out.push(f(`<= -30% at a non-PD scan with BOR ${bor}`));
      }),
  ),
  rule(
    'CL-C021',
    'WARNING',
    'Scan schedule: baseline within 28 days before randomization, then on the planned day +- 7, none before the first dose and none after PD.',
    ['study-design §1.2', 'data-spec §5.5 A28'],
    ['A28'],
    (_, ctx) =>
      perSubject(ctx.cdashSubjects(), (s, out) => {
        if (!s.rand || s.randDate === null) return;
        const rand = s.randDate;
        const { list, readable } = scans(s);
        if (!readable) return;
        const base = list.find((x) => x.visit === 'SCREENING');
        if (!base || base.date >= rand || base.date < rand - 28)
          out.push(onc(s, 'F10', 'VISDAT', null, 'baseline scan not in day -28..-1'));
        let pdSeen = false;
        for (const x of list) {
          if (x.visit === 'SCREENING') continue;
          if (pdSeen) out.push(onc(s, 'F10', 'VISIT', x.visit, 'scan after PD'));
          const w = Number(/^WEEK (\d+) TUMOR ASSESSMENT$/.exec(x.visit)?.[1]);
          const day = x.date - rand + 1;
          if (!(Math.abs(day - 7 * w) <= 7))
            out.push(onc(s, 'F10', 'VISIT', x.visit, `${x.visit} on study day ${day}`));
          if (s.firstDose !== null && x.date < s.firstDose)
            out.push(onc(s, 'F10', 'VISIT', x.visit, 'scan between randomization and first dose'));
          if (x.rs.some((r) => r['RSTEST'] === 'Overall Response' && r['RSORRES'] === 'PD'))
            pdSeen = true;
        }
      }),
  ),
  rule(
    'CL-C022',
    'ERROR',
    'Subsequent therapy: start after the last dose, end on or after start; LINE 3 only after LINE 2 has ended.',
    ['data-spec §3 F15', 'data-spec §5.5 A15', 'data-spec §5.5 A31'],
    ['A15', 'A31'],
    (_, ctx) =>
      perSubject(ctx.cdashSubjects(), (s, out) => {
        const lines = s.rows('F15');
        const l2 = lines.find((r) => r['CMSCAT'] === 'LINE 2');
        const l3 = lines.find((r) => r['CMSCAT'] === 'LINE 3');
        for (const r of lines) {
          if ((r['CMONGO'] === 'Y') !== (r['CMENDAT'] === null))
            out.push(atc(s, 'F15', r, 'CMONGO', 'CMONGO / CMENDAT disagree'));
          const en = crfDays(r['CMENDAT']);
          const st = crfDays(r['CMSTDAT']);
          if (en !== null && st !== null && en < st)
            out.push(atc(s, 'F15', r, 'CMENDAT', 'CM ends before it starts'));
        }
        if (l3 && !l2) out.push(atc(s, 'F15', l3, 'CMSCAT', 'line 3 without line 2'));
        if (!l2) return;
        const start = crfDays(l2['CMSTDAT']);
        if (start !== null && start <= (s.lastDose ?? s.randDate ?? -Infinity))
          out.push(atc(s, 'F15', l2, 'CMSTDAT', 'line 2 before end of study treatment'));
        if (l3) {
          const e2 = crfDays(l2['CMENDAT']);
          const s3 = crfDays(l3['CMSTDAT']);
          if (s3 !== null && (e2 === null || s3 <= e2))
            out.push(atc(s, 'F15', l3, 'CMSTDAT', 'line 3 does not follow the end of line 2'));
        }
      }),
  ),
  rule(
    'CL-C023',
    'WARNING',
    'At most 10% of randomized subjects start subsequent therapy before progression (each patient is drawn with probability 6%; in the published dataset 3.6% of randomized subjects start it; the same limit as the ADaM rule).',
    ['study-design §5.2', 'data-spec §5.5 A15'],
    ['A15'],
    (_, ctx) => {
      let beforePd = 0;
      const subjects = ctx.cdashSubjects();
      for (const s of subjects) {
        const l2 = s.rows('F15').find((r) => r['CMSCAT'] === 'LINE 2');
        if (!l2) continue;
        const start = crfDays(l2['CMSTDAT']);
        const pd = s
          .rows('F11')
          .find((r) => r['RSTEST'] === 'Overall Response' && r['RSORRES'] === 'PD');
        const pdd = pd ? crfDays(pd['VISDAT']) : null;
        if (pdd === null || (start !== null && start < pdd)) beforePd += 1;
      }
      const itt = subjects.filter((s) => s.rand).length;
      return itt === 0 || beforePd / itt > 0.1
        ? [
            on(
              'F15',
              null,
              'CMSTDAT',
              beforePd,
              `new therapy before PD in ${beforePd} of ${itt} (> 10%)`,
            ),
          ]
        : [];
    },
  ),
  rule(
    'CL-C024',
    'ERROR',
    'Disposition: nothing is dated after the end of study; lost to follow-up only after two failed contacts; survival contacts only from the end of treatment on.',
    ['data-spec §3 F16 F17 F18', 'data-spec §5.5 A25', 'data-spec §5.5 A29'],
    ['A25', 'A29'],
    (_, ctx) =>
      perSubject(ctx.cdashSubjects(), (s, out) => {
        const eos = s.rows('F17')[0];
        const ss = s.rows('F18');
        const end = eos ? crfDays(eos['DSSTDAT']) : null;
        if (end !== null)
          for (const x of dates(ctx, s))
            if (!x.v.startsWith('UN') && x.d !== null && x.d > end)
              out.push(atc(s, x.form, x.r, x.k, `${x.form}.${x.k} after end of study`));
        if (eos?.['DSDECOD'] === 'LOST TO FOLLOW-UP') {
          // Declared lost only after two failed contact attempts in a row.
          const lastTwo = ss.slice(-2);
          if (lastTwo.length < 2 || lastTwo.some((r) => r['SSORRES'] !== 'UNKNOWN'))
            out.push(atc(s, 'F17', eos, 'DSDECOD', 'LTFU without two failed contacts'));
        }
        const eot = s.rows('F16')[0];
        const first = ss[0];
        // A contact on the EOT date itself is allowed: it is the SS = DEAD record of a subject
        // who died on the day treatment ended (the DEAD record is dated on the death).
        if (first) {
          const d = crfDays(first['SSDAT']);
          const e = eot ? crfDays(eot['DSSTDAT']) : null;
          if (!eot || (d !== null && e !== null && d < e))
            out.push(atc(s, 'F18', first, 'SSDAT', 'survival contact before EOT'));
        }
      }),
  ),
  rule(
    'CL-C025',
    'ERROR',
    'History: the stage at diagnosis is a stage group; synchronous stage IV has one diagnosis date; adjuvant therapy ended more than 6 months before recurrence and only for metachronous disease.',
    ['study-design §1.1', 'data-spec §3 F04 F05 F14'],
    [],
    (_, ctx) =>
      perSubject(ctx.cdashSubjects(), (s, out) => {
        if (!s.rand) return;
        const [init, met] = s.rows('F04');
        const stage = s.rows('F05')[0]?.['RSORRES'];
        if (!init || !met)
          return void out.push(onc(s, 'F04', null, s.rows('F04').length, 'needs 2 MH records'));
        if (typeof stage !== 'string' || !/^STAGE (I|II|III|IV)[A-C]?$/.test(stage))
          out.push(
            onc(
              s,
              'F05',
              'RSORRES',
              stage,
              'stage at initial diagnosis missing or not a stage group',
            ),
          );
        const stageIV = typeof stage === 'string' && stage.startsWith('STAGE IV');
        if (stageIV && init['MHSTDAT'] !== met['MHSTDAT'])
          out.push(atc(s, 'F04', met, 'MHSTDAT', 'stage IV with two diagnosis dates'));
        const adj = s.rows('F14').find((r) => r['CMYN'] === 'Y');
        if (adj) {
          const endTxt = adj['CMENDAT'];
          const end =
            typeof endTxt === 'string'
              ? crfDays(endTxt.startsWith('UN') ? `28${endTxt.slice(2)}` : endTxt)
              : null;
          const rec = crfDays(met['MHSTDAT']);
          // Completed > 6 months (183 days) before recurrence (study-design §1.1). The end is
          // usually a month only, read here as the 28th, so up to 31 days of that month are
          // given the benefit of the doubt.
          if (end !== null && rec !== null && end > rec - 183 + 31)
            out.push(atc(s, 'F14', adj, 'CMENDAT', 'adjuvant too close to recurrence'));
          if (stageIV)
            out.push(atc(s, 'F14', adj, 'CMYN', 'adjuvant therapy with synchronous disease'));
        }
      }),
  ),
  rule(
    'CL-C026',
    'WARNING',
    'The safety follow-up is 30 (+7) days after the last dose.',
    ['study-design §1.2'],
    [],
    (_, ctx) =>
      perSubject(ctx.cdashSubjects(), (s, out) => {
        for (const r of s.rows('F18')) {
          if (r['VISIT'] !== 'SAFETY FOLLOW-UP') continue;
          const d = crfDays(r['SSDAT']);
          const gap = s.lastDose === null || d === null ? null : d - s.lastDose;
          if (gap === null || gap < 30 || gap > 37)
            out.push(atc(s, 'F18', r, 'SSDAT', `safety follow-up ${gap} days after last dose`));
        }
      }),
  ),
  rule(
    'CL-C027',
    'WARNING',
    'Survival follow-up is every 12 weeks (+- 7 days) after the end of treatment, numbered in order.',
    ['study-design §1.2'],
    [],
    (_, ctx) =>
      perSubject(ctx.cdashSubjects(), (s, out) => {
        const eot = s.rows('F16')[0];
        const ss = s.rows('F18').filter((r) => String(r['VISIT']).startsWith('SURVIVAL FOLLOW-UP'));
        if (ss.length === 0) return;
        const e = eot ? crfDays(eot['DSSTDAT']) : null;
        if (!eot) return void out.push(onc(s, 'F16', null, null, 'survival follow-up without EOT'));
        if (e === null) return;
        ss.forEach((r, i) => {
          const k = Number(String(r['VISIT']).slice('SURVIVAL FOLLOW-UP '.length));
          if (k !== i + 1)
            out.push(atc(s, 'F18', r, 'VISIT', `${String(r['VISIT'])} out of sequence`));
          const d = crfDays(r['SSDAT']);
          if (d === null) return;
          // Allowed off-schedule: the DEAD record (dated on the death), and the retry 28 days after a
          // failed contact that precedes a loss to follow-up.
          if (r['SSORRES'] === 'DEAD') return;
          const prev = ss[i - 1];
          const pd = prev ? crfDays(prev['SSDAT']) : null;
          if (
            r['SSORRES'] === 'UNKNOWN' &&
            prev?.['SSORRES'] === 'UNKNOWN' &&
            pd !== null &&
            d - pd === 28
          )
            return;
          if (Math.abs(d - e - 84 * k) > 7)
            out.push(atc(s, 'F18', r, 'SSDAT', `${String(r['VISIT'])} on day ${d - e} after EOT`));
        });
      }),
  ),
  rule(
    'CL-C028',
    'ERROR',
    'One record per subject, visit and item in every form.',
    ['data-spec §3', 'data-spec §5.5 A02'],
    ['A02'],
    ({ cdash }, ctx) => {
      const out: Finding[] = [];
      const study = cdash.meta.STUDYID;
      const f = formsOf(cdash);
      void ctx;
      for (const [form, fields] of Object.entries(UNIQUE_KEYS)) {
        const seen = new Set<string>();
        for (const r of f[form] ?? []) {
          const k = [cdashKey(r), ...fields.map((x) => String(r[x]))].join('|');
          if (seen.has(k))
            out.push({
              ...at(form, r, null, `${form} duplicate ${k}`),
              usubjid: `${study}-${cdashKey(r)}`,
            });
          seen.add(k);
        }
      }
      return out;
    },
  ),
  rule(
    'CL-C029',
    'ERROR',
    'Coded values are in the CT subset of data-spec §7 (or the sponsor lists of §3), and visit names follow the schedule.',
    ['data-spec §3', 'data-spec §7', 'data-spec §5.5 A05'],
    ['A05'],
    ({ cdash }) => {
      const out: Finding[] = [];
      const study = cdash.meta.STUDYID;
      for (const [form, rows] of Object.entries(formsOf(cdash)))
        for (const r of rows) {
          const u = `${study}-${cdashKey(r)}`;
          for (const [k, v] of Object.entries(r)) {
            const allowed = ALLOWED[`${form}.${k}`] ?? ALLOWED[k];
            const change = form === 'F20' && k === 'GFORRES' && PROTEIN_CHANGE.test(String(v));
            if (allowed && !change && !allowed.includes(v as string | null))
              out.push({ ...at(form, r, k, `${form}.${k} = ${String(v)}`), usubjid: u });
            if (k === 'VISIT' && !VISIT.test(String(v)))
              out.push({ ...at(form, r, k, `${form}.VISIT = ${String(v)}`), usubjid: u });
          }
          if (form === 'F11' && !RS_RESULTS.includes(r['RSORRES'] as string))
            out.push({
              ...at(form, r, 'RSORRES', `F11.RSORRES = ${String(r['RSORRES'])}`),
              usubjid: u,
            });
        }
      return out;
    },
  ),
  rule(
    'CL-C030',
    'ERROR',
    'The genomic panel (F20) agrees with the local test (F07): a KRAS, NRAS or BRAF variant DETECTED on F07 has exactly one protein change on F20 and a NOT DETECTED one has none; BRAF is p.V600E and KRAS / NRAS changes are at codon 12, 13, 61 or 146. Every other sequenced gene has one protein change exactly when it is DETECTED.',
    ['data-spec §3 F20', 'data-spec §5.5 A33'],
    ['A33'],
    (_, ctx) =>
      perSubject(ctx.cdashSubjects(), (s, out) => {
        const panel = s.rows('F20');
        if (panel.length === 0) return; // CL-C033
        const changes = (g: string) =>
          panel.filter((r) => r['GFSYM'] === g && r['GFTSTDTL'] === 'PREDICTED AMINO ACID CHANGE');
        for (const g of PANEL) {
          if (g.test === 'CPNUMAMP') continue;
          const det =
            g.test === 'SNV'
              ? s.rows('F07').find((r) => r['GFSYM'] === g.symbol)
              : panel.find((r) => r['GFSYM'] === g.symbol && r['GFTSTDTL'] === 'DETECTION');
          const want = det?.['GFORRES'] === 'DETECTED' ? 1 : 0;
          const got = changes(g.symbol);
          if (got.length !== want)
            out.push(
              onc(
                s,
                'F20',
                'GFSYM',
                g.symbol,
                `${g.symbol}: ${got.length} protein changes, ${want} expected`,
              ),
            );
          for (const r of got) {
            const m = PROTEIN_CHANGE.exec(String(r['GFORRES']));
            const codon = m ? Number(m[2]) : null;
            if (g.symbol === 'BRAF' && r['GFORRES'] !== 'p.V600E')
              out.push(atc(s, 'F20', r, 'GFORRES', `BRAF ${String(r['GFORRES'])} is not p.V600E`));
            if (
              (g.symbol === 'KRAS' || g.symbol === 'NRAS') &&
              ![12, 13, 61, 146].includes(codon ?? 0)
            )
              out.push(
                atc(
                  s,
                  'F20',
                  r,
                  'GFORRES',
                  `${g.symbol} ${String(r['GFORRES'])} not at codon 12, 13, 61 or 146`,
                ),
              );
          }
        }
      }),
  ),
  rule(
    'CL-C031',
    'ERROR',
    "Every protein change on F20 is written p.<reference residue><position><new residue, * or fs>; the position is within the gene's protein and the reference residue is the one of the panel table (spec/sdtm.json panel).",
    ['data-spec §3 F20', 'data-spec §5.5 A34'],
    ['A34'],
    (_, ctx) =>
      perSubject(ctx.cdashSubjects(), (s, out) => {
        for (const r of s.rows('F20')) {
          if (r['GFTSTDTL'] !== 'PREDICTED AMINO ACID CHANGE') continue;
          const v = String(r['GFORRES']);
          const m = PROTEIN_CHANGE.exec(v);
          const g = PANEL.find((x) => x.symbol === r['GFSYM']);
          if (!m || !g) {
            out.push(
              atc(s, 'F20', r, 'GFORRES', `${String(r['GFSYM'])} ${v}: not a protein change`),
            );
            continue;
          }
          const pos = Number(m[2]);
          if (pos < 1 || pos > g.length)
            out.push(atc(s, 'F20', r, 'GFORRES', `${g.symbol} ${v}: position beyond ${g.length}`));
          else if (g.residues[String(pos)] !== m[1])
            out.push(
              atc(
                s,
                'F20',
                r,
                'GFORRES',
                `${g.symbol} ${v}: reference residue is ${g.residues[String(pos)] ?? 'not in the panel table'}`,
              ),
            );
        }
      }),
  ),
  rule(
    'CL-C032',
    'WARNING',
    'An ERBB2 amplification occurs only in a tumour with KRAS, NRAS and BRAF all NOT DETECTED (F07).',
    ['data-spec §3 F20', 'data-spec §5.5 A35'],
    ['A35'],
    (_, ctx) =>
      perSubject(ctx.cdashSubjects(), (s, out) => {
        const amp = s
          .rows('F20')
          .find((r) => r['GFSYM'] === 'ERBB2' && r['GFORRES'] === 'DETECTED');
        if (!amp) return;
        const mutant = s
          .rows('F07')
          .filter((r) => r['GFORRES'] === 'DETECTED' && r['GFSYM'] !== null);
        if (mutant.length > 0)
          out.push(
            atc(
              s,
              'F20',
              amp,
              'GFORRES',
              `ERBB2 amplified with ${mutant.map((r) => String(r['GFSYM'])).join(', ')}`,
            ),
          );
      }),
  ),
  rule(
    'CL-C033',
    'ERROR',
    'Every randomized subject, and only a randomized one, has one F20 detection record for each gene the panel tests itself (the short-variant genes and the ERBB2 copy number) and one F21 record; the F21 result is a number above 0 in U/mL, or empty with LBSTAT = NOT DONE.',
    ['data-spec §3 F20', 'data-spec §3 F21', 'data-spec §5.5 A36'],
    ['A36'],
    (_, ctx) =>
      perSubject(ctx.cdashSubjects(), (s, out) => {
        const panel = s.rows('F20');
        const lb = s.rows('F21');
        if (s.rand === null) {
          if (panel.length > 0)
            out.push(onc(s, 'F20', null, null, 'panel for a subject not randomized'));
          if (lb.length > 0)
            out.push(onc(s, 'F21', null, null, 'ORV-BM1 for a subject not randomized'));
          return;
        }
        for (const g of PANEL) {
          if (g.test === 'SNV') continue;
          const n = panel.filter(
            (r) => r['GFSYM'] === g.symbol && r['GFTSTDTL'] === 'DETECTION',
          ).length;
          if (n !== 1)
            out.push(onc(s, 'F20', 'GFSYM', g.symbol, `${g.symbol}: ${n} detection records`));
        }
        if (lb.length !== 1)
          out.push(onc(s, 'F21', null, lb.length, `${lb.length} ORV-BM1 records`));
        for (const r of lb) {
          const v = r['LBORRES'];
          const valued = typeof v === 'string' && /^\d+(\.\d+)?$/.test(v) && Number(v) > 0;
          const notDone = v === null && r['LBSTAT'] === 'NOT DONE';
          if (!(valued && r['LBSTAT'] === null && r['LBORRESU'] === 'U/mL') && !notDone)
            out.push(atc(s, 'F21', r, 'LBORRES', `ORV-BM1 ${String(v)} / ${String(r['LBSTAT'])}`));
        }
      }),
  ),
];
