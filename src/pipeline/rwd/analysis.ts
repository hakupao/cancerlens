/**
 * CDM -> ANL: analysis datasets in the shape of ADaM (docs/rwd-data-spec.md §9). ADSL (one row
 * per patient), ADTTE (rwOS, rwTTNT, rwTTD per line) and ADLOT (one row per derived line).
 * Reads the CDM only. Numeric dates are whole days since 1970-01-01; AVAL is in days.
 */
import { civilFromDays } from '../generate/dates.ts';
import type { CdmRow, RwdCdm } from './cdm.ts';
import { isoDays } from './cdm.ts';
import { conceptByCode, RWD_CONCEPTS, RWD_SPEC, RWD_STUDYID, type Cancer } from './design.ts';

export type AnlValue = string | number | null;
export type AnlRow = Record<string, AnlValue>;
export interface RwdAnl {
  meta: { STUDYID: string; specVersion: number; DCUTDT: number; dates: string };
  datasets: { ADSL: AnlRow[]; ADTTE: AnlRow[]; ADLOT: AnlRow[] };
}

const CODE_BY_ID = new Map(RWD_CONCEPTS.map((c) => [c.id, c.code]));
const code = (id: unknown): string | null =>
  typeof id === 'number' ? (CODE_BY_ID.get(id) ?? null) : null;
const idOf = (c: string): number => {
  const x = conceptByCode(c);
  if (!x) throw new Error(`rwd: no concept ${c}`);
  return x.id;
};

const RESULT_TEXT: Record<string, string> = {
  'OSK-VAL-POS': 'POSITIVE',
  'OSK-VAL-NEG': 'NEGATIVE',
  'OSK-VAL-PDL1-LT1': '<1%',
  'OSK-VAL-PDL1-1TO49': '1-49%',
  'OSK-VAL-PDL1-GE50': '>=50%',
  'OSK-VAL-HRPOS': 'HR+/HER2-',
  'OSK-VAL-HER2POS': 'HER2+',
  'OSK-VAL-TNEG': 'TRIPLE-NEGATIVE',
  'OSK-VAL-ALTERED': 'ALTERED',
  'OSK-VAL-NOTALT': 'NOT ALTERED',
  'OSK-VAL-HS': 'HORMONE-SENSITIVE',
  'OSK-VAL-CR': 'CASTRATION-RESISTANT',
  'OSK-VAL-SMK-CURRENT': 'CURRENT',
  'OSK-VAL-SMK-FORMER': 'FORMER',
  'OSK-VAL-SMK-NEVER': 'NEVER',
  'OSK-VAL-RISK-GOOD': 'FAVOURABLE',
  'OSK-VAL-RISK-INTER': 'INTERMEDIATE',
  'OSK-VAL-RISK-POOR': 'POOR',
};
/** Which marker each cancer has; a marker of another cancer is null (not applicable). */
const MARKERS: Readonly<Record<Cancer, readonly string[]>> = {
  NSCLC: ['EGFR', 'ALK', 'PDL1'],
  BREAST: ['RECEPTOR'],
  PROSTATE: ['HRR'],
  RCC: [],
};
export const NOT_TESTED = 'NOT TESTED';
/** rwTTD: a line is discontinued one cycle after its last administration (28 days when the
 * components match no regimen class). */
export const UNCLASSIFIED_WINDOW = 28;

function groupBy(rows: readonly CdmRow[]): Map<number, CdmRow[]> {
  const m = new Map<number, CdmRow[]>();
  for (const r of rows) {
    const k = r['person_id'] as number;
    const l = m.get(k);
    if (l) l.push(r);
    else m.set(k, [r]);
  }
  return m;
}

/** Whole years from birth to day (birth month and day known, or 1 July of the birth year). */
export function ageAt(day: number, year: number, month: number | null, dom: number | null): number {
  const t = civilFromDays(day);
  const m = month ?? 7;
  const d = dom ?? 1;
  return t.y - year - (t.m < m || (t.m === m && t.d < d) ? 1 : 0);
}

export function toAnl(cdm: RwdCdm): RwdAnl {
  const T = cdm.tables;
  const cond = groupBy(T.condition_occurrence);
  const meas = groupBy(T.measurement);
  const obs = groupBy(T.observation);
  const eps = groupBy(T.episode);
  const drugs = groupBy(T.drug_exposure);
  const death = new Map(
    T.death.map((d) => [d['person_id'] as number, isoDays(String(d['death_date']))]),
  );
  const period = new Map(T.observation_period.map((d) => [d['person_id'] as number, d]));
  const DCUT = isoDays(cdm.meta.DCUTDT);
  const ADSL: AnlRow[] = [];
  const ADTTE: AnlRow[] = [];
  const ADLOT: AnlRow[] = [];
  const stAdv = idOf('OSK-CST-ADVANCED');
  const stPrim = idOf('OSK-CST-PRIMARY');
  const stMet = idOf('OSK-CST-METASTASIS');

  for (const p of T.person) {
    const pid = p['person_id'] as number;
    const usubjid = `${RWD_STUDYID}-${String(pid).padStart(5, '0')}`;
    const cs = cond.get(pid) ?? [];
    const adv = cs.find((c) => c['condition_status_concept_id'] === stAdv);
    if (!adv) throw new Error(`rwd: person ${pid} has no advanced diagnosis`);
    const prim = cs.find((c) => c['condition_status_concept_id'] === stPrim) ?? null;
    const cancer = String(adv['condition_source_value']).slice('OSK-DX-'.length) as Cancer;
    const index = isoDays(String(adv['condition_start_date']));
    const ms = meas.get(pid) ?? [];
    const os = obs.get(pid) ?? [];
    const valueOf = (rows: CdmRow[], conceptCol: string, concept: string): string | null => {
      const r = rows.find((x) => x[conceptCol] === idOf(concept));
      const v = r ? code(r['value_as_concept_id']) : null;
      return v === null ? null : (RESULT_TEXT[v] ?? null);
    };
    const marker = (name: string, concept: string) =>
      MARKERS[cancer].includes(name)
        ? (valueOf(ms, 'measurement_concept_id', concept) ?? NOT_TESTED)
        : null;
    const ecogRow = ms.find((x) => x['measurement_concept_id'] === idOf('OSK-MEAS-ECOG'));
    const lines = (eps.get(pid) ?? [])
      .slice()
      .sort((a, b) => (a['episode_number'] as number) - (b['episode_number'] as number));
    const dd = death.get(pid) ?? null;
    const per = period.get(pid);
    if (!per) throw new Error(`rwd: person ${pid} has no observation period`);
    const last = isoDays(String(per['observation_period_end_date']));
    const classOf = (e: CdmRow) => {
      const c = code(e['episode_object_concept_id']) ?? 'OSK-REG-UNCLASSIFIED';
      return c === 'OSK-REG-UNCLASSIFIED' ? 'UNCLASSIFIED' : c.slice('OSK-REG-X-'.length);
    };
    const year = p['year_of_birth'] as number;
    const month = p['month_of_birth'] as number | null;
    const dom = p['day_of_birth'] as number | null;
    ADSL.push({
      STUDYID: RWD_STUDYID,
      USUBJID: usubjid,
      SUBJID: p['person_source_value'] as string,
      SRCSYS: p['osk_src_system'] as string,
      SEX: code(p['gender_concept_id']) === 'OSK-SEX-M' ? 'M' : 'F',
      BRTHYR: year,
      AGE: ageAt(index, year, month, dom),
      AGEIMPFL: month === null ? 'Y' : 'N',
      CANCTYPE: cancer,
      HISTOL: code(adv['osk_histology_concept_id']),
      INITDT: prim ? isoDays(String(prim['condition_start_date'])) : null,
      INITDTF: prim && prim['osk_date_imputed'] !== null ? 'D' : null,
      STAGEGR: prim ? (prim['osk_stage_group'] as string | null) : null,
      INDEXDT: index,
      INDEXYR: civilFromDays(index).y,
      NMETS: cs.filter((c) => c['condition_status_concept_id'] === stMet).length,
      ECOG: ecogRow ? (ecogRow['value_as_number'] as number) : null,
      SMOKE: valueOf(os, 'observation_concept_id', 'OSK-OBS-SMOKING'),
      EGFR: marker('EGFR', 'OSK-MEAS-EGFR'),
      ALK: marker('ALK', 'OSK-MEAS-ALK'),
      PDL1: marker('PDL1', 'OSK-MEAS-PDL1'),
      RECEPTOR: marker('RECEPTOR', 'OSK-MEAS-RECEPTOR'),
      HORMONE:
        cancer === 'PROSTATE' ? valueOf(os, 'observation_concept_id', 'OSK-OBS-HORMONE') : null,
      HRR: marker('HRR', 'OSK-MEAS-HRR'),
      RISKGR: cancer === 'RCC' ? valueOf(os, 'observation_concept_id', 'OSK-OBS-RISK') : null,
      NLOT: lines.length,
      TRTFL: lines.length > 0 ? 'Y' : 'N',
      LOT1REG: lines[0] ? classOf(lines[0]) : null,
      LOT1SDT: lines[0] ? isoDays(String(lines[0]['episode_start_date'])) : null,
      DTHFL: dd === null ? 'N' : 'Y',
      DTHDT: dd,
      LSTRECDT: last,
      DCUTDT: DCUT,
      ALLFL: 'Y',
    });

    const tte = (row: Omit<AnlRow, 'STUDYID' | 'USUBJID' | 'CANCTYPE' | 'AVAL'>) => {
      const start = row['STARTDT'] as number;
      const adt = row['ADT'] as number;
      ADTTE.push({
        STUDYID: RWD_STUDYID,
        USUBJID: usubjid,
        CANCTYPE: cancer,
        PARAMCD: row['PARAMCD'] as string,
        PARAM: row['PARAM'] as string,
        PARAMN: row['PARAMN'] as number,
        LOT: row['LOT'] as number | null,
        STARTDT: start,
        ADT: adt,
        AVAL: adt - start,
        CNSR: row['CNSR'] as number,
        EVNTDESC: row['EVNTDESC'] as string,
        SRCDOM: row['SRCDOM'] as string,
      });
    };
    const censorOrDeath = (
      head: Pick<AnlRow, 'PARAMCD' | 'PARAM' | 'PARAMN' | 'LOT' | 'STARTDT'>,
    ) =>
      dd !== null
        ? { ...head, ADT: dd, CNSR: 0, EVNTDESC: 'RECORDED DEATH', SRCDOM: 'death' }
        : { ...head, ADT: last, CNSR: 1, EVNTDESC: 'LAST RECORD', SRCDOM: 'observation_period' };
    tte(
      censorOrDeath({
        PARAMCD: 'RWOS',
        PARAM: 'Real-world overall survival (days)',
        PARAMN: 1,
        LOT: null,
        STARTDT: index,
      }),
    );
    const starts = lines.map((e) => isoDays(String(e['episode_start_date'])));
    if (lines.length > 0) {
      const head = {
        PARAMCD: 'RWTTNT',
        PARAM: 'Real-world time to next treatment (days)',
        PARAMN: 2,
        LOT: null,
        STARTDT: starts[0] as number,
      };
      const second = starts[1];
      tte(
        second !== undefined && (dd === null || second <= dd)
          ? { ...head, ADT: second, CNSR: 0, EVNTDESC: 'NEXT LINE', SRCDOM: 'episode' }
          : censorOrDeath(head),
      );
    }
    const ds = drugs.get(pid) ?? [];
    lines.forEach((e, k) => {
      const n = e['episode_number'] as number;
      const start = starts[k] as number;
      const end = isoDays(String(e['episode_end_date']));
      const cls = classOf(e);
      const rx = RWD_SPEC.cancers[cancer].regimens.find((r) => r.class === cls);
      const disc = end + (rx ? rx.cycleDays : UNCLASSIFIED_WINDOW);
      const next = starts[k + 1];
      const head = {
        PARAMCD: `RWTTD${n}`,
        PARAM: `Real-world time to treatment discontinuation, line ${n} (days)`,
        PARAMN: 10 + n,
        LOT: n,
        STARTDT: start,
      };
      if (dd !== null && dd <= disc && (next === undefined || dd <= next))
        tte({ ...head, ADT: dd, CNSR: 0, EVNTDESC: 'RECORDED DEATH', SRCDOM: 'death' });
      else if (next !== undefined && next <= disc)
        tte({ ...head, ADT: next, CNSR: 0, EVNTDESC: 'NEXT LINE', SRCDOM: 'episode' });
      else if (disc <= last)
        tte({ ...head, ADT: disc, CNSR: 0, EVNTDESC: 'DISCONTINUATION', SRCDOM: 'episode' });
      else
        tte({
          ...head,
          ADT: last,
          CNSR: 1,
          EVNTDESC: 'LAST RECORD',
          SRCDOM: 'observation_period',
        });
      const dates = new Set<number>();
      for (const d of ds) {
        const day = isoDays(String(d['drug_exposure_start_date']));
        if (day >= start && day <= end) dates.add(day);
      }
      ADLOT.push({
        STUDYID: RWD_STUDYID,
        USUBJID: usubjid,
        CANCTYPE: cancer,
        LOT: n,
        REGIMEN: e['episode_source_value'] as string,
        REGCLASS: cls,
        LOTSDT: start,
        LOTEDT: end,
        NADMDT: dates.size,
        LOTDUR: end - start + 1,
        NEXTLOT: k + 1 < lines.length ? 'Y' : 'N',
      });
    });
  }
  return {
    meta: {
      STUDYID: RWD_STUDYID,
      specVersion: RWD_SPEC.specVersion,
      DCUTDT: DCUT,
      dates: 'Numeric dates are whole days since 1970-01-01; AVAL and LOTDUR are days.',
    },
    datasets: { ADSL, ADTTE, ADLOT },
  };
}
