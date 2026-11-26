import { isoToDays } from '../sdtm/dates.ts';
import type { Row, SdtmData, Subject } from './types.ts';

export type { Subject };

/** The value of `make()` for this subject, computed on first use. */
export function memo<T>(s: Subject, key: string, make: () => T): T {
  if (!s.cache.has(key)) s.cache.set(key, make());
  return s.cache.get(key) as T;
}

/** Subjects in DM order; dataset-level records (RELREC, USUBJID null) belong to nobody. */
export function buildSubjects(sdtm: SdtmData): Subject[] {
  const idx = new Map<string, Map<string, Row[]>>();
  for (const [d, rows] of Object.entries(sdtm.domains)) {
    for (const r of rows) {
      const u = r['USUBJID'];
      if (typeof u !== 'string') continue;
      let m = idx.get(u);
      if (!m) idx.set(u, (m = new Map()));
      const l = m.get(d);
      if (l) l.push(r);
      else m.set(d, [r]);
    }
  }
  return (sdtm.domains['DM'] ?? []).map((dm) => {
    const USUBJID = dm['USUBJID'] as string;
    const m = idx.get(USUBJID) ?? new Map<string, Row[]>();
    return { USUBJID, rows: (d) => m.get(d) ?? [], cache: new Map() };
  });
}

export const days = isoToDays;

export const matches = (r: Row, where: Record<string, unknown> | undefined): boolean =>
  !where ||
  Object.entries(where).every(([k, v]) =>
    Array.isArray(v) ? v.includes(r[k] ?? null) : r[k] === v,
  );

/** An investigator time-point response (RS OVRLRESP, RECIST 1.1) as whole days. */
export interface Ovr {
  adt: number;
  avalc: string;
  seq: number;
  visit: string | null;
  visitnum: number | null;
  row: Row;
}

/** The subject's RECIST 1.1 overall responses in date order (same date: visit number). */
export function overallResponses(s: Subject): Ovr[] {
  return memo(s, 'ovr', () =>
    s
      .rows('RS')
      .filter((r) => r['RSCAT'] === 'RECIST 1.1' && r['RSTESTCD'] === 'OVRLRESP')
      .map((row) => {
        const adt = days(row['RSDTC']);
        if (adt === null) throw new Error(`${s.USUBJID}: OVRLRESP without a full date`);
        return {
          adt,
          avalc: String(row['RSSTRESC']),
          seq: row['RSSEQ'] as number,
          visit: (row['VISIT'] as string | null) ?? null,
          visitnum: (row['VISITNUM'] as number | null) ?? null,
          row,
        };
      })
      .sort((a, b) => a.adt - b.adt || (a.visitnum ?? 0) - (b.visitnum ?? 0)),
  );
}
