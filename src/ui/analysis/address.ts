/**
 * The analysis page's state in the address (`?ep=OS&km=ADSL.SEX&sub=ADSL.ECOGBL:1&t1=1&cbor=1`), so a
 * reload, Back / Forward, a language switch or a link from another page shows the same view. No
 * parameter is the default view.
 *
 * | Key   | Value                                                         | Left out when      |
 * | ----- | ------------------------------------------------------------- | ------------------ |
 * | `ep`  | `OS`, `DOR`                                                   | PFS                |
 * | `km`  | a subject-level category, ordinal or flag: the KM curves' `by` | the planned arm    |
 * | `sub` | `field:value`, a subgroup of the forest plot (`field:` missing) | no subgroup        |
 * | `t1`  | `1`: Table 1 shows its tests                                  | tests hidden       |
 * | `cbor`| `1`: the response section counts confirmed responses (CBOR)   | unconfirmed (BOR)  |
 * | `subj`| a patient id: the patient selected in the waterfall, spider, swimmer | none       |
 * | `aerel`| `1`: the safety section counts treatment-related adverse events only | every event |
 * | `aeg3`| `1`: the butterfly plot shows grade 3 or higher                | any grade          |
 * | `aeall`| `1`: the butterfly plot shows every event term                | the common terms   |
 * | `plain`| `1`: plain language (`0`: off, whatever the reader's saved choice) | off / saved choice |
 * | `cif` | `pd`, `ae`, `other`: the competing-risk tile shows death of that cause (CIF-B) | progression (CIF-A) |
 * | `cut` | `20`, `25`, …, `80`: the ORV-BM1 cut's percentile                | 50                 |
 * | `gene`| a gene of the panel with protein changes: the lollipop plot's gene | KRAS               |
 * | `rcut`| an earlier cut-off of the replay (`2023-06-05`, …): the frame shown | the published one  |
 * | `rep` | `OS`: the replay shows overall survival                        | PFS                |
 *
 * Each value that cannot be read falls back to its default on its own; the address is left as
 * written. A subgroup chooses the treatment arm as the curves' `by`, so with `sub`, `km` is not
 * read. Pure: no DOM.
 */
import type { Value } from '../../engine/fields.ts';
import { pickField } from '../explore/fields.ts';
import { ARM, SUBGROUPS } from '../pages/requests.ts';
import { LOLLIPOP_DEFAULT, LOLLIPOP_GENES, type Gene } from './genomics.ts';
import { REPLAY_DATES, REPLAY_LAST, type ReplayEp } from './replay.ts';

export type Endpoint = 'PFS' | 'OS' | 'DOR';

export interface Subgroup {
  field: string;
  /** The level; null: the missing level. */
  key: Value | null;
}

/** What the competing-risk tile shows: progression (CIF-A), or death of one cause (CIF-B). */
export type CifChoice = 'pfs' | 'pd' | 'ae' | 'other';
export const CIF_CHOICES: readonly CifChoice[] = ['pfs', 'pd', 'ae', 'other'];
/** CIF-B's causes of interest (ADSL.DTHCAUS). */
export const CIF_CAUSE = {
  pd: 'PROGRESSIVE DISEASE',
  ae: 'ADVERSE EVENT',
  other: 'OTHER',
} as const satisfies Record<Exclude<CifChoice, 'pfs'>, string>;

/** The ORV-BM1 cut-point slider: percentiles 20 to 80 in steps of 5 (D87), 50 by default. */
export const CUT_MIN = 20;
export const CUT_MAX = 80;
export const CUT_STEP = 5;
export const CUT_DEFAULT = 50;

export interface AnalysisState {
  ep: Endpoint;
  /** The KM curves' `by`. */
  km: string;
  sub: Subgroup | null;
  tests: boolean;
  /** The response section counts confirmed responses (CBOR) instead of unconfirmed (BOR). */
  cbor: boolean;
  /** The patient selected in the response section's charts (shown only when the current group
   * has them: the page checks). */
  subj: string | null;
  /** The safety section counts treatment-related adverse events only. */
  aeRel: boolean;
  /** The butterfly plot shows events of grade 3 or higher. */
  aeG3: boolean;
  /** The butterfly plot shows every event term, not only the common ones. */
  aeAll: boolean;
  /** Plain language: the page's labels in everyday words, and a "how to read" line per tile. */
  plain: boolean;
  /** The address says `plain=0`: off, whatever the reader's remembered choice (kept when other
   * switches write the address). */
  plainOff: boolean;
  /** The competing-risk tile's event of interest. */
  cif: CifChoice;
  /** The ORV-BM1 cut's percentile. */
  cut: number;
  /** The lollipop plot's gene. */
  gene: Gene;
  /** The replay's cut-off shown (one of REPLAY_DATES). */
  rcut: string;
  /** The replay's endpoint. */
  rep: ReplayEp;
}

export const DEFAULT_STATE: AnalysisState = Object.freeze({
  ep: 'PFS',
  km: ARM,
  sub: null,
  tests: false,
  cbor: false,
  subj: null,
  aeRel: false,
  aeG3: false,
  aeAll: false,
  plain: false,
  plainOff: false,
  cif: 'pfs',
  cut: CUT_DEFAULT,
  gene: LOLLIPOP_DEFAULT,
  rcut: REPLAY_LAST,
  rep: 'PFS',
}) as AnalysisState;

export const PARAM_KEYS = [
  'ep',
  'km',
  'sub',
  't1',
  'cbor',
  'subj',
  'aerel',
  'aeg3',
  'aeall',
  'plain',
  'cif',
  'cut',
  'gene',
  'rcut',
  'rep',
] as const;

/** A patient id as the address may carry it (the published ids: letters, digits, hyphens). */
const SUBJ = /^[A-Za-z0-9-]{1,40}$/;

const LEVEL_KINDS = new Set(['category', 'ordinal', 'flag']);

/** A field the KM curves can be drawn by: subject-level, a category, ordinal or flag. */
export function isGrouping(id: string): boolean {
  const f = pickField(id);
  return !!f && f.table === null && LEVEL_KINDS.has(f.kind) && !f.open;
}

/** A subgroup from its address text, or null when it is not a level of a forest subgroup. */
export function readSub(text: string): Subgroup | null {
  const at = text.indexOf(':');
  if (at < 0) return null;
  const field = text.slice(0, at);
  const raw = text.slice(at + 1);
  if (!SUBGROUPS.includes(field)) return null;
  const f = pickField(field);
  if (!f) return null;
  if (raw === '') return f.kind === 'flag' && f.no === null ? null : { field, key: null };
  if (f.kind === 'flag') return raw === 'Y' || raw === 'N' ? { field, key: raw } : null;
  const isNum = f.values?.some((v) => typeof v === 'number') ?? false;
  const key: Value = isNum ? Number(raw) : raw;
  if (isNum && !/^-?\d+(\.\d+)?$/.test(raw)) return null;
  return f.values?.includes(key) ? { field, key } : null;
}

export const writeSub = (s: Subgroup): string =>
  `${s.field}:${s.key === null ? '' : String(s.key)}`;

/** The competing-risk tile's choice from the address (`pfs` is the default, never written). */
export function readCif(text: string | null): CifChoice {
  return text === 'pd' || text === 'ae' || text === 'other' ? text : 'pfs';
}

/** The cut's percentile from the address: 20 … 80 in steps of 5, else the default. */
export function readCut(text: string | null): number {
  if (text === null || !/^\d{2}$/.test(text)) return CUT_DEFAULT;
  const p = Number(text);
  return p >= CUT_MIN && p <= CUT_MAX && p % CUT_STEP === 0 ? p : CUT_DEFAULT;
}

/** The lollipop plot's gene from the address (ERBB2, with no protein position, is not one). */
export const readGene = (text: string | null): Gene =>
  LOLLIPOP_GENES.find((g) => g === text) ?? LOLLIPOP_DEFAULT;

/** The replay's cut-off from the address: one of the replay's dates, else the published one. */
export const readRcut = (text: string | null): string =>
  (REPLAY_DATES as readonly string[]).find((d) => d === text) ?? REPLAY_LAST;

export function readState(q: URLSearchParams): AnalysisState {
  const ep = q.get('ep');
  const sub = q.get('sub');
  const km = q.get('km');
  const s = sub !== null ? readSub(sub) : null;
  return {
    ep: ep === 'OS' || ep === 'DOR' ? ep : 'PFS',
    km: !s && km !== null && isGrouping(km) ? km : ARM,
    sub: s,
    tests: q.get('t1') === '1',
    cbor: q.get('cbor') === '1',
    subj: SUBJ.test(q.get('subj') ?? '') ? q.get('subj') : null,
    aeRel: q.get('aerel') === '1',
    aeG3: q.get('aeg3') === '1',
    aeAll: q.get('aeall') === '1',
    plain: q.get('plain') === '1',
    plainOff: q.get('plain') === '0',
    cif: readCif(q.get('cif')),
    cut: readCut(q.get('cut')),
    gene: readGene(q.get('gene')),
    rcut: readRcut(q.get('rcut')),
    rep: q.get('rep') === 'OS' ? 'OS' : 'PFS',
  };
}

/** The address parameters of a state (defaults left out), in a fixed order. */
export function writeState(s: AnalysisState): string {
  const q = new URLSearchParams();
  if (s.ep !== 'PFS') q.set('ep', s.ep);
  if (!s.sub && s.km !== ARM) q.set('km', s.km);
  if (s.sub) q.set('sub', writeSub(s.sub));
  if (s.tests) q.set('t1', '1');
  if (s.cbor) q.set('cbor', '1');
  if (s.subj) q.set('subj', s.subj);
  if (s.aeRel) q.set('aerel', '1');
  if (s.aeG3) q.set('aeg3', '1');
  if (s.aeAll) q.set('aeall', '1');
  if (s.plain) q.set('plain', '1');
  else if (s.plainOff) q.set('plain', '0');
  if (s.cif !== 'pfs') q.set('cif', s.cif);
  if (s.cut !== CUT_DEFAULT) q.set('cut', String(s.cut));
  if (s.gene !== LOLLIPOP_DEFAULT) q.set('gene', s.gene);
  if (s.rcut !== REPLAY_LAST) q.set('rcut', s.rcut);
  if (s.rep !== 'PFS') q.set('rep', s.rep);
  return q.toString();
}

export const sameSub = (a: Subgroup | null, b: Subgroup | null) =>
  a === b || (!!a && !!b && a.field === b.field && a.key === b.key);
