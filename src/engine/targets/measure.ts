/**
 * The quantities of the seed-selection targets, measured on one dataset through the engine's
 * requests (aggregate, tte, km, forest, response): no statistics are computed here. Each
 * quantity is a Num (exact where it is a ratio of integers); the derived counts of T13 and T16
 * are counted once per comparison mode, because the rounded mode rounds the values they count.
 */
import type { Value } from '../fields.ts';
import type { Prepared } from '../query/prepare.ts';
import { run } from '../aggregate/run.ts';
import type { AggregateResult, Summary } from '../aggregate/types.ts';
import type {
  ForestResult,
  ForestRow,
  KmResult,
  ResponseResult,
  TteResult,
} from '../analysis/types.ts';
import { isoDate } from '../../pipeline/generate/dates.ts';
import { DCUTDT } from '../../pipeline/generate/constants.ts';
import {
  compare,
  decimal,
  decisionPoints,
  float,
  int,
  months,
  near,
  NONE,
  percent,
  round,
  type Num,
} from './exact.ts';
import { checkOf, threshold, type Check, type Mode, type TargetSpec } from './spec.ts';

export const KVR = 'KVR-3318 + Chemotherapy + Biologic';
export const SOC = 'Chemotherapy + Biologic';
const ARM = 'ADSL.TRT01P';

/** The subgroup variables of the forest plot, study-design §3. */
export const FOREST_SUBGROUPS = [
  'ADSL.AGEGR1',
  'ADSL.SEX',
  'ADSL.REGION1',
  'ADSL.ECOGBL',
  'ADSL.RASSTAT',
  'ADSL.BRAFSTAT',
  'ADSL.PRIMSIDE',
  'ADSL.LIVMETFL',
  'ADSL.METORGGR',
  'ADSL.CHEMOBB',
  'ADSL.BIOLCAT',
  'ADSL.PRADJFL',
] as const;

/** Inner comparisons (of the values a derived count counts) close to a decision point. */
export interface Inner {
  /** Any such comparison (the literal rule). */
  any: boolean;
  /** One on an inexact value. */
  inexact: boolean;
}

export interface Quantity {
  raw: Num;
  /** The value in the rounded mode when it is not just the raw value rounded (derived counts). */
  rounded?: Num;
  /** Why the value is null: not-reached (a median), or the status of the result. */
  reason?: string;
  inner?: Record<Mode, Inner>;
}

/** Plain-JSON intermediate quantities, for the scan record and the reports. */
export type Detail = Record<string, unknown>;

export interface Measurement {
  quantities: Record<string, Quantity>;
  detail: Detail;
  /** The seed's conformance findings (judgeSeed runs the rules; measure() leaves this out). */
  conformance: { errors: number; warnings: number; rules: string[] };
}

type Node = Record<string, unknown>;
const ALL: Node = { and: [] };
const group = (population: string, where: Node = ALL) => ({ v: 1, population, where });
const isIn = (field: string, value: Value[]): Node => ({ field, op: 'in', value });
const is = (field: string, value: 'Y' | 'N'): Node => ({ field, op: 'is', value });
const and = (...xs: Node[]): Node => ({ and: xs });
const or = (...xs: Node[]): Node => ({ or: xs });
const not = (x: Node): Node => ({ not: x });

/** Run a request; the requests here are fixed, so an error is a programming error. */
function req<T>(p: Prepared, r: Node): T {
  const out = run(p, r);
  if (!out.ok) throw new Error(`${String(r['type'])} request: ${JSON.stringify(out.errors)}`);
  return out as T;
}

function aggregate(
  p: Prepared,
  population: string,
  by: string[],
  extra: { where?: Node; source?: string; recordWhere?: Node; metric?: Node } = {},
): AggregateResult {
  return req<AggregateResult>(p, {
    v: 1,
    type: 'aggregate',
    group: group(population, extra.where),
    source: extra.source ?? 'ADSL',
    ...(extra.recordWhere ? { where: extra.recordWhere } : {}),
    by: by.map((field) => ({ field })),
    metric: extra.metric ?? { count: 'subjects' },
  });
}

/** Subjects of population ∩ where. */
const size = (p: Prepared, population: string, where?: Node) =>
  aggregate(p, population, [], { where }).group.count;

/** Subjects per value of one subject-level field (missing under the key null). */
function counts(p: Prepared, population: string, field: string, where?: Node) {
  const m = new Map<Value, number>();
  for (const b of aggregate(p, population, [field], { where }).dims[0]!.buckets)
    m.set(b.key, b.value as number);
  return m;
}
const get = (m: Map<Value, number>, k: Value) => m.get(k) ?? 0;
const occurring = (m: Map<Value, number>) => [...m].filter(([k, v]) => k !== null && v > 0).length;

const noInner = (): Record<Mode, Inner> => ({
  raw: { any: false, inexact: false },
  rounded: { any: false, inexact: false },
});

/** Is v close to a point where the comparison with b changes (per mode)? */
function flag(
  inner: Record<Mode, Inner>,
  v: number,
  b: number,
  places: number,
  tol: number,
  exact: boolean,
) {
  for (const mode of ['raw', 'rounded'] as const)
    if (decisionPoints(b, mode === 'raw' ? null : places).some((x) => near(v, x, tol))) {
      inner[mode].any = true;
      if (!exact) inner[mode].inexact = true;
    }
}

/** Is an integer count inside a check's bounds? */
function inBounds(c: Check, x: number): boolean {
  const lo = c.lower;
  const hi = c.upper;
  if (lo && (x < lo.value || (x === lo.value && !lo.inclusive))) return false;
  if (hi && (x > hi.value || (x === hi.value && !hi.inclusive))) return false;
  return true;
}

/** A > / < / >= / <= comparison of a value with a threshold (op as written in the document). */
function holds(v: Num, op: string, b: number): boolean {
  const c = compare(v, decimal(b));
  if (op === '>') return c > 0;
  if (op === '<') return c < 0;
  if (op === '≥') return c >= 0;
  if (op === '≤') return c <= 0;
  throw new Error(`op ${op}`);
}

/** The three T13 counts of a forest result, per mode, into q; returns the rows for the record. */
export function forestQuantities(
  spec: TargetSpec,
  forest: ForestResult,
  q: Record<string, Quantity>,
) {
  const tol = spec.ambiguity.relative;
  const hp = spec.rounding.hr;
  const crossing = threshold(checkOf(spec, 'forestCrossingOne'), 'crossing').value;
  const ext = checkOf(spec, 'forestExtreme');
  const below = threshold(ext, 'hrBelow');
  const above = threshold(ext, 'hrAbove');
  const minN = threshold(ext, 'minN').value;
  const tolerance = threshold(checkOf(spec, 'forestAwayFromOverall'), 'tolerance').value;
  const rows = forest.rows.filter((r) => r.field !== null);
  const ok = rows.filter((r) => r.status === 'ok') as (ForestRow & {
    hr: number;
    lower: number;
    upper: number;
  })[];
  const overall = forest.overall?.status === 'ok' ? forest.overall.hr : null;
  const n = {
    crossing: { raw: 0, rounded: 0 },
    extreme: { raw: 0, rounded: 0 },
    spread: { raw: 0, rounded: 0 },
  };
  // Rows whose comparison is close to a decision point, counted or not: each could flip.
  const close = {
    crossing: { raw: [0, 0], rounded: [0, 0] },
    extreme: { raw: [0, 0], rounded: [0, 0] },
    spread: { raw: [0, 0], rounded: [0, 0] },
  } as Record<'crossing' | 'extreme' | 'spread', Record<Mode, [number, number]>>;
  const one = decimal(crossing);
  const nearIn = (mode: Mode, v: number, b: number) =>
    decisionPoints(b, mode === 'raw' ? null : hp).some((x) => near(v, x, tol));
  const unit = 10 ** hp;
  const tie = (v: number) => near(v, (Math.floor(v * unit) + 0.5) / unit, tol);
  for (const r of ok) {
    for (const mode of ['raw', 'rounded'] as const) {
      const at = (v: number) => (mode === 'raw' ? float(v) : round(float(v), hp));
      const tally = (k: keyof typeof n, counted: boolean, isNear: boolean) => {
        if (counted) n[k][mode]++;
        if (isNear) close[k][mode][counted ? 0 : 1]++;
      };
      tally(
        'crossing',
        compare(at(r.lower), one) < 0 && compare(at(r.upper), one) > 0,
        nearIn(mode, r.lower, crossing) || nearIn(mode, r.upper, crossing),
      );
      if (r.n >= minN)
        tally(
          'extreme',
          holds(at(r.hr), below.op, below.value) || holds(at(r.hr), above.op, above.value),
          nearIn(mode, r.hr, below.value) || nearIn(mode, r.hr, above.value),
        );
      if (overall !== null) {
        // raw: |hr - overall| > tolerance on the doubles; rounded: on the hazard ratios rounded
        // to the display precision, exactly (in units of the last place).
        const d = Math.abs(r.hr - overall);
        const du = Math.abs(round(float(r.hr), hp).exact![0] - round(float(overall), hp).exact![0]);
        const tu = Math.round(tolerance * unit);
        if (mode === 'raw') tally('spread', d > tolerance, near(d, tolerance, tol));
        else tally('spread', du > tu, (du === tu || du === tu + 1) && (tie(r.hr) || tie(overall)));
      }
    }
  }
  // A close row matters only if flipping it (or several) can move its count across the check's
  // bounds; otherwise the count's outcome is the same either way.
  const inner = (k: keyof typeof n, quantity: string): Record<Mode, Inner> => {
    const c = checkOf(spec, quantity);
    const out = noInner();
    for (const mode of ['raw', 'rounded'] as const) {
      const [counted, uncounted] = close[k][mode];
      const passes = (x: number) => inBounds(c, x);
      const now = passes(n[k][mode]);
      for (let x = n[k][mode] - counted; x <= n[k][mode] + uncounted; x++)
        if (passes(x) !== now) out[mode] = { any: true, inexact: true };
    }
    return out;
  };
  const result = {
    crossing: inner('crossing', 'forestCrossingOne'),
    extreme: inner('extreme', 'forestExtreme'),
    spread: inner('spread', 'forestAwayFromOverall'),
  };
  q['forestCrossingOne'] = {
    raw: int(n.crossing.raw),
    rounded: int(n.crossing.rounded),
    inner: result.crossing,
  };
  q['forestExtreme'] = {
    raw: int(n.extreme.raw),
    rounded: int(n.extreme.rounded),
    inner: result.extreme,
  };
  q['forestAwayFromOverall'] =
    overall === null
      ? { raw: NONE, reason: `overall:${forest.overall?.status ?? forest.status}` }
      : { raw: int(n.spread.raw), rounded: int(n.spread.rounded), inner: result.spread };
  return {
    overall: forest.overall,
    rows: rows.map((r) => ({
      field: r.field,
      key: r.key,
      n: r.n,
      status: r.status,
      hr: r.hr,
      lower: r.lower,
      upper: r.upper,
    })),
    notEstimable: rows
      .filter((r) => r.status !== 'ok')
      .map((r) => `${r.field}=${String(r.key)}:${r.status}`),
  };
}

/** The T16 / T17 quantities (Safety population, actual arm, treatment-emergent AEs) into q. */
export function teaeQuantities(spec: TargetSpec, p: Prepared, q: Record<string, Quantity>) {
  const tol = spec.ambiguity.relative;
  const pp = spec.rounding.percent;
  const teae = is('ADAE.TRTEMFL', 'Y');
  const byArm = (recordWhere: Node) => {
    const m = new Map<Value, { subjects: number; total: number }>();
    for (const b of aggregate(p, 'SAF', ['ADSL.TRT01A'], { source: 'ADAE', recordWhere }).dims[0]!
      .buckets)
      m.set(b.key, { subjects: b.subjects, total: b.total ?? 0 });
    return m;
  };
  const any = byArm(teae);
  const g3 = byArm(and(teae, { field: 'ADAE.ATOXGRN', op: 'between', value: { min: 3 } }));
  const rate = (m: typeof any, arm: string) =>
    percent(m.get(arm)?.subjects ?? 0, m.get(arm)?.total ?? 0);
  q['teaeAnySoc'] = { raw: rate(any, SOC) };
  q['teaeAnyKvr'] = { raw: rate(any, KVR) };
  q['teaeGrade3Soc'] = { raw: rate(g3, SOC) };
  q['teaeGrade3Kvr'] = { raw: rate(g3, KVR) };

  const terms = aggregate(p, 'SAF', ['ADSL.TRT01A', 'ADAE.AEDECOD'], {
    source: 'ADAE',
    recordWhere: teae,
  });
  const nSoc = terms.dims[0]!.buckets.find((b) => b.key === SOC)?.total ?? 0;
  const termKeys = terms.dims[1]!.buckets.map((b) => b.key).filter((k) => k !== null);
  const rates = termKeys.map((k) => ({
    term: k,
    x: terms.cells.find((c) => c.key[0] === SOC && c.key[1] === k)?.subjects ?? 0,
  }));
  const common = checkOf(spec, 'teaeTermsOver20');
  const rare = checkOf(spec, 'teaeTermsUnder5Share');
  const over = threshold(common, 'threshold');
  const under = threshold(rare, 'threshold');
  const nTerms = rare.params?.['terms'] as number;
  const c = { over: { raw: 0, rounded: 0 }, under: { raw: 0, rounded: 0 } };
  const inner = { over: noInner(), under: noInner() };
  for (const { x } of rates) {
    const r = percent(x, nSoc);
    if (r.value === null) continue;
    for (const mode of ['raw', 'rounded'] as const) {
      const v = mode === 'raw' ? r : round(r, pp);
      if (holds(v, over.op, over.value)) c.over[mode]++;
      if (holds(v, under.op, under.value)) c.under[mode]++;
    }
    flag(inner.over, r.value, over.value, pp, tol, true);
    flag(inner.under, r.value, under.value, pp, tol, true);
  }
  q['teaeTermsOver20'] = { raw: int(c.over.raw), rounded: int(c.over.rounded), inner: inner.over };
  q['teaeTermsUnder5Share'] = {
    raw: percent(c.under.raw, nTerms),
    rounded: round(percent(c.under.rounded, nTerms), pp),
    inner: inner.under,
  };
  return {
    safety: Object.fromEntries([...any].map(([k, v]) => [String(k), v.total])),
    anyTeae: Object.fromEntries([...any].map(([k, v]) => [String(k), v.subjects])),
    grade3: Object.fromEntries([...g3].map(([k, v]) => [String(k), v.subjects])),
    registryTerms: termKeys.length,
    socTermCounts: Object.fromEntries(rates.map((r) => [String(r.term), r.x])),
    kvrTermCounts: Object.fromEntries(
      termKeys.map((k) => [
        String(k),
        terms.cells.find((c) => c.key[0] === KVR && c.key[1] === k)?.subjects ?? 0,
      ]),
    ),
    termsOver20: c.over,
    termsUnder5: c.under,
  };
}

function baseline(spec: TargetSpec, p: Prepared, q: Record<string, Quantity>, itt: number) {
  const share = (field: string, key: Value, where?: Node) =>
    percent(get(counts(p, 'ITT', field, where), key), itt);
  const screened = size(p, 'SCREENED');
  q['screened'] = { raw: int(screened) };
  const sf = is('ADSL.RANDFL', 'N');
  const nSf = size(p, 'SCREENED', sf);
  q['screenFailRate'] = { raw: percent(nSf, screened) };
  const reasons = counts(p, 'SCREENED', 'ADSL.SCRFREAS', sf);
  const kinds = checkOf(spec, 'screenFailKinds').params?.['kinds'] as Record<string, string[]>;
  const kindOf = new Map<Value, string>();
  for (const [k, vs] of Object.entries(kinds)) for (const v of vs) kindOf.set(v, k);
  const perKind: Record<string, number> = Object.fromEntries(Object.keys(kinds).map((k) => [k, 0]));
  let missingReason = 0;
  for (const [k, v] of reasons) {
    if (k === null) missingReason += v;
    else perKind[kindOf.get(k) ?? 'other']! += v;
  }
  q['screenFailKinds'] = { raw: int(Object.values(perKind).filter((v) => v > 0).length) };
  q['msiScreenFailShare'] = { raw: percent(get(reasons, 'dMMR / MSI-H tumour'), screened) };

  q['neverTreated'] = { raw: percent(size(p, 'ITT', is('ADSL.SAFFL', 'N')), itt) };
  const age = aggregate(p, 'ITT', [], { metric: { summary: 'ADSL.AGE' } }).total.value as Summary;
  q['ageMedian'] = {
    raw: age.median === null ? NONE : { value: age.median, exact: [2 * age.median, 2] },
  };
  q['ageMin'] = { raw: age.min === null ? NONE : int(age.min) };
  q['ageMax'] = { raw: age.max === null ? NONE : int(age.max) };
  const cut = threshold(checkOf(spec, 'age65'), 'ageCut').value;
  q['age65'] = {
    raw: percent(size(p, 'ITT', { field: 'ADSL.AGE', op: 'between', value: { min: cut } }), itt),
  };
  q['male'] = { raw: share('ADSL.SEX', 'M') };
  const ecog = counts(p, 'ITT', 'ADSL.ECOGBL');
  q['ecog0'] = { raw: percent(get(ecog, 0), itt) };
  q['ecog1'] = { raw: percent(get(ecog, 1), itt) };

  const side = counts(p, 'ITT', 'ADSL.PRIMSIDE');
  const bySide = (field: string, key: string) => {
    const r = aggregate(p, 'ITT', ['ADSL.PRIMSIDE', field]);
    const cell = (s: string) =>
      r.cells.find((c) => c.key[0] === s && c.key[1] === key)?.value as number;
    return { left: cell('LEFT'), right: cell('RIGHT') };
  };
  const ras = bySide('ADSL.RASSTAT', 'MUTANT');
  const braf = bySide('ADSL.BRAFSTAT', 'MUTANT');
  q['rasMutant'] = { raw: share('ADSL.RASSTAT', 'MUTANT') };
  q['rasMutantLeft'] = { raw: percent(ras.left, get(side, 'LEFT')) };
  q['rasMutantRight'] = { raw: percent(ras.right, get(side, 'RIGHT')) };
  q['brafMutant'] = { raw: share('ADSL.BRAFSTAT', 'MUTANT') };
  q['brafMutantLeft'] = { raw: percent(braf.left, get(side, 'LEFT')) };
  q['brafMutantRight'] = { raw: percent(braf.right, get(side, 'RIGHT')) };
  q['brafInRasMutant'] = {
    raw: int(
      size(p, 'ITT', and(isIn('ADSL.BRAFSTAT', ['MUTANT']), isIn('ADSL.RASSTAT', ['MUTANT']))),
    ),
  };
  q['mss'] = { raw: share('ADSL.MSISTAT', 'MSS') };
  q['rightSided'] = { raw: percent(get(side, 'RIGHT'), itt) };
  const sides = checkOf(spec, 'sideMismatch').params as { right: string[]; left: string[] };
  q['sideMismatch'] = {
    raw: int(
      size(
        p,
        'ITT',
        or(
          and(isIn('ADSL.PRIMSITE', sides.right), not(isIn('ADSL.PRIMSIDE', ['RIGHT']))),
          and(isIn('ADSL.PRIMSITE', sides.left), not(isIn('ADSL.PRIMSIDE', ['LEFT']))),
          { field: 'ADSL.PRIMSITE', op: 'isMissing' },
        ),
      ),
    ),
  };
  const site = counts(p, 'ITT', 'ADSL.PRIMSITE');
  q['rectum'] = { raw: percent(get(site, 'RECTUM'), itt) };
  q['synchronous'] = { raw: percent(size(p, 'ITT', is('ADSL.SYNMETFL', 'Y')), itt) };
  const meta = size(p, 'ITT', is('ADSL.SYNMETFL', 'N'));
  q['priorAdjuvant'] = {
    raw: percent(size(p, 'ITT', and(is('ADSL.SYNMETFL', 'N'), is('ADSL.PRADJFL', 'Y'))), meta),
  };
  q['liver'] = { raw: percent(size(p, 'ITT', is('ADSL.LIVMETFL', 'Y')), itt) };
  q['liverOnly'] = { raw: percent(size(p, 'ITT', is('ADSL.LIVONLFL', 'Y')), itt) };
  q['multiSite'] = { raw: share('ADSL.METORGGR', '>=2') };
  const chemo = counts(p, 'ITT', 'ADSL.CHEMOBB');
  q['folfox'] = { raw: percent(get(chemo, 'FOLFOX'), itt) };
  q['folfiri'] = { raw: percent(get(chemo, 'FOLFIRI'), itt) };
  const biocat = counts(p, 'ITT', 'ADSL.BIOLCAT');
  const bio = counts(p, 'ITT', 'ADSL.BIOLOGIC');
  q['antiEgfr'] = { raw: percent(get(biocat, 'ANTI-EGFR'), itt) };
  q['bevacizumab'] = { raw: percent(get(biocat, 'ANTI-VEGF'), itt) };
  q['antiEgfrOutsideRule'] = {
    raw: int(
      size(
        p,
        'ITT',
        and(
          isIn('ADSL.BIOLCAT', ['ANTI-EGFR']),
          not(
            and(
              isIn('ADSL.RASSTAT', ['WILD-TYPE']),
              isIn('ADSL.BRAFSTAT', ['WILD-TYPE']),
              isIn('ADSL.PRIMSIDE', ['LEFT']),
            ),
          ),
        ),
      ),
    ),
  };
  q['cetuximabShare'] = {
    raw: percent(get(bio, 'CETUXIMAB'), get(bio, 'CETUXIMAB') + get(bio, 'PANITUMUMAB')),
  };
  const region = counts(p, 'ITT', 'ADSL.REGION1');
  q['regionNorthAmerica'] = { raw: percent(get(region, 'NORTH AMERICA'), itt) };
  q['regionEurope'] = { raw: percent(get(region, 'EUROPE'), itt) };
  q['regionAsiaPacific'] = { raw: percent(get(region, 'ASIA-PACIFIC'), itt) };
  // Countries and sites are counted over every screened subject (study-design §5.1).
  q['countries'] = { raw: int(occurring(counts(p, 'SCREENED', 'ADSL.COUNTRY'))) };
  q['sites'] = { raw: int(occurring(counts(p, 'SCREENED', 'ADSL.SITEID'))) };

  const siteScreened = counts(p, 'SCREENED', 'ADSL.PRIMSITE');
  return {
    screened,
    screenFailures: nSf,
    screenFailKinds: perKind,
    screenFailMissingReason: missingReason,
    age,
    side: { left: get(side, 'LEFT'), right: get(side, 'RIGHT'), missing: get(side, null) },
    rasMutantBySide: ras,
    brafMutantBySide: braf,
    rectum: {
      itt: get(site, 'RECTUM'),
      screened: get(siteScreened, 'RECTUM'),
      screenedWithSite: screened - get(siteScreened, null),
      left: get(side, 'LEFT'),
    },
    metachronous: meta,
    biologic: Object.fromEntries([...bio].map(([k, v]) => [String(k), v])),
    countriesRandomized: occurring(counts(p, 'ITT', 'ADSL.COUNTRY')),
    sitesRandomized: occurring(counts(p, 'ITT', 'ADSL.SITEID')),
  };
}

/** Every quantity of the targets on one prepared dataset. */
export function measure(p: Prepared, spec: TargetSpec): Omit<Measurement, 'conformance'> {
  const q: Record<string, Quantity> = {};
  const dpm = spec.daysPerMonth;
  const ITT = group('ITT');

  const arms = counts(p, 'ITT', ARM);
  const itt = size(p, 'ITT');
  q['randomized'] = { raw: int(itt) };
  q['armDifference'] = { raw: int(Math.abs(get(arms, KVR) - get(arms, SOC))) };

  const tte = (param: 'PFS' | 'OS') =>
    req<TteResult>(p, {
      v: 1,
      type: 'tte',
      group: ITT,
      param,
      by: ARM,
      reference: SOC,
      stratified: true,
    });
  const median = (r: TteResult, arm: string): Quantity => {
    const t = r.arms.find((a) => a.key === arm)?.median.t ?? null;
    return t === null ? { raw: NONE, reason: 'not-reached' } : { raw: months(t, dpm) };
  };
  const hr = (r: TteResult): Quantity =>
    r.status === 'ok' && r.hr?.estimate != null
      ? { raw: float(r.hr.estimate) }
      : { raw: NONE, reason: r.status !== 'ok' ? r.status : `cox:${r.cox?.status}` };
  const pv = (r: TteResult): Quantity =>
    r.logRank?.p != null
      ? { raw: float(r.logRank.p) }
      : { raw: NONE, reason: r.logRank?.status ?? r.status };
  const events = (r: TteResult) => r.arms.reduce((s, a) => s + a.events, 0);
  const pfs = tte('PFS');
  const os = tte('OS');
  q['pfsEvents'] = { raw: int(events(pfs)) };
  q['pfsHr'] = hr(pfs);
  q['pfsP'] = pv(pfs);
  q['pfsMedianSoc'] = median(pfs, SOC);
  q['pfsMedianKvr'] = median(pfs, KVR);
  q['osDeaths'] = { raw: int(events(os)) };
  q['osHr'] = hr(os);
  q['osP'] = pv(os);
  q['osMedianSoc'] = median(os, SOC);
  const fu = req<KmResult>(p, { v: 1, type: 'km', group: ITT, param: 'OS', reverse: true });
  const fuT = fu.curves[0]?.median.t ?? null;
  q['medianFollowUp'] =
    fuT === null ? { raw: NONE, reason: 'not-reached' } : { raw: months(fuT, dpm) };

  const resp = req<ResponseResult>(p, {
    v: 1,
    type: 'response',
    group: group('RSEVAL'),
    param: 'BOR',
    by: ARM,
    reference: SOC,
  });
  const orr = (arm: string) => resp.rows.find((r) => r.key === arm)!.orr;
  const [k, s] = [orr(KVR), orr(SOC)];
  q['orrSoc'] = { raw: percent(s.x, s.n) };
  q['orrKvr'] = { raw: percent(k.x, k.n) };
  q['orrDifference'] = {
    raw:
      k.n === 0 || s.n === 0
        ? NONE
        : {
            value: (100 * k.x) / k.n - (100 * s.x) / s.n,
            exact: [100 * (k.x * s.n - s.x * k.n), k.n * s.n],
          },
  };

  const forest = req<ForestResult>(p, {
    v: 1,
    type: 'forest',
    group: ITT,
    param: 'PFS',
    by: ARM,
    reference: SOC,
    subgroups: [...FOREST_SUBGROUPS],
  });
  const forestDetail = forestQuantities(spec, forest, q);

  const ltfu = isIn('ADSL.DCSREAS', ['LOST TO FOLLOW-UP']);
  const osCensored = is('DERIVED.OSEVFL', 'N');
  const nLtfu = size(p, 'ITT', and(ltfu, osCensored));
  q['ltfuPercent'] = { raw: percent(nLtfu, itt) };
  const beforeCut = {
    exists: 'ADTTE',
    where: and(isIn('ADTTE.PARAMCD', ['OS']), isIn('ADTTE.CNSR', [1]), {
      field: 'ADTTE.ADT',
      op: 'between',
      value: { max: isoDate(DCUTDT - 1) },
    }),
  };

  const ae = teaeQuantities(spec, p, q);
  const base = baseline(spec, p, q, itt);

  const detail: Detail = {
    arms: { KVR: get(arms, KVR), SOC: get(arms, SOC) },
    tte: Object.fromEntries(
      (
        [
          ['PFS', pfs],
          ['OS', os],
        ] as const
      ).map(([param, r]) => [
        param,
        {
          status: r.status,
          excluded: r.excluded,
          strata: r.strata,
          arms: r.arms.map((a) => ({ key: a.key, n: a.n, events: a.events, median: a.median })),
          hr: r.hr,
          cox: r.cox && {
            status: r.cox.status,
            beta: r.cox.beta,
            se: r.cox.se,
            iterations: r.cox.iterations,
          },
          logRank: r.logRank,
        },
      ]),
    ),
    followUp: { n: fu.curves[0]?.n ?? 0, median: fu.curves[0]?.median ?? null },
    response: {
      rows: resp.rows.map((r) => ({ key: r.key, n: r.n, counts: r.counts, x: r.orr.x })),
      difference: resp.difference,
      itt: Object.fromEntries([...arms].map(([key, v]) => [String(key), v])),
    },
    forest: forestDetail,
    ltfu: {
      ltfuCensored: nLtfu,
      ltfuAny: size(p, 'ITT', ltfu),
      censoredBeforeCutoff: size(p, 'ITT', beforeCut),
      ltfuCensoredBeforeCutoff: size(p, 'ITT', and(ltfu, beforeCut)),
    },
    ae,
    baseline: base,
  };
  return { quantities: q, detail };
}
