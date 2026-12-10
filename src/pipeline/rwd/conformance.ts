/**
 * Conformance rules of the OSKELAN-RW cohort (docs/rwd-data-spec.md §10): structure, value sets
 * and cross-layer agreement of SRC, CDM and ANL. Separate from the trial's catalog
 * (src/pipeline/conformance/). The rules re-read dates from the text and never call the mapping
 * or derivation code. SRC rules report the deliberate data-quality features as INFO; on the
 * published seed CDM, ANL and cross-layer rules must find nothing.
 */
import { civilFromDays, daysFromCivil } from '../generate/dates.ts';
import { RWD_CONCEPTS, RWD_DCUTDT, RWD_SPEC } from './design.ts';
import type { RwdData } from './types.ts';

export type RwdLayer = 'SRC' | 'CDM' | 'ANL' | 'CROSS';
export type RwdSeverity = 'ERROR' | 'WARNING' | 'INFO';
type Value = string | number | null;
type Row = Record<string, Value>;

export interface RwdIssue {
  rule: string;
  /** Source table (A.encounter), CDM table or ANL dataset. */
  table: string | null;
  /** Source patient id, CDM person_id or USUBJID. */
  subject: string | null;
  key: string | null;
  variable: string | null;
  value: Value;
  message: string;
}
type Finding = Omit<RwdIssue, 'rule'>;

export interface RwdRule {
  id: string;
  layer: RwdLayer;
  severity: RwdSeverity;
  description: string;
  check: (d: RwdData) => Finding[];
}
export interface RwdRuleResult {
  id: string;
  layer: RwdLayer;
  severity: RwdSeverity;
  description: string;
  issues: number;
  crashed: boolean;
}
export interface RwdConformanceResult {
  rules: RwdRuleResult[];
  totals: Record<RwdSeverity, number>;
  issues: RwdIssue[];
}

// ---------------------------------------------------------------- helpers (own date reading)

const valid = (y: number, m: number, d: number) => {
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  const days = daysFromCivil(y, m, d);
  const c = civilFromDays(days);
  return c.y === y && c.m === m && c.d === d ? days : null;
};
/** Days of an ISO date (YYYY-MM-DD), or null. */
export function isoValue(v: Value): number | null {
  const m = typeof v === 'string' ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(v) : null;
  return m ? valid(+m[1]!, +m[2]!, +m[3]!) : null;
}
/** A system A date (YYYY-MM-DD, or YYYY-MM where `month` is allowed): days of its first
 * possible day, or null. */
function aDate(v: Value, month: boolean): number | null {
  if (typeof v !== 'string') return null;
  const full = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (full) return valid(+full[1]!, +full[2]!, +full[3]!);
  const ym = month ? /^(\d{4})-(\d{2})$/.exec(v) : null;
  return ym ? valid(+ym[1]!, +ym[2]!, 1) : null;
}
function bDate(v: Value, month: boolean): number | null {
  if (typeof v !== 'string') return null;
  const full = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(v);
  if (full) return valid(+full[3]!, +full[2]!, +full[1]!);
  const my = month ? /^(\d{2})\/(\d{4})$/.exec(v) : null;
  return my ? valid(+my[2]!, +my[1]!, 1) : null;
}

const f = (
  table: string,
  subject: Value,
  key: string | null,
  variable: string | null,
  value: Value,
  message: string,
): Finding => ({
  table,
  subject: subject === null ? null : String(subject),
  key,
  variable,
  value,
  message,
});

function groupBy(rows: readonly Row[], col: string): Map<Value, Row[]> {
  const m = new Map<Value, Row[]>();
  for (const r of rows) {
    const k = r[col] ?? null;
    const l = m.get(k);
    if (l) l.push(r);
    else m.set(k, [r]);
  }
  return m;
}

type SrcTable = { sys: 'A' | 'B'; name: string; rows: Row[]; id: string };
function srcTables(d: RwdData): SrcTable[] {
  const out: SrcTable[] = [];
  for (const [name, rows] of Object.entries(d.src.A))
    out.push({ sys: 'A', name, rows: rows as Row[], id: 'patient_id' });
  for (const [name, rows] of Object.entries(d.src.B))
    out.push({ sys: 'B', name, rows: rows as Row[], id: 'PatID' });
  return out;
}
/** Date columns of the exports; `month` marks the diagnosis dates that may be month-only. */
const SRC_DATES: Record<string, { col: string; month: boolean }> = {
  'A.encounter': { col: 'encounter_date', month: false },
  'A.diagnosis': { col: 'dx_date', month: true },
  'A.biomarker': { col: 'collected_date', month: false },
  'A.med_admin': { col: 'admin_date', month: false },
  'A.death': { col: 'death_date', month: false },
  'B.pat': { col: 'BirthDate', month: false },
  'B.visit': { col: 'VisitDate', month: false },
  'B.problem': { col: 'OnsetDate', month: true },
  'B.lab_test': { col: 'SampleDate', month: false },
  'B.drug_given': { col: 'GivenDate', month: false },
  'B.deceased': { col: 'DeathDate', month: false },
};
/** Source columns bound to a value map of spec/rwd.json. */
const SRC_VALUES: Record<string, [col: string, map: string][]> = {
  'A.patient': [
    ['sex', 'sex'],
    ['smoking_status', 'smoking'],
    ['ecog_at_dx', 'ecog'],
    ['risk_group', 'risk'],
  ],
  'A.encounter': [['encounter_type', 'visit']],
  'A.diagnosis': [
    ['dx_kind', 'dxKind'],
    ['stage', 'stage'],
  ],
  'A.biomarker': [
    ['test_name', 'test'],
    ['result_text', 'result'],
  ],
  'A.med_admin': [['route', 'route']],
  'B.pat': [
    ['Gender', 'sex'],
    ['Smoker', 'smoking'],
    ['PerfStatus', 'ecog'],
    ['RiskCat', 'risk'],
  ],
  'B.visit': [['VisitClass', 'visit']],
  'B.problem': [
    ['ProblemType', 'dxKind'],
    ['StageText', 'stage'],
  ],
  'B.lab_test': [
    ['TestName', 'test'],
    ['Result', 'result'],
  ],
};
const SRC_CODES: Record<string, string[]> = {
  'A.diagnosis': ['dx_code', 'histology'],
  'A.med_admin': ['drug_code'],
  'B.problem': ['ProblemCode', 'Morphology'],
  'B.drug_given': ['DrugCode'],
};
const CODES = new Set(RWD_CONCEPTS.map((c) => c.code));
const CONCEPT_IDS = new Set(RWD_CONCEPTS.map((c) => c.id));
const ID_OF = new Map(RWD_CONCEPTS.map((c) => [c.code, c.id]));
const idOf = (code: string) => ID_OF.get(code) as number;

const CDM_KEYS: Record<string, string> = {
  person: 'person_id',
  observation_period: 'observation_period_id',
  visit_occurrence: 'visit_occurrence_id',
  condition_occurrence: 'condition_occurrence_id',
  drug_exposure: 'drug_exposure_id',
  measurement: 'measurement_id',
  observation: 'observation_id',
  death: 'person_id',
  episode: 'episode_id',
};
/** Event date column of each person-level CDM table (start date for periods and episodes). */
const CDM_EVENT_DATES: Record<string, string[]> = {
  visit_occurrence: ['visit_start_date', 'visit_end_date'],
  condition_occurrence: ['condition_start_date'],
  drug_exposure: ['drug_exposure_start_date', 'drug_exposure_end_date'],
  measurement: ['measurement_date'],
  observation: ['observation_date'],
  death: ['death_date'],
  episode: ['episode_start_date', 'episode_end_date'],
};
const tables = (d: RwdData) => d.cdm.tables as unknown as Record<string, Row[]>;
const anl = (d: RwdData) => d.anl.datasets as unknown as Record<string, Row[]>;

// ---------------------------------------------------------------- rules

export const RWD_RULES: readonly RwdRule[] = [
  {
    id: 'RW-S001',
    layer: 'SRC',
    severity: 'ERROR',
    description:
      'Every source date is a valid date in its system’s format (A: YYYY-MM-DD, B: DD/MM/YYYY; a diagnosis date may give only the month).',
    check: (d) => {
      const out: Finding[] = [];
      for (const t of srcTables(d)) {
        const spec = SRC_DATES[`${t.sys}.${t.name}`];
        if (!spec) continue;
        for (const r of t.rows) {
          const v = r[spec.col] ?? null;
          const day = t.sys === 'A' ? aDate(v, spec.month) : bDate(v, spec.month);
          if (day === null)
            out.push(
              f(`${t.sys}.${t.name}`, r[t.id] ?? null, null, spec.col, v, 'not a valid date'),
            );
        }
      }
      for (const r of d.src.A.patient) {
        const y = r['birth_year'];
        if (typeof y !== 'number' || !Number.isInteger(y) || y < 1900 || y > 2010)
          out.push(
            f(
              'A.patient',
              r['patient_id'] ?? null,
              null,
              'birth_year',
              y ?? null,
              'not a plausible year',
            ),
          );
      }
      return out;
    },
  },
  {
    id: 'RW-S002',
    layer: 'SRC',
    severity: 'ERROR',
    description:
      'Patient identifiers are unique in each system’s patient table, and every other record names a patient of that table.',
    check: (d) => {
      const out: Finding[] = [];
      for (const [sys, patTable, id] of [
        ['A', 'patient', 'patient_id'],
        ['B', 'pat', 'PatID'],
      ] as const) {
        const ids = new Set<Value>();
        const pats = (d.src[sys] as Record<string, Row[]>)[patTable] ?? [];
        for (const r of pats) {
          const v = r[id] ?? null;
          if (ids.has(v)) out.push(f(`${sys}.${patTable}`, v, null, id, v, 'duplicate patient id'));
          ids.add(v);
        }
        for (const t of srcTables(d).filter((x) => x.sys === sys && x.name !== patTable))
          for (const r of t.rows)
            if (!ids.has(r[id] ?? null))
              out.push(
                f(`${sys}.${t.name}`, r[id] ?? null, null, id, r[id] ?? null, 'unknown patient'),
              );
      }
      return out;
    },
  },
  {
    id: 'RW-S003',
    layer: 'SRC',
    severity: 'ERROR',
    description:
      'Coded source values are demo codes of the vocabulary, and every other categorical value has an entry in its value map.',
    check: (d) => {
      const out: Finding[] = [];
      for (const t of srcTables(d)) {
        const key = `${t.sys}.${t.name}`;
        for (const r of t.rows) {
          for (const col of SRC_CODES[key] ?? []) {
            const v = r[col] ?? null;
            if (v === '' && col !== 'dx_code' && col !== 'ProblemCode') continue;
            if (typeof v !== 'string' || !CODES.has(v))
              out.push(f(key, r[t.id] ?? null, null, col, v, 'not a demo code'));
          }
          for (const [col, map] of SRC_VALUES[key] ?? []) {
            const v = r[col] ?? null;
            const table = RWD_SPEC.mapping.values[map]?.[t.sys];
            if (typeof v !== 'string' || !table || !Object.hasOwn(table, v))
              out.push(f(key, r[t.id] ?? null, null, col, v, `no entry in value map ${map}`));
          }
        }
      }
      return out;
    },
  },
  {
    id: 'RW-S004',
    layer: 'SRC',
    severity: 'ERROR',
    description: 'No source date is after the data cut-off.',
    check: (d) => {
      const out: Finding[] = [];
      for (const t of srcTables(d)) {
        const spec = SRC_DATES[`${t.sys}.${t.name}`];
        if (!spec) continue;
        for (const r of t.rows) {
          const v = r[spec.col] ?? null;
          const day = t.sys === 'A' ? aDate(v, spec.month) : bDate(v, spec.month);
          if (day !== null && day > RWD_DCUTDT)
            out.push(
              f(`${t.sys}.${t.name}`, r[t.id] ?? null, null, spec.col, v, 'after the cut-off'),
            );
        }
      }
      return out;
    },
  },
  {
    id: 'RW-S005',
    layer: 'SRC',
    severity: 'INFO',
    description:
      'Visits exported twice (same patient, date and visit type): a deliberate feature, removed in the CDM.',
    check: (d) => {
      const out: Finding[] = [];
      for (const [sys, name, id, date, type, key] of [
        ['A', 'encounter', 'patient_id', 'encounter_date', 'encounter_type', 'encounter_id'],
        ['B', 'visit', 'PatID', 'VisitDate', 'VisitClass', 'VisitID'],
      ] as const) {
        const seen = new Set<string>();
        for (const r of (d.src[sys] as Record<string, Row[]>)[name] ?? []) {
          const k = `${r[id]}|${r[date]}|${r[type]}`;
          if (seen.has(k))
            out.push(
              f(
                `${sys}.${name}`,
                r[id] ?? null,
                String(r[key]),
                date,
                r[date] ?? null,
                'duplicate visit',
              ),
            );
          seen.add(k);
        }
      }
      return out;
    },
  },
  {
    id: 'RW-S006',
    layer: 'SRC',
    severity: 'INFO',
    description:
      'Diagnosis dates known only to the month: a deliberate feature, set to the 15th and flagged in the CDM.',
    check: (d) => {
      const out: Finding[] = [];
      for (const r of d.src.A.diagnosis)
        if (/^\d{4}-\d{2}$/.test(String(r['dx_date'])))
          out.push(
            f(
              'A.diagnosis',
              r['patient_id'] ?? null,
              String(r['dx_kind']),
              'dx_date',
              r['dx_date'] ?? null,
              'month only',
            ),
          );
      for (const r of d.src.B.problem)
        if (/^\d{2}\/\d{4}$/.test(String(r['OnsetDate'])))
          out.push(
            f(
              'B.problem',
              r['PatID'] ?? null,
              String(r['ProblemType']),
              'OnsetDate',
              r['OnsetDate'] ?? null,
              'month only',
            ),
          );
      return out;
    },
  },
  {
    id: 'RW-C001',
    layer: 'CDM',
    severity: 'ERROR',
    description:
      'Primary keys are unique; every row names an existing person; each person has one observation period and at most one death.',
    check: (d) => {
      const out: Finding[] = [];
      const T = tables(d);
      const persons = new Set<Value>((T['person'] ?? []).map((r) => r['person_id'] ?? null));
      for (const [name, key] of Object.entries(CDM_KEYS)) {
        const seen = new Set<Value>();
        for (const r of T[name] ?? []) {
          const k = r[key] ?? null;
          if (seen.has(k))
            out.push(f(name, r['person_id'] ?? null, `${key}=${k}`, key, k, 'duplicate key'));
          seen.add(k);
          if (name !== 'person' && !persons.has(r['person_id'] ?? null))
            out.push(
              f(
                name,
                r['person_id'] ?? null,
                `${key}=${k}`,
                'person_id',
                r['person_id'] ?? null,
                'unknown person',
              ),
            );
        }
      }
      const periods = groupBy(T['observation_period'] ?? [], 'person_id');
      for (const p of persons)
        if ((periods.get(p) ?? []).length !== 1)
          out.push(
            f('observation_period', p, null, 'person_id', p, 'not exactly one observation period'),
          );
      return out;
    },
  },
  {
    id: 'RW-C002',
    layer: 'CDM',
    severity: 'ERROR',
    description:
      'Every *_concept_id is a concept of the demo vocabulary (above 2,000,000,000), or empty where the column allows it.',
    check: (d) => {
      const out: Finding[] = [];
      const optional = new Set([
        'value_as_concept_id',
        'route_concept_id',
        'osk_histology_concept_id',
      ]);
      for (const [name, rows] of Object.entries(tables(d)))
        for (const r of rows)
          for (const [col, v] of Object.entries(r)) {
            if (!col.endsWith('_concept_id')) continue;
            if (v === null && optional.has(col)) continue;
            if (typeof v !== 'number' || v <= 2_000_000_000 || !CONCEPT_IDS.has(v))
              out.push(
                f(
                  name,
                  r['person_id'] ?? null,
                  `${CDM_KEYS[name]}=${r[CDM_KEYS[name] as string]}`,
                  col,
                  v,
                  'not a demo concept',
                ),
              );
          }
      return out;
    },
  },
  {
    id: 'RW-C003',
    layer: 'CDM',
    severity: 'ERROR',
    description: 'Every dated CDM record falls inside the person’s observation period.',
    check: (d) => {
      const out: Finding[] = [];
      const T = tables(d);
      const per = new Map<Value, [number | null, number | null]>();
      for (const r of T['observation_period'] ?? [])
        per.set(r['person_id'] ?? null, [
          isoValue(r['observation_period_start_date'] ?? null),
          isoValue(r['observation_period_end_date'] ?? null),
        ]);
      for (const [name, cols] of Object.entries(CDM_EVENT_DATES))
        for (const r of T[name] ?? []) {
          const p = per.get(r['person_id'] ?? null);
          for (const col of cols) {
            const day = isoValue(r[col] ?? null);
            if (day === null) {
              out.push(
                f(
                  name,
                  r['person_id'] ?? null,
                  `${CDM_KEYS[name]}=${r[CDM_KEYS[name] as string]}`,
                  col,
                  r[col] ?? null,
                  'not an ISO date',
                ),
              );
              continue;
            }
            if (!p || p[0] === null || p[1] === null || day < p[0] || day > p[1])
              out.push(
                f(
                  name,
                  r['person_id'] ?? null,
                  `${CDM_KEYS[name]}=${r[CDM_KEYS[name] as string]}`,
                  col,
                  r[col] ?? null,
                  'outside the observation period',
                ),
              );
          }
        }
      return out;
    },
  },
  {
    id: 'RW-C004',
    layer: 'CDM',
    severity: 'ERROR',
    description:
      'No CDM date is after the cut-off or before the year of birth, and no visit or drug exposure is after a recorded death.',
    check: (d) => {
      const out: Finding[] = [];
      const T = tables(d);
      const born = new Map(
        (T['person'] ?? []).map((r) => [r['person_id'] ?? null, r['year_of_birth']]),
      );
      const died = new Map(
        (T['death'] ?? []).map((r) => [r['person_id'] ?? null, isoValue(r['death_date'] ?? null)]),
      );
      for (const [name, cols] of Object.entries({
        ...CDM_EVENT_DATES,
        observation_period: ['observation_period_start_date', 'observation_period_end_date'],
      }))
        for (const r of T[name] ?? []) {
          const pid = r['person_id'] ?? null;
          for (const col of cols) {
            const day = isoValue(r[col] ?? null);
            if (day === null) continue;
            const key = `${CDM_KEYS[name]}=${r[CDM_KEYS[name] as string]}`;
            if (day > RWD_DCUTDT)
              out.push(f(name, pid, key, col, r[col] ?? null, 'after the cut-off'));
            const y = born.get(pid);
            if (typeof y === 'number' && civilFromDays(day).y < y)
              out.push(f(name, pid, key, col, r[col] ?? null, 'before the year of birth'));
            const dd = died.get(pid);
            if ((name === 'visit_occurrence' || name === 'drug_exposure') && dd != null && day > dd)
              out.push(f(name, pid, key, col, r[col] ?? null, 'after the recorded death'));
          }
        }
      return out;
    },
  },
  {
    id: 'RW-C005',
    layer: 'CDM',
    severity: 'ERROR',
    description: 'No two visits of a person share the date and the visit concept.',
    check: (d) => {
      const out: Finding[] = [];
      const seen = new Set<string>();
      for (const r of tables(d)['visit_occurrence'] ?? []) {
        const k = `${r['person_id']}|${r['visit_start_date']}|${r['visit_concept_id']}`;
        if (seen.has(k))
          out.push(
            f(
              'visit_occurrence',
              r['person_id'] ?? null,
              `visit_occurrence_id=${r['visit_occurrence_id']}`,
              'visit_start_date',
              r['visit_start_date'] ?? null,
              'duplicate visit',
            ),
          );
        seen.add(k);
      }
      return out;
    },
  },
  {
    id: 'RW-C006',
    layer: 'CDM',
    severity: 'ERROR',
    description:
      'Entry rule: each person has exactly one advanced diagnosis (the index date) and a visit on it or in the 75 days before it.',
    check: (d) => {
      const out: Finding[] = [];
      const T = tables(d);
      const adv = idOf('OSK-CST-ADVANCED');
      const conds = groupBy(T['condition_occurrence'] ?? [], 'person_id');
      const visits = groupBy(T['visit_occurrence'] ?? [], 'person_id');
      for (const p of T['person'] ?? []) {
        const pid = p['person_id'] ?? null;
        const a = (conds.get(pid) ?? []).filter((c) => c['condition_status_concept_id'] === adv);
        if (a.length !== 1) {
          out.push(
            f(
              'condition_occurrence',
              pid,
              null,
              'condition_status_concept_id',
              a.length,
              'not exactly one advanced diagnosis',
            ),
          );
          continue;
        }
        const index = isoValue(a[0]!['condition_start_date'] ?? null);
        const ok = (visits.get(pid) ?? []).some((v) => {
          const day = isoValue(v['visit_start_date'] ?? null);
          return index !== null && day !== null && day <= index && day >= index - 75;
        });
        if (!ok)
          out.push(
            f(
              'visit_occurrence',
              pid,
              null,
              'visit_start_date',
              null,
              'no visit in the 75 days up to the index date',
            ),
          );
      }
      return out;
    },
  },
  {
    id: 'RW-C007',
    layer: 'CDM',
    severity: 'ERROR',
    description:
      'Treatment lines: numbered 1, 2, ... per person with increasing start dates; each starts and ends on a drug exposure; every drug exposure lies in exactly one line.',
    check: (d) => {
      const out: Finding[] = [];
      const T = tables(d);
      const eps = groupBy(T['episode'] ?? [], 'person_id');
      const drugs = groupBy(T['drug_exposure'] ?? [], 'person_id');
      const pids = new Set<Value>([...eps.keys(), ...drugs.keys()]);
      for (const pid of pids) {
        const lines = (eps.get(pid) ?? []).map((e) => ({
          n: e['episode_number'],
          s: isoValue(e['episode_start_date'] ?? null),
          e: isoValue(e['episode_end_date'] ?? null),
          id: e['episode_id'],
        }));
        let prev = -Infinity;
        lines.forEach((l, k) => {
          if (l.n !== k + 1)
            out.push(
              f(
                'episode',
                pid,
                `episode_id=${l.id}`,
                'episode_number',
                l.n ?? null,
                `expected ${k + 1}`,
              ),
            );
          if (l.s === null || l.e === null || l.s > l.e || l.s <= prev)
            out.push(
              f(
                'episode',
                pid,
                `episode_id=${l.id}`,
                'episode_start_date',
                l.s,
                'start not after the previous line, or after the end',
              ),
            );
          if (l.s !== null) prev = l.s;
        });
        const days = new Set<number>();
        for (const x of drugs.get(pid) ?? []) {
          const day = isoValue(x['drug_exposure_start_date'] ?? null);
          if (day === null) continue;
          days.add(day);
          const n = lines.filter(
            (l) => l.s !== null && l.e !== null && day >= l.s && day <= l.e,
          ).length;
          if (n !== 1)
            out.push(
              f(
                'drug_exposure',
                pid,
                `drug_exposure_id=${x['drug_exposure_id']}`,
                'drug_exposure_start_date',
                x['drug_exposure_start_date'] ?? null,
                `in ${n} lines`,
              ),
            );
        }
        for (const l of lines)
          if (l.s === null || l.e === null || !days.has(l.s) || !days.has(l.e))
            out.push(
              f(
                'episode',
                pid,
                `episode_id=${l.id}`,
                'episode_start_date',
                l.s,
                'start or end is not a drug exposure date',
              ),
            );
      }
      return out;
    },
  },
  {
    id: 'RW-C008',
    layer: 'CDM',
    severity: 'ERROR',
    description:
      'An imputed date is an initial diagnosis: on the 15th (osk_date_imputed = D15), or on the index date when the 15th would be later (DIDX).',
    check: (d) => {
      const out: Finding[] = [];
      const prim = idOf('OSK-CST-PRIMARY');
      const adv = idOf('OSK-CST-ADVANCED');
      const conds = tables(d)['condition_occurrence'] ?? [];
      const index = new Map<Value, number | null>();
      for (const r of conds)
        if (r['condition_status_concept_id'] === adv)
          index.set(r['person_id'] ?? null, isoValue(r['condition_start_date'] ?? null));
      for (const r of conds) {
        const flag = r['osk_date_imputed'] ?? null;
        if (flag === null) continue;
        const day = isoValue(r['condition_start_date'] ?? null);
        const idx = index.get(r['person_id'] ?? null) ?? null;
        const ok =
          day !== null &&
          r['condition_status_concept_id'] === prim &&
          ((flag === 'D15' && civilFromDays(day).d === 15) ||
            (flag === 'DIDX' && idx !== null && day === idx && civilFromDays(day).d < 15));
        if (!ok)
          out.push(
            f(
              'condition_occurrence',
              r['person_id'] ?? null,
              `condition_occurrence_id=${r['condition_occurrence_id']}`,
              'osk_date_imputed',
              flag,
              'not an initial diagnosis imputed by the D15 / DIDX rule',
            ),
          );
      }
      return out;
    },
  },
  {
    id: 'RW-C009',
    layer: 'CDM',
    severity: 'ERROR',
    description:
      'Every CDM table has exactly the columns of spec/rwd.json, in that order, and each declared column has a value somewhere.',
    check: (d) => {
      const out: Finding[] = [];
      const T = tables(d);
      for (const [name, cols] of Object.entries(RWD_SPEC.cdm.tables)) {
        const rows = T[name];
        if (!rows) {
          out.push(f(name, null, null, null, null, 'table missing'));
          continue;
        }
        const want = cols.join(',');
        const filled = new Set<string>();
        for (const r of rows) {
          const keys = Object.keys(r);
          if (keys.join(',') !== want) {
            out.push(
              f(
                name,
                r['person_id'] ?? null,
                null,
                null,
                keys.join(','),
                'columns differ from the spec',
              ),
            );
            break;
          }
          for (const k of keys) if (r[k] !== null) filled.add(k);
        }
        for (const c of cols)
          if (rows.length > 0 && !filled.has(c))
            out.push(f(name, null, null, c, null, 'declared column always empty'));
      }
      for (const name of Object.keys(T))
        if (!RWD_SPEC.cdm.tables[name])
          out.push(f(name, null, null, null, null, 'table not in the spec'));
      return out;
    },
  },
  {
    id: 'RW-C010',
    layer: 'CDM',
    severity: 'ERROR',
    description: 'The initial diagnosis is not after the advanced diagnosis (the index date).',
    check: (d) => {
      const out: Finding[] = [];
      const prim = idOf('OSK-CST-PRIMARY');
      const adv = idOf('OSK-CST-ADVANCED');
      const conds = tables(d)['condition_occurrence'] ?? [];
      const index = new Map<Value, number | null>();
      for (const r of conds)
        if (r['condition_status_concept_id'] === adv)
          index.set(r['person_id'] ?? null, isoValue(r['condition_start_date'] ?? null));
      for (const r of conds) {
        if (r['condition_status_concept_id'] !== prim) continue;
        const day = isoValue(r['condition_start_date'] ?? null);
        const idx = index.get(r['person_id'] ?? null) ?? null;
        if (day !== null && idx !== null && day > idx)
          out.push(
            f(
              'condition_occurrence',
              r['person_id'] ?? null,
              `condition_occurrence_id=${r['condition_occurrence_id']}`,
              'condition_start_date',
              r['condition_start_date'] ?? null,
              'initial diagnosis after the index date',
            ),
          );
      }
      return out;
    },
  },
  {
    id: 'RW-A001',
    layer: 'ANL',
    severity: 'ERROR',
    description:
      'ADSL has one row per patient and every analysis dataset has exactly the variables of spec/rwd.json, in that order.',
    check: (d) => {
      const out: Finding[] = [];
      const seen = new Set<Value>();
      for (const r of anl(d)['ADSL'] ?? []) {
        if (seen.has(r['USUBJID'] ?? null))
          out.push(
            f(
              'ADSL',
              r['USUBJID'] ?? null,
              null,
              'USUBJID',
              r['USUBJID'] ?? null,
              'duplicate subject',
            ),
          );
        seen.add(r['USUBJID'] ?? null);
      }
      for (const [name, vars] of Object.entries(RWD_SPEC.anl.datasets)) {
        const want = vars.map((v) => v.variable).join(',');
        for (const r of anl(d)[name] ?? []) {
          if (Object.keys(r).join(',') !== want) {
            out.push(
              f(
                name,
                r['USUBJID'] ?? null,
                null,
                null,
                Object.keys(r).join(','),
                'variables differ from the spec',
              ),
            );
            break;
          }
        }
      }
      return out;
    },
  },
  {
    id: 'RW-A002',
    layer: 'ANL',
    severity: 'ERROR',
    description:
      'ADTTE: CNSR is 0 or 1, AVAL = ADT - STARTDT >= 0, the event text matches CNSR, every patient has one RWOS and only treated patients have RWTTNT.',
    check: (d) => {
      const out: Finding[] = [];
      const A = anl(d);
      const treated = new Map((A['ADSL'] ?? []).map((r) => [r['USUBJID'] ?? null, r['TRTFL']]));
      const os = new Map<Value, number>();
      const events = new Set(['RECORDED DEATH', 'NEXT LINE', 'DISCONTINUATION']);
      for (const r of A['ADTTE'] ?? []) {
        const u = r['USUBJID'] ?? null;
        const key = `PARAMCD=${r['PARAMCD']}`;
        const cnsr = r['CNSR'];
        if (cnsr !== 0 && cnsr !== 1)
          out.push(f('ADTTE', u, key, 'CNSR', cnsr ?? null, 'not 0 or 1'));
        const aval = r['AVAL'];
        if (
          typeof aval !== 'number' ||
          typeof r['ADT'] !== 'number' ||
          typeof r['STARTDT'] !== 'number' ||
          aval !== r['ADT'] - r['STARTDT'] ||
          aval < 0
        )
          out.push(f('ADTTE', u, key, 'AVAL', aval ?? null, 'not ADT - STARTDT >= 0'));
        const ev = events.has(String(r['EVNTDESC']));
        if ((cnsr === 0) !== ev)
          out.push(f('ADTTE', u, key, 'EVNTDESC', r['EVNTDESC'] ?? null, 'does not match CNSR'));
        if (r['PARAMCD'] === 'RWOS') os.set(u, (os.get(u) ?? 0) + 1);
        if (r['PARAMCD'] === 'RWTTNT' && treated.get(u) !== 'Y')
          out.push(f('ADTTE', u, key, 'PARAMCD', 'RWTTNT', 'patient without a treatment line'));
      }
      for (const u of treated.keys())
        if (os.get(u) !== 1)
          out.push(
            f('ADTTE', u, 'PARAMCD=RWOS', 'PARAMCD', os.get(u) ?? 0, 'not exactly one RWOS'),
          );
      return out;
    },
  },
  {
    id: 'RW-A003',
    layer: 'ANL',
    severity: 'ERROR',
    description: 'rwTTNT and every rwTTD end no later than rwOS.',
    check: (d) => {
      const out: Finding[] = [];
      const rows = anl(d)['ADTTE'] ?? [];
      const osEnd = new Map(
        rows.filter((r) => r['PARAMCD'] === 'RWOS').map((r) => [r['USUBJID'] ?? null, r['ADT']]),
      );
      for (const r of rows) {
        if (r['PARAMCD'] === 'RWOS') continue;
        const end = osEnd.get(r['USUBJID'] ?? null);
        if (typeof end !== 'number' || typeof r['ADT'] !== 'number' || r['ADT'] > end)
          out.push(
            f(
              'ADTTE',
              r['USUBJID'] ?? null,
              `PARAMCD=${r['PARAMCD']}`,
              'ADT',
              r['ADT'] ?? null,
              'after the rwOS date',
            ),
          );
      }
      return out;
    },
  },
  {
    id: 'RW-A004',
    layer: 'ANL',
    severity: 'ERROR',
    description:
      'ADLOT: lines numbered 1, 2, ... with increasing start dates, end not before start, NLOT and NEXTLOT agree with the rows.',
    check: (d) => {
      const out: Finding[] = [];
      const A = anl(d);
      const lots = groupBy(A['ADLOT'] ?? [], 'USUBJID');
      for (const s of A['ADSL'] ?? []) {
        const u = s['USUBJID'] ?? null;
        const ls = lots.get(u) ?? [];
        if (s['NLOT'] !== ls.length)
          out.push(f('ADSL', u, null, 'NLOT', s['NLOT'] ?? null, `ADLOT has ${ls.length} lines`));
        let prev = -Infinity;
        ls.forEach((l, k) => {
          const key = `LOT=${l['LOT']}`;
          if (l['LOT'] !== k + 1)
            out.push(f('ADLOT', u, key, 'LOT', l['LOT'] ?? null, `expected ${k + 1}`));
          const sd = l['LOTSDT'];
          const ed = l['LOTEDT'];
          if (typeof sd !== 'number' || typeof ed !== 'number' || sd <= prev || ed < sd)
            out.push(
              f(
                'ADLOT',
                u,
                key,
                'LOTSDT',
                sd ?? null,
                'start not after the previous line, or after the end',
              ),
            );
          if (typeof sd === 'number') prev = sd;
          if (l['NEXTLOT'] !== (k + 1 < ls.length ? 'Y' : 'N'))
            out.push(f('ADLOT', u, key, 'NEXTLOT', l['NEXTLOT'] ?? null, 'wrong'));
        });
      }
      return out;
    },
  },
  {
    id: 'RW-A005',
    layer: 'ANL',
    severity: 'ERROR',
    description: 'DTHFL = Y exactly when DTHDT is given, and then rwOS is an event on DTHDT.',
    check: (d) => {
      const out: Finding[] = [];
      const A = anl(d);
      const os = new Map(
        (A['ADTTE'] ?? [])
          .filter((r) => r['PARAMCD'] === 'RWOS')
          .map((r) => [r['USUBJID'] ?? null, r]),
      );
      for (const s of A['ADSL'] ?? []) {
        const u = s['USUBJID'] ?? null;
        const dead = s['DTHFL'] === 'Y';
        if (dead !== (s['DTHDT'] !== null))
          out.push(f('ADSL', u, null, 'DTHFL', s['DTHFL'] ?? null, 'disagrees with DTHDT'));
        const r = os.get(u);
        if (dead && (!r || r['CNSR'] !== 0 || r['ADT'] !== s['DTHDT']))
          out.push(
            f(
              'ADTTE',
              u,
              'PARAMCD=RWOS',
              'CNSR',
              r?.['CNSR'] ?? null,
              'death not an rwOS event on DTHDT',
            ),
          );
        if (!dead && r && r['CNSR'] !== 1)
          out.push(
            f(
              'ADTTE',
              u,
              'PARAMCD=RWOS',
              'CNSR',
              r['CNSR'] ?? null,
              'event without a recorded death',
            ),
          );
      }
      return out;
    },
  },
  {
    id: 'RW-A006',
    layer: 'ANL',
    severity: 'ERROR',
    description:
      'Markers belong to their cancer: a marker of another cancer is empty; a marker of the patient’s cancer is a result or NOT TESTED.',
    check: (d) => {
      const out: Finding[] = [];
      const own: Record<string, string[]> = {
        NSCLC: ['EGFR', 'ALK', 'PDL1'],
        BREAST: ['RECEPTOR'],
        PROSTATE: ['HRR', 'HORMONE'],
        RCC: [],
      };
      const allowed: Record<string, string[]> = {
        EGFR: ['POSITIVE', 'NEGATIVE', 'NOT TESTED'],
        ALK: ['POSITIVE', 'NEGATIVE', 'NOT TESTED'],
        PDL1: ['<1%', '1-49%', '>=50%', 'NOT TESTED'],
        RECEPTOR: ['HR+/HER2-', 'HER2+', 'TRIPLE-NEGATIVE', 'NOT TESTED'],
        HRR: ['ALTERED', 'NOT ALTERED', 'NOT TESTED'],
        HORMONE: ['HORMONE-SENSITIVE', 'CASTRATION-RESISTANT'],
      };
      for (const s of anl(d)['ADSL'] ?? [])
        for (const [m, values] of Object.entries(allowed)) {
          const v = s[m] ?? null;
          const mine = (own[String(s['CANCTYPE'])] ?? []).includes(m);
          if (mine ? !values.includes(String(v)) : v !== null)
            out.push(
              f(
                'ADSL',
                s['USUBJID'] ?? null,
                null,
                m,
                v,
                mine ? 'not an allowed result' : 'marker of another cancer',
              ),
            );
        }
      return out;
    },
  },
  {
    id: 'RW-X001',
    layer: 'CROSS',
    severity: 'ERROR',
    description:
      'SRC -> CDM counts: one person per source patient, one drug exposure per source administration, one visit per source visit less the exact duplicates, one death per recorded death on the same date.',
    check: (d) => {
      const out: Finding[] = [];
      const T = tables(d);
      const S = d.src;
      const cmp = (table: string, want: number, got: number) => {
        if (want !== got)
          out.push(f(table, null, null, null, got, `expected ${want} rows from the source`));
      };
      cmp('person', S.A.patient.length + S.B.pat.length, (T['person'] ?? []).length);
      cmp(
        'drug_exposure',
        S.A.med_admin.length + S.B.drug_given.length,
        (T['drug_exposure'] ?? []).length,
      );
      const distinct = (rows: Row[], cols: string[]) =>
        new Set(rows.map((r) => cols.map((c) => r[c]).join('|'))).size;
      cmp(
        'visit_occurrence',
        distinct(S.A.encounter, ['patient_id', 'encounter_date', 'encounter_type']) +
          distinct(S.B.visit, ['PatID', 'VisitDate', 'VisitClass']),
        (T['visit_occurrence'] ?? []).length,
      );
      const sourceOf = new Map(
        (T['person'] ?? []).map((p) => [
          p['person_id'] ?? null,
          `${p['osk_src_system']}:${p['person_source_value']}`,
        ]),
      );
      const deaths = new Map<string, number | null>();
      for (const r of S.A.death)
        deaths.set(`A:${r['patient_id']}`, aDate(r['death_date'] ?? null, false));
      for (const r of S.B.deceased)
        deaths.set(`B:${r['PatID']}`, bDate(r['DeathDate'] ?? null, false));
      cmp('death', deaths.size, (T['death'] ?? []).length);
      for (const r of T['death'] ?? []) {
        const src = sourceOf.get(r['person_id'] ?? null) ?? '';
        if (deaths.get(src) !== isoValue(r['death_date'] ?? null))
          out.push(
            f(
              'death',
              r['person_id'] ?? null,
              null,
              'death_date',
              r['death_date'] ?? null,
              'differs from the source',
            ),
          );
      }
      return out;
    },
  },
  {
    id: 'RW-X002',
    layer: 'CROSS',
    severity: 'ERROR',
    description:
      'ADSL agrees with the CDM: SUBJID, index date (advanced diagnosis), death date and last record date (end of the observation period).',
    check: (d) => {
      const out: Finding[] = [];
      const T = tables(d);
      const adv = idOf('OSK-CST-ADVANCED');
      const persons = new Map(
        (T['person'] ?? []).map((p) => [
          `OSKELAN-RW-${String(p['person_id']).padStart(5, '0')}`,
          p,
        ]),
      );
      const advBy = new Map<Value, number | null>();
      for (const c of T['condition_occurrence'] ?? [])
        if (c['condition_status_concept_id'] === adv)
          advBy.set(c['person_id'] ?? null, isoValue(c['condition_start_date'] ?? null));
      const deathBy = new Map(
        (T['death'] ?? []).map((r) => [r['person_id'] ?? null, isoValue(r['death_date'] ?? null)]),
      );
      const endBy = new Map(
        (T['observation_period'] ?? []).map((r) => [
          r['person_id'] ?? null,
          isoValue(r['observation_period_end_date'] ?? null),
        ]),
      );
      const adsl = anl(d)['ADSL'] ?? [];
      if (adsl.length !== persons.size)
        out.push(f('ADSL', null, null, null, adsl.length, `CDM has ${persons.size} persons`));
      for (const s of adsl) {
        const u = String(s['USUBJID']);
        const p = persons.get(u);
        if (!p) {
          out.push(f('ADSL', u, null, 'USUBJID', u, 'no CDM person'));
          continue;
        }
        const pid = p['person_id'] ?? null;
        const want: [string, Value][] = [
          ['SUBJID', p['person_source_value'] ?? null],
          ['INDEXDT', advBy.get(pid) ?? null],
          ['DTHDT', deathBy.get(pid) ?? null],
          ['LSTRECDT', endBy.get(pid) ?? null],
        ];
        for (const [v, w] of want)
          if (s[v] !== w) out.push(f('ADSL', u, null, v, s[v] ?? null, `CDM gives ${w}`));
      }
      return out;
    },
  },
  {
    id: 'RW-X003',
    layer: 'CROSS',
    severity: 'ERROR',
    description: 'ADLOT has the CDM’s treatment lines: same number, start, end and components.',
    check: (d) => {
      const out: Finding[] = [];
      const eps = tables(d)['episode'] ?? [];
      const lots = anl(d)['ADLOT'] ?? [];
      if (eps.length !== lots.length)
        out.push(f('ADLOT', null, null, null, lots.length, `CDM has ${eps.length} lines`));
      const byKey = new Map(
        eps.map((e) => [
          `OSKELAN-RW-${String(e['person_id']).padStart(5, '0')}|${e['episode_number']}`,
          e,
        ]),
      );
      for (const l of lots) {
        const e = byKey.get(`${l['USUBJID']}|${l['LOT']}`);
        const key = `LOT=${l['LOT']}`;
        if (!e) {
          out.push(f('ADLOT', l['USUBJID'] ?? null, key, 'LOT', l['LOT'] ?? null, 'no CDM line'));
          continue;
        }
        if (l['LOTSDT'] !== isoValue(e['episode_start_date'] ?? null))
          out.push(
            f(
              'ADLOT',
              l['USUBJID'] ?? null,
              key,
              'LOTSDT',
              l['LOTSDT'] ?? null,
              'differs from the CDM',
            ),
          );
        if (l['LOTEDT'] !== isoValue(e['episode_end_date'] ?? null))
          out.push(
            f(
              'ADLOT',
              l['USUBJID'] ?? null,
              key,
              'LOTEDT',
              l['LOTEDT'] ?? null,
              'differs from the CDM',
            ),
          );
        if (l['REGIMEN'] !== e['episode_source_value'])
          out.push(
            f(
              'ADLOT',
              l['USUBJID'] ?? null,
              key,
              'REGIMEN',
              l['REGIMEN'] ?? null,
              'differs from the CDM',
            ),
          );
      }
      return out;
    },
  },
];

/** Run every rule. Pure and synchronous; a rule that throws is reported as one ERROR. */
export function runRwdConformance(data: RwdData): RwdConformanceResult {
  const rules: RwdRuleResult[] = [];
  const issues: RwdIssue[] = [];
  const totals: Record<RwdSeverity, number> = { ERROR: 0, WARNING: 0, INFO: 0 };
  for (const r of RWD_RULES) {
    let found: Finding[];
    let crashed = false;
    try {
      found = r.check(data);
    } catch (e) {
      crashed = true;
      found = [
        f('', null, null, null, null, `rule failed: ${e instanceof Error ? e.message : String(e)}`),
      ];
    }
    const severity = crashed ? 'ERROR' : r.severity;
    for (const x of found) issues.push({ rule: r.id, ...x });
    totals[severity] += found.length;
    rules.push({
      id: r.id,
      layer: r.layer,
      severity,
      description: r.description,
      issues: found.length,
      crashed,
    });
  }
  return { rules, totals, issues };
}
