/**
 * Data-maturity replay: the published CDASH data as it would have stood at an earlier cut-off,
 * by deterministic filtering (data-spec rules below), then the same SDTM mapping and ADaM
 * derivation with the cut-off as DCUTDT. Only ADSL (randomized subjects) and ADTTE are derived:
 * the other datasets would carry information from after the cut-off (AE grades, for example).
 * Pure: the input is never changed; rows that change are copies.
 */
import { ADAM_SPEC, deriveAdam } from './adam/index.ts';
import type { AdamSpec, Row } from './adam/types.ts';
import type { CdashData } from './generate/index.ts';
import type { FormKey, Forms } from './generate/forms.ts';
import { crfToDays, isoToDays } from './sdtm/dates.ts';
import { toSdtm } from './sdtm/index.ts';

/** The cut-offs of the replay (spec/adam.json replay.cutoffs); the last is the published one. */
export const REPLAY_CUTOFFS: readonly string[] = ADAM_SPEC.replay.cutoffs;

/** The datasets a frame derives, in the specification's order (ADTTE reads ADSL and ADRS). */
const FRAME_DATASETS = new Set(['ADSL', 'ADRS', 'ADTTE']);

/** Forms filtered by one record date: a row dated after the cut-off is removed. */
const RECORD_DATE: Partial<Record<FormKey, string>> = {
  F01: 'DMDAT',
  F02: 'DSSTDAT',
  F03: 'VISDAT',
  F04: 'VISDAT',
  F05: 'VISDAT',
  F06: 'VISDAT',
  F07: 'GFDAT',
  F09: 'TUDAT',
  F10: 'TRDAT',
  F11: 'VISDAT',
  F12: 'EXSTDAT',
  F14: 'VISDAT',
  F16: 'DSSTDAT',
  F17: 'DSSTDAT',
  F18: 'SSDAT',
  F19: 'DTHDAT',
  F20: 'GFDAT',
  F21: 'LBDAT',
};

const subjectKey = (r: Row) => `${String(r['SITEID'])}/${String(r['SUBJID'])}`;

/** Days of a complete CRF date; a record date that is not one is an error (replay runs on the
 * published data, where every record date is complete). */
function recordDay(r: Row, field: string, form: string): number {
  const d = crfToDays(r[field]);
  if (d === null)
    throw new Error(`replay: ${form}.${field} ${String(r[field])} is not a full date`);
  return d;
}

/** Days of an optional CRF date (null when missing); an incomplete date is an error. */
function optionalDay(r: Row, field: string, form: string): number | null {
  return r[field] === null || r[field] === undefined ? null : recordDay(r, field, form);
}

/**
 * The CDASH data at cut-off `c` (ISO date): only subjects randomized on or before c; F01-F12,
 * F14, F16-F21 without rows dated after c; F13 adverse events starting after c removed, an end
 * after c removed (AEENDAT null, AEONGO Y), and a fatal outcome with the death after c becomes
 * NOT RECOVERED/NOT RESOLVED with AESDTH N; F15 subsequent therapies starting after c removed, an
 * end after c removed (CMENDAT null, CMONGO Y). meta.DCUTDT is c.
 *
 * Only for ADSL, ADRS and ADTTE (replayFrame). The adverse events of the result are not consistent
 * at the AE level: an event whose end is cut keeps an outcome such as RECOVERED/RESOLVED, and a
 * subject whose events all start after c has no F13 row at all (not even AEYN = N); grades and
 * actions taken may reflect what was known later. Never derive ADAE (or run the conformance rules)
 * from it.
 */
export function cutCdash(cdash: CdashData, c: string): CdashData {
  const cut = isoToDays(c);
  if (cut === null) throw new Error(`replay: cut-off ${c} is not a full ISO date`);
  const f = cdash.forms;
  const randomized = new Set<string>();
  for (const r of f.F08) if (recordDay(r, 'DSSTDAT', 'F08') <= cut) randomized.add(subjectKey(r));
  const death = new Map<string, number>();
  for (const r of f.F19) death.set(subjectKey(r), recordDay(r, 'DTHDAT', 'F19'));
  for (const r of f.F17)
    if (r['DSDECOD'] === 'DEATH' && !death.has(subjectKey(r)))
      death.set(subjectKey(r), recordDay(r, 'DSSTDAT', 'F17'));

  const forms = {} as Forms;
  for (const key of Object.keys(f) as FormKey[]) {
    const rows = f[key].filter((r) => randomized.has(subjectKey(r)));
    const field = RECORD_DATE[key];
    if (field) forms[key] = rows.filter((r) => recordDay(r, field, key) <= cut);
    else if (key === 'F08') forms[key] = rows;
    else if (key === 'F13') {
      forms[key] = [];
      for (const r of rows) {
        const start = optionalDay(r, 'AESTDAT', key);
        if (start !== null && start > cut) continue;
        const end = optionalDay(r, 'AEENDAT', key);
        const dth = death.get(subjectKey(r));
        const fatalLater = r['AEOUT'] === 'FATAL' && dth !== undefined && dth > cut;
        if ((end === null || end <= cut) && !fatalLater) {
          forms[key].push(r);
          continue;
        }
        const copy: Row = { ...r };
        if (end !== null && end > cut) {
          copy['AEENDAT'] = null;
          copy['AEONGO'] = 'Y';
        }
        if (fatalLater) {
          copy['AEOUT'] = 'NOT RECOVERED/NOT RESOLVED';
          copy['AESDTH'] = 'N';
        }
        forms[key].push(copy);
      }
    } else if (key === 'F15') {
      forms[key] = [];
      for (const r of rows) {
        if (recordDay(r, 'CMSTDAT', key) > cut) continue;
        const end = optionalDay(r, 'CMENDAT', key);
        forms[key].push(end !== null && end > cut ? { ...r, CMENDAT: null, CMONGO: 'Y' } : r);
      }
    } else throw new Error(`replay: no rule for form ${key}`);
  }
  return { meta: { ...cdash.meta, DCUTDT: c }, forms };
}

/** The ADaM specification of a frame: DCUTDT replaced by c, only ADSL, ADRS and ADTTE. */
function frameSpec(c: string): AdamSpec {
  return {
    ...ADAM_SPEC,
    constants: { ...ADAM_SPEC.constants, DCUTDT: c },
    datasets: ADAM_SPEC.datasets.filter((d) => FRAME_DATASETS.has(d.dataset)),
    rules: ADAM_SPEC.rules.filter((r) => FRAME_DATASETS.has(r.dataset)),
  };
}

export interface ReplayFrame {
  cutoff: string;
  /** ADSL of the subjects randomized by the cut-off (ITTFL = Y). */
  adsl: Row[];
  adtte: Row[];
}

/** One frame of the replay: cutCdash -> toSdtm -> ADaM (ADSL and ADTTE) at cut-off c. */
export function replayFrame(cdash: CdashData, c: string): ReplayFrame {
  const adam = deriveAdam(toSdtm(cutCdash(cdash, c)), frameSpec(c));
  return {
    cutoff: c,
    adsl: adam.datasets['ADSL']!.filter((r) => r['ITTFL'] === 'Y'),
    adtte: adam.datasets['ADTTE']!,
  };
}
