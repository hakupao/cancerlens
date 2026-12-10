/**
 * SRC -> CDM: the two hospital exports harmonised into OMOP-style tables (docs/rwd-data-spec.md
 * §7). Value maps come from spec/rwd.json (`mapping.values`); a source value missing from its map
 * is an error. Only the columns the cohort fills are written (spec/rwd.json `cdm.tables`).
 */
import { daysFromCivil, isoDate } from '../generate/dates.ts';
import { conceptByCode, conceptId, RWD_SPEC, type Cancer } from './design.ts';
import { deriveLines } from './lines.ts';
import type { RwdSrc, System } from './generate.ts';

export type CdmValue = string | number | null;
export type CdmRow = Record<string, CdmValue>;
export type CdmTable =
  | 'person'
  | 'observation_period'
  | 'visit_occurrence'
  | 'condition_occurrence'
  | 'drug_exposure'
  | 'measurement'
  | 'observation'
  | 'death'
  | 'episode';
export interface RwdCdm {
  meta: { STUDYID: string; specVersion: number; vocabularyId: string; DCUTDT: string };
  tables: Record<CdmTable, CdmRow[]>;
}

/** System A date: YYYY-MM-DD, or YYYY-MM (the 15th, imputed). */
export function parseA(s: string): { day: number; imputed: boolean } {
  const m = /^(\d{4})-(\d{2})(?:-(\d{2}))?$/.exec(s);
  if (!m) throw new Error(`rwd: bad system A date ${s}`);
  const imputed = m[3] === undefined;
  return { day: daysFromCivil(+m[1]!, +m[2]!, imputed ? 15 : +m[3]!), imputed };
}
/** System B date: DD/MM/YYYY, or MM/YYYY (the 15th, imputed). */
export function parseB(s: string): { day: number; imputed: boolean } {
  const full = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(s);
  if (full) return { day: daysFromCivil(+full[3]!, +full[2]!, +full[1]!), imputed: false };
  const month = /^(\d{2})\/(\d{4})$/.exec(s);
  if (month) return { day: daysFromCivil(+month[2]!, +month[1]!, 15), imputed: true };
  throw new Error(`rwd: bad system B date ${s}`);
}

function mapValue(name: string, system: System, value: string): string | number | null {
  const table = RWD_SPEC.mapping.values[name]?.[system];
  if (!table || !Object.hasOwn(table, value))
    throw new Error(`rwd: value map ${name}.${system} has no entry for "${value}"`);
  return table[value] as string | number | null;
}
const mapCode = (name: string, system: System, value: string) =>
  mapValue(name, system, value) as string | null;

interface Pending {
  personId: number;
  system: System;
  sourceId: string;
  sex: string;
  birthYear: number;
  birthMonth: number | null;
  birthDay: number | null;
  smoking: string;
  ecog: string;
  risk: string;
  visits: { day: number; source: string }[];
  conditions: {
    day: number;
    imputed: boolean;
    code: string;
    kind: string;
    stage: string;
    histology: string;
  }[];
  tests: { day: number; test: string; result: string }[];
  drugs: { day: number; code: string; dose: number; route: string | null }[];
  death: number | null;
}

/** Group the two exports by patient, in person_id order (system A first, then B). */
function collect(src: RwdSrc): Pending[] {
  const out: Pending[] = [];
  const byId = new Map<string, Pending>();
  const add = (p: Omit<Pending, 'visits' | 'conditions' | 'tests' | 'drugs' | 'death'>) => {
    const full: Pending = { ...p, visits: [], conditions: [], tests: [], drugs: [], death: null };
    out.push(full);
    byId.set(`${p.system}:${p.sourceId}`, full);
  };
  const get = (system: System, id: string) => {
    const p = byId.get(`${system}:${id}`);
    if (!p) throw new Error(`rwd: ${system} record of unknown patient ${id}`);
    return p;
  };
  for (const r of src.A.patient)
    add({
      personId: out.length + 1,
      system: 'A',
      sourceId: String(r['patient_id']),
      sex: String(r['sex']),
      birthYear: Number(r['birth_year']),
      birthMonth: null,
      birthDay: null,
      smoking: String(r['smoking_status']),
      ecog: String(r['ecog_at_dx']),
      risk: String(r['risk_group']),
    });
  for (const r of src.B.pat) {
    const b = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String(r['BirthDate']));
    if (!b) throw new Error(`rwd: bad system B birth date ${String(r['BirthDate'])}`);
    add({
      personId: out.length + 1,
      system: 'B',
      sourceId: String(r['PatID']),
      sex: String(r['Gender']),
      birthYear: +b[3]!,
      birthMonth: +b[2]!,
      birthDay: +b[1]!,
      smoking: String(r['Smoker']),
      ecog: String(r['PerfStatus']),
      risk: String(r['RiskCat']),
    });
  }
  for (const r of src.A.encounter)
    get('A', String(r['patient_id'])).visits.push({
      day: parseA(String(r['encounter_date'])).day,
      source: String(r['encounter_type']),
    });
  for (const r of src.B.visit)
    get('B', String(r['PatID'])).visits.push({
      day: parseB(String(r['VisitDate'])).day,
      source: String(r['VisitClass']),
    });
  for (const r of src.A.diagnosis) {
    const d = parseA(String(r['dx_date']));
    get('A', String(r['patient_id'])).conditions.push({
      day: d.day,
      imputed: d.imputed,
      code: String(r['dx_code']),
      kind: String(r['dx_kind']),
      stage: String(r['stage']),
      histology: String(r['histology']),
    });
  }
  for (const r of src.B.problem) {
    const d = parseB(String(r['OnsetDate']));
    get('B', String(r['PatID'])).conditions.push({
      day: d.day,
      imputed: d.imputed,
      code: String(r['ProblemCode']),
      kind: String(r['ProblemType']),
      stage: String(r['StageText']),
      histology: String(r['Morphology']),
    });
  }
  for (const r of src.A.biomarker)
    get('A', String(r['patient_id'])).tests.push({
      day: parseA(String(r['collected_date'])).day,
      test: String(r['test_name']),
      result: String(r['result_text']),
    });
  for (const r of src.B.lab_test)
    get('B', String(r['PatID'])).tests.push({
      day: parseB(String(r['SampleDate'])).day,
      test: String(r['TestName']),
      result: String(r['Result']),
    });
  for (const r of src.A.med_admin)
    get('A', String(r['patient_id'])).drugs.push({
      day: parseA(String(r['admin_date'])).day,
      code: String(r['drug_code']),
      dose: Number(r['dose_pct']),
      route: String(r['route']),
    });
  for (const r of src.B.drug_given)
    get('B', String(r['PatID'])).drugs.push({
      day: parseB(String(r['GivenDate'])).day,
      code: String(r['DrugCode']),
      dose: Number(r['DosePercent']),
      route: null,
    });
  for (const r of src.A.death)
    get('A', String(r['patient_id'])).death = parseA(String(r['death_date'])).day;
  for (const r of src.B.deceased)
    get('B', String(r['PatID'])).death = parseB(String(r['DeathDate'])).day;
  return out;
}

/** The regimen class whose component set equals the line's, or null. */
export function regimenClassOf(cancer: Cancer, components: readonly string[]) {
  const key = components.join('+');
  return (
    RWD_SPEC.cancers[cancer].regimens.find((r) => [...r.components].sort().join('+') === key) ??
    null
  );
}

/** Concept code of a value already mapped to a code (null stays null). */
const cid = (code: string | null): number | null => (code === null ? null : conceptId(code));

export function toCdm(src: RwdSrc): RwdCdm {
  const t: RwdCdm['tables'] = {
    person: [],
    observation_period: [],
    visit_occurrence: [],
    condition_occurrence: [],
    drug_exposure: [],
    measurement: [],
    observation: [],
    death: [],
    episode: [],
  };
  const ids = { visit: 0, condition: 0, drug: 0, measurement: 0, observation: 0, episode: 0 };
  const derived = conceptId('OSK-TYPE-DERIVED');
  for (const p of collect(src)) {
    const pid = p.personId;
    const type = conceptId(`OSK-TYPE-EHR-${p.system}`);
    const sexCode = mapCode('sex', p.system, p.sex);
    t.person.push({
      person_id: pid,
      gender_concept_id: cid(sexCode),
      year_of_birth: p.birthYear,
      month_of_birth: p.birthMonth,
      day_of_birth: p.birthDay,
      person_source_value: p.sourceId,
      gender_source_value: p.sex,
      osk_src_system: p.system,
    });
    const dates: number[] = [];

    // visits: map, then drop exact duplicates (same date and visit concept), first one kept
    const visitOn = new Map<number, number>();
    const seen = new Set<string>();
    const visits = p.visits
      .map((v, k) => ({ ...v, k, code: mapCode('visit', p.system, v.source) as string }))
      .sort((a, b) => a.day - b.day || a.k - b.k);
    for (const v of visits) {
      const key = `${v.day}:${v.code}`;
      if (seen.has(key)) continue;
      seen.add(key);
      ids.visit += 1;
      if (v.code === 'OSK-VIS-TX') visitOn.set(v.day, ids.visit);
      dates.push(v.day);
      t.visit_occurrence.push({
        visit_occurrence_id: ids.visit,
        person_id: pid,
        visit_concept_id: conceptId(v.code),
        visit_start_date: isoDate(v.day),
        visit_end_date: isoDate(v.day),
        visit_type_concept_id: type,
        visit_source_value: v.source,
      });
    }

    // conditions: the advanced diagnosis (index) first, so that a month-only initial diagnosis
    // can be imputed to the 15th but never after the index date
    let index: number | null = null;
    let cancer: Cancer | null = null;
    for (const c of p.conditions)
      if (mapCode('dxKind', p.system, c.kind) === 'OSK-CST-ADVANCED') {
        index = c.day;
        cancer = c.code.slice('OSK-DX-'.length) as Cancer;
      }
    if (index === null || cancer === null) throw new Error(`rwd: ${p.sourceId} has no index`);
    for (const c of p.conditions) {
      const status = mapCode('dxKind', p.system, c.kind) as string;
      const stage = c.stage === '' ? null : (mapValue('stage', p.system, c.stage) as string | null);
      const day = c.imputed ? Math.min(c.day, index) : c.day;
      ids.condition += 1;
      dates.push(day);
      t.condition_occurrence.push({
        condition_occurrence_id: ids.condition,
        person_id: pid,
        condition_concept_id: conceptId(c.code),
        condition_start_date: isoDate(day),
        condition_type_concept_id: type,
        condition_status_concept_id: conceptId(status),
        condition_source_value: c.code,
        condition_status_source_value: c.kind,
        osk_stage_group: stage,
        osk_stage_source_value: c.stage === '' ? null : c.stage,
        osk_histology_concept_id: c.histology === '' ? null : conceptId(c.histology),
        osk_date_imputed: c.imputed ? (day === c.day ? 'D15' : 'DIDX') : null,
      });
    }

    // measurements (molecular tests, ECOG) and observations (smoking, risk group, hormone status)
    const ecog = mapValue('ecog', p.system, p.ecog) as number | null;
    if (ecog !== null) {
      ids.measurement += 1;
      dates.push(index);
      t.measurement.push({
        measurement_id: ids.measurement,
        person_id: pid,
        measurement_concept_id: conceptId('OSK-MEAS-ECOG'),
        measurement_date: isoDate(index),
        measurement_type_concept_id: type,
        value_as_number: ecog,
        value_as_concept_id: null,
        measurement_source_value: p.system === 'A' ? 'ecog_at_dx' : 'PerfStatus',
        value_source_value: p.ecog,
      });
    }
    const observe = (day: number, concept: string, value: string, source: string, raw: string) => {
      ids.observation += 1;
      dates.push(day);
      t.observation.push({
        observation_id: ids.observation,
        person_id: pid,
        observation_concept_id: conceptId(concept),
        observation_date: isoDate(day),
        observation_type_concept_id: type,
        value_as_concept_id: conceptId(value),
        observation_source_value: source,
        value_source_value: raw,
      });
    };
    for (const x of p.tests.slice().sort((a, b) => a.day - b.day)) {
      const concept = mapCode('test', p.system, x.test) as string;
      const value = mapCode('result', p.system, x.result) as string;
      if (conceptByCode(concept)?.domain === 'Observation') {
        observe(x.day, concept, value, x.test, x.result);
        continue;
      }
      ids.measurement += 1;
      dates.push(x.day);
      t.measurement.push({
        measurement_id: ids.measurement,
        person_id: pid,
        measurement_concept_id: conceptId(concept),
        measurement_date: isoDate(x.day),
        measurement_type_concept_id: type,
        value_as_number: null,
        value_as_concept_id: conceptId(value),
        measurement_source_value: x.test,
        value_source_value: x.result,
      });
    }
    const smoking = mapCode('smoking', p.system, p.smoking);
    if (smoking !== null)
      observe(
        index,
        'OSK-OBS-SMOKING',
        smoking,
        p.system === 'A' ? 'smoking_status' : 'Smoker',
        p.smoking,
      );
    const risk = mapCode('risk', p.system, p.risk);
    if (risk !== null)
      observe(index, 'OSK-OBS-RISK', risk, p.system === 'A' ? 'risk_group' : 'RiskCat', p.risk);

    // drug exposures, one per administered component
    const drugs = p.drugs
      .map((d, k) => ({ ...d, k }))
      .sort((a, b) => a.day - b.day || (a.code < b.code ? -1 : a.code > b.code ? 1 : a.k - b.k));
    for (const d of drugs) {
      ids.drug += 1;
      dates.push(d.day);
      t.drug_exposure.push({
        drug_exposure_id: ids.drug,
        person_id: pid,
        drug_concept_id: conceptId(d.code),
        drug_exposure_start_date: isoDate(d.day),
        drug_exposure_end_date: isoDate(d.day),
        drug_type_concept_id: type,
        quantity: d.dose,
        route_concept_id:
          d.route === null ? null : conceptId(mapCode('route', p.system, d.route) as string),
        visit_occurrence_id: visitOn.get(d.day) ?? null,
        drug_source_value: d.code,
        route_source_value: d.route,
      });
    }

    // treatment lines
    for (const ln of deriveLines(drugs.map((d) => ({ day: d.day, code: d.code })))) {
      ids.episode += 1;
      const cls = regimenClassOf(cancer, ln.components);
      t.episode.push({
        episode_id: ids.episode,
        person_id: pid,
        episode_concept_id: conceptId('OSK-EPI-LINE'),
        episode_start_date: isoDate(ln.start),
        episode_end_date: isoDate(ln.end),
        episode_number: ln.number,
        episode_object_concept_id: conceptId(cls ? cls.concept : 'OSK-REG-UNCLASSIFIED'),
        episode_type_concept_id: derived,
        episode_source_value: ln.components.join('+'),
      });
    }

    if (p.death !== null) {
      dates.push(p.death);
      t.death.push({
        person_id: pid,
        death_date: isoDate(p.death),
        death_type_concept_id: type,
      });
    }
    let lo = Infinity;
    let hi = -Infinity;
    for (const d of dates) {
      if (d < lo) lo = d;
      if (d > hi) hi = d;
    }
    t.observation_period.push({
      observation_period_id: pid,
      person_id: pid,
      observation_period_start_date: isoDate(lo),
      observation_period_end_date: isoDate(hi),
      period_type_concept_id: type,
    });
  }
  return {
    meta: {
      STUDYID: src.meta.STUDYID,
      specVersion: RWD_SPEC.specVersion,
      vocabularyId: RWD_SPEC.vocabulary.vocabularyId,
      DCUTDT: src.meta.DCUTDT,
    },
    tables: t,
  };
}

/** `YYYY-MM-DD` back to days (CDM dates are always full). */
export function isoDays(s: string): number {
  return daysFromCivil(+s.slice(0, 4), +s.slice(5, 7), +s.slice(8, 10));
}
