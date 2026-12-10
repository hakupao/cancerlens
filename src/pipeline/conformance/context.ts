import { crfDays, isoDays } from './dates.ts';
import type {
  AdamSubject,
  CdashSubject,
  ConformanceInput,
  Context,
  DateCell,
  Row,
  SdtmSubject,
} from './types.ts';

/** SDTM date variables: --DTC, and the two end-relative-to-reference timing points. */
export const isSdtmDateVar = (v: string) => v.endsWith('DTC') || v === 'AEENTPT' || v === 'CMENTPT';
const isCrfDateField = (v: string) => v.endsWith('DAT');

/** The date fields of a record, deciding each field name once. */
function dateKeys(r: Row, seen: Map<string, boolean>, test: (k: string) => boolean): string[] {
  const out: string[] = [];
  for (const k in r) {
    let d = seen.get(k);
    if (d === undefined) seen.set(k, (d = test(k)));
    if (d) out.push(k);
  }
  return out;
}

function bySubject(rows: readonly Row[], key: (r: Row) => string): Map<string, Row[]> {
  const m = new Map<string, Row[]>();
  for (const r of rows) {
    const k = key(r);
    const l = m.get(k);
    if (l) l.push(r);
    else m.set(k, [r]);
  }
  return m;
}
const usubjid = (r: Row) => String(r['USUBJID']);
export const cdashKey = (r: Row) => `${String(r['SITEID'])}-${String(r['SUBJID'])}`;

function once<T>(fn: () => T): () => T {
  let done = false;
  let v: T;
  return () => {
    if (!done) {
      v = fn();
      done = true;
    }
    return v;
  };
}

/** Per-subject views of each layer, built once per run and shared by the rules. */
export function makeContext(input: ConformanceInput): Context {
  const sdtmIndex = once(() => {
    const idx = new Map<string, Map<string, Row[]>>();
    for (const [d, rows] of Object.entries(input.sdtm?.domains ?? {}))
      idx.set(d, bySubject(rows, usubjid));
    return idx;
  });
  const sdtmSubjects = once((): SdtmSubject[] => {
    const idx = sdtmIndex();
    return (input.sdtm?.domains['DM'] ?? []).map((dm) => {
      const u = usubjid(dm);
      const rows = (d: string) => idx.get(d)?.get(u) ?? [];
      const r = rows('DS').find((x) => x['DSDECOD'] === 'RANDOMIZED');
      return { u, dm, rand: r ? isoDays(r['DSSTDTC']) : null, rows };
    });
  });
  const adamSubjects = once((): AdamSubject[] => {
    const ai = new Map(
      Object.entries(input.adam?.datasets ?? {}).map(([k, v]) => [k, bySubject(v, usubjid)]),
    );
    const si = sdtmIndex();
    return (input.adam?.datasets['ADSL'] ?? []).map((adsl) => {
      const u = usubjid(adsl);
      const ds = (d: string) => ai.get(d)?.get(u) ?? [];
      return {
        u,
        adsl,
        ds,
        sd: (d: string) => si.get(d)?.get(u) ?? [],
        param: (d: string, p: string) => ds(d).find((r) => r['PARAMCD'] === p),
      };
    });
  });
  const cdashSubjects = once((): CdashSubject[] => {
    const forms = (input.cdash?.forms ?? {}) as unknown as Record<string, readonly Row[]>;
    const study = input.cdash?.meta.STUDYID ?? '';
    const by = new Map<string, Map<string, Row[]>>();
    for (const [form, rows] of Object.entries(forms)) {
      for (const r of rows) {
        const k = cdashKey(r);
        let m = by.get(k);
        if (!m) by.set(k, (m = new Map()));
        const list = m.get(form);
        if (list) list.push(r);
        else m.set(form, [r]);
      }
    }
    return [...by.entries()].map(([k, fm]) => {
      const rows = (f: string) => fm.get(f) ?? [];
      const rand = rows('F08')[0] ?? null;
      const doses = rows('F12')
        .map((r) => crfDays(r['EXSTDAT']))
        .filter((d): d is number => d !== null)
        .sort((a, b) => a - b);
      const dd = rows('F19')[0];
      return {
        key: k,
        u: `${study}-${k}`,
        forms: fm,
        rows,
        rand,
        randDate: rand ? crfDays(rand['DSSTDAT']) : null,
        doses,
        firstDose: doses[0] ?? null,
        lastDose: doses[doses.length - 1] ?? null,
        death: dd ? crfDays(dd['DTHDAT']) : null,
      };
    });
  });
  const sdtmDates = once((): DateCell[] => {
    const seen = new Map<string, boolean>();
    const out: DateCell[] = [];
    for (const [dataset, rows] of Object.entries(input.sdtm?.domains ?? {}))
      for (const r of rows)
        for (const k of dateKeys(r, seen, isSdtmDateVar)) {
          const v = r[k] ?? null;
          if (v !== null) out.push({ dataset, r, k, v, days: isoDays(v) });
        }
    return out;
  });
  const sdtmDatesBySubject = once(() => {
    const m = new Map<string, DateCell[]>();
    for (const c of sdtmDates()) {
      const u = String(c.r['USUBJID']);
      const l = m.get(u);
      if (l) l.push(c);
      else m.set(u, [c]);
    }
    return m;
  });
  const crfSeen = new Map<string, boolean>();
  const crfMemo = new Map<string, DateCell[]>();
  const cdashDates = (s: CdashSubject): DateCell[] => {
    let cells = crfMemo.get(s.key);
    if (!cells) {
      cells = [];
      for (const [dataset, rows] of s.forms)
        for (const r of rows)
          for (const k of dateKeys(r, crfSeen, isCrfDateField)) {
            const v = r[k] ?? null;
            cells.push({ dataset, r, k, v, days: crfDays(v) });
          }
      crfMemo.set(s.key, cells);
    }
    return cells;
  };
  return {
    sdtmSubjects,
    adamSubjects,
    cdashSubjects,
    sdtmDates,
    sdtmDatesOf: (u) => sdtmDatesBySubject().get(u) ?? [],
    cdashDates,
  };
}

/** The key of a record within its dataset, as findings report it. */
export function recordKey(dataset: string, r: Row): string | null {
  const kv = (...ks: string[]) => ks.map((k) => `${k}=${String(r[k])}`).join(', ');
  if (/^F\d\d$/.test(dataset)) {
    const k = CDASH_KEYS[dataset];
    return k && k.length > 0 ? kv(...k) : null;
  }
  switch (dataset) {
    case 'DM':
    case 'ADSL':
      return null;
    case 'SV':
      return kv('VISITNUM');
    case 'RELREC':
      return kv('RELID', 'RDOMAIN');
    case 'ADTTE':
      return kv('PARAMCD');
    case 'ADRS':
      return r['PARAMCD'] === 'OVR' ? kv('PARAMCD', 'ADT') : kv('PARAMCD');
    case 'ADTR':
      return kv('PARAMCD', 'ADT', 'DTYPE');
    case 'ADAE':
      return kv('AESEQ');
    default:
      if (dataset.startsWith('SUPP')) return kv('QNAM');
      return kv(`${dataset}SEQ`);
  }
}

/** The fields that identify a record within one subject of a CDASH form (data-spec §3). */
export const CDASH_KEYS: Readonly<Record<string, readonly string[]>> = {
  F01: [],
  F02: [],
  F03: ['IETESTCD'],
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
  F13: ['AETERM', 'AESTDAT'],
  F15: ['CMSCAT'],
  F18: ['VISIT'],
  F20: ['GFSYM', 'GFTEST', 'GFTSTDTL'],
  F21: ['LBTEST'],
};
