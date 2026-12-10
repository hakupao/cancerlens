/**
 * Inputs derived at run time from the published ADaM data, without new ADaM variables
 * (docs/statistical-methods.md §8.3 and §9): the competing-risk codings CIF-A and CIF-B, and the
 * ORV-BM1 cut-point data. Plain arrays out, for the functions of ../stats/.
 */
import type { Row } from '../../pipeline/adam/types.ts';

/** The reference arm (TRTP / TRT01P). */
export const CONTROL_ARM = 'Chemotherapy + Biologic';

/** Causes of death in ADSL.DTHCAUS, the choices of CIF-B's cause of interest. */
export const DEATH_CAUSES = ['PROGRESSIVE DISEASE', 'ADVERSE EVENT', 'OTHER'] as const;
export type DeathCause = (typeof DEATH_CAUSES)[number];

export interface CompetingData {
  usubjid: string[];
  /** Days (AVAL). */
  time: number[];
  /** 0 = censored, 1 = the event of interest, 2 = the competing event. */
  status: (0 | 1 | 2)[];
  /** 1 = experimental arm, 0 = reference. */
  arm: (0 | 1)[];
}

/** The experimental arm (TRTP / TRT01P). */
export const EXPERIMENTAL_ARM = 'KVR-3318 + Chemotherapy + Biologic';

/** 0 for the reference arm, 1 for the experimental arm; any other value is an error (a renamed
 * arm must not silently put every subject in one group). */
function armOf(trtp: unknown): 0 | 1 {
  if (trtp === CONTROL_ARM) return 0;
  if (trtp === EXPERIMENTAL_ARM) return 1;
  throw new Error(`unknown arm ${String(trtp)}`);
}

/**
 * CIF-A: progression vs death without documented progression. ADTTE PFS: an event with EVNTDESC
 * DISEASE PROGRESSION is 1, an event with EVNTDESC DEATH is 2, a censoring is 0. Time AVAL.
 */
export function cifA(adtte: readonly Row[]): CompetingData {
  const out: CompetingData = { usubjid: [], time: [], status: [], arm: [] };
  for (const r of adtte) {
    if (r['PARAMCD'] !== 'PFS') continue;
    let s: 0 | 1 | 2 = 0;
    if (r['CNSR'] === 0) {
      if (r['EVNTDESC'] === 'DISEASE PROGRESSION') s = 1;
      else if (r['EVNTDESC'] === 'DEATH') s = 2;
      else
        throw new Error(
          `CIF-A: PFS event ${String(r['EVNTDESC'])} is neither progression nor death`,
        );
    }
    out.usubjid.push(r['USUBJID'] as string);
    out.time.push(r['AVAL'] as number);
    out.status.push(s);
    out.arm.push(armOf(r['TRTP']));
  }
  return out;
}

/**
 * CIF-B: death by cause. ADTTE OS joined with ADSL.DTHCAUS by USUBJID: a death of the chosen cause
 * is 1, a death of any other cause is 2, a censoring is 0. Time AVAL.
 */
export function cifB(
  adtte: readonly Row[],
  adsl: readonly Row[],
  cause: DeathCause = 'PROGRESSIVE DISEASE',
): CompetingData {
  const dthcaus = new Map<unknown, unknown>(adsl.map((r) => [r['USUBJID'], r['DTHCAUS']]));
  const out: CompetingData = { usubjid: [], time: [], status: [], arm: [] };
  for (const r of adtte) {
    if (r['PARAMCD'] !== 'OS') continue;
    let s: 0 | 1 | 2 = 0;
    if (r['CNSR'] === 0) {
      const c = dthcaus.get(r['USUBJID']);
      if (typeof c !== 'string')
        throw new Error(`CIF-B: death of ${String(r['USUBJID'])} without a cause`);
      s = c === cause ? 1 : 2;
    }
    out.usubjid.push(r['USUBJID'] as string);
    out.time.push(r['AVAL'] as number);
    out.status.push(s);
    out.arm.push(armOf(r['TRTP']));
  }
  return out;
}

export interface CutpointData {
  usubjid: string[];
  /** ADSL.ORVBM1BL, U/mL. */
  value: number[];
  time: number[];
  event: (0 | 1)[];
  arm: (0 | 1)[];
}

/**
 * The cut-point data: ITT subjects (ADSL.ITTFL = Y) with an ORV-BM1 value, their PFS (ADTTE, event
 * = CNSR 0) and arm (TRT01P), in ADSL order.
 */
export function cutpointData(
  adtte: readonly Row[],
  adsl: readonly Row[],
  paramcd = 'PFS',
): CutpointData {
  const tte = new Map<unknown, Row>();
  for (const r of adtte) if (r['PARAMCD'] === paramcd) tte.set(r['USUBJID'], r);
  const out: CutpointData = { usubjid: [], value: [], time: [], event: [], arm: [] };
  for (const s of adsl) {
    const v = s['ORVBM1BL'];
    if (s['ITTFL'] !== 'Y' || typeof v !== 'number') continue;
    const r = tte.get(s['USUBJID']);
    if (!r) throw new Error(`no ${paramcd} record for ${String(s['USUBJID'])}`);
    out.usubjid.push(s['USUBJID'] as string);
    out.value.push(v);
    out.time.push(r['AVAL'] as number);
    out.event.push(r['CNSR'] === 0 ? 1 : 0);
    out.arm.push(armOf(s['TRT01P']));
  }
  return out;
}
