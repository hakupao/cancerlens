import type { Row, SdtmData } from '../../src/pipeline/sdtm/types.ts';

/**
 * An independent, deliberately plain implementation of OS, PFS (AVAL / CNSR) and BOR, written
 * straight from data-spec §5.0, §5.2 and §5.3. It reads only SDTM, does its own date arithmetic
 * and imports nothing from src/pipeline/adam. The gap rule is written differently from the
 * engine: it counts the planned assessments missed after the last adequate one, instead of
 * comparing with the planned day of slot k + 2.
 */
export interface OracleRow {
  USUBJID: string;
  PFS: { AVAL: number; CNSR: number; branch: string };
  OS: { AVAL: number; CNSR: number };
  BOR: string | null;
}

const day = (v: unknown): number | null => {
  if (typeof v !== 'string' || v.length !== 10) return null;
  const t = Date.UTC(Number(v.slice(0, 4)), Number(v.slice(5, 7)) - 1, Number(v.slice(8, 10)));
  return Math.round(t / 86400000);
};

// Planned assessment study days: weeks 8..48 every 8 weeks, then every 12 weeks (a long list).
const PLANNED: number[] = [];
for (let w = 8; w <= 48; w += 8) PLANNED.push(w * 7);
for (let w = 60; w <= 60 + 12 * 200; w += 12) PLANNED.push(w * 7);

function slot(studyDay: number): number {
  // candidates: slot 0 (day 1) and every planned day; nearest wins, ties go to the earlier one
  const all = [1, ...PLANNED];
  let best = 0;
  for (let i = 1; i < all.length; i += 1) {
    if (Math.abs(all[i]! - studyDay) < Math.abs(all[best]! - studyDay)) best = i;
  }
  if (Math.abs(all[best]! - studyDay) <= 14) return best;
  let floor = 0;
  for (let i = 0; i < all.length; i += 1) if (all[i]! <= studyDay) floor = i;
  return floor;
}

export function oracle(sdtm: SdtmData): OracleRow[] {
  const cut = day(sdtm.meta.DCUTDT) as number;
  const of = (d: string, u: string) =>
    (sdtm.domains[d] ?? []).filter((r: Row) => r['USUBJID'] === u);
  const out: OracleRow[] = [];
  for (const dm of sdtm.domains['DM'] ?? []) {
    const u = dm['USUBJID'] as string;
    const ds = of('DS', u);
    const randRec = ds.find((r) => r['DSDECOD'] === 'RANDOMIZED');
    if (!randRec) continue; // ITT only
    const rand = day(randRec['DSSTDTC']) as number;
    const death = day(dm['DTHDTC']);
    const ovr = of('RS', u)
      .filter((r) => r['RSTESTCD'] === 'OVRLRESP')
      .map((r) => ({ d: day(r['RSDTC']) as number, v: r['RSSTRESC'] as string }))
      .sort((a, b) => a.d - b.d);
    const adequate = ovr.filter((o) => o.v !== 'NE' && o.d <= cut);
    const pd = adequate.find((o) => o.v === 'PD')?.d ?? null;
    const nacts = of('CM', u)
      .filter((r) => r['CMCAT'] === 'SUBSEQUENT ANTICANCER THERAPY')
      .map((r) => day(r['CMSTDTC']))
      .filter((x): x is number => x !== null);
    const nact = nacts.length ? Math.min(...nacts) : null;
    const lastAdequateOnOrBefore = (d: number) => {
      const xs = adequate.filter((o) => o.d <= d);
      return xs.length ? xs[xs.length - 1]!.d : null;
    };
    const av = (d: number) => d - rand + 1;

    // OS
    let alive = rand;
    const bump = (d: number | null) => {
      if (d !== null && d <= cut && d > alive) alive = d;
    };
    for (const r of of('EX', u)) [r['EXSTDTC'], r['EXENDTC']].forEach((x) => bump(day(x)));
    for (const r of of('TR', u)) if (r['TRSTAT'] !== 'NOT DONE') bump(day(r['TRDTC']));
    for (const r of of('RS', u)) if (r['RSORRES'] !== null) bump(day(r['RSDTC']));
    for (const r of of('AE', u)) [r['AESTDTC'], r['AEENDTC']].forEach((x) => bump(day(x)));
    for (const r of ds)
      if (r['DSDECOD'] !== 'DEATH' && r['DSDECOD'] !== 'LOST TO FOLLOW-UP') bump(day(r['DSSTDTC']));
    for (const r of of('SS', u)) if (r['SSSTRESC'] === 'ALIVE') bump(day(r['SSDTC']));
    const os =
      death !== null && death <= cut ? { AVAL: av(death), CNSR: 0 } : { AVAL: av(alive), CNSR: 1 };

    // PFS
    const dth = death !== null && death <= cut ? death : null;
    const ev = [pd, dth].filter((x): x is number => x !== null);
    const e = ev.length ? Math.min(...ev) : null;
    let pfs: OracleRow['PFS'];
    if (nact !== null && (e === null || nact < e)) {
      pfs = {
        AVAL: av(lastAdequateOnOrBefore(nact) ?? rand),
        CNSR: 1,
        branch: '1 new therapy',
      };
    } else {
      let missedTwice = false;
      if (e !== null) {
        const l = lastAdequateOnOrBefore(e - 1);
        const k = l === null ? 0 : slot(av(l));
        const lastPlanned = k === 0 ? 1 : PLANNED[k - 1]!;
        // planned assessments after the last adequate one whose window closed before the event
        const missed = PLANNED.filter((p) => p > lastPlanned && p + 7 < av(e)).length;
        if (missed >= 2) {
          missedTwice = true;
          pfs = { AVAL: av(l ?? rand), CNSR: 1, branch: '2 missed' };
        }
      }
      if (!missedTwice) {
        if (pd !== null && (dth === null || pd <= dth))
          pfs = { AVAL: av(pd), CNSR: 0, branch: '3 PD' };
        else if (dth !== null) pfs = { AVAL: av(dth), CNSR: 0, branch: '4 death' };
        else if (adequate.length)
          pfs = { AVAL: av(lastAdequateOnOrBefore(cut)!), CNSR: 1, branch: '5 last' };
        else pfs = { AVAL: 1, CNSR: 1, branch: '6 none' };
      }
    }

    // BOR (response-evaluable: a baseline target lesion)
    const evaluable = of('TU', u).some((r) => r['TUORRES'] === 'TARGET' && r['TULOBXFL'] === 'Y');
    let bor: string | null = null;
    if (evaluable) {
      const end = Math.min(pd ?? Infinity, nact === null ? Infinity : nact, cut);
      const w = ovr.filter((o) => o.d <= end);
      if (w.some((o) => o.v === 'CR')) bor = 'CR';
      else if (w.some((o) => o.v === 'PR')) bor = 'PR';
      else if (w.some((o) => o.v === 'SD' && av(o.d) >= 42)) bor = 'SD';
      else if (pd !== null && pd <= end) bor = 'PD';
      else bor = 'NE';
    }
    out.push({ USUBJID: u, PFS: pfs!, OS: os, BOR: bor });
  }
  return out;
}
