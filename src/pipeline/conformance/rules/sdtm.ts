import SPEC from '../../../../spec/sdtm.json' with { type: 'json' };
import type { SdtmSpec } from '../../sdtm/types.ts';
import { FULL_ISO, ISO_DATE, isoDays } from '../dates.ts';
import { at, define, on, perSubject } from '../finding.ts';
import { recist } from '../recist.ts';
import type { Finding, Row, RuleDef, SdtmSubject } from '../types.ts';

/**
 * SDTM rules (data-spec §4, §5.5, §7). They read the SDTM domains and, for controlled terminology
 * and Core, the committed specification's data; they never call the mapping code. Dates are
 * worked out from the ISO text here.
 */
const S = SPEC as unknown as SdtmSpec;
const rule = define('SDTM', ['sdtm']);

const seqVar = (d: string) =>
  d === 'DM' || d === 'SV' || d === 'RELREC' || d.startsWith('SUPP') ? null : `${d}SEQ`;
const primary = (s: SdtmSubject) =>
  s.rows('MH').find((r) => r['MHEVDTYP'] === 'INITIAL DIAGNOSIS')?.['MHLOC'] as string;
const RIGHT = new Set(['CECUM', 'COLON, ASCENDING', 'COLON, HEPATIC FLEXURE', 'COLON, TRANSVERSE']);
const ANTI_EGFR = new Set(['CETUXIMAB', 'PANITUMUMAB']);
const has = (v: unknown) => v !== null && v !== undefined;

export const SDTM_RULES: RuleDef[] = [
  rule(
    'CL-S001',
    'ERROR',
    'Every record belongs to a subject in DM.',
    ['data-spec §5.5 A01'],
    ['A01'],
    ({ sdtm }) => {
      const dm = new Set((sdtm.domains['DM'] ?? []).map((r) => r['USUBJID']));
      const out: Finding[] = [];
      for (const [d, rows] of Object.entries(sdtm.domains))
        for (const r of rows) {
          if (d === 'RELREC' && r['USUBJID'] === null) continue; // dataset-to-dataset relationship
          if (!dm.has(r['USUBJID'])) out.push(at(d, r, 'USUBJID', `${d} ${String(r['USUBJID'])}`));
        }
      return out;
    },
  ),
  rule(
    'CL-S002',
    'ERROR',
    'Record keys are unique: DM USUBJID; SV (USUBJID, VISITNUM); SUPPDM (USUBJID, QNAM); RELREC (RELID, RDOMAIN); other domains (USUBJID, --SEQ).',
    ['data-spec §4', 'data-spec §5.5 A02'],
    ['A02'],
    ({ sdtm }) => {
      const out: Finding[] = [];
      for (const [d, rows] of Object.entries(sdtm.domains)) {
        const k2 =
          d === 'DM' ? null : d === 'SV' ? 'VISITNUM' : d.startsWith('SUPP') ? 'QNAM' : `${d}SEQ`;
        const seen = new Set<string>();
        for (const r of rows) {
          const k =
            d === 'RELREC'
              ? `${String(r['RELID'])}|${String(r['RDOMAIN'])}`
              : `${String(r['USUBJID'])}|${k2 ? String(r[k2]) : ''}`;
          if (seen.has(k))
            out.push(
              at(d, r, d === 'RELREC' ? 'RELID' : (k2 ?? 'USUBJID'), `${d} duplicate key ${k}`),
            );
          seen.add(k);
        }
      }
      return out;
    },
  ),
  rule(
    'CL-S003',
    'ERROR',
    '--SEQ numbers the records of each subject 1, 2, 3, ... without gaps (a repeated number is a key error, not a gap).',
    ['data-spec §5.5 A03'],
    ['A03'],
    ({ sdtm }) => {
      const out: Finding[] = [];
      for (const [d, rows] of Object.entries(sdtm.domains)) {
        const v = seqVar(d);
        if (!v) continue;
        const by = new Map<string, Row[]>();
        for (const r of rows) {
          const u = String(r['USUBJID']);
          const l = by.get(u);
          if (l) l.push(r);
          else by.set(u, [r]);
        }
        for (const rs of by.values()) {
          const sorted = rs
            .filter((r) => typeof r[v] === 'number')
            .sort((a, b) => (a[v] as number) - (b[v] as number));
          for (const r of rs)
            if (typeof r[v] !== 'number') out.push(at(d, r, v, `${d} ${v} is not a number`));
          let want = 1;
          let prev: number | null = null;
          for (const r of sorted) {
            const n = r[v] as number;
            if (n === prev) continue;
            prev = n;
            if (n !== want) {
              out.push(at(d, r, v, `${d} ${String(r['USUBJID'])} ${v} ${n}, expected ${want}`));
              break;
            }
            want += 1;
          }
        }
      }
      return out;
    },
  ),
  rule(
    'CL-S004',
    'ERROR',
    'Every --DTC value is an ISO 8601 date (complete or partial) that exists in the calendar.',
    ['data-spec §5.1 M-DTC', 'data-spec §5.5 A04'],
    ['A04'],
    (_, ctx) => {
      const out: Finding[] = [];
      for (const { dataset: d, r, k, v } of ctx.sdtmDates()) {
        if (typeof v !== 'string' || !ISO_DATE.test(v))
          out.push(at(d, r, k, `${d}.${k} not ISO 8601: ${String(v)}`));
        else if (FULL_ISO.test(v) && isoDays(v) === null)
          out.push(at(d, r, k, `${d}.${k} not a calendar date: ${v}`));
      }
      return out;
    },
  ),
  rule(
    'CL-S005',
    'ERROR',
    'No --DTC value is after the data cut-off (compared at the precision of the value).',
    ['data-spec §5.5 A04'],
    ['A04'],
    ({ sdtm }, ctx) => {
      const cut = sdtm.meta.DCUTDT;
      const out: Finding[] = [];
      for (const { dataset: d, r, k, v } of ctx.sdtmDates()) {
        if (typeof v !== 'string' || !ISO_DATE.test(v)) continue;
        if (v.includes('---') ? v.slice(0, 4) > cut.slice(0, 4) : v > cut.slice(0, v.length))
          out.push(at(d, r, k, `${d}.${k} after cut-off: ${v}`));
      }
      return out;
    },
  ),
  rule(
    'CL-S006',
    'ERROR',
    'Every value of a variable bound to a codelist is in the subset of data-spec §7 (or the documented sponsor list).',
    ['data-spec §7', 'data-spec §5.5 A05'],
    ['A05'],
    ({ sdtm }) => {
      const out: Finding[] = [];
      for (const r0 of S.rules) {
        if (!r0.ct) continue;
        // A retired codelist (RACE, ETHNIC) is still checked against its frozen value list; that it
        // is retired is reported separately, at information level (CL-S027).
        const allowed = new Set(r0.ct.flatMap((c) => S.ct[c]?.values ?? []));
        for (const r of sdtm.domains[r0.domain] ?? []) {
          const v = r[r0.variable];
          if (!has(v)) continue;
          if (r0.ctWhere && !Object.entries(r0.ctWhere).every(([k, x]) => r[k] === x)) continue;
          if (!allowed.has(String(v)))
            out.push(at(r0.domain, r, r0.variable, `${r0.domain}.${r0.variable} = ${String(v)}`));
        }
      }
      return out;
    },
  ),
  rule(
    'CL-S007',
    'ERROR',
    'Required variables (SDTMIG Core = Req) are never empty.',
    ['spec/sdtmig-meta.json Core', 'data-spec §4'],
    [],
    ({ sdtm }) => {
      const out: Finding[] = [];
      for (const r0 of S.rules) {
        if (r0.core !== 'Req') continue;
        for (const r of sdtm.domains[r0.domain] ?? [])
          if (!has(r[r0.variable]) || r[r0.variable] === '')
            out.push(
              at(
                r0.domain,
                r,
                r0.variable,
                `${r0.domain}.${r0.variable} null for ${String(r['USUBJID'])}`,
              ),
            );
      }
      return out;
    },
  ),
  rule(
    'CL-S008',
    'ERROR',
    'Treatment dates are in order: consent <= randomization <= RFXSTDTC <= RFXENDTC <= cut-off; RFXSTDTC and ACTARMCD are empty exactly when there is no EX record.',
    ['data-spec §5.5 A06'],
    ['A06'],
    ({ sdtm }, ctx) => {
      const cut = isoDays(sdtm.meta.DCUTDT);
      return perSubject(ctx.sdtmSubjects(), (s, out) => {
        const ic = isoDays(s.dm['RFICDTC']);
        const x0 = isoDays(s.dm['RFXSTDTC']);
        const x1 = isoDays(s.dm['RFXENDTC']);
        const treated = s.rows('EX').length > 0;
        if (has(s.dm['RFXSTDTC']) !== treated)
          out.push(at('DM', s.dm, 'RFXSTDTC', 'RFXSTDTC vs EX'));
        if (has(s.dm['ACTARMCD']) !== treated)
          out.push(at('DM', s.dm, 'ACTARMCD', 'ACTARMCD vs EX'));
        if (s.rand !== null && ic !== null && s.rand < ic)
          out.push(at('DM', s.dm, 'RFICDTC', 'randomized before consent'));
        if (x0 === null) return;
        if (s.rand === null || x0 < s.rand)
          out.push(at('DM', s.dm, 'RFXSTDTC', 'first dose before randomization'));
        if (x1 === null || x1 < x0 || (cut !== null && x1 > cut))
          out.push(at('DM', s.dm, 'RFXENDTC', 'RFXENDTC order'));
      });
    },
  ),
  rule(
    'CL-S009',
    'ERROR',
    'Death is recorded consistently: DTHFL = Y exactly when DTHDTC is given and a DD record exists, with the same date.',
    ['data-spec §5.5 A08'],
    ['A08'],
    (_, ctx) =>
      perSubject(ctx.sdtmSubjects(), (s, out) => {
        const dd = s.rows('DD');
        const fl = s.dm['DTHFL'] === 'Y';
        if (fl !== has(s.dm['DTHDTC']) || fl !== dd.length > 0)
          out.push(at('DM', s.dm, 'DTHFL', 'death flags'));
        const d0 = dd[0];
        if (d0 && d0['DDDTC'] !== s.dm['DTHDTC'])
          out.push(at('DD', d0, 'DDDTC', 'DDDTC != DTHDTC'));
      }),
  ),
  rule(
    'CL-S010',
    'ERROR',
    'No tumour measurement, response or dose is dated after the death date.',
    ['data-spec §5.5 A09'],
    ['A09'],
    (_, ctx) =>
      perSubject(ctx.sdtmSubjects(), (s, out) => {
        const death = isoDays(s.dm['DTHDTC']);
        if (death === null) return;
        for (const [d, v] of [
          ['TR', 'TRDTC'],
          ['RS', 'RSDTC'],
          ['EX', 'EXSTDTC'],
        ] as const)
          for (const r of s.rows(d))
            if ((isoDays(r[v]) ?? -Infinity) > death) out.push(at(d, r, v, `${d} after death`));
      }),
  ),
  rule(
    'CL-S011',
    'ERROR',
    'Adverse events start on or after the first dose and end on or after they start; AEOUT = FATAL exactly when AESDTH = Y, and a fatal event ends on the death date.',
    ['data-spec §5.5 A10'],
    ['A10'],
    (_, ctx) =>
      perSubject(ctx.sdtmSubjects(), (s, out) => {
        const first = isoDays(s.dm['RFXSTDTC']);
        for (const r of s.rows('AE')) {
          const st = isoDays(r['AESTDTC']);
          const en = isoDays(r['AEENDTC']);
          // A start date that is not ISO 8601 is CL-S004's finding; an empty or partial one
          // cannot be placed against the first dose, and is reported here.
          const raw = r['AESTDTC'];
          if (st === null && (raw === null || raw === undefined || ISO_DATE.test(String(raw))))
            out.push(at('AE', r, 'AESTDTC', 'AE start date missing or not complete'));
          if (st !== null && (first === null || st < first))
            out.push(at('AE', r, 'AESTDTC', 'AE before first dose'));
          if (en !== null && st !== null && en < st)
            out.push(at('AE', r, 'AEENDTC', 'AE ends before it starts'));
          const fatal = r['AEOUT'] === 'FATAL';
          if (fatal !== (r['AESDTH'] === 'Y')) out.push(at('AE', r, 'AESDTH', 'AEOUT vs AESDTH'));
          if (fatal && r['AEENDTC'] !== s.dm['DTHDTC'])
            out.push(at('AE', r, 'AEENDTC', 'fatal AE end != death'));
        }
      }),
  ),
  rule(
    'CL-S012',
    'ERROR',
    'The investigator response in RS equals RECIST 1.1 applied to the TR / TU measurements at every scan.',
    ['data-spec §5.3', 'data-spec §5.5 A12'],
    ['A12'],
    (_, ctx) =>
      perSubject(ctx.sdtmSubjects(), (s, out) => {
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
        const base = scans[0];
        if (base === undefined) return;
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
          const want: [string, string | null][] = [
            ['TRGRESP', exp.target],
            ['NTRGRESP', exp.nonTarget],
            ['NEWLIND', isNew ? 'Y' : 'N'],
            ['OVRLRESP', exp.overall],
          ];
          for (const [cd, w] of want) {
            const r = rs.find((x) => x['VISITNUM'] === v && x['RSTESTCD'] === cd);
            const got = r?.['RSSTRESC'] ?? null;
            if (got === w) continue;
            const msg = `${v} ${cd} ${String(got)} != ${String(w)}`;
            out.push(r ? at('RS', r, 'RSSTRESC', msg) : on('RS', s.u, 'RSTESTCD', cd, msg));
          }
          if (!t.some((x) => x === null))
            nadir = Math.min(
              nadir,
              (t as number[]).reduce((a, b) => a + b, 0),
            );
        }
      }),
  ),
  rule(
    'CL-S013',
    'ERROR',
    'The first subsequent therapy (LINE 2) starts after the last dose (after randomization when never dosed); LINE 3 needs a LINE 2.',
    ['data-spec §5.5 A15'],
    ['A15'],
    (_, ctx) =>
      perSubject(ctx.sdtmSubjects(), (s, out) => {
        const l2 = s.rows('CM').filter((r) => r['CMSCAT'] === 'LINE 2');
        const after = isoDays(s.dm['RFXENDTC']) ?? s.rand;
        for (const r of l2) {
          const st = isoDays(r['CMSTDTC']);
          const raw = r['CMSTDTC'];
          if (st === null && (raw === null || raw === undefined || ISO_DATE.test(String(raw))))
            out.push(at('CM', r, 'CMSTDTC', 'LINE 2 start date missing or not complete'));
          if (after === null)
            out.push(at('CM', r, 'CMSTDTC', 'LINE 2 without a last dose or randomization'));
          else if (st !== null && st <= after) out.push(at('CM', r, 'CMSTDTC', 'LINE 2 too early'));
        }
        if (s.rows('CM').some((r) => r['CMSCAT'] === 'LINE 3') && l2.length === 0)
          out.push(on('CM', s.u, 'CMSCAT', 'LINE 3', 'LINE 3 without LINE 2'));
      }),
  ),
  rule(
    'CL-S014',
    'WARNING',
    'The strata recorded at randomization (SUPPDM) agree with the source data (GF / MH / RS) for at least 97% of randomized subjects.',
    ['study-design §1', 'study-design §7 item 14', 'data-spec §5.5 A17'],
    ['A17'],
    (_, ctx) => {
      let n = 0;
      let bad = 0;
      for (const s of ctx.sdtmSubjects()) {
        const q = (name: string) => s.rows('SUPPDM').find((r) => r['QNAM'] === name)?.['QVAL'];
        if (q('STRATRAS') === undefined) continue;
        n += 1;
        const det = (g: string) =>
          s.rows('GF').some((r) => r['GFSYM'] === g && r['GFSTRESC'] === 'DETECTED');
        const ras = det('KRAS') || det('NRAS') ? 'RAS MUTANT' : 'RAS WILD-TYPE';
        const side = RIGHT.has(primary(s)) ? 'RIGHT' : 'LEFT';
        const ecog = s.rows('RS').find((r) => r['RSTESTCD'] === 'ECOG101')?.['RSSTRESC'];
        if (q('STRATRAS') !== ras || q('STRATSID') !== side || q('STRATECO') !== ecog) bad += 1;
      }
      return n === 0 || bad / n > 0.03
        ? [on('SUPPDM', null, 'QVAL', bad, `${bad} of ${n} mis-stratified (> 3%)`)]
        : [];
    },
  ),
  rule(
    'CL-S015',
    'ERROR',
    'A BRAF mutation occurs only with RAS wild-type, and every randomized subject is MSI-Stable.',
    ['study-design §1.1', 'study-design §5.1', 'data-spec §5.5 A18'],
    ['A18'],
    (_, ctx) =>
      perSubject(ctx.sdtmSubjects(), (s, out) => {
        // the detection result, not the protein change of the same SNV (F20)
        const row = (g: string | null, cd: string) =>
          s
            .rows('GF')
            .find(
              (r) =>
                r['GFSYM'] === g &&
                r['GFTESTCD'] === cd &&
                (cd !== 'SNV' || r['GFTSTDTL'] === 'DETECTION'),
            );
        const res = (g: string | null, cd: string) => row(g, cd)?.['GFSTRESC'];
        const braf = row('BRAF', 'SNV');
        if (
          braf &&
          res('BRAF', 'SNV') === 'DETECTED' &&
          (res('KRAS', 'SNV') === 'DETECTED' || res('NRAS', 'SNV') === 'DETECTED')
        )
          out.push(at('GF', braf, 'GFSTRESC', 'BRAF with RAS'));
        if (s.dm['ARMCD'] !== null && res(null, 'MICRISTB') !== 'MSI-Stable') {
          const msi = row(null, 'MICRISTB');
          out.push(
            msi
              ? at('GF', msi, 'GFSTRESC', 'randomized not MSS')
              : on('GF', s.u, 'GFTESTCD', 'MICRISTB', 'randomized not MSS'),
          );
        }
      }),
  ),
  rule(
    'CL-S016',
    'ERROR',
    'Screen failures have ARMNRS = SCREEN FAILURE and no treatment, tumour, AE, death or randomization records.',
    ['data-spec §5.5 A19'],
    ['A19'],
    (_, ctx) =>
      perSubject(ctx.sdtmSubjects(), (s, out) => {
        if (s.rand !== null) return;
        if (s.dm['ARMNRS'] !== 'SCREEN FAILURE' || s.dm['ARMCD'] !== null)
          out.push(at('DM', s.dm, 'ARMNRS', 'ARMNRS'));
        for (const d of ['EX', 'TR', 'TU', 'AE', 'SUPPDM', 'DD', 'SS'])
          for (const r of s.rows(d)) out.push(at(d, r, null, `screen failure has ${d}`));
        for (const r of s.rows('RS'))
          if (r['VISITNUM'] !== 10)
            out.push(at('RS', r, 'VISITNUM', 'screen failure has post-screening RS'));
      }),
  ),
  rule(
    'CL-S017',
    'ERROR',
    'The last dose is on or before the death date.',
    ['data-spec §5.5 A21'],
    ['A21'],
    (_, ctx) =>
      perSubject(ctx.sdtmSubjects(), (s, out) => {
        const x1 = isoDays(s.dm['RFXENDTC']);
        const d = isoDays(s.dm['DTHDTC']);
        if (x1 !== null && d !== null && x1 > d)
          out.push(at('DM', s.dm, 'RFXENDTC', 'dosed after death'));
      }),
  ),
  rule(
    'CL-S018',
    'ERROR',
    'Every dose is on or before the end-of-treatment disposition date.',
    ['data-spec §5.5 A22'],
    ['A22'],
    (_, ctx) =>
      perSubject(ctx.sdtmSubjects(), (s, out) => {
        const eot = s.rows('DS').find((r) => r['DSSCAT'] === 'STUDY TREATMENT');
        const e = eot ? isoDays(eot['DSSTDTC']) : null;
        if (e === null) return;
        for (const r of s.rows('EX'))
          if ((isoDays(r['EXSTDTC']) ?? -Infinity) > e)
            out.push(at('EX', r, 'EXSTDTC', 'dose after EOT'));
      }),
  ),
  rule(
    'CL-S019',
    'ERROR',
    'The cause of death is ADVERSE EVENT exactly when an AE has AEOUT = FATAL.',
    ['data-spec §5.5 A23'],
    ['A23'],
    (_, ctx) =>
      perSubject(ctx.sdtmSubjects(), (s, out) => {
        const dd = s.rows('DD').find((r) => r['DDSTRESC'] === 'ADVERSE EVENT');
        const fatal = s.rows('AE').some((r) => r['AEOUT'] === 'FATAL');
        if (!!dd !== fatal)
          out.push(
            dd
              ? at('DD', dd, 'DDSTRESC', 'death cause vs fatal AE')
              : on('DD', s.u, 'DDSTRESC', null, 'death cause vs fatal AE'),
          );
      }),
  ),
  rule(
    'CL-S020',
    'ERROR',
    'A DEATH disposition (STUDY PARTICIPATION) exists exactly when DTHFL = Y.',
    ['data-spec §5.5 A24'],
    ['A24'],
    (_, ctx) =>
      perSubject(ctx.sdtmSubjects(), (s, out) => {
        const ds = s
          .rows('DS')
          .some((r) => r['DSDECOD'] === 'DEATH' && r['DSSCAT'] === 'STUDY PARTICIPATION');
        if (ds !== (s.dm['DTHFL'] === 'Y')) out.push(at('DM', s.dm, 'DTHFL', 'DS DEATH vs DTHFL'));
      }),
  ),
  rule(
    'CL-S021',
    'ERROR',
    'Treatment stopped for ADVERSE EVENT has an AE with AEACN = DRUG WITHDRAWN.',
    ['data-spec §5.5 A26'],
    ['A26'],
    (_, ctx) =>
      perSubject(ctx.sdtmSubjects(), (s, out) => {
        const eot = s.rows('DS').find((r) => r['DSSCAT'] === 'STUDY TREATMENT');
        if (
          eot?.['DSDECOD'] === 'ADVERSE EVENT' &&
          !s.rows('AE').some((r) => r['AEACN'] === 'DRUG WITHDRAWN')
        )
          out.push(at('DS', eot, 'DSDECOD', 'AE discontinuation without DRUG WITHDRAWN'));
      }),
  ),
  rule(
    'CL-S022',
    'ERROR',
    'No complete date is before the birth date (compared at the precision of BRTHDTC).',
    ['data-spec §5.5 A27'],
    ['A27'],
    (_, ctx) =>
      perSubject(ctx.sdtmSubjects(), (s, out) => {
        const b = s.dm['BRTHDTC'];
        if (typeof b !== 'string' || !ISO_DATE.test(b)) return;
        for (const { dataset: d, r, k, v } of ctx.sdtmDatesOf(s.u)) {
          if (k === 'BRTHDTC' || typeof v !== 'string' || !FULL_ISO.test(v)) continue;
          if (v.slice(0, b.length) < b) out.push(at(d, r, k, `${d}.${k} ${v} before birth ${b}`));
        }
      }),
  ),
  rule(
    'CL-S023',
    'ERROR',
    'Baseline flags (TRLOBXFL = Y) of a subject come from one scan on or before the first dose, one per lesion and test.',
    ['data-spec §5.1', 'data-spec §5.5 A28'],
    ['A28'],
    (_, ctx) =>
      perSubject(ctx.sdtmSubjects(), (s, out) => {
        const flagged = s.rows('TR').filter((r) => r['TRLOBXFL'] === 'Y');
        if (new Set(flagged.map((r) => r['TRDTC'])).size > 1)
          out.push(on('TR', s.u, 'TRLOBXFL', 'Y', 'baseline from several scans'));
        const keys = new Set<string>();
        const first = isoDays(s.dm['RFXSTDTC']) ?? s.rand;
        for (const r of flagged) {
          const k = `${String(r['TRLNKID'])}|${String(r['TRTESTCD'])}`;
          if (keys.has(k)) out.push(at('TR', r, 'TRLOBXFL', 'two baseline flags for one lesion'));
          keys.add(k);
          const d = isoDays(r['TRDTC']);
          if (first === null || (d !== null && d > first))
            out.push(at('TR', r, 'TRLOBXFL', 'baseline after first dose'));
        }
      }),
  ),
  rule(
    'CL-S024',
    'ERROR',
    'The biologic follows the rule (anti-EGFR exactly when RAS and BRAF are wild-type and the primary is left-sided), and EX gives the biologic in SUPPDM.',
    ['study-design §1', 'study-design §5.1', 'study-design §7 item 21', 'data-spec §5.5 A32'],
    ['A32'],
    (_, ctx) =>
      perSubject(ctx.sdtmSubjects(), (s, out) => {
        const supp = s.rows('SUPPDM').find((r) => r['QNAM'] === 'BIOLOGIC');
        if (!supp) return;
        const bio = supp['QVAL'];
        const det = (g: string) =>
          s.rows('GF').some((r) => r['GFSYM'] === g && r['GFSTRESC'] === 'DETECTED');
        const left = !RIGHT.has(primary(s));
        const want = !det('KRAS') && !det('NRAS') && !det('BRAF') && left;
        if (ANTI_EGFR.has(bio as string) !== want)
          out.push(at('SUPPDM', supp, 'QVAL', `biologic ${String(bio)}`));
        for (const r of s.rows('EX')) {
          const t = r['EXTRT'];
          if ((t === 'BEVACIZUMAB' || ANTI_EGFR.has(t as string)) && t !== bio)
            out.push(at('EX', r, 'EXTRT', `EX biologic != ${String(bio)}`));
        }
      }),
  ),
  rule(
    'CL-S025',
    'ERROR',
    'RELREC: every relationship joins two datasets whose link variable exists; the ONE side is unique per subject; every linked value has a match.',
    ['data-spec §4 RELREC', 'data-spec §5.1 M-RELREC'],
    [],
    ({ sdtm }) => {
      const out: Finding[] = [];
      const D = (d: string): Row[] => sdtm.domains[d] ?? [];
      const rel = D('RELREC');
      const ids = [...new Set(rel.map((r) => r['RELID']))];
      if (ids.length === 0) out.push(on('RELREC', null, null, null, 'RELREC is empty'));
      for (const id of ids) {
        const pair = rel.filter((r) => r['RELID'] === id);
        if (pair.length !== 2) {
          out.push(on('RELREC', null, 'RELID', id, `${String(id)}: ${pair.length} records`));
          continue;
        }
        const [a, b] = pair as [Row, Row];
        for (const r of pair) {
          const recs = D(r['RDOMAIN'] as string);
          if (recs.length === 0 || !(String(r['IDVAR']) in (recs[0] as Row)))
            out.push(
              at(
                'RELREC',
                r,
                'IDVAR',
                `${String(id)}: ${String(r['RDOMAIN'])}.${String(r['IDVAR'])} does not exist`,
              ),
            );
          if (r['USUBJID'] !== null || r['IDVARVAL'] !== null)
            out.push(at('RELREC', r, 'IDVARVAL', `${String(id)}: not dataset level`));
        }
        const values = (r: Row) => {
          const m = new Map<string, Row[]>();
          for (const x of D(r['RDOMAIN'] as string)) {
            const v = x[r['IDVAR'] as string];
            if (!has(v)) continue;
            const k = `${String(x['USUBJID'])}|${String(v)}`;
            const l = m.get(k);
            if (l) l.push(x);
            else m.set(k, [x]);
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
            for (const [k, xs] of v)
              if (xs.length > 1)
                out.push(
                  at(
                    r['RDOMAIN'] as string,
                    xs[1] as Row,
                    r['IDVAR'] as string,
                    `${String(id)}: ${k} not unique in ONE side`,
                  ),
                );
        // The second dataset of a relationship refers to the first (TR -> TU, RS -> TR).
        for (const [k, xs] of vb)
          if (!va.has(k))
            out.push(
              at(
                b['RDOMAIN'] as string,
                xs[0] as Row,
                b['IDVAR'] as string,
                `${String(id)}: ${k} has no match in ${String(a['RDOMAIN'])}`,
              ),
            );
      }
      return out;
    },
  ),
  rule(
    'CL-S026',
    'ERROR',
    'SV: every visit is planned (SVPRESP = Y); SVOCCUR = N only for a tumour assessment with no date and no TR, between two that took place.',
    ['data-spec §4 SV'],
    [],
    (_, ctx) =>
      perSubject(ctx.sdtmSubjects(), (s, out) => {
        const scans = new Set(s.rows('TR').map((r) => r['VISITNUM']));
        const done = s
          .rows('SV')
          .filter((r) => r['SVOCCUR'] === 'Y')
          .map((r) => r['VISITNUM'] as number);
        const scanDone = done.filter((x) => x > 1000 && x < 8000);
        for (const r of s.rows('SV')) {
          if (r['SVPRESP'] !== 'Y') out.push(at('SV', r, 'SVPRESP', 'SVPRESP'));
          if (r['SVOCCUR'] === 'Y' && r['SVSTDTC'] === null)
            out.push(at('SV', r, 'SVSTDTC', 'occurred visit without a date'));
          if (r['SVOCCUR'] !== 'N') continue;
          const v = r['VISITNUM'] as number;
          if (r['SVSTDTC'] !== null || scans.has(v))
            out.push(at('SV', r, 'SVOCCUR', `${v} not missed`));
          if (v < 1000 || v >= 8000)
            out.push(at('SV', r, 'SVOCCUR', `${v} missed visit is not a tumour assessment`));
          if (!scanDone.some((x) => x < v) || !scanDone.some((x) => x > v))
            out.push(at('SV', r, 'SVOCCUR', `${v} not between two scans`));
        }
      }),
  ),
  rule(
    'CL-S027',
    'INFO',
    'Some values are bound to a codelist that the current CT package has retired (RACE, ETHNIC: still the SDTMIG v3.4 binding).',
    ['data-spec §7'],
    [],
    ({ sdtm }) => {
      const out: Finding[] = [];
      for (const r0 of S.rules) {
        const retired = (r0.ct ?? []).filter((c) => S.ct[c]?.retired);
        if (retired.length === 0) continue;
        const allowed = new Set(retired.flatMap((c) => S.ct[c]?.values ?? []));
        const vals = (sdtm.domains[r0.domain] ?? []).map((r) => r[r0.variable]).filter(has);
        if (vals.length === 0) continue;
        const outside = vals.filter((v) => !allowed.has(String(v))).length;
        for (const c of retired) {
          const e = S.ct[c];
          out.push(
            on(
              r0.domain,
              null,
              r0.variable,
              c,
              `INFO ${r0.domain}.${r0.variable}: codelist ${c} (${String(e?.version)}) retired in ${String(e?.retired)}; ${vals.length} values, ${outside} outside it`,
            ),
          );
        }
      }
      return out;
    },
  ),
  rule(
    'CL-S028',
    'INFO',
    'Some values come from a documented sponsor extension instead of CDISC CT (the AJCC 8th edition stage test and its results).',
    ['data-spec §3 F05', 'data-spec §7'],
    [],
    ({ sdtm }) => {
      const out: Finding[] = [];
      for (const r0 of S.rules) {
        const ext = (r0.ct ?? []).filter((c) => S.ct[c]?.name.startsWith('Sponsor extension'));
        if (ext.length === 0) continue;
        const values = new Set(ext.flatMap((c) => S.ct[c]?.values ?? []));
        const n = (sdtm.domains[r0.domain] ?? []).filter((r) =>
          values.has(String(r[r0.variable])),
        ).length;
        if (n > 0)
          out.push(
            on(
              r0.domain,
              null,
              r0.variable,
              ext.join(','),
              `INFO ${r0.domain}.${r0.variable}: ${n} values from the sponsor extension ${ext.join(', ')}`,
            ),
          );
      }
      return out;
    },
  ),
  rule(
    'CL-S029',
    'ERROR',
    'GF holds the panel of every randomized subject: one detection record for each gene the panel tests itself, and one protein change exactly for each detected sequence variant (SNV or SHRTVAR); the local-test records (SNV detection, MSI) keep the first sequence numbers, before every panel record.',
    ['data-spec §4 GF', 'data-spec §5.1 M-GF', 'data-spec §5.5 A36'],
    ['A36'],
    (_, ctx) =>
      perSubject(ctx.sdtmSubjects(), (s, out) => {
        const gf = s.rows('GF');
        const panel = gf.filter(
          (r) =>
            r['GFTESTCD'] !== 'MICRISTB' &&
            !(r['GFTESTCD'] === 'SNV' && r['GFTSTDTL'] === 'DETECTION'),
        );
        const local = gf.filter((r) => !panel.includes(r));
        if (s.rand === null) {
          for (const r of panel)
            out.push(at('GF', r, 'GFSYM', 'panel record for a subject not randomized'));
          return;
        }
        const maxLocal = Math.max(0, ...local.map((r) => Number(r['GFSEQ'])));
        for (const r of panel)
          if (Number(r['GFSEQ']) <= maxLocal)
            out.push(at('GF', r, 'GFSEQ', 'panel record numbered before a local-test record'));
        for (const g of S.panel.genes) {
          const mine = gf.filter((r) => r['GFSYM'] === g.symbol);
          const det = mine.filter((r) => r['GFTESTCD'] === g.test && r['GFTSTDTL'] === 'DETECTION');
          const chg = mine.filter((r) => r['GFTSTDTL'] === 'PREDICTED AMINO ACID CHANGE');
          if (det.length !== 1)
            out.push(
              on('GF', s.u, 'GFSYM', g.symbol, `${g.symbol}: ${det.length} detection records`),
            );
          const want = det[0]?.['GFSTRESC'] === 'DETECTED' && g.test !== 'CPNUMAMP' ? 1 : 0;
          if (chg.length !== want)
            out.push(
              on(
                'GF',
                s.u,
                'GFSYM',
                g.symbol,
                `${g.symbol}: ${chg.length} protein changes, ${want} expected`,
              ),
            );
        }
      }),
  ),
  rule(
    'CL-S030',
    'ERROR',
    'LB holds one ORV-BM1 record (LBTESTCD ORVBM1) for every randomized subject and none for anyone else: a result above 0 in U/mL (LBSTRESN, LBSTRESU), or no result and LBSTAT = NOT DONE.',
    ['data-spec §4 LB', 'data-spec §5.5 A36'],
    ['A36'],
    (_, ctx) =>
      perSubject(ctx.sdtmSubjects(), (s, out) => {
        const lb = s.rows('LB').filter((r) => r['LBTESTCD'] === 'ORVBM1');
        if (s.rand === null) {
          for (const r of lb)
            out.push(at('LB', r, 'LBTESTCD', 'ORV-BM1 for a subject not randomized'));
          return;
        }
        if (lb.length !== 1)
          out.push(on('LB', s.u, 'LBTESTCD', lb.length, `${lb.length} ORV-BM1 records`));
        for (const r of lb) {
          const v = r['LBSTRESN'];
          const valued =
            typeof v === 'number' && v > 0 && r['LBSTRESU'] === 'U/mL' && r['LBSTAT'] === null;
          const notDone = v === null && r['LBSTRESC'] === null && r['LBSTAT'] === 'NOT DONE';
          if (!valued && !notDone)
            out.push(at('LB', r, 'LBSTRESN', `ORV-BM1 ${String(v)} / ${String(r['LBSTAT'])}`));
        }
      }),
  ),
];
