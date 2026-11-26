import type { Row, SdtmData, SdtmSpec } from '../../src/pipeline/sdtm/types.ts';
import { recist } from './cdash-checks.ts';

/**
 * Consistency assertions that can be judged on the SDTM domains (data-spec §5.5, the SDTM-level
 * subset, plus structural checks). They read only the SDTM output and, for CT / Core, the
 * specification's data; they never call the mapping engine or its helpers (dates, study day,
 * visit numbers are recomputed here). A check returns its violations; empty means it holds.
 */
export type SdtmCheck = (data: SdtmData, spec: SdtmSpec) => string[];

// Days of a complete ISO date, computed independently of the engine (Date.UTC is fine in scripts).
const FULL = /^(\d{4})-(\d\d)-(\d\d)$/;
const days = (v: unknown): number | null => {
  if (typeof v !== 'string') return null;
  const m = FULL.exec(v);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const t = Date.UTC(y, mo - 1, d);
  const back = new Date(t);
  if (back.getUTCFullYear() !== y || back.getUTCMonth() !== mo - 1 || back.getUTCDate() !== d)
    return null;
  return t / 864e5;
};
// ISO 8601 date, complete or reduced precision (YYYY, YYYY-MM), or with an omitted month (YYYY---DD).
const ISO = /^\d{4}(-(0[1-9]|1[0-2])(-(0[1-9]|[12]\d|3[01]))?|---(0[1-9]|[12]\d|3[01]))?$/;
const isDateVar = (v: string) => v.endsWith('DTC') || v === 'AEENTPT' || v === 'CMENTPT';

const D = (data: SdtmData, d: string): Row[] => data.domains[d] ?? [];
function bySubject(rows: Row[]): Map<string, Row[]> {
  const m = new Map<string, Row[]>();
  for (const r of rows) {
    const k = r['USUBJID'] as string;
    const l = m.get(k);
    if (l) l.push(r);
    else m.set(k, [r]);
  }
  return m;
}
const seqVar = (d: string) =>
  d === 'DM' || d === 'SV' || d === 'RELREC' || d.startsWith('SUPP') ? null : `${d}SEQ`;
const primary = (s: { rows: (d: string) => Row[] }) =>
  s.rows('MH').find((r) => r['MHEVDTYP'] === 'INITIAL DIAGNOSIS')?.['MHLOC'] as string;
const RIGHT = new Set(['CECUM', 'COLON, ASCENDING', 'COLON, HEPATIC FLEXURE', 'COLON, TRANSVERSE']);
const ANTI_EGFR = new Set(['CETUXIMAB', 'PANITUMUMAB']);

interface Subj {
  dm: Row;
  rand: number | null;
  rows: (d: string) => Row[];
}
function subjects(data: SdtmData): Subj[] {
  const idx = new Map<string, Map<string, Row[]>>();
  for (const [d, rows] of Object.entries(data.domains)) idx.set(d, bySubject(rows));
  return D(data, 'DM').map((dm) => {
    const u = dm['USUBJID'] as string;
    const rows = (d: string) => idx.get(d)?.get(u) ?? [];
    const r = rows('DS').find((x) => x['DSDECOD'] === 'RANDOMIZED');
    return { dm, rand: r ? days(r['DSSTDTC']) : null, rows };
  });
}
const each = (data: SdtmData, fn: (s: Subj, out: string[], u: string) => void): string[] => {
  const out: string[] = [];
  for (const s of subjects(data)) fn(s, out, s.dm['USUBJID'] as string);
  return out;
};

export const SDTM_CHECKS: Record<string, { ref: string; check: SdtmCheck }> = {
  'every USUBJID in every domain is in DM': {
    ref: 'A01',
    check: (data) => {
      const dm = new Set(D(data, 'DM').map((r) => r['USUBJID']));
      const out: string[] = [];
      for (const [d, rows] of Object.entries(data.domains))
        for (const r of rows) {
          if (d === 'RELREC' && r['USUBJID'] === null) continue; // dataset-to-dataset relationship
          if (!dm.has(r['USUBJID'])) out.push(`${d} ${String(r['USUBJID'])}`);
        }
      return out;
    },
  },
  'keys are unique: DM USUBJID; SV (USUBJID, VISITNUM); SUPPDM (USUBJID, QNAM); RELREC (RELID, RDOMAIN); others (USUBJID, --SEQ)':
    {
      ref: 'A02',
      check: (data) => {
        const out: string[] = [];
        for (const [d, rows] of Object.entries(data.domains)) {
          const k2 =
            d === 'DM' ? null : d === 'SV' ? 'VISITNUM' : d.startsWith('SUPP') ? 'QNAM' : `${d}SEQ`;
          const seen = new Set<string>();
          for (const r of rows) {
            const k =
              d === 'RELREC'
                ? `${String(r['RELID'])}|${String(r['RDOMAIN'])}`
                : `${String(r['USUBJID'])}|${k2 ? String(r[k2]) : ''}`;
            if (seen.has(k)) out.push(`${d} duplicate key ${k}`);
            seen.add(k);
          }
        }
        return out;
      },
    },
  '--SEQ is 1..n without gaps within each subject': {
    ref: 'A03',
    check: (data) => {
      const out: string[] = [];
      for (const [d, rows] of Object.entries(data.domains)) {
        const v = seqVar(d);
        if (!v) continue;
        for (const [u, rs] of bySubject(rows)) {
          const seqs = rs.map((r) => r[v] as number).sort((a, b) => a - b);
          if (seqs.some((s, i) => s !== i + 1)) out.push(`${d} ${u} SEQ ${seqs.join(',')}`);
        }
      }
      return out;
    },
  },
  'every --DTC is ISO 8601 (complete or partial) and on or before the cut-off': {
    ref: 'A04',
    check: (data) => {
      const cut = data.meta.DCUTDT;
      const out: string[] = [];
      for (const [d, rows] of Object.entries(data.domains)) {
        for (const r of rows) {
          for (const [k, v] of Object.entries(r)) {
            if (!isDateVar(k) || v === null) continue;
            if (typeof v !== 'string' || !ISO.test(v))
              out.push(`${d}.${k} not ISO 8601: ${String(v)}`);
            else if (FULL.test(v) && days(v) === null)
              out.push(`${d}.${k} not a calendar date: ${v}`);
            else if (
              v.includes('---') ? v.slice(0, 4) > cut.slice(0, 4) : v > cut.slice(0, v.length)
            )
              out.push(`${d}.${k} after cut-off: ${v}`);
          }
        }
      }
      return out;
    },
  },
  'CT-controlled values are in the subset of data-spec §7 (or a documented sponsor list)': {
    ref: 'A05',
    check: (data, spec) => {
      const out: string[] = [];
      for (const rule of spec.rules) {
        if (!rule.ct) continue;
        // A retired codelist (RACE, ETHNIC) is still checked against its frozen value list; that it
        // is retired is reported separately, at information level (SDTM_INFO).
        const allowed = new Set(rule.ct.flatMap((c) => spec.ct[c]?.values ?? []));
        for (const r of D(data, rule.domain)) {
          const v = r[rule.variable];
          if (v === null || v === undefined) continue;
          if (rule.ctWhere && !Object.entries(rule.ctWhere).every(([k, x]) => r[k] === x)) continue;
          if (!allowed.has(String(v))) out.push(`${rule.domain}.${rule.variable} = ${String(v)}`);
        }
      }
      return out;
    },
  },
  'Required variables are never null': {
    ref: 'Core',
    check: (data, spec) => {
      const out: string[] = [];
      for (const rule of spec.rules) {
        if (rule.core !== 'Req') continue;
        for (const r of D(data, rule.domain))
          if (r[rule.variable] === null || r[rule.variable] === undefined)
            out.push(`${rule.domain}.${rule.variable} null for ${String(r['USUBJID'])}`);
      }
      return out;
    },
  },
  'treatment dates: consent <= randomization <= RFXSTDTC <= RFXENDTC <= cut-off; RFXSTDTC null iff not treated':
    {
      ref: 'A06',
      check: (data) => {
        const cut = days(data.meta.DCUTDT) as number;
        return each(data, (s, out, u) => {
          const ic = days(s.dm['RFICDTC']);
          const x0 = days(s.dm['RFXSTDTC']);
          const x1 = days(s.dm['RFXENDTC']);
          const treated = s.rows('EX').length > 0;
          if ((x0 === null) === treated) out.push(`${u} RFXSTDTC vs EX`);
          if ((s.dm['ACTARMCD'] === null) === treated) out.push(`${u} ACTARMCD vs EX`);
          if (s.rand !== null && ic !== null && s.rand < ic)
            out.push(`${u} randomized before consent`);
          if (x0 === null) return;
          if (s.rand === null || x0 < s.rand) out.push(`${u} first dose before randomization`);
          if (x1 === null || x1 < x0 || x1 > cut) out.push(`${u} RFXENDTC order`);
        });
      },
    },
  'death: DTHFL = Y iff DTHDTC iff a DD record, with the same date': {
    ref: 'A08',
    check: (data) =>
      each(data, (s, out, u) => {
        const dd = s.rows('DD');
        const fl = s.dm['DTHFL'] === 'Y';
        if (fl !== (s.dm['DTHDTC'] !== null) || fl !== dd.length > 0) out.push(`${u} death flags`);
        if (dd.length > 0 && dd[0]?.['DDDTC'] !== s.dm['DTHDTC']) out.push(`${u} DDDTC != DTHDTC`);
      }),
  },
  'nothing in TR / RS / EX after the death date': {
    ref: 'A09',
    check: (data) =>
      each(data, (s, out, u) => {
        const death = days(s.dm['DTHDTC']);
        if (death === null) return;
        for (const [d, v] of [
          ['TR', 'TRDTC'],
          ['RS', 'RSDTC'],
          ['EX', 'EXSTDTC'],
        ] as const)
          for (const r of s.rows(d))
            if ((days(r[v]) ?? -Infinity) > death) out.push(`${u} ${d} after death`);
      }),
  },
  'AE timing: start >= first dose, end >= start; AEOUT = FATAL iff AESDTH = Y, then end = death': {
    ref: 'A10',
    check: (data) =>
      each(data, (s, out, u) => {
        const first = days(s.dm['RFXSTDTC']);
        for (const r of s.rows('AE')) {
          const st = days(r['AESTDTC']);
          const en = days(r['AEENDTC']);
          if (first === null || st === null || st < first) out.push(`${u} AE before first dose`);
          if (en !== null && st !== null && en < st) out.push(`${u} AE ends before it starts`);
          const fatal = r['AEOUT'] === 'FATAL';
          if (fatal !== (r['AESDTH'] === 'Y')) out.push(`${u} AEOUT vs AESDTH`);
          if (fatal && r['AEENDTC'] !== s.dm['DTHDTC']) out.push(`${u} fatal AE end != death`);
        }
      }),
  },
  'investigator response in RS equals RECIST 1.1 applied to TR / TU at every scan': {
    ref: 'A12',
    check: (data) =>
      each(data, (s, out, u) => {
        const tu = s.rows('TU');
        const tr = s.rows('TR');
        const rs = s.rows('RS').filter((r) => r['RSCAT'] === 'RECIST 1.1');
        if (rs.length === 0) return;
        const targets = tu.filter((r) => r['TUORRES'] === 'TARGET').map((r) => r['TULNKID']);
        const nts = tu.filter((r) => r['TUORRES'] === 'NON-TARGET').map((r) => r['TULNKID']);
        const scans = [...new Set(tr.map((r) => r['VISITNUM'] as number))].sort((a, b) => a - b);
        const mm = (v: number, id: unknown) => {
          const r = tr.find((x) => x['VISITNUM'] === v && x['TRLNKID'] === id);
          return r && typeof r['TRSTRESN'] === 'number' ? r['TRSTRESN'] : null;
        };
        const base = scans[0] as number;
        const baseline = targets.reduce((a: number, id) => a + (mm(base, id) ?? 0), 0);
        let nadir = baseline;
        for (const v of scans.slice(1)) {
          const t = targets.map((id) => mm(v, id));
          const nt = nts.map(
            (id) =>
              tr.find((x) => x['VISITNUM'] === v && x['TRLNKID'] === id)?.['TRORRES'] as string,
          );
          const isNew = tu.some((r) => r['TUORRES'] === 'NEW' && r['VISITNUM'] === v);
          const exp = recist(t, baseline, nadir, nt, isNew);
          const got = (cd: string) =>
            rs.find((r) => r['VISITNUM'] === v && r['RSTESTCD'] === cd)?.['RSSTRESC'] ?? null;
          if (got('TRGRESP') !== exp.target)
            out.push(`${u} ${v} TRGRESP ${got('TRGRESP')} != ${exp.target}`);
          if (got('NTRGRESP') !== exp.nonTarget) out.push(`${u} ${v} NTRGRESP`);
          if (got('NEWLIND') !== (isNew ? 'Y' : 'N')) out.push(`${u} ${v} NEWLIND`);
          if (got('OVRLRESP') !== exp.overall)
            out.push(`${u} ${v} OVRLRESP ${got('OVRLRESP')} != ${exp.overall}`);
          if (!t.some((x) => x === null))
            nadir = Math.min(
              nadir,
              (t as number[]).reduce((a, b) => a + b, 0),
            );
        }
      }),
  },
  'first subsequent therapy (LINE 2) starts after the last dose (after randomization if never dosed)':
    {
      ref: 'A15',
      check: (data) =>
        each(data, (s, out, u) => {
          const l2 = s.rows('CM').filter((r) => r['CMSCAT'] === 'LINE 2');
          const after = days(s.dm['RFXENDTC']) ?? s.rand;
          for (const r of l2) {
            const st = days(r['CMSTDTC']);
            if (after === null || st === null || st <= after) out.push(`${u} LINE 2 too early`);
          }
          if (s.rows('CM').some((r) => r['CMSCAT'] === 'LINE 3') && l2.length === 0)
            out.push(`${u} LINE 3 without LINE 2`);
        }),
    },
  'strata in SUPPDM agree with GF / MH / RS source data for >= 97% of randomized subjects': {
    ref: 'A17',
    check: (data) => {
      let n = 0;
      let bad = 0;
      each(data, (s) => {
        const q = (name: string) => s.rows('SUPPDM').find((r) => r['QNAM'] === name)?.['QVAL'];
        if (q('STRATRAS') === undefined) return;
        n += 1;
        const det = (g: string) =>
          s.rows('GF').some((r) => r['GFSYM'] === g && r['GFSTRESC'] === 'DETECTED');
        const ras = det('KRAS') || det('NRAS') ? 'RAS MUTANT' : 'RAS WILD-TYPE';
        const side = RIGHT.has(primary(s)) ? 'RIGHT' : 'LEFT';
        const ecog = s.rows('RS').find((r) => r['RSTESTCD'] === 'ECOG101')?.['RSSTRESC'];
        if (q('STRATRAS') !== ras || q('STRATSID') !== side || q('STRATECO') !== ecog) bad += 1;
      });
      return n === 0 || bad / n > 0.03 ? [`${bad} of ${n} mis-stratified (> 3%)`] : [];
    },
  },
  'biomarkers: BRAF mutant only in RAS wild-type; randomized subjects are MSI-Stable': {
    ref: 'A18',
    check: (data) =>
      each(data, (s, out, u) => {
        const res = (g: string | null, cd: string) =>
          s.rows('GF').find((r) => r['GFSYM'] === g && r['GFTESTCD'] === cd)?.['GFSTRESC'];
        if (
          res('BRAF', 'SNV') === 'DETECTED' &&
          (res('KRAS', 'SNV') === 'DETECTED' || res('NRAS', 'SNV') === 'DETECTED')
        )
          out.push(`${u} BRAF with RAS`);
        if (s.dm['ARMCD'] !== null && res(null, 'MICRISTB') !== 'MSI-Stable')
          out.push(`${u} randomized not MSS`);
      }),
  },
  'screen failures: ARMNRS = SCREEN FAILURE, no EX / TR / RS beyond screening / AE / SUPPDM': {
    ref: 'A19',
    check: (data) =>
      each(data, (s, out, u) => {
        if (s.rand !== null) return;
        if (s.dm['ARMNRS'] !== 'SCREEN FAILURE' || s.dm['ARMCD'] !== null) out.push(`${u} ARMNRS`);
        for (const d of ['EX', 'TR', 'TU', 'AE', 'SUPPDM', 'DD', 'SS'])
          if (s.rows(d).length > 0) out.push(`${u} screen failure has ${d}`);
        if (s.rows('RS').some((r) => r['VISITNUM'] !== 10))
          out.push(`${u} screen failure has post-screening RS`);
      }),
  },
  'last dose on or before death': {
    ref: 'A21',
    check: (data) =>
      each(data, (s, out, u) => {
        const x1 = days(s.dm['RFXENDTC']);
        const d = days(s.dm['DTHDTC']);
        if (x1 !== null && d !== null && x1 > d) out.push(`${u} dosed after death`);
      }),
  },
  'every dose on or before the end-of-treatment disposition date': {
    ref: 'A22',
    check: (data) =>
      each(data, (s, out, u) => {
        const eot = s.rows('DS').find((r) => r['DSSCAT'] === 'STUDY TREATMENT');
        const e = eot ? days(eot['DSSTDTC']) : null;
        if (e === null) return;
        for (const r of s.rows('EX'))
          if ((days(r['EXSTDTC']) as number) > e) out.push(`${u} dose after EOT`);
      }),
  },
  'cause of death ADVERSE EVENT iff an AE with AEOUT = FATAL': {
    ref: 'A23',
    check: (data) =>
      each(data, (s, out, u) => {
        const ae = s.rows('DD').some((r) => r['DDSTRESC'] === 'ADVERSE EVENT');
        const fatal = s.rows('AE').some((r) => r['AEOUT'] === 'FATAL');
        if (ae !== fatal) out.push(`${u} death cause vs fatal AE`);
      }),
  },
  'DS DEATH (STUDY PARTICIPATION) iff DTHFL = Y': {
    ref: 'A24',
    check: (data) =>
      each(data, (s, out, u) => {
        const ds = s
          .rows('DS')
          .some((r) => r['DSDECOD'] === 'DEATH' && r['DSSCAT'] === 'STUDY PARTICIPATION');
        if (ds !== (s.dm['DTHFL'] === 'Y')) out.push(`${u} DS DEATH vs DTHFL`);
      }),
  },
  'treatment stopped for ADVERSE EVENT has an AE with AEACN = DRUG WITHDRAWN': {
    ref: 'A26',
    check: (data) =>
      each(data, (s, out, u) => {
        const eot = s.rows('DS').find((r) => r['DSSCAT'] === 'STUDY TREATMENT');
        if (
          eot?.['DSDECOD'] === 'ADVERSE EVENT' &&
          !s.rows('AE').some((r) => r['AEACN'] === 'DRUG WITHDRAWN')
        )
          out.push(`${u} AE discontinuation without DRUG WITHDRAWN`);
      }),
  },
  'no date before the birth year-month (compared at the precision of BRTHDTC)': {
    ref: 'A27',
    check: (data) =>
      each(data, (s, out, u) => {
        const b = s.dm['BRTHDTC'];
        if (typeof b !== 'string') return;
        for (const d of Object.keys(data.domains)) {
          for (const r of s.rows(d)) {
            for (const [k, v] of Object.entries(r)) {
              if (!isDateVar(k) || k === 'BRTHDTC' || typeof v !== 'string' || !FULL.test(v))
                continue;
              if (v.slice(0, b.length) < b) out.push(`${u} ${d}.${k} ${v} before birth ${b}`);
            }
          }
        }
      }),
  },
  'baseline flags: all TRLOBXFL = Y records of a subject come from one scan, one per lesion and test':
    {
      ref: 'A28',
      check: (data) =>
        each(data, (s, out, u) => {
          const flagged = s.rows('TR').filter((r) => r['TRLOBXFL'] === 'Y');
          if (new Set(flagged.map((r) => r['TRDTC'])).size > 1)
            out.push(`${u} baseline from several scans`);
          const keys = flagged.map((r) => `${String(r['TRLNKID'])}|${String(r['TRTESTCD'])}`);
          if (new Set(keys).size !== keys.length)
            out.push(`${u} two baseline flags for one lesion`);
          const first = days(s.dm['RFXSTDTC']) ?? s.rand;
          for (const r of flagged)
            if (first === null || (days(r['TRDTC']) as number) > first)
              out.push(`${u} baseline after first dose`);
        }),
    },
  'biologic rule: anti-EGFR iff RAS wild-type, BRAF wild-type and left-sided; EX biologic = SUPPDM BIOLOGIC':
    {
      ref: 'A32',
      check: (data) =>
        each(data, (s, out, u) => {
          const bio = s.rows('SUPPDM').find((r) => r['QNAM'] === 'BIOLOGIC')?.['QVAL'];
          if (bio === undefined) return;
          const det = (g: string) =>
            s.rows('GF').some((r) => r['GFSYM'] === g && r['GFSTRESC'] === 'DETECTED');
          const left = !RIGHT.has(primary(s));
          const want = !det('KRAS') && !det('NRAS') && !det('BRAF') && left;
          if (ANTI_EGFR.has(bio as string) !== want) out.push(`${u} biologic ${String(bio)}`);
          const given = new Set(
            s
              .rows('EX')
              .map((r) => r['EXTRT'])
              .filter((t) => t === 'BEVACIZUMAB' || ANTI_EGFR.has(t as string)),
          );
          if (given.size > 1 || (given.size === 1 && !given.has(bio as string)))
            out.push(`${u} EX biologic != ${String(bio)}`);
        }),
    },
  'RELREC: every relationship has two datasets whose link variable exists; ONE side unique; linked values exist':
    {
      ref: 'RELREC',
      check: (data) => {
        const out: string[] = [];
        const rel = D(data, 'RELREC');
        const ids = [...new Set(rel.map((r) => r['RELID']))];
        if (ids.length === 0) out.push('RELREC is empty');
        for (const id of ids) {
          const pair = rel.filter((r) => r['RELID'] === id);
          if (pair.length !== 2) {
            out.push(`${String(id)}: ${pair.length} records`);
            continue;
          }
          const [a, b] = pair as [Row, Row];
          for (const r of pair) {
            const recs = D(data, r['RDOMAIN'] as string);
            if (recs.length === 0 || !(String(r['IDVAR']) in (recs[0] as Row)))
              out.push(
                `${String(id)}: ${String(r['RDOMAIN'])}.${String(r['IDVAR'])} does not exist`,
              );
            if (r['USUBJID'] !== null || r['IDVARVAL'] !== null)
              out.push(`${String(id)}: not dataset level`);
          }
          const values = (r: Row) => {
            const m = new Map<string, number>();
            for (const x of D(data, r['RDOMAIN'] as string)) {
              const v = x[r['IDVAR'] as string];
              if (v === null || v === undefined) continue;
              const k = `${String(x['USUBJID'])}|${String(v)}`;
              m.set(k, (m.get(k) ?? 0) + 1);
            }
            return m;
          };
          const va = values(a);
          const vb = values(b);
          for (const [r, v] of [
            [a, va],
            [b, vb],
          ] as const)
            if (r['RELTYPE'] === 'ONE')
              for (const [k, n] of v)
                if (n > 1) out.push(`${String(id)}: ${k} not unique in ONE side`);
          // The second dataset of a relationship refers to the first (TR -> TU, RS -> TR).
          for (const k of vb.keys())
            if (!va.has(k)) out.push(`${String(id)}: ${k} has no match in ${String(a['RDOMAIN'])}`);
        }
        return out;
      },
    },
  'SV: every visit is planned (SVPRESP = Y); SVOCCUR = N only for a scan with no date and no TR, between two scans':
    {
      ref: 'SV',
      check: (data) =>
        each(data, (s, out, u) => {
          const scans = new Set(s.rows('TR').map((r) => r['VISITNUM']));
          const done = s
            .rows('SV')
            .filter((r) => r['SVOCCUR'] === 'Y')
            .map((r) => r['VISITNUM'] as number);
          for (const r of s.rows('SV')) {
            if (r['SVPRESP'] !== 'Y') out.push(`${u} SVPRESP`);
            if (r['SVOCCUR'] === 'Y' && r['SVSTDTC'] === null)
              out.push(`${u} occurred visit without a date`);
            if (r['SVOCCUR'] !== 'N') continue;
            const v = r['VISITNUM'] as number;
            if (r['SVSTDTC'] !== null || scans.has(v)) out.push(`${u} ${v} not missed`);
            if (v < 1000 || v >= 8000)
              out.push(`${u} ${v} missed visit is not a tumour assessment`);
            const scanDone = done.filter((x) => x > 1000 && x < 8000);
            if (!scanDone.some((x) => x < v) || !scanDone.some((x) => x > v))
              out.push(`${u} ${v} not between two scans`);
          }
        }),
    },
};

/**
 * Information-level findings: true of the data, worth showing, never a failure. Each returns its
 * messages; an empty list means there is nothing to say.
 */
export const SDTM_INFO: Record<string, { ref: string; check: SdtmCheck }> = {
  'values bound to a codelist that the current CT package has retired': {
    ref: 'A05 (info)',
    check: (data, spec) => {
      const out: string[] = [];
      for (const rule of spec.rules) {
        const retired = (rule.ct ?? []).filter((c) => spec.ct[c]?.retired);
        if (retired.length === 0) continue;
        const allowed = new Set(retired.flatMap((c) => spec.ct[c]?.values ?? []));
        const vals = D(data, rule.domain)
          .map((r) => r[rule.variable])
          .filter((v) => v !== null && v !== undefined);
        const outside = vals.filter((v) => !allowed.has(String(v))).length;
        for (const c of retired) {
          const e = spec.ct[c];
          out.push(
            `INFO ${rule.domain}.${rule.variable}: codelist ${c} (${String(e?.version)}) retired in ${String(e?.retired)}; ${vals.length} values, ${outside} outside it`,
          );
        }
      }
      return out;
    },
  },
};
