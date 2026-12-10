/**
 * The OSKELAN-RW cohort's real-world endpoints (Step 44d), from its analysis datasets (ANL) for
 * the cohort's current group: real-world overall survival (RWOS) and time to next treatment
 * (RWTTNT) as Kaplan–Meier curves, the cumulative incidence of the next treatment line with death
 * before it as the competing event, and, when the curves are split by a field with exactly two
 * levels, the unadjusted Cox hazard ratio of the second level against the first. Pure: no text,
 * no DOM; the page's builders (`src/ui/rwd/endpointsBuild.ts`) only format these fields. The
 * statistics are the engine's own (`engine/stats`).
 *
 * The curves may be split by a baseline field of the cohort's registry only (a category or an
 * ordinal with listed values: the fields a group may be built from, so never the treatment lines,
 * death or the number of metastasis sites, `spec/rwd-fields.json` notRegistered). Comparing
 * survival by the number of lines received is deliberately not offered (immortal-time bias,
 * `docs/rwd-data-spec.md` §9).
 */
import { cumulativeIncidence, grayTest, type Cif, type Gray } from '../stats/cif.ts';
import { coxph, type Cox } from '../stats/cox.ts';
import { atRisk, kaplanMeier, kmMedian } from '../stats/km.ts';
import type { Value } from '../fields.ts';
import { RWD_FIELDS } from '../rwd-fields.ts';
import { MARKERS } from './rwd-explore.ts';
import { KM_MIN_AT_RISK, RISK_STEP_MONTHS, type Cancer } from './rwd-overview.ts';
import { DAYS_PER_MONTH, type Excluded, type KmCurve } from './types.ts';
import type { RwdAnl } from '../../pipeline/rwd/analysis.ts';

/** At most this many curves on one chart (the KM chart's line types tell five apart). A field
 * with more levels in the group is not drawn split. */
export const SPLIT_MAX_LEVELS = 5;

/** A field the curves can be split by. `cancer`: the field applies to that cancer only (a
 * marker), so a split by it keeps that cancer's patients only (the others have no value: "not
 * applicable", which is not a level). */
export interface SplitField {
  id: string;
  values: readonly Value[];
  cancer: Cancer | null;
}

const MARKER_CANCER = new Map<string, Cancer>(MARKERS.map((m) => [`ADSL.${m.variable}`, m.cancer]));

/** The registry's baseline fields with listed values, in its order (not the identifier, the date
 * or the age: an open list, a date, a number). */
export const SPLIT_FIELDS: readonly SplitField[] = RWD_FIELDS.fields
  .filter(
    (f) =>
      (f.kind === 'category' || f.kind === 'ordinal') &&
      !f.open &&
      Array.isArray(f.values) &&
      f.values.length > 0,
  )
  .map((f) => ({
    id: f.id,
    values: f.values as readonly Value[],
    cancer: MARKER_CANCER.get(f.id) ?? null,
  }));

export const splitField = (id: string | null): SplitField | null =>
  id === null ? null : (SPLIT_FIELDS.find((f) => f.id === id) ?? null);

/** One level of the split: a value of the field (in the registry's order), or no value recorded
 * (`key` null, last). */
export interface Level {
  key: Value | null;
  missing: boolean;
  /** Patients of the group (in the field's cancer) with this level. */
  n: number;
}

/**
 * - `none`: not split (one curve of every patient in the group).
 * - `ok`: two to SPLIT_MAX_LEVELS levels with patients, one curve each.
 * - `one-level`: every patient of the group has the same level: one curve, nothing to compare.
 * - `too-many`: more than SPLIT_MAX_LEVELS levels with patients: drawn as one curve, not split.
 */
export type SplitStatus = 'none' | 'ok' | 'one-level' | 'too-many';

/** The endpoint's curves in the shape the KM chart builder reads (`src/ui/charts/build/km.ts`
 * `KmInput`). */
export interface EndpointKm {
  type: 'km';
  param: 'RWOS' | 'RWTTNT';
  /** The field split by (its id), or null: one curve. */
  by: string | null;
  reverse: false;
  group: { base: number; count: number };
  excluded: Excluded;
  riskTimes: number[];
  /** One per level with patients (in the levels' order), or one; each cut where fewer than
   * KM_MIN_AT_RISK patients are still followed (the numbers at risk and the median use every
   * patient). */
  curves: KmCurve[];
}

/** The two competing causes of the cumulative incidence, coded from RWTTNT's EVNTDESC. */
export const CAUSE = { nextLine: 1, death: 2 } as const;
export type CauseKey = keyof typeof CAUSE;

export interface CifLevel {
  key: Value | null;
  missing: boolean;
  /** The cumulative incidence of the next line (cause 1) and of death before it (cause 2). */
  nextLine: Cif;
  death: Cif;
}

export interface EndpointCif {
  /** Patients with a first line (RWTTNT records). */
  n: number;
  nextLine: number;
  death: number;
  censored: number;
  /** One per curve of the split (or one). */
  levels: CifLevel[];
  /** Gray's test (ρ = 0, unstratified) of each cause across the levels; null when not split
   * into two or more levels. */
  gray: Record<CauseKey, Gray> | null;
  /** The last time of any record (days). */
  last: number;
}

/** The unadjusted Cox model of the second level against the first (the reference), for each
 * endpoint: only when the split has exactly two levels with patients. */
export interface EndpointHr {
  reference: Level;
  other: Level;
  rwos: Cox;
  rwttnt: Cox;
}

export interface RwdEndpoints {
  /** The field's cancer when it applies to one cancer only; null otherwise. */
  scope: Cancer | null;
  /** Patients of the group (in the field's cancer). */
  n: number;
  /** Patients of the group of another cancer than the field's, left out of the split. */
  outOfScope: number;
  split: { field: string | null; status: SplitStatus; levels: Level[] };
  rwos: EndpointKm;
  rwttnt: EndpointKm;
  cif: EndpointCif;
  hr: EndpointHr | null;
  /** Two levels, one of them "not recorded": no ratio (a ratio of not recorded against a value
   * has no reading), and the page says why. */
  hrMissingLevel: boolean;
  rows: { adsl: number; rwos: number; rwttnt: number };
}

type Row = RwdAnl['datasets']['ADSL'][number];
const str = (r: Row, k: string) => r[k] as string;
const num = (r: Row, k: string) => r[k] as number;

/** The levels of a field among the given patients: the listed values with patients, then no
 * value. */
export function levelsOf(adsl: readonly Row[], field: SplitField): Level[] {
  const variable = field.id.slice(field.id.indexOf('.') + 1);
  const counts = new Map<Value | null, number>();
  for (const r of adsl) {
    const v = (r[variable] ?? null) as Value | null;
    const k = v !== null && field.values.includes(v) ? v : null;
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  const out: Level[] = field.values
    .filter((v) => counts.has(v))
    .map((v) => ({ key: v, missing: false, n: counts.get(v)! }));
  if (counts.has(null)) out.push({ key: null, missing: true, n: counts.get(null)! });
  return out;
}

/** Each split field's number of levels with patients in the group (in its cancer for a marker):
 * the page offers the fields of SPLIT_MAX_LEVELS levels or fewer. */
export function splitChoices(
  anl: RwdAnl,
  subjects: ReadonlySet<string> | null,
): { id: string; cancer: Cancer | null; levels: number }[] {
  const group = anl.datasets.ADSL.filter((r) => !subjects || subjects.has(str(r, 'USUBJID')));
  return SPLIT_FIELDS.map((f) => ({
    id: f.id,
    cancer: f.cancer,
    levels: levelsOf(f.cancer ? group.filter((r) => r['CANCTYPE'] === f.cancer) : group, f).length,
  }));
}

/** The numbers at risk every RISK_STEP_MONTHS through the last time. */
function riskTimesOf(records: readonly Row[]): number[] {
  let last = 0;
  for (const r of records) last = Math.max(last, num(r, 'AVAL'));
  const step = RISK_STEP_MONTHS * DAYS_PER_MONTH;
  const out: number[] = [];
  for (let k = 0; k * step <= last; k++) out.push(k * step);
  return out;
}

function curve(key: Value | null, missing: boolean, recs: readonly Row[], times: number[]) {
  const km = kaplanMeier(
    recs.map((r) => num(r, 'AVAL')),
    recs.map((r) => 1 - num(r, 'CNSR')),
  );
  return {
    key,
    missing,
    n: km.n,
    events: km.events,
    median: kmMedian(km),
    rows: km.rows.filter((r) => r.nRisk >= KM_MIN_AT_RISK),
    atRisk: atRisk(km, times),
  } as KmCurve;
}

/** The competing-risk coding of an RWTTNT record: a next line is 1, a recorded death before it
 * 2, a censoring 0; any other event is an error (a renamed event must not be counted silently). */
export function causeOf(r: Row): 0 | 1 | 2 {
  if (r['CNSR'] !== 0) return 0;
  if (r['EVNTDESC'] === 'NEXT LINE') return 1;
  if (r['EVNTDESC'] === 'RECORDED DEATH') return 2;
  throw new Error(`RWTTNT: event ${String(r['EVNTDESC'])} is neither a next line nor a death`);
}

/**
 * The endpoints of the patients in `subjects` (every patient when null), split by the field
 * `by` (none when null).
 */
export function endpoints(
  anl: RwdAnl,
  subjects: ReadonlySet<string> | null,
  by: string | null,
): RwdEndpoints {
  const field = splitField(by);
  const group = anl.datasets.ADSL.filter((r) => !subjects || subjects.has(str(r, 'USUBJID')));
  const scope = field?.cancer ?? null;
  const adsl = scope ? group.filter((r) => r['CANCTYPE'] === scope) : group;
  const all = field ? levelsOf(adsl, field) : [];
  const status: SplitStatus = !field
    ? 'none'
    : all.length > SPLIT_MAX_LEVELS
      ? 'too-many'
      : all.length === 1
        ? 'one-level'
        : all.length === 0
          ? 'none'
          : 'ok';
  // the levels drawn: one curve each when split (or the one level), else one curve of everyone
  const drawn = status === 'ok' || status === 'one-level' ? all : [];
  const variable = field ? field.id.slice(field.id.indexOf('.') + 1) : null;
  const levelOf = new Map<string, number>();
  for (const r of adsl) {
    if (!variable || drawn.length === 0) {
      levelOf.set(str(r, 'USUBJID'), 0);
      continue;
    }
    const v = (r[variable] ?? null) as Value | null;
    const k = v !== null && field!.values.includes(v) ? v : null;
    levelOf.set(
      str(r, 'USUBJID'),
      drawn.findIndex((l) => l.key === k),
    );
  }
  const curveKeys: { key: Value | null; missing: boolean }[] = drawn.length
    ? drawn.map((l) => ({ key: l.key, missing: l.missing }))
    : [{ key: null, missing: false }];
  const splitBy = drawn.length ? field!.id : null;

  const km = (param: 'RWOS' | 'RWTTNT'): EndpointKm => {
    const recs = anl.datasets.ADTTE.filter(
      (r) => r['PARAMCD'] === param && levelOf.has(str(r, 'USUBJID')),
    );
    const times = riskTimesOf(recs);
    return {
      type: 'km',
      param,
      by: splitBy,
      reverse: false,
      group: { base: anl.datasets.ADSL.length, count: adsl.length },
      excluded: { noRecord: adsl.length - recs.length, invalid: 0 },
      riskTimes: times,
      curves: curveKeys.map((c, i) =>
        curve(
          c.key,
          c.missing,
          recs.filter((r) => levelOf.get(str(r, 'USUBJID')) === i),
          times,
        ),
      ),
    };
  };
  const rwos = km('RWOS');
  const rwttnt = km('RWTTNT');

  // the competing risks of RWTTNT: the next line against death before it
  const ttnt = anl.datasets.ADTTE.filter(
    (r) => r['PARAMCD'] === 'RWTTNT' && levelOf.has(str(r, 'USUBJID')),
  );
  const time = ttnt.map((r) => num(r, 'AVAL'));
  const status12 = ttnt.map(causeOf);
  const lv = ttnt.map((r) => levelOf.get(str(r, 'USUBJID'))!);
  const levels: CifLevel[] = curveKeys.map((c, i) => {
    const idx = lv.flatMap((x, j) => (x === i ? [j] : []));
    const t = idx.map((j) => time[j]!);
    const s = idx.map((j) => status12[j]!);
    return {
      key: c.key,
      missing: c.missing,
      nextLine: cumulativeIncidence(t, s, { cause: CAUSE.nextLine }),
      death: cumulativeIncidence(t, s, { cause: CAUSE.death }),
    };
  });
  const gray =
    status === 'ok' && ttnt.length > 0
      ? {
          nextLine: grayTest(time, status12, lv, { cause: CAUSE.nextLine }),
          death: grayTest(time, status12, lv, { cause: CAUSE.death }),
        }
      : null;
  const cif: EndpointCif = {
    n: ttnt.length,
    nextLine: status12.filter((s) => s === 1).length,
    death: status12.filter((s) => s === 2).length,
    censored: status12.filter((s) => s === 0).length,
    levels,
    gray,
    last: Math.max(0, ...time),
  };

  // two levels: the second against the first, unadjusted (Efron ties)
  let hr: EndpointHr | null = null;
  const hrMissingLevel = status === 'ok' && drawn.length === 2 && drawn.some((l) => l.missing);
  if (status === 'ok' && drawn.length === 2 && !hrMissingLevel) {
    const cox = (param: 'RWOS' | 'RWTTNT') => {
      const recs = anl.datasets.ADTTE.filter(
        (r) => r['PARAMCD'] === param && levelOf.has(str(r, 'USUBJID')),
      );
      return coxph(
        recs.map((r) => num(r, 'AVAL')),
        recs.map((r) => 1 - num(r, 'CNSR')),
        recs.map((r) => levelOf.get(str(r, 'USUBJID'))!),
      );
    };
    hr = { reference: drawn[0]!, other: drawn[1]!, rwos: cox('RWOS'), rwttnt: cox('RWTTNT') };
  }

  return {
    scope,
    n: adsl.length,
    outOfScope: group.length - adsl.length,
    split: { field: field?.id ?? null, status, levels: all },
    rwos,
    rwttnt,
    cif,
    hr,
    hrMissingLevel,
    rows: {
      adsl: adsl.length,
      rwos: rwos.curves.reduce((s, c) => s + c.n, 0),
      rwttnt: ttnt.length,
    },
  };
}
