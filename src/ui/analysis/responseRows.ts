/**
 * The subject-level rows of the response section's three linked charts, from the ADaM rows in the
 * browser and the current group's subjects (no engine request: docs/request-protocol.md returns
 * aggregates only; the swimmer is the data page's Timeline lane, `timeline/model.ts`). Pure: no
 * DOM, no dictionary.
 *
 * - **Waterfall** (data-spec V8): one bar per subject of the group with an ADTR SUMDIAM record of
 *   `DTYPE = MINIMUM` (a baseline and a post-baseline sum within the BOR window: data-spec §5.3),
 *   its height that record's `PCHG`, sorted from the largest increase to the largest decrease
 *   (ties by subject id). The others are `noBar`, each with its BOR.
 * - **Spider** (V9): one line per subject with at least one post-baseline SUMDIAM record
 *   (`ANL01FL = Y`, a `PCHG`): the baseline at (0, 0), then each record at its month since
 *   randomization. It can hold a subject the waterfall has not (all records after the window).
 * - **Swimmer** (V10): the Timeline lane of each randomized subject of the group, and the first
 *   response (the earliest OVR of CR or PR), drawn for responders.
 * - **Order**: the waterfall's order, then the spider-only subjects (by their lowest change), then
 *   the rest by subject id: the order of ← / → in all three charts.
 *
 * BOR and CBOR are the ADRS parameter records (AVALC); the duration of response is ADTTE DOR AVAL.
 */
import { DAYS_PER_MONTH } from '../timeline/scale.ts';
import { dayOf, swimLane, type Lane, type Row } from '../timeline/model.ts';

export type ResponseParam = 'BOR' | 'CBOR';

export interface SubjectInfo {
  usubjid: string;
  /** TRT01P. */
  arm: string | null;
  /** The best overall response of the parameter shown; null without a record. */
  bor: string | null;
  /** The waterfall's value (`PCHG` of the MINIMUM record); null without a bar. */
  best: number | null;
  /** Duration of response (ADTTE DOR AVAL, days) and whether it is censored; null when none. */
  dor: { days: number; censored: boolean } | null;
}

export interface SpiderPoint {
  day: number;
  month: number;
  pchg: number;
}

export interface ResponseRows {
  /** Every subject of the group, by usubjid. */
  info: Map<string, SubjectInfo>;
  /** The waterfall's bars, in drawing order. */
  waterfall: SubjectInfo[];
  /** The group's subjects without a bar. */
  noBar: SubjectInfo[];
  /** The spider's lines: points from the baseline (0, 0). */
  spider: { subject: SubjectInfo; points: SpiderPoint[] }[];
  /** The swimmer's lanes and first responses (null for a non-responder). */
  lanes: {
    subject: SubjectInfo;
    lane: Lane;
    firstResponse: { day: number; value: string } | null;
  }[];
  /** All subjects of the group in the charts' common order. */
  order: string[];
}

export interface ResponseData {
  adsl: readonly Row[];
  adrs: readonly Row[];
  adtr: readonly Row[];
  adtte: readonly Row[];
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);
const byId = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const RESPONDER = new Set(['CR', 'PR']);

/** Rows grouped by USUBJID, keeping the dataset order. */
function bySubject(rows: readonly Row[], keep: (r: Row) => boolean): Map<string, Row[]> {
  const out = new Map<string, Row[]>();
  for (const r of rows) {
    if (!keep(r)) continue;
    const u = str(r['USUBJID']);
    if (u === null) continue;
    const list = out.get(u);
    if (list) list.push(r);
    else out.set(u, [r]);
  }
  return out;
}

/** Whether a subject responded (CR or PR) under the parameter shown. */
export const isResponder = (s: SubjectInfo): boolean => s.bor !== null && RESPONDER.has(s.bor);

export function responseRows(
  data: ResponseData,
  subjects: readonly string[],
  param: ResponseParam,
): ResponseRows {
  const inGroup = new Set(subjects);
  const adsl = new Map<string, Row>();
  for (const r of data.adsl) {
    const u = str(r['USUBJID']);
    if (u !== null && inGroup.has(u)) adsl.set(u, r);
  }
  const bor = new Map<string, string>();
  for (const r of data.adrs)
    if (r['PARAMCD'] === param && inGroup.has(String(r['USUBJID'])))
      bor.set(String(r['USUBJID']), str(r['AVALC']) ?? '');
  const ovr = bySubject(
    data.adrs,
    (r) => r['PARAMCD'] === 'OVR' && inGroup.has(String(r['USUBJID'])),
  );
  const sum = bySubject(
    data.adtr,
    (r) => r['PARAMCD'] === 'SUMDIAM' && inGroup.has(String(r['USUBJID'])),
  );
  const dor = new Map<string, { days: number; censored: boolean }>();
  for (const r of data.adtte) {
    const u = String(r['USUBJID']);
    const t = num(r['AVAL']);
    if (r['PARAMCD'] === 'DOR' && inGroup.has(u) && t !== null)
      dor.set(u, { days: t, censored: r['CNSR'] === 1 });
  }

  const info = new Map<string, SubjectInfo>();
  for (const u of subjects) {
    const recs = sum.get(u) ?? [];
    const min = recs.find((r) => r['DTYPE'] === 'MINIMUM');
    info.set(u, {
      usubjid: u,
      arm: str(adsl.get(u)?.['TRT01P']),
      bor: bor.get(u) ?? null,
      best: min ? num(min['PCHG']) : null,
      dor: dor.get(u) ?? null,
    });
  }
  const all = [...info.values()];
  const waterfall = all
    .filter((s) => s.best !== null)
    .sort((a, b) => b.best! - a.best! || byId(a.usubjid, b.usubjid));
  const noBar = all.filter((s) => s.best === null);

  const spider: ResponseRows['spider'] = [];
  for (const s of all) {
    const randdt = num(adsl.get(s.usubjid)?.['RANDDT']);
    if (randdt === null) continue;
    const post = (sum.get(s.usubjid) ?? [])
      .filter(
        (r) =>
          r['DTYPE'] == null &&
          r['ABLFL'] !== 'Y' &&
          r['ANL01FL'] === 'Y' &&
          num(r['PCHG']) !== null &&
          num(r['ADT']) !== null,
      )
      .map((r) => {
        const day = dayOf(num(r['ADT'])!, randdt);
        return { day, month: day / DAYS_PER_MONTH, pchg: num(r['PCHG'])! };
      })
      .sort((a, b) => a.day - b.day);
    if (post.length) spider.push({ subject: s, points: [{ day: 0, month: 0, pchg: 0 }, ...post] });
  }
  const spiderMin = new Map(
    spider.map((l) => [l.subject.usubjid, Math.min(...l.points.slice(1).map((p) => p.pchg))]),
  );

  const lanes: ResponseRows['lanes'] = [];
  for (const s of all) {
    const row = adsl.get(s.usubjid);
    if (!row) continue;
    const recs = ovr.get(s.usubjid) ?? [];
    const lane = swimLane(row, recs);
    if (!lane) continue;
    let first: { date: number; value: string } | null = null;
    for (const r of recs) {
      const d = num(r['ADT']);
      const v = str(r['AVALC']);
      if (d === null || v === null || !RESPONDER.has(v)) continue;
      if (!first || d < first.date) first = { date: d, value: v };
    }
    lanes.push({
      subject: s,
      lane,
      firstResponse:
        isResponder(s) && first
          ? { day: dayOf(first.date, lane.randdt), value: first.value }
          : null,
    });
  }

  const inWaterfall = new Set(waterfall.map((s) => s.usubjid));
  const spiderOnly = spider
    .filter((l) => !inWaterfall.has(l.subject.usubjid))
    .map((l) => l.subject.usubjid)
    .sort((a, b) => spiderMin.get(b)! - spiderMin.get(a)! || byId(a, b));
  const placed = new Set([...inWaterfall, ...spiderOnly]);
  const order = [
    ...waterfall.map((s) => s.usubjid),
    ...spiderOnly,
    ...all
      .map((s) => s.usubjid)
      .filter((u) => !placed.has(u))
      .sort(byId),
  ];
  const rank = new Map(order.map((u, i) => [u, i]));
  spider.sort((a, b) => rank.get(a.subject.usubjid)! - rank.get(b.subject.usubjid)!);
  lanes.sort((a, b) => rank.get(a.subject.usubjid)! - rank.get(b.subject.usubjid)!);
  return { info, waterfall, noBar, spider, lanes, order };
}

/** Why a subject is not in a chart (the reading says so instead of showing no highlight). */
export type Absence = 'noBaseline' | 'afterWindow' | 'notResponder' | 'notRandomized' | null;

export function absence(
  rows: ResponseRows,
  usubjid: string,
  chart: 'waterfall' | 'spider' | 'swimmer',
  swimmerAll: boolean,
): Absence {
  const s = rows.info.get(usubjid);
  if (!s) return null;
  if (chart === 'waterfall') {
    if (s.best !== null) return null;
    return rows.spider.some((l) => l.subject.usubjid === usubjid) ? 'afterWindow' : 'noBaseline';
  }
  if (chart === 'spider')
    return rows.spider.some((l) => l.subject.usubjid === usubjid) ? null : 'noBaseline';
  const lane = rows.lanes.find((l) => l.subject.usubjid === usubjid);
  if (!lane) return 'notRandomized';
  return swimmerAll || isResponder(s) ? null : 'notResponder';
}
