/**
 * The overview's key results, from the engine's results of the analysis page's own requests
 * (`pages/requests.ts`): the PFS comparison (stratified), the OS comparison, the objective
 * response rate, grade ≥ 3 adverse events in the safety population, and the median follow-up
 * (reverse Kaplan–Meier on OS). Every sentence is written from the result it describes and is
 * correct for any group: a ratio above or below 1, an interval across 1, no estimate, an empty
 * arm, no patients. Where there is nothing to say, a neutral sentence says why. Pure: no React.
 */
import type { AggregateResult } from '../../engine/aggregate/index.ts';
import type { KmResult, ResponseResult, TteResult } from '../../engine/analysis/index.ts';
import { hrPlain, tteModel, type TteModel } from '../charts/build/tte.ts';
import type { Ctx } from '../charts/build/types.ts';
import { share } from '../charts/format.ts';
import type { Format } from '../charts/format.ts';
import type { Labels, T } from '../charts/labels.ts';
import { requireNamespaces } from '../../i18n/scopes.ts';
import { aeBody, FOLLOW_UP, RESPONSE, tteBody } from '../pages/requests.ts';
import { ARM_CTL, ARM_EXP } from '../charts/tokens.ts';

/**
 * The requests of the key results, the one list the readout runs (`Readout.tsx`) and the
 * consistency check reads (data-spec §2.1 / §2.2 V14): the PFS comparison, the OS comparison,
 * the objective response rate, the median follow-up, and grade ≥ 3 adverse events (run in the
 * safety population of the group's conditions).
 */
export const READOUT_REQUESTS = {
  pfs: tteBody('PFS'),
  os: tteBody('OS'),
  response: RESPONSE,
  followUp: FOLLOW_UP,
  aeG3: aeBody('any', true, false),
} as const;

/** The two arms, in the order of the readout's columns: the experimental arm, then control. */
export const ARMS = [ARM_EXP, ARM_CTL] as const;

/**
 * The labels the key results need, without the field dictionary (`charts/labels.ts` reads the
 * datasets' metadata, which the first paint does not carry): the chart texts, the number format
 * and the names of category values (the arms). `field` gives the id. A unit test keeps `value`
 * equal to `makeLabels`'s for the arms.
 */
export function readoutLabels(messages: Record<string, unknown>, t: T, fmt: Format): Labels {
  // a missing namespace would show stored values without a word: make it a console error
  requireNamespaces(messages, ['values']);
  const values = (messages['values'] ?? {}) as Record<string, unknown>;
  const key = (s: string) => s.replace(/\./g, '_');
  const value: Labels['value'] = (f, k) => {
    const table = values[key(f)] as Record<string, unknown> | undefined;
    if (k === null) {
      const v = table?.['_missing'];
      return typeof v === 'string' ? v : t('missing');
    }
    const v = table?.[key(String(k))];
    return typeof v === 'string' ? v : String(k);
  };
  return { t, fmt, field: (id) => id, value };
}

/** The model functions read only the labels of a chart context. */
const ctxOf = (labels: Labels) => ({ labels }) as Ctx;

/** The comparison of a tte result, as the analysis page's readout reads it. */
export const comparison = (r: TteResult, labels: Labels): TteModel => tteModel(r, ctxOf(labels));

/** Per arm (the order of `ARMS`), a value of a tte result's arm; undefined when the arm is
 * absent from the group (a median not reached is null). */
export function perArm<A extends { key: unknown; missing: boolean }, V>(
  arms: A[],
  pick: (a: A) => V,
): (V | undefined)[] {
  return ARMS.map((k) => {
    const a = arms.find((x) => !x.missing && x.key === k);
    return a ? pick(a) : undefined;
  });
}

/**
 * The sentence under the PFS hazard ratio: the analysis page's plain sentence when there is an
 * estimate; otherwise why there is none (no patients; the engine's status in words). `home` is
 * the `home.readout` translator, `labels.t` the chart one.
 */
export function heroSentence(m: TteModel, labels: Labels, home: T): string {
  if (m.groupCount === 0) return home('noPatients');
  const plain = hrPlain(m, ctxOf(labels));
  if (plain) return plain;
  return home('noHr', { why: labels.t(`status.${m.status ?? 'empty'}`) });
}

/** The OS line's note: deaths per arm, then the hazard ratio with its interval and p, and the
 * fixed caution that OS is an early, descriptive look; without an estimate, why there is none. */
export function osNote(r: TteResult, labels: Labels, home: T): string {
  const f = labels.fmt;
  const m = comparison(r, labels);
  const deaths = perArm(r.arms, (a) => a.events).map((x) => (x === undefined ? '–' : f.int(x)));
  const first = home('deaths', { a: deaths[0]!, b: deaths[1]! });
  if (m.groupCount === 0) return first;
  const second = m.hr
    ? home('osHr', {
        hr: f.hr(m.hr.estimate),
        ci: f.range(m.hr.lower, m.hr.upper, f.hr),
        p: f.p(m.p),
      })
    : home('noHr', { why: labels.t(`status.${m.status ?? 'empty'}`) });
  const both = labels.t('twoSentences', { a: first, b: second });
  return m.hr ? labels.t('twoSentences', { a: both, b: labels.t('tte.osCaution') }) : both;
}

/** Per arm, the objective response rate (null: the arm has no patient in the group). */
export function orrPerArm(r: ResponseResult): (number | null)[] {
  return ARMS.map((k) => {
    const row = r.rows.find((x) => !x.missing && x.key === k);
    return row && row.n > 0 ? row.orr.estimate : null;
  });
}

/** The difference of the response rates as the Analysis page writes it under its table
 * (`charts/build/orr.ts` `orrModel().differenceText`, restated here so that the first paint does
 * not carry the chart builders; a unit test keeps the two equal): the estimate and its interval,
 * "not estimable", or the comparison's status; null without a comparison. */
export function differenceText(r: ResponseResult, labels: Labels): string | null {
  const d = r.difference;
  const f = labels.fmt;
  const t = labels.t;
  if (!d) return null;
  if (d.status === 'ok' && d.estimate !== null)
    return t('orr.differenceValue', {
      d: f.points(d.estimate),
      lo: f.points(d.lower),
      hi: f.points(d.upper),
    });
  return d.status === 'out-of-range' ? t('orr.notEstimable') : t(`status.${d.status}`);
}

/** The ORR line's note: what a response is, then the difference between the arms as the
 * analysis page writes it, or why there is none. */
export function orrNote(r: ResponseResult, labels: Labels, home: T): string {
  const text = differenceText(r, labels);
  const d = r.difference;
  if (r.group.count === 0 || !text) return home('orrWhat');
  if (d && d.status === 'ok' && d.estimate !== null) return home('orrDiff', { diff: text });
  // "not estimable" alone does not say what: the reason sentence of the Analysis page's ⓘ
  const why = d?.status === 'out-of-range' ? labels.t('orr.notEstimableWhy') : text;
  return home('orrNone', { why: why.replace(/[.。]$/, '') });
}

export interface AeShare {
  /** Patients of the arm with an event. */
  x: number;
  /** The arm's patients in the safety population of the group (the denominator). */
  n: number;
  /** x / n; null when the arm has no patient. */
  share: number | null;
}

/** Per arm, the patients with a grade ≥ 3 event over the arm's patients, from the aggregate of
 * patients with an event by actual arm (`aeBody('any', true, false)`, run in the safety
 * population): the arm bucket's `total` is the denominator, as in the analysis page's table. */
export function aeShares(r: AggregateResult): AeShare[] {
  const dim = r.dims[r.dims.length - 1];
  return ARMS.map((k) => {
    const b = dim?.buckets.find((x) => x.key === k);
    const n = b?.total ?? 0;
    const x = r.cells.find((c) => c.key[c.key.length - 1] === k)?.subjects ?? 0;
    return { x, n, share: share(x, n) };
  });
}

/** The median follow-up of the group (days): the median of the reverse Kaplan–Meier curve of OS;
 * null when not reached or without patients. */
export function followUp(r: KmResult): number | null {
  return r.curves[0]?.median.t ?? null;
}

/** The small hazard-ratio scale: positions (0..1) on a log axis from 1/4 to 4, each end clamped,
 * and whether the estimate or an end of the interval lies outside. */
export const SCALE = { min: 0.25, max: 4, ticks: [0.25, 0.5, 1, 2, 4] } as const;
export function scalePos(x: number): { at: number; out: boolean } {
  const lo = Math.log(SCALE.min);
  const hi = Math.log(SCALE.max);
  const v = (Math.log(x) - lo) / (hi - lo);
  return { at: Math.min(1, Math.max(0, v)), out: !(v >= 0 && v <= 1) };
}
