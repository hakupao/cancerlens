import type { AdamData } from '../../src/pipeline/adam/types.ts';
import type { Row, SdtmData } from '../../src/pipeline/sdtm/types.ts';

/**
 * Consistency assertions that can be judged on the ADaM datasets (data-spec §5.5, the ADaM-level
 * subset, plus ADSL <-> DM). They read the ADaM output and, where an assertion compares layers,
 * the SDTM output; they never call the derivation engine or its helpers (dates are recomputed
 * here). A check returns its violations; empty means it holds.
 */
export type AdamCheck = (adam: AdamData, sdtm: SdtmData) => string[];

const days = (v: unknown): number | null => {
  if (typeof v !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(v)) return null;
  return Date.UTC(Number(v.slice(0, 4)), Number(v.slice(5, 7)) - 1, Number(v.slice(8, 10))) / 864e5;
};
const DS = (a: AdamData, d: string): Row[] => a.datasets[d] ?? [];
const n = (v: unknown): number | null => (typeof v === 'number' ? v : null);
function bySubject(rows: Row[]): Map<string, Row[]> {
  const m = new Map<string, Row[]>();
  for (const r of rows) {
    const k = String(r['USUBJID']);
    const l = m.get(k);
    if (l) l.push(r);
    else m.set(k, [r]);
  }
  return m;
}

interface Subj {
  adsl: Row;
  u: string;
  ds: (d: string) => Row[];
  sd: (d: string) => Row[];
  param: (d: string, p: string) => Row | undefined;
}
function subjects(a: AdamData, s: SdtmData): Subj[] {
  const ai = new Map(Object.entries(a.datasets).map(([k, v]) => [k, bySubject(v)]));
  const si = new Map(Object.entries(s.domains).map(([k, v]) => [k, bySubject(v)]));
  return DS(a, 'ADSL').map((adsl) => {
    const u = String(adsl['USUBJID']);
    const ds = (d: string) => ai.get(d)?.get(u) ?? [];
    return {
      adsl,
      u,
      ds,
      sd: (d: string) => si.get(d)?.get(u) ?? [],
      param: (d: string, p: string) => ds(d).find((r) => r['PARAMCD'] === p),
    };
  });
}
const each = (a: AdamData, s: SdtmData, fn: (x: Subj, out: string[]) => void): string[] => {
  const out: string[] = [];
  for (const x of subjects(a, s)) fn(x, out);
  return out;
};
const pddt = (x: Subj) =>
  n(
    x
      .ds('ADRS')
      .filter((r) => r['PARAMCD'] === 'OVR' && r['AVALC'] === 'PD')
      .map((r) => r['ADT'])
      .sort()[0],
  );

export const ADAM_CHECKS: Record<string, { ref: string; check: AdamCheck }> = {
  'ADSL and DM: one ADSL record per DM subject, and no other': {
    ref: 'A01',
    check: (a, s) => {
      const dm = (s.domains['DM'] ?? []).map((r) => String(r['USUBJID'])).sort();
      const adsl = DS(a, 'ADSL')
        .map((r) => String(r['USUBJID']))
        .sort();
      return JSON.stringify(dm) === JSON.stringify(adsl)
        ? []
        : [`DM ${dm.length} vs ADSL ${adsl.length}`];
    },
  },
  'every ADaM record has a USUBJID in ADSL': {
    ref: 'A01',
    check: (a) => {
      const ids = new Set(DS(a, 'ADSL').map((r) => r['USUBJID']));
      return Object.entries(a.datasets).flatMap(([d, rows]) =>
        rows.filter((r) => !ids.has(r['USUBJID'])).map((r) => `${d} ${String(r['USUBJID'])}`),
      );
    },
  },
  'unique keys: ADSL USUBJID; ADTTE (USUBJID, PARAMCD); ADRS BOR / CBOR once per subject; ADAE (USUBJID, AESEQ)':
    {
      ref: 'A02',
      check: (a) => {
        const out: string[] = [];
        const uniq = (d: string, key: (r: Row) => string | null) => {
          const seen = new Set<string>();
          for (const r of DS(a, d)) {
            const k = key(r);
            if (k === null) continue;
            if (seen.has(k)) out.push(`${d} duplicate ${k}`);
            seen.add(k);
          }
        };
        uniq('ADSL', (r) => String(r['USUBJID']));
        uniq('ADTTE', (r) => `${String(r['USUBJID'])}|${String(r['PARAMCD'])}`);
        uniq('ADRS', (r) =>
          r['PARAMCD'] === 'OVR' ? null : `${String(r['USUBJID'])}|${String(r['PARAMCD'])}`,
        );
        uniq('ADAE', (r) => `${String(r['USUBJID'])}|${String(r['AESEQ'])}`);
        return out;
      },
    },
  'treatment dates: RANDDT <= TRTSDT <= TRTEDT <= DCUTDT; TRTSDT null iff SAFFL = N': {
    ref: 'A06',
    check: (a, s) =>
      each(a, s, (x, out) => {
        const [r, t0, t1, cut] = ['RANDDT', 'TRTSDT', 'TRTEDT', 'DCUTDT'].map((k) =>
          n(x.adsl[k]),
        ) as (number | null)[] as [number | null, number | null, number | null, number | null];
        if ((t0 === null) !== (x.adsl['SAFFL'] === 'N')) out.push(`${x.u} TRTSDT vs SAFFL`);
        if (t0 === null) return;
        if (r === null || t1 === null || cut === null || !(r <= t0 && t0 <= t1 && t1 <= cut))
          out.push(`${x.u} treatment date order`);
      }),
  },
  'PFS <= OS (AVAL) for every ITT subject': {
    ref: 'A07',
    check: (a, s) =>
      each(a, s, (x, out) => {
        if (x.adsl['ITTFL'] !== 'Y') return;
        const p = n(x.param('ADTTE', 'PFS')?.['AVAL']);
        const o = n(x.param('ADTTE', 'OS')?.['AVAL']);
        if (p === null || o === null || p > o) out.push(`${x.u} PFS ${p} OS ${o}`);
      }),
  },
  'death: PFS death event on the OS date = DTHDT; DTHFL = Y iff DTHDT; OS event iff death': {
    ref: 'A08',
    check: (a, s) =>
      each(a, s, (x, out) => {
        const dth = n(x.adsl['DTHDT']);
        if ((x.adsl['DTHFL'] === 'Y') !== (dth !== null)) out.push(`${x.u} DTHFL vs DTHDT`);
        const pfs = x.param('ADTTE', 'PFS');
        const os = x.param('ADTTE', 'OS');
        if (pfs?.['EVNTDESC'] === 'DEATH' && (pfs['ADT'] !== dth || os?.['ADT'] !== dth))
          out.push(`${x.u} PFS death date`);
        if (os && (os['CNSR'] === 0) !== (dth !== null)) out.push(`${x.u} OS event vs death`);
      }),
  },
  'first PD on or before death; no response assessment after death': {
    ref: 'A09',
    check: (a, s) =>
      each(a, s, (x, out) => {
        const dth = n(x.adsl['DTHDT']);
        if (dth === null) return;
        const pd = pddt(x);
        if (pd !== null && pd > dth) out.push(`${x.u} PD after death`);
        if (x.ds('ADRS').some((r) => (n(r['ADT']) ?? -Infinity) > dth))
          out.push(`${x.u} ADRS after death`);
      }),
  },
  'AE timing: ASTDT >= TRTSDT; AENDT >= ASTDT; AEOUT = FATAL iff AESDTH = Y, then AENDT = DTHDT': {
    ref: 'A10',
    check: (a, s) =>
      each(a, s, (x, out) => {
        const t0 = n(x.adsl['TRTSDT']);
        for (const r of x.ds('ADAE')) {
          const st = n(r['ASTDT']);
          const en = n(r['AENDT']);
          if (t0 === null || st === null || st < t0) out.push(`${x.u} AE before first dose`);
          if (en !== null && st !== null && en < st) out.push(`${x.u} AE ends before start`);
          const fatal = r['AEOUT'] === 'FATAL';
          if (fatal !== (r['AESDTH'] === 'Y')) out.push(`${x.u} AEOUT vs AESDTH`);
          if (fatal && en !== x.adsl['DTHDT']) out.push(`${x.u} fatal AE end != DTHDT`);
        }
      }),
  },
  'BOR agrees with the best % change (ADTR DTYPE = MINIMUM)': {
    ref: 'A11',
    check: (a, s) =>
      each(a, s, (x, out) => {
        const bor = x.param('ADRS', 'BOR')?.['AVALC'];
        if (bor === undefined) return;
        const best = x.ds('ADTR').find((r) => r['DTYPE'] === 'MINIMUM');
        const p = n(best?.['PCHG']);
        if (bor === 'CR' && p !== -100) out.push(`${x.u} CR with best ${p}`);
        if (bor === 'PR' && (p === null || p > -30)) out.push(`${x.u} PR with best ${p}`);
        if (p === -100 && bor !== 'CR' && bor !== 'PR') out.push(`${x.u} -100 with ${String(bor)}`);
        // PCHG <= -30 at a scan whose response is not PD, within the BOR window -> CR / PR
        const ovr = new Map(
          x
            .ds('ADRS')
            .filter((r) => r['PARAMCD'] === 'OVR')
            .map((r) => [r['ADT'], r['AVALC']]),
        );
        const pd = pddt(x) ?? Infinity;
        const nact = n(x.adsl['NACTDT']);
        const end = Math.min(pd, nact === null ? Infinity : nact);
        for (const r of x.ds('ADTR')) {
          const pc = n(r['PCHG']);
          const adt = n(r['ADT']);
          if (r['DTYPE'] !== null || pc === null || adt === null || pc > -30 || adt > end) continue;
          if (ovr.get(adt) !== 'PD' && bor !== 'CR' && bor !== 'PR')
            out.push(`${x.u} PCHG ${pc} at a non-PD scan, BOR ${String(bor)}`);
        }
      }),
  },
  'CNSR is 0 or 1; CNSR = 0 only for DISEASE PROGRESSION / DEATH; AVAL >= 1': {
    ref: 'A13',
    check: (a) =>
      DS(a, 'ADTTE').flatMap((r) => {
        const out: string[] = [];
        const u = String(r['USUBJID']);
        if (r['CNSR'] !== 0 && r['CNSR'] !== 1) out.push(`${u} CNSR ${String(r['CNSR'])}`);
        if (r['CNSR'] === 0 && r['EVNTDESC'] !== 'DISEASE PROGRESSION' && r['EVNTDESC'] !== 'DEATH')
          out.push(`${u} event ${String(r['EVNTDESC'])}`);
        if ((n(r['AVAL']) ?? 0) < 1) out.push(`${u} AVAL ${String(r['AVAL'])}`);
        return out;
      }),
  },
  'DOR exists iff BOR is CR or PR; DOR starts >= RANDDT + 42': {
    ref: 'A14',
    check: (a, s) =>
      each(a, s, (x, out) => {
        const bor = x.param('ADRS', 'BOR')?.['AVALC'];
        const dor = x.param('ADTTE', 'DOR');
        if ((bor === 'CR' || bor === 'PR') !== (dor !== undefined)) out.push(`${x.u} DOR vs BOR`);
        const r = n(x.adsl['RANDDT']);
        if (dor && (r === null || (n(dor['STARTDT']) ?? 0) < r + 42)) out.push(`${x.u} DOR start`);
      }),
  },
  'new therapy after the last dose (after RANDDT if not treated); before PD in <= 10% of ITT': {
    ref: 'A15',
    check: (a, s) => {
      let itt = 0;
      let early = 0;
      const out = each(a, s, (x, o) => {
        if (x.adsl['ITTFL'] !== 'Y') return;
        itt += 1;
        const nact = n(x.adsl['NACTDT']);
        if (nact === null) return;
        const after = n(x.adsl['TRTEDT']) ?? n(x.adsl['RANDDT']);
        if (after === null || nact <= after) o.push(`${x.u} NACTDT too early`);
        const pd = pddt(x);
        if (pd === null || nact < pd) early += 1;
      });
      if (itt === 0 || early / itt > 0.1)
        out.push(`${early} of ${itt} start new therapy before PD`);
      return out;
    },
  },
  'populations: SAFFL = Y => ITTFL = Y; ITTFL = RANDFL; RSEVALFL = Y => ITTFL = Y': {
    ref: 'A16',
    check: (a) =>
      DS(a, 'ADSL').flatMap((r) => {
        const u = String(r['USUBJID']);
        const out: string[] = [];
        if (r['SAFFL'] === 'Y' && r['ITTFL'] !== 'Y') out.push(`${u} SAFFL`);
        if (r['ITTFL'] !== r['RANDFL']) out.push(`${u} ITTFL`);
        if (r['RSEVALFL'] === 'Y' && r['ITTFL'] !== 'Y') out.push(`${u} RSEVALFL`);
        return out;
      }),
  },
  'strata as randomized agree with RASSTAT / PRIMSIDE / ECOGBL for >= 97% of ITT': {
    ref: 'A17',
    check: (a) => {
      const itt = DS(a, 'ADSL').filter((r) => r['ITTFL'] === 'Y');
      const bad = itt.filter(
        (r) =>
          r['STRAT1R'] !== `RAS ${String(r['RASSTAT'])}` ||
          r['STRAT2R'] !== r['PRIMSIDE'] ||
          r['STRAT3R'] !== String(r['ECOGBL']),
      ).length;
      return itt.length === 0 || bad / itt.length > 0.03
        ? [`${bad} of ${itt.length} mis-stratified`]
        : [];
    },
  },
  'biomarkers: BRAF MUTANT => RAS WILD-TYPE; ITT => MSS': {
    ref: 'A18',
    check: (a) =>
      DS(a, 'ADSL').flatMap((r) => {
        const u = String(r['USUBJID']);
        const out: string[] = [];
        if (r['BRAFSTAT'] === 'MUTANT' && r['RASSTAT'] !== 'WILD-TYPE')
          out.push(`${u} BRAF with RAS`);
        if (r['ITTFL'] === 'Y' && r['MSISTAT'] !== 'MSS') out.push(`${u} ITT not MSS`);
        return out;
      }),
  },
  'screen failures (RANDFL = N): no TRT01P and no ADTTE / ADRS / ADTR / ADAE records': {
    ref: 'A19',
    check: (a, s) =>
      each(a, s, (x, out) => {
        if (x.adsl['RANDFL'] !== 'N') return;
        if (x.adsl['TRT01P'] !== null) out.push(`${x.u} screen failure with TRT01P`);
        for (const d of ['ADTTE', 'ADRS', 'ADTR', 'ADAE'])
          if (x.ds(d).length > 0) out.push(`${x.u} screen failure has ${d}`);
      }),
  },
  'DCSREAS = DEATH iff DTHFL = Y': {
    ref: 'A24',
    check: (a) =>
      DS(a, 'ADSL')
        .filter((r) => (r['DCSREAS'] === 'DEATH') !== (r['DTHFL'] === 'Y'))
        .map((r) => `${String(r['USUBJID'])} DCSREAS vs DTHFL`),
  },
  'last dose on or before death': {
    ref: 'A21',
    check: (a) =>
      DS(a, 'ADSL')
        .filter(
          (r) =>
            n(r['TRTEDT']) !== null &&
            n(r['DTHDT']) !== null &&
            (r['TRTEDT'] as number) > (r['DTHDT'] as number),
        )
        .map((r) => `${String(r['USUBJID'])} dosed after death`),
  },
  'DTHCAUS = ADVERSE EVENT iff an ADAE record with AEOUT = FATAL': {
    ref: 'A23',
    check: (a, s) =>
      each(a, s, (x, out) => {
        const fatal = x.ds('ADAE').some((r) => r['AEOUT'] === 'FATAL');
        if ((x.adsl['DTHCAUS'] === 'ADVERSE EVENT') !== fatal)
          out.push(`${x.u} DTHCAUS vs fatal AE`);
      }),
  },
  'LSTALVDT <= DTHDT when dead, <= DCUTDT, and backed by a record that proves the subject alive': {
    ref: 'A25 / A29',
    check: (a, s) =>
      each(a, s, (x, out) => {
        const l = n(x.adsl['LSTALVDT']);
        const dth = n(x.adsl['DTHDT']);
        if (l === null) return void out.push(`${x.u} no LSTALVDT`);
        if ((dth !== null && l > dth) || l > (n(x.adsl['DCUTDT']) ?? -Infinity))
          out.push(`${x.u} LSTALVDT late`);
        if (dth !== null) return;
        const at = (d: string, vars: string[], ok: (r: Row) => boolean) =>
          x.sd(d).some((r) => ok(r) && vars.some((v) => days(r[v]) === l));
        const backed =
          n(x.adsl['RANDDT']) === l ||
          at('EX', ['EXSTDTC', 'EXENDTC'], () => true) ||
          at('TR', ['TRDTC'], (r) => r['TRSTAT'] !== 'NOT DONE') ||
          at('RS', ['RSDTC'], (r) => r['RSORRES'] !== null) ||
          at('AE', ['AESTDTC', 'AEENDTC'], () => true) ||
          at(
            'DS',
            ['DSSTDTC'],
            (r) => r['DSDECOD'] !== 'DEATH' && r['DSDECOD'] !== 'LOST TO FOLLOW-UP',
          ) ||
          at('SS', ['SSDTC'], (r) => r['SSSTRESC'] === 'ALIVE');
        if (!backed) out.push(`${x.u} LSTALVDT not backed by a record`);
      }),
  },
  'treatment stopped for ADVERSE EVENT has an ADAE record with AEACN = DRUG WITHDRAWN': {
    ref: 'A26',
    check: (a, s) =>
      each(a, s, (x, out) => {
        if (
          x.adsl['DCTREAS'] === 'ADVERSE EVENT' &&
          !x.ds('ADAE').some((r) => r['AEACN'] === 'DRUG WITHDRAWN')
        )
          out.push(`${x.u} AE discontinuation without DRUG WITHDRAWN`);
      }),
  },
  'single baseline: the ADTR ABLFL record is the TR TRLOBXFL scan, and BSLD = ADTR BASE': {
    ref: 'A28',
    check: (a, s) =>
      each(a, s, (x, out) => {
        const bl = x.ds('ADTR').filter((r) => r['ABLFL'] === 'Y');
        const tr = new Set(
          x
            .sd('TR')
            .filter((r) => r['TRLOBXFL'] === 'Y')
            .map((r) => days(r['TRDTC'])),
        );
        if (bl.length > 1) out.push(`${x.u} ${bl.length} baseline records`);
        const b = bl[0];
        if (b && (tr.size !== 1 || !tr.has(n(b['ADT']))))
          out.push(`${x.u} ADTR baseline != TR baseline`);
        if ((b ? n(b['AVAL']) : null) !== n(x.adsl['BSLD'])) out.push(`${x.u} BSLD != ADTR BASE`);
      }),
  },
  'first subsequent line: NACTDT = SUBL2SDT': {
    ref: 'A31',
    check: (a) =>
      DS(a, 'ADSL')
        .filter((r) => r['NACTDT'] !== r['SUBL2SDT'])
        .map((r) => `${String(r['USUBJID'])} NACTDT != SUBL2SDT`),
  },
  'biologic rule: BIOLCAT = ANTI-EGFR iff RAS and BRAF wild-type and left-sided (source data)': {
    ref: 'A32',
    check: (a) =>
      DS(a, 'ADSL')
        .filter((r) => r['ITTFL'] === 'Y')
        .filter(
          (r) =>
            (r['BIOLCAT'] === 'ANTI-EGFR') !==
            (r['RASSTAT'] === 'WILD-TYPE' &&
              r['BRAFSTAT'] === 'WILD-TYPE' &&
              r['PRIMSIDE'] === 'LEFT'),
        )
        .map((r) => `${String(r['USUBJID'])} biologic ${String(r['BIOLOGIC'])}`),
  },
  'TEAE flag: Y exactly when SAFFL = Y and TRTSDT <= ASTDT <= TRTEDT + 30': {
    ref: 'TEAE',
    check: (a, s) =>
      each(a, s, (x, out) => {
        const t0 = n(x.adsl['TRTSDT']);
        const t1 = n(x.adsl['TRTEDT']);
        for (const r of x.ds('ADAE')) {
          const st = n(r['ASTDT']);
          const want =
            x.adsl['SAFFL'] === 'Y' &&
            t0 !== null &&
            t1 !== null &&
            st !== null &&
            st >= t0 &&
            st <= t1 + 30;
          if ((r['TRTEMFL'] === 'Y') !== want)
            out.push(`${x.u} AESEQ ${String(r['AESEQ'])} TRTEMFL`);
        }
      }),
  },
  'worst-grade flags: one AOCCIFL per subject, one AOCCPIFL per term, one AOCCSIFL per group, each on a record with the worst TEAE grade':
    {
      ref: 'AE table',
      check: (a, s) =>
        each(a, s, (x, out) => {
          const te = x.ds('ADAE').filter((r) => r['TRTEMFL'] === 'Y');
          const worst = Math.max(...te.map((r) => n(r['ATOXGRN']) ?? 0));
          const fl = x.ds('ADAE').filter((r) => r['AOCCIFL'] === 'Y');
          if (fl.length !== (te.length > 0 ? 1 : 0) || (fl[0] && fl[0]['ATOXGRN'] !== worst))
            out.push(`${x.u} AOCCIFL`);
          for (const [by, flag] of [
            ['AEDECOD', 'AOCCPIFL'],
            ['AEBODSYS', 'AOCCSIFL'],
          ] as const) {
            for (const g of new Set(te.map((r) => r[by]))) {
              const t = te.filter((r) => r[by] === g);
              const p = t.filter((r) => r[flag] === 'Y');
              const w = Math.max(...t.map((r) => n(r['ATOXGRN']) ?? 0));
              if (p.length !== 1 || p[0]?.['ATOXGRN'] !== w)
                out.push(`${x.u} ${flag} ${String(g)}`);
            }
            if (x.ds('ADAE').some((r) => r[flag] === 'Y' && r['TRTEMFL'] !== 'Y'))
              out.push(`${x.u} ${flag} on a non-TEAE record`);
          }
        }),
    },
};
