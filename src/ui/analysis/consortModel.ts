/**
 * The CONSORT diagram's model: the trial's flow from screening to the analysis populations,
 * built from engine results only (one `flow` request for the trunk, aggregate requests for the
 * rest), with the condition of every box. The diagram describes the whole study, so every
 * request runs with the fixed group STUDY (all screened patients, no condition), never with the
 * current group.
 *
 * - Trunk (`flow` over RANDFL → TRT01P → TRT01A): screened, not randomized, randomized, allocated
 *   to each arm (TRT01P), and within an arm the treatment actually received (TRT01A: the same
 *   arm, none, or the other arm, each a box only when it occurs).
 * - A flow links only adjacent steps, so per-arm counts further down come from aggregates of
 *   two dimensions: treatment status and its reasons (EOTSTT, DCTREAS by TRT01P), study status
 *   and its reasons (EOSSTT, DCSREAS by TRT01P), the analysis populations (ITTFL and RSEVALFL by
 *   TRT01P, SAFFL by TRT01A: the safety population is analysed as treated).
 *
 * Boxes and reasons are the values that occur in the data, in registry order. Each box's
 * condition is the engine's own cell condition (`bucketCondition`), so the group it sets
 * counts exactly the box's patients.
 */
import {
  bucketCondition,
  type AggregateResult,
  type FlowResult,
  type Key,
} from '../../engine/aggregate/index.ts';
import type { Group } from '../../engine/query/index.ts';
import type { Body } from '../views/registry.ts';

export const STUDY: Group = Object.freeze({
  v: 1,
  population: 'SCREENED',
  where: Object.freeze({ and: Object.freeze([]) }),
}) as unknown as Group;

const RAND = 'ADSL.RANDFL';
const ARM = 'ADSL.TRT01P';
const ACT = 'ADSL.TRT01A';

/** The trunk: the main request of the tile (the one the Inspector can edit). */
export const CONSORT_FLOW: Body = { v: 1, type: 'flow', steps: [RAND, ARM, ACT] };

const agg = (a: string, b: string): Body => ({
  v: 1,
  type: 'aggregate',
  source: 'ADSL',
  by: [{ field: a }, { field: b }],
  metric: { count: 'subjects' },
});

/** The further requests, in a fixed order (shown read-only in the Inspector). */
export const CONSORT_AUX = {
  screenReasons: agg(RAND, 'ADSL.SCRFREAS'),
  treatment: agg(ARM, 'ADSL.EOTSTT'),
  treatmentReasons: agg(ARM, 'ADSL.DCTREAS'),
  study: agg(ARM, 'ADSL.EOSSTT'),
  studyReasons: agg(ARM, 'ADSL.DCSREAS'),
  itt: agg(ARM, 'ADSL.ITTFL'),
  saf: agg(ACT, 'ADSL.SAFFL'),
  rseval: agg(ARM, 'ADSL.RSEVALFL'),
} as const;
export type AuxKey = keyof typeof CONSORT_AUX;
export const AUX_KEYS = Object.keys(CONSORT_AUX) as AuxKey[];
export const CONSORT_RELATED: Body[] = AUX_KEYS.map((k) => CONSORT_AUX[k]);

export type BoxKind =
  | 'screened'
  | 'excluded'
  | 'randomized'
  | 'allocated'
  | 'received'
  | 'treatment'
  | 'study'
  | 'itt'
  | 'saf'
  | 'rseval';

export interface Reason {
  key: Key;
  n: number;
}

export interface ConsortBox {
  /** Stable id (kind and keys), for tests and focus. */
  id: string;
  kind: BoxKind;
  n: number;
  /** The arm (TRT01P) of a box inside an arm. */
  arm?: Key;
  /** received: the treatment actually received (null: none); treatment / study: the status. */
  value?: Key;
  /** The group of the box's patients: the whole study with the box's condition. */
  group: Group;
}

export interface ConsortArm {
  key: Key;
  allocated: ConsortBox;
  received: ConsortBox[];
  treatment: ConsortBox[];
  treatmentReasons: Reason[];
  study: ConsortBox[];
  studyReasons: Reason[];
  analysed: ConsortBox[];
}

export interface ConsortModel {
  screened: ConsortBox;
  excluded: ConsortBox | null;
  excludedReasons: Reason[];
  randomized: ConsortBox;
  arms: ConsortArm[];
}

/** The group of the patients of one cell of an aggregate request (or of the whole study). */
function cellGroup(request: Body | null, key: Key[]): Group {
  if (!request) return STUDY;
  const r = bucketCondition({ ...request, group: STUDY }, key);
  if (!r.ok) throw new Error(`no condition for ${JSON.stringify(key)}: ${r.errors[0]?.code}`);
  return { v: 1, population: 'SCREENED', where: r.condition } as Group;
}

const box = (
  kind: BoxKind,
  n: number,
  request: Body | null,
  key: Key[],
  value?: Key,
): ConsortBox => ({
  id: [kind, ...key.map((k) => (k === null ? '∅' : String(k)))].join('|'),
  kind,
  n,
  ...(key.length && kind !== 'excluded' && kind !== 'randomized' ? { arm: key[0] } : {}),
  ...(value !== undefined ? { value } : {}),
  group: cellGroup(request, key),
});

/** A 1-dimension view of the trunk's steps, for the boxes' conditions. */
const one = (f: string): Body => ({
  v: 1,
  type: 'aggregate',
  source: 'ADSL',
  by: [{ field: f }],
  metric: { count: 'subjects' },
});

/** The non-missing cells of an aggregate of two dimensions with first key `a`, with subjects. */
function cellsOf(r: AggregateResult, a: Key): { key: Key; n: number }[] {
  return r.cells
    .filter((c) => c.key[0] === a && c.key[1] !== null && c.subjects > 0)
    .map((c) => ({ key: c.key[1]!, n: c.subjects }));
}

/** The model, or null when a result is not the one the diagram expects (an edited request). */
export function consortModel(
  flow: FlowResult,
  aux: Record<AuxKey, AggregateResult>,
): ConsortModel | null {
  const steps = flow.steps.map((s) => s.field);
  if (steps.length !== 3 || steps[0] !== RAND || steps[1] !== ARM || steps[2] !== ACT) return null;
  const node = (step: number, key: Key) =>
    flow.nodes.find((x) => x.step === step && x.key === key)?.subjects ?? 0;
  const screened = box('screened', flow.steps[0]!.subjects, null, []);
  const notRand = node(0, 'N');
  const excluded = notRand > 0 ? box('excluded', notRand, one(RAND), ['N']) : null;
  const randomized = box('randomized', node(0, 'Y'), one(RAND), ['Y']);
  const arms = flow.nodes
    .filter((x) => x.step === 1 && x.key !== null && x.subjects > 0)
    .map((x): ConsortArm => {
      const a = x.key;
      const received = flow.links
        .filter((l) => l.step === 1 && l.from === a && l.subjects > 0)
        .map((l) => box('received', l.subjects, agg(ARM, ACT), [a, l.to], l.to));
      const status = (k: 'treatment' | 'study') =>
        cellsOf(aux[k], a).map((c) => box(k, c.n, CONSORT_AUX[k], [a, c.key], c.key));
      const pop = (k: 'itt' | 'saf' | 'rseval') => {
        const n = aux[k].cells.find((c) => c.key[0] === a && c.key[1] === 'Y')?.subjects ?? 0;
        return box(k, n, CONSORT_AUX[k], [a, 'Y']);
      };
      return {
        key: a,
        allocated: box('allocated', x.subjects, one(ARM), [a]),
        received,
        treatment: status('treatment'),
        treatmentReasons: cellsOf(aux.treatmentReasons, a),
        study: status('study'),
        studyReasons: cellsOf(aux.studyReasons, a),
        analysed: [pop('itt'), pop('saf'), pop('rseval')],
      };
    });
  return {
    screened,
    excluded,
    excludedReasons: cellsOf(aux.screenReasons, 'N'),
    randomized,
    arms,
  };
}

/** Every box of the model, in reading order. */
export function boxesOf(m: ConsortModel): ConsortBox[] {
  return [
    m.screened,
    ...(m.excluded ? [m.excluded] : []),
    m.randomized,
    ...m.arms.flatMap((a) => [
      a.allocated,
      ...a.received,
      ...a.treatment,
      ...a.study,
      ...a.analysed,
    ]),
  ];
}
