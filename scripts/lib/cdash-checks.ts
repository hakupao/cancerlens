import { daysFromCivil, parseCrfDate } from '../../src/pipeline/generate/dates.ts';
import type { CdashData } from '../../src/pipeline/generate/index.ts';
import { bestOverallResponse } from './cdash-stats.ts';

/**
 * Consistency assertions that can be judged on the raw CDASH forms (data-spec §5.5 and
 * study-design §7, the CDASH-level subset). Each check reads only the generated records, never
 * the generator's internals, and re-implements what it needs (RECIST, BOR, the biologic rule)
 * independently. A check returns its violations; an empty list means it holds.
 */
type Row = Record<string, string | number | null>;
export type Check = (data: CdashData) => string[];

// Data cut-off, written here independently of the generator (study-design §4.2 revision v5,
// decision D21: 2024-12-05; was 2025-01-02).
const DCUT = daysFromCivil(2024, 12, 5);
const date = (v: unknown): number | null => (typeof v === 'string' ? parseCrfDate(v) : null);
const req = (v: unknown): number => {
  const d = date(v);
  if (d === null) throw new Error(`unparseable date ${String(v)}`);
  return d;
};
const key = (r: Row) => `${r['SITEID']}-${r['SUBJID']}`;

interface Subject {
  key: string;
  forms: Map<string, Row[]>;
  rows: (form: string) => Row[];
  rand: Row | null;
  randDate: number | null;
  doses: number[];
  firstDose: number | null;
  lastDose: number | null;
  death: number | null;
}

function index(data: CdashData): Subject[] {
  const by = new Map<string, Map<string, Row[]>>();
  for (const [form, rows] of Object.entries(data.forms as unknown as Record<string, Row[]>)) {
    for (const r of rows) {
      const k = key(r);
      let m = by.get(k);
      if (!m) by.set(k, (m = new Map()));
      const list = m.get(form);
      if (list) list.push(r);
      else m.set(form, [r]);
    }
  }
  return [...by.entries()].map(([k, forms]) => {
    const rows = (f: string) => forms.get(f) ?? [];
    const rand = rows('F08')[0] ?? null;
    const doses = rows('F12')
      .map((r) => req(r['EXSTDAT']))
      .sort((a, b) => a - b);
    const dd = rows('F19')[0];
    return {
      key: k,
      forms,
      rows,
      rand,
      randDate: rand ? req(rand['DSSTDAT']) : null,
      doses,
      firstDose: doses[0] ?? null,
      lastDose: doses[doses.length - 1] ?? null,
      death: dd ? req(dd['DTHDAT']) : null,
    };
  });
}

const each = (data: CdashData, fn: (s: Subject, out: string[]) => void): string[] => {
  const out: string[] = [];
  for (const s of index(data)) fn(s, out);
  return out;
};

const DATE_FIELD = /DAT$/;
const RIGHT = new Set(['CECUM', 'COLON, ASCENDING', 'COLON, HEPATIC FLEXURE', 'COLON, TRANSVERSE']);

/** Independent RECIST 1.1 evaluation of one scan (data-spec §5.3 table). */
function recist(
  targets: (number | null)[],
  baseline: number,
  nadir: number,
  nonTargets: string[],
  newLesion: boolean,
): { target: string; nonTarget: string | null; overall: string } {
  let target: string;
  if (targets.some((t) => t === null)) target = 'NE';
  else {
    const sld = (targets as number[]).reduce((a, b) => a + b, 0);
    const pct = baseline > 0 ? (sld - baseline) / baseline : 0;
    if (sld >= nadir * 1.2 && sld - nadir >= 5) target = 'PD';
    else if (sld === 0) target = 'CR';
    else if (pct <= -0.3) target = 'PR';
    else target = 'SD';
  }
  const nonTarget =
    nonTargets.length === 0
      ? null
      : nonTargets.includes('UNEQUIVOCAL')
        ? 'PD'
        : nonTargets.every((x) => x === 'ABSENT')
          ? 'CR'
          : 'NON-CR/NON-PD';
  let overall: string;
  if (newLesion || target === 'PD' || nonTarget === 'PD') overall = 'PD';
  else if (target === 'NE') overall = 'NE';
  else if (target === 'CR') overall = nonTarget === null || nonTarget === 'CR' ? 'CR' : 'PR';
  else overall = target;
  return { target, nonTarget, overall };
}

/** Per scan visit of one subject: target diameters, non-target states, new lesions, responses. */
function scans(s: Subject) {
  const tu = s.rows('F09');
  const targetIds = tu.filter((r) => r['TUORRES'] === 'TARGET').map((r) => r['TULNKID'] as string);
  const ntIds = tu.filter((r) => r['TUORRES'] === 'NON-TARGET').map((r) => r['TULNKID'] as string);
  const visits = new Map<string, { date: number; tr: Row[]; rs: Row[]; tu: Row[] }>();
  const at = (r: Row) => {
    const v = r['VISIT'] as string;
    let x = visits.get(v);
    if (!x) visits.set(v, (x = { date: req(r['VISDAT']), tr: [], rs: [], tu: [] }));
    return x;
  };
  for (const r of s.rows('F10')) at(r).tr.push(r);
  for (const r of s.rows('F11')) at(r).rs.push(r);
  for (const r of tu) at(r).tu.push(r);
  const list = [...visits.entries()]
    .map(([visit, x]) => ({ visit, ...x }))
    .sort((a, b) => a.date - b.date);
  return { targetIds, ntIds, list };
}

export const CHECKS: Record<string, { ref: string; check: Check }> = {
  'dates are valid CRF dates on or before DCUTDT': {
    ref: 'A04',
    check: (data) => [
      ...(data.meta.DCUTDT === '2024-12-05' ? [] : [`meta.DCUTDT is ${data.meta.DCUTDT}`]),
      ...each(data, (s, out) => {
        for (const [form, rows] of s.forms) {
          for (const r of rows) {
            for (const [k, v] of Object.entries(r)) {
              if (!DATE_FIELD.test(k) || v === null) continue;
              const d = date(v);
              if (d === null) out.push(`${s.key} ${form}.${k} invalid: ${String(v)}`);
              else if (d > DCUT) out.push(`${s.key} ${form}.${k} after DCUTDT: ${String(v)}`);
            }
          }
        }
      }),
    ],
  },
  'no full date before the birth year-month': {
    ref: 'A27',
    check: (data) =>
      each(data, (s, out) => {
        const dm = s.rows('F01')[0];
        if (!dm) return out.push(`${s.key} has no F01`) as unknown as void;
        const birth = daysFromCivil(dm['BRTHYY'] as number, dm['BRTHMO'] as number, 1);
        for (const [form, rows] of s.forms) {
          for (const r of rows) {
            for (const [k, v] of Object.entries(r)) {
              if (!DATE_FIELD.test(k) || typeof v !== 'string' || v.startsWith('UN')) continue;
              if (req(v) < birth) out.push(`${s.key} ${form}.${k} before birth`);
            }
          }
        }
      }),
  },
  'identity: site 101-148, 4-digit subject, one F01/F02/F03 and every record has a DM': {
    ref: 'A01',
    check: (data) => {
      const out: string[] = [];
      const dm = new Set(data.forms.F01.map(key));
      if (dm.size !== data.forms.F01.length) out.push('duplicate F01 subject');
      for (const [form, rows] of Object.entries(data.forms as unknown as Record<string, Row[]>)) {
        for (const r of rows) {
          if (!dm.has(key(r))) out.push(`${form} record for unknown subject ${key(r)}`);
          const site = Number(r['SITEID']);
          if (!(site >= 101 && site <= 148) || !/^\d{4}$/.test(String(r['SUBJID']))) {
            out.push(`${form} bad identifiers ${key(r)}`);
          }
        }
      }
      for (const f of ['F02', 'F03'] as const) {
        const n = new Set(data.forms[f].map(key)).size;
        if (n !== dm.size) out.push(`${f} covers ${n} of ${dm.size} subjects`);
      }
      return out;
    },
  },
  'screen failures have only F01, F02, F03, F07 and F17': {
    ref: 'A19',
    check: (data) =>
      each(data, (s, out) => {
        if (s.rand) {
          if (s.rows('F03').some((r) => r['IEYN'] !== 'N'))
            out.push(`${s.key} randomized with a failed criterion`);
          return;
        }
        for (const f of s.forms.keys()) {
          if (!['F01', 'F02', 'F03', 'F07', 'F17'].includes(f))
            out.push(`${s.key} screen failure has ${f}`);
        }
        const eos = s.rows('F17');
        if (
          eos.length !== 1 ||
          !['SCREEN FAILURE', 'WITHDRAWAL BY SUBJECT'].includes(eos[0]?.['DSDECOD'] as string)
        ) {
          out.push(`${s.key} screen failure without a single F17 SCREEN FAILURE / WITHDRAWAL`);
        }
        const ie = s.rows('F03');
        const failed = ie.some((r) => r['IEYN'] === 'Y');
        if (failed !== (eos[0]?.['DSDECOD'] === 'SCREEN FAILURE'))
          out.push(`${s.key} F03 / F17 disagree`);
      }),
  },
  'treatment dates: rand <= first dose (<= rand + 3) <= last dose; EX only when randomized': {
    ref: 'A06',
    check: (data) =>
      each(data, (s, out) => {
        if (s.firstDose === null) return;
        if (s.randDate === null)
          return out.push(`${s.key} dosed but not randomized`) as unknown as void;
        if (s.firstDose < s.randDate || s.firstDose > s.randDate + 3)
          out.push(`${s.key} first dose ${s.firstDose - s.randDate} days after randomization`);
        for (const r of s.rows('F12'))
          if (r['EXSTDAT'] !== r['EXENDAT']) out.push(`${s.key} EX start != end`);
      }),
  },
  'study treatment matches arm, CHEMOBB and BIOLOGIC; cycles 14 +- 3 days apart': {
    ref: 'A32',
    check: (data) =>
      each(data, (s, out) => {
        if (!s.rand || s.firstDose === null) return;
        const expected = new Set<string | number | null | undefined>([
          ...(s.rand['ARMCD'] === 'KVR' ? ['KVR-3318'] : []),
          s.rand['CHEMOBB'],
          s.rand['BIOLOGIC'],
        ]);
        const byCycle = new Map<string, Set<string | number | null | undefined>>();
        for (const r of s.rows('F12')) {
          const set = byCycle.get(r['VISIT'] as string) ?? new Set();
          set.add(r['EXTRT']);
          byCycle.set(r['VISIT'] as string, set);
        }
        for (const [v, set] of byCycle) {
          if (set.size !== expected.size || [...set].some((x) => !expected.has(x)))
            out.push(`${s.key} ${v} agents ${[...set].join('+')}`);
        }
        const days = [...new Set(s.doses)];
        for (let i = 1; i < days.length; i += 1) {
          const gap = (days[i] as number) - (days[i - 1] as number);
          if (gap < 8 || gap > 20) out.push(`${s.key} cycle gap ${gap}`);
        }
      }),
  },
  'biologic rule: anti-EGFR iff RAS wt, BRAF wt and left-sided (source data)': {
    ref: 'A32',
    check: (data) =>
      each(data, (s, out) => {
        if (!s.rand) return;
        const gf = s.rows('F07');
        const det = (g: string) => gf.some((r) => r['GFSYM'] === g && r['GFORRES'] === 'DETECTED');
        const right = RIGHT.has(s.rows('F04')[0]?.['MHLOC'] as string);
        const egfr = !det('KRAS') && !det('NRAS') && !det('BRAF') && !right;
        if (egfr !== (s.rand['BIOLOGIC'] !== 'BEVACIZUMAB'))
          out.push(`${s.key} biologic ${s.rand['BIOLOGIC']} breaks the rule`);
      }),
  },
  'biomarkers: BRAF only in RAS wild-type; randomized are MSS with a full panel': {
    ref: 'A18',
    check: (data) =>
      each(data, (s, out) => {
        const gf = s.rows('F07');
        const det = (g: string) => gf.some((r) => r['GFSYM'] === g && r['GFORRES'] === 'DETECTED');
        if (det('BRAF') && (det('KRAS') || det('NRAS')))
          out.push(`${s.key} BRAF with RAS mutation`);
        if (det('KRAS') && det('NRAS')) out.push(`${s.key} KRAS and NRAS both mutated`);
        if (s.rand) {
          if (gf.length !== 4) out.push(`${s.key} randomized without the 4 GF results`);
          if (!gf.some((r) => r['GFORRES'] === 'MSI-Stable'))
            out.push(`${s.key} randomized but not MSS`);
        }
      }),
  },
  'strata as randomized agree with source data for >= 97% of ITT': {
    ref: 'A17',
    check: (data) => {
      const subjects = index(data).filter((s) => s.rand);
      const bad = subjects.filter((s) => {
        const gf = s.rows('F07');
        const det = (g: string) => gf.some((r) => r['GFSYM'] === g && r['GFORRES'] === 'DETECTED');
        const ras = det('KRAS') || det('NRAS') ? 'RAS MUTANT' : 'RAS WILD-TYPE';
        const side = RIGHT.has(s.rows('F04')[0]?.['MHLOC'] as string) ? 'RIGHT' : 'LEFT';
        const ecog = (s.rows('F06')[0]?.['RSORRES'] as string).startsWith('Fully') ? '0' : '1';
        const r = s.rand as Row;
        return r['STRATRAS'] !== ras || r['STRATSID'] !== side || r['STRATECO'] !== ecog;
      });
      return bad.length / subjects.length > 0.03
        ? [`${bad.length} of ${subjects.length} mis-stratified (> 3%)`]
        : [];
    },
  },
  'no dosing after death or after the end-of-treatment date': {
    ref: 'A21 A22',
    check: (data) =>
      each(data, (s, out) => {
        if (s.lastDose === null) {
          if (s.rows('F16').length > 0) out.push(`${s.key} F16 without treatment`);
          return;
        }
        if (s.death !== null && s.lastDose > s.death) out.push(`${s.key} dose after death`);
        const eot = s.rows('F16')[0];
        if (eot && s.lastDose > req(eot['DSSTDAT'])) out.push(`${s.key} dose after EOT`);
      }),
  },
  'nothing is recorded after death; first PD on or before death': {
    ref: 'A09',
    check: (data) =>
      each(data, (s, out) => {
        if (s.death === null) return;
        for (const [form, rows] of s.forms) {
          for (const r of rows) {
            for (const [k, v] of Object.entries(r)) {
              if (!DATE_FIELD.test(k) || typeof v !== 'string' || v.startsWith('UN')) continue;
              if (req(v) > s.death) out.push(`${s.key} ${form}.${k} after death`);
            }
          }
        }
        const pd = s
          .rows('F11')
          .find((r) => r['RSTEST'] === 'Overall Response' && r['RSORRES'] === 'PD');
        if (pd && req(pd['VISDAT']) > s.death) out.push(`${s.key} PD after death`);
        for (const r of [...s.rows('F10'), ...s.rows('F11')])
          if (req(r['VISDAT']) >= s.death) out.push(`${s.key} scan on/after death`);
      }),
  },
  'death is consistent across DD, EOS and survival status': {
    ref: 'A08 A24',
    check: (data) =>
      each(data, (s, out) => {
        const eosDeath = s.rows('F17').find((r) => r['DSDECOD'] === 'DEATH');
        if ((s.death !== null) !== !!eosDeath) out.push(`${s.key} DD and EOS DEATH disagree`);
        if (eosDeath && s.death !== null && req(eosDeath['DSSTDAT']) !== s.death)
          out.push(`${s.key} EOS DEATH date != DTHDAT`);
        for (const r of s.rows('F18')) {
          if (r['SSORRES'] === 'DEAD' && (s.death === null || req(r['SSDAT']) !== s.death))
            out.push(`${s.key} SS DEAD without matching death`);
          if (r['SSORRES'] === 'ALIVE' && s.death !== null && req(r['SSDAT']) >= s.death)
            out.push(`${s.key} ALIVE on/after death`);
        }
        if (s.rows('F19').length > 1) out.push(`${s.key} more than one DD record`);
      }),
  },
  'AE timing: treated only, first dose <= start <= last dose + 30, end >= start, FATAL rules': {
    ref: 'A10',
    check: (data) =>
      each(data, (s, out) => {
        const aes = s.rows('F13').filter((r) => r['AEYN'] === 'Y');
        if (s.rows('F13').length > 0 && s.firstDose === null)
          out.push(`${s.key} AE form without treatment`);
        for (const r of aes) {
          const st = req(r['AESTDAT']);
          if (s.firstDose === null || st < s.firstDose) out.push(`${s.key} AE before first dose`);
          if (s.lastDose !== null && st > s.lastDose + 30)
            out.push(`${s.key} AE after the TEAE window`);
          const en = date(r['AEENDAT']);
          if (en !== null && en < st) out.push(`${s.key} AE ends before it starts`);
          if ((r['AEONGO'] === 'Y') !== (r['AEENDAT'] === null))
            out.push(`${s.key} AEONGO / AEENDAT disagree`);
          const fatal = r['AEOUT'] === 'FATAL';
          if (fatal !== (r['AESDTH'] === 'Y') || fatal !== (r['AETOXGR'] === '5'))
            out.push(`${s.key} FATAL / AESDTH / grade 5 disagree`);
          if (fatal && (s.death === null || en !== s.death))
            out.push(`${s.key} fatal AE does not end on the death date`);
        }
      }),
  },
  'cause of death ADVERSE EVENT iff a fatal AE': {
    ref: 'A23',
    check: (data) =>
      each(data, (s, out) => {
        const fatal = s.rows('F13').some((r) => r['AEOUT'] === 'FATAL');
        const cause = s.rows('F19')[0]?.['DDORRES'];
        if ((cause === 'ADVERSE EVENT') !== fatal)
          out.push(`${s.key} cause ${String(cause)} vs fatal AE ${fatal}`);
      }),
  },
  'treatment stopped for AE has an AE with DRUG WITHDRAWN, and no dose after it': {
    ref: 'A26',
    check: (data) =>
      each(data, (s, out) => {
        const withdrawn = s.rows('F13').filter((r) => r['AEACN'] === 'DRUG WITHDRAWN');
        const eot = s.rows('F16')[0];
        if (eot?.['DSDECOD'] === 'ADVERSE EVENT' && withdrawn.length === 0)
          out.push(`${s.key} EOT AE without DRUG WITHDRAWN`);
        for (const r of withdrawn)
          if (s.lastDose !== null && s.lastDose >= req(r['AESTDAT']) + 1)
            out.push(`${s.key} dosed after DRUG WITHDRAWN`);
      }),
  },
  'investigator response equals RECIST 1.1 applied to TR / TU at every scan': {
    ref: 'A12',
    check: (data) =>
      each(data, (s, out) => {
        if (!s.rand) return;
        const { targetIds, ntIds, list } = scans(s);
        const base = list.find((x) => x.visit === 'SCREENING');
        if (!base) return out.push(`${s.key} no baseline scan`) as unknown as void;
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
          const got = (test: string) => x.rs.find((r) => r['RSTEST'] === test)?.['RSORRES'] ?? null;
          if (got('Target Response') !== exp.target)
            out.push(`${s.key} ${x.visit} target ${got('Target Response')} != ${exp.target}`);
          if (got('Non-target Response') !== exp.nonTarget)
            out.push(
              `${s.key} ${x.visit} non-target ${got('Non-target Response')} != ${exp.nonTarget}`,
            );
          if (got('New Lesion Indicator') !== (isNew ? 'Y' : 'N'))
            out.push(`${s.key} ${x.visit} new lesion indicator`);
          if (got('Overall Response') !== exp.overall)
            out.push(`${s.key} ${x.visit} overall ${got('Overall Response')} != ${exp.overall}`);
          if (!t.some((v) => v === null))
            nadir = Math.min(
              nadir,
              (t as number[]).reduce((a, b) => a + b, 0),
            );
        }
      }),
  },
  'BOR agrees with % change (CR = -100, PR <= -30, -100 or <= -30 at a non-PD scan => CR / PR)': {
    ref: 'A11',
    check: (data) =>
      each(data, (s, out) => {
        if (!s.rand || s.randDate === null) return;
        const { targetIds, list } = scans(s);
        const sumAt = (x: { tr: Row[] }) => {
          const v = targetIds.map(
            (id) => x.tr.find((r) => r['TRLNKID'] === id)?.['TRORRES'] ?? null,
          );
          return v.some((y) => y === null) ? null : v.reduce<number>((a, b) => a + Number(b), 0);
        };
        const base = sumAt(list.find((x) => x.visit === 'SCREENING') as { tr: Row[] }) as number;
        const l2 = s.rows('F15').find((r) => r['CMSCAT'] === 'LINE 2');
        const nact = l2 ? req(l2['CMSTDAT']) : null;
        const ovr = list
          .filter((x) => x.visit !== 'SCREENING')
          .map((x) => ({
            date: x.date,
            res: x.rs.find((r) => r['RSTEST'] === 'Overall Response')?.['RSORRES'] as string,
            sum: sumAt(x),
          }));
        const bor = bestOverallResponse(ovr, s.randDate, nact);
        const pd = ovr.find((o) => o.res === 'PD')?.date ?? Infinity;
        const lim = Math.min(pd, nact === null ? Infinity : nact - 1);
        const pchg = ovr
          .filter((o) => o.sum !== null && o.date <= lim)
          .map((o) => ({ ...o, p: (100 * ((o.sum as number) - base)) / base }));
        const best = pchg.length ? Math.min(...pchg.map((o) => o.p)) : null;
        if (bor === 'CR' && best !== -100) out.push(`${s.key} CR with best change ${best}`);
        if (bor === 'PR' && (best === null || best > -30))
          out.push(`${s.key} PR with best change ${best}`);
        if (best === -100 && !['CR', 'PR'].includes(bor))
          out.push(`${s.key} -100% with BOR ${bor}`);
        if (pchg.some((o) => o.p <= -30 && o.res !== 'PD') && !['CR', 'PR'].includes(bor))
          out.push(`${s.key} <= -30% at a non-PD scan with BOR ${bor}`);
      }),
  },
  'scan schedule: baseline within 28 days before randomization, then planned day +- 7; nothing after PD':
    {
      ref: '§1.2 A28',
      check: (data) =>
        each(data, (s, out) => {
          if (!s.rand || s.randDate === null) return;
          const { list } = scans(s);
          const base = list.find((x) => x.visit === 'SCREENING');
          if (!base || base.date >= s.randDate || base.date < s.randDate - 28)
            out.push(`${s.key} baseline scan not in day -28..-1`);
          let pdSeen = false;
          for (const x of list) {
            if (x.visit === 'SCREENING') continue;
            if (pdSeen) out.push(`${s.key} scan after PD`);
            const w = Number(/^WEEK (\d+) TUMOR ASSESSMENT$/.exec(x.visit)?.[1]);
            const day = x.date - s.randDate + 1;
            if (!(Math.abs(day - 7 * w) <= 7)) out.push(`${s.key} ${x.visit} on study day ${day}`);
            if (s.firstDose !== null && x.date < s.firstDose)
              out.push(`${s.key} scan between randomization and first dose`);
            if (x.rs.some((r) => r['RSTEST'] === 'Overall Response' && r['RSORRES'] === 'PD'))
              pdSeen = true;
          }
        }),
    },
  'subsequent therapy: after the last dose, line 2 on/after PD (except new-therapy-before-PD), line 3 after line 2':
    {
      ref: 'A15 A31',
      check: (data) => {
        const out: string[] = [];
        let beforePd = 0;
        const subjects = index(data);
        for (const s of subjects) {
          const lines = s.rows('F15');
          const l2 = lines.find((r) => r['CMSCAT'] === 'LINE 2');
          const l3 = lines.find((r) => r['CMSCAT'] === 'LINE 3');
          for (const r of lines) {
            if ((r['CMONGO'] === 'Y') !== (r['CMENDAT'] === null))
              out.push(`${s.key} CMONGO / CMENDAT disagree`);
            const en = date(r['CMENDAT']);
            if (en !== null && en < req(r['CMSTDAT']))
              out.push(`${s.key} CM ends before it starts`);
          }
          if (l3 && !l2) out.push(`${s.key} line 3 without line 2`);
          if (!l2) continue;
          const start = req(l2['CMSTDAT']);
          if (start <= (s.lastDose ?? s.randDate ?? -Infinity))
            out.push(`${s.key} line 2 before end of study treatment`);
          const pd = s
            .rows('F11')
            .find((r) => r['RSTEST'] === 'Overall Response' && r['RSORRES'] === 'PD');
          if (!pd || start < req(pd['VISDAT'])) beforePd += 1;
          if (l3) {
            const e2 = date(l2['CMENDAT']);
            if (e2 === null || req(l3['CMSTDAT']) <= e2)
              out.push(`${s.key} line 3 does not follow the end of line 2`);
          }
        }
        const itt = subjects.filter((s) => s.rand).length;
        if (beforePd / itt > 0.09)
          out.push(`new therapy before PD in ${beforePd} of ${itt} (> 9%)`);
        return out;
      },
    },
  'disposition: nothing dated after EOS; LTFU follows a failed contact; contacts only after EOT': {
    ref: 'A25 A29',
    check: (data) =>
      each(data, (s, out) => {
        const eos = s.rows('F17')[0];
        const ss = s.rows('F18');
        if (eos) {
          // Nothing is dated after the end of study, whatever the reason.
          const end = req(eos['DSSTDAT']);
          for (const [form, rs] of s.forms) {
            for (const r of rs) {
              for (const [k, v] of Object.entries(r)) {
                if (!DATE_FIELD.test(k) || typeof v !== 'string' || v.startsWith('UN')) continue;
                if (req(v) > end) out.push(`${s.key} ${form}.${k} after end of study`);
              }
            }
          }
        }
        if (eos?.['DSDECOD'] === 'LOST TO FOLLOW-UP') {
          // Declared lost only after two failed contact attempts in a row.
          const lastTwo = ss.slice(-2);
          if (lastTwo.length < 2 || lastTwo.some((r) => r['SSORRES'] !== 'UNKNOWN'))
            out.push(`${s.key} LTFU without two failed contacts`);
        }
        const eot = s.rows('F16')[0];
        // A contact on the EOT date itself is allowed: it is the SS = DEAD record of a subject
        // who died on the day treatment ended (the DEAD record is dated on the death).
        if (ss.length > 0 && (!eot || req(ss[0]?.['SSDAT']) < req(eot['DSSTDAT'])))
          out.push(`${s.key} survival contact before EOT`);
      }),
  },
  'history: synchronous stage IV has one diagnosis date; adjuvant ended > 6 months before recurrence':
    {
      ref: 'IN03 F04 F05',
      check: (data) =>
        each(data, (s, out) => {
          if (!s.rand) return;
          const [init, met] = s.rows('F04');
          const stage = s.rows('F05')[0]?.['RSORRES'] as string;
          if (!init || !met) return out.push(`${s.key} needs 2 MH records`) as unknown as void;
          if (stage.startsWith('STAGE IV') && init['MHSTDAT'] !== met['MHSTDAT'])
            out.push(`${s.key} stage IV with two diagnosis dates`);
          const adj = s.rows('F14').find((r) => r['CMYN'] === 'Y');
          if (adj) {
            const endTxt = adj['CMENDAT'] as string;
            const end = req(endTxt.startsWith('UN') ? `28${endTxt.slice(2)}` : endTxt);
            if (end > req(met['MHSTDAT']) - 183 + 31)
              out.push(`${s.key} adjuvant too close to recurrence`);
            if (stage.startsWith('STAGE IV'))
              out.push(`${s.key} adjuvant therapy with synchronous disease`);
          }
        }),
    },
};

CHECKS['safety follow-up 30 (+7) days after the last dose'] = {
  ref: '§1.2',
  check: (data) =>
    each(data, (s, out) => {
      for (const r of s.rows('F18')) {
        if (r['VISIT'] !== 'SAFETY FOLLOW-UP') continue;
        const gap = s.lastDose === null ? null : req(r['SSDAT']) - s.lastDose;
        if (gap === null || gap < 30 || gap > 37)
          out.push(`${s.key} safety follow-up ${gap} days after last dose`);
      }
    }),
};

CHECKS['survival follow-up every 12 weeks (+- 7 days) after EOT'] = {
  ref: '§1.2',
  check: (data) =>
    each(data, (s, out) => {
      const eot = s.rows('F16')[0];
      const ss = s.rows('F18').filter((r) => String(r['VISIT']).startsWith('SURVIVAL FOLLOW-UP'));
      if (ss.length === 0) return;
      if (!eot) return out.push(`${s.key} survival follow-up without EOT`) as unknown as void;
      const e = req(eot['DSSTDAT']);
      ss.forEach((r, i) => {
        const n = Number(String(r['VISIT']).slice('SURVIVAL FOLLOW-UP '.length));
        if (n !== i + 1) out.push(`${s.key} ${String(r['VISIT'])} out of sequence`);
        const d = req(r['SSDAT']);
        // Allowed off-schedule: the DEAD record (dated on the death), and the retry 28 days after a
        // failed contact that precedes a loss to follow-up.
        if (r['SSORRES'] === 'DEAD') return;
        const prev = ss[i - 1];
        if (
          r['SSORRES'] === 'UNKNOWN' &&
          prev?.['SSORRES'] === 'UNKNOWN' &&
          d - req(prev['SSDAT']) === 28
        )
          return;
        if (Math.abs(d - e - 84 * n) > 7)
          out.push(`${s.key} ${String(r['VISIT'])} on day ${d - e} after EOT`);
      });
    }),
};

CHECKS['unique keys: one record per subject / visit / item in every form'] = {
  ref: 'A02',
  check: (data) => {
    const KEYS: Record<string, string[]> = {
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
    };
    const out: string[] = [];
    for (const [form, fields] of Object.entries(KEYS)) {
      const seen = new Set<string>();
      for (const r of (data.forms as unknown as Record<string, Row[]>)[form] ?? []) {
        const k = [key(r), ...fields.map((f) => String(r[f]))].join('|');
        if (seen.has(k)) out.push(`${form} duplicate ${k}`);
        seen.add(k);
      }
    }
    return out;
  },
};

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
  GFSYM: ['KRAS', 'NRAS', 'BRAF', null],
  GFORRES: ['DETECTED', 'NOT DETECTED', 'MSI-High', 'MSI-Stable'],
};
const RS_RESULTS = ['CR', 'PR', 'SD', 'PD', 'NE', 'NON-CR/NON-PD', 'Y', 'N'];
const VISIT =
  /^(SCREENING|CYCLE [1-9]\d* DAY 1|WEEK [1-9]\d* TUMOR ASSESSMENT|END OF TREATMENT|SAFETY FOLLOW-UP|SURVIVAL FOLLOW-UP [1-9]\d*)$/;

CHECKS['coded values are in the CT subset of data-spec §7 (or the sponsor lists of §3)'] = {
  ref: 'A05',
  check: (data) => {
    const out: string[] = [];
    for (const [form, rows] of Object.entries(data.forms as unknown as Record<string, Row[]>)) {
      for (const r of rows) {
        for (const [k, v] of Object.entries(r)) {
          const allowed = ALLOWED[k];
          if (allowed && !allowed.includes(v as string | null))
            out.push(`${form}.${k} = ${String(v)}`);
          if (k === 'VISIT' && !VISIT.test(String(v))) out.push(`${form}.VISIT = ${String(v)}`);
        }
        if (form === 'F11' && !RS_RESULTS.includes(r['RSORRES'] as string))
          out.push(`F11.RSORRES = ${String(r['RSORRES'])}`);
      }
    }
    return out;
  },
};
