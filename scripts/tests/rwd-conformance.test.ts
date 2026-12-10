import { beforeAll, describe, expect, it } from 'vitest';
import {
  RWD_PUBLISHED_SEED,
  RWD_RULES,
  runRwd,
  runRwdConformance,
  type RwdData,
} from '../../src/pipeline/rwd/index.ts';

type Row = Record<string, string | number | null>;
const T = (d: RwdData) => d.cdm.tables as unknown as Record<string, Row[]>;
const iso = (s: unknown) => String(s);
const addDays = (s: string, n: number) => {
  const [y, m, d] = s.split('-').map(Number) as [number, number, number];
  const t = Date.UTC(y, m - 1, d) + n * 86_400_000;
  return new Date(t).toISOString().slice(0, 10);
};

describe('the published cohort seed is clean', () => {
  it('no ERROR or WARNING; INFO only for the deliberate source features', () => {
    const r = runRwdConformance(runRwd(RWD_PUBLISHED_SEED));
    expect(r.totals.ERROR).toBe(0);
    expect(r.totals.WARNING).toBe(0);
    expect(r.rules.filter((x) => x.crashed)).toEqual([]);
    const info = r.rules.filter((x) => x.issues > 0).map((x) => x.id);
    expect(info).toEqual(['RW-S005', 'RW-S006']);
    // about 1% of source visits are exported twice, about 15% of initial diagnoses month-only
    expect(r.rules.find((x) => x.id === 'RW-S005')!.issues).toBeGreaterThan(400);
    expect(r.rules.find((x) => x.id === 'RW-S006')!.issues).toBeGreaterThan(300);
  }, 60_000);
});

describe('catalog', () => {
  it('ids are unique, follow RW-<layer letter><3 digits>, and match their layer', () => {
    const ids = RWD_RULES.map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
    const letter = { SRC: 'S', CDM: 'C', ANL: 'A', CROSS: 'X' } as const;
    for (const r of RWD_RULES) expect(r.id).toMatch(new RegExp(`^RW-${letter[r.layer]}\\d{3}$`));
    // deliberate source features are INFO; everything else is an ERROR
    expect(RWD_RULES.filter((r) => r.severity === 'INFO').map((r) => r.id)).toEqual([
      'RW-S005',
      'RW-S006',
    ]);
  });
});

/** One break per rule, on a small clean run: the rule must report it, and the ERROR rules that
 * fire must be exactly the listed ones (a break may legitimately show in a cross-layer rule). */
describe('every rule finds a break written for it', () => {
  let clean: RwdData;
  beforeAll(() => {
    clean = runRwd(1, { n: 300 });
    const r = runRwdConformance(clean);
    expect(r.totals.ERROR).toBe(0);
  });
  const errorRules = (d: RwdData) =>
    runRwdConformance(d)
      .rules.filter((r) => r.severity === 'ERROR' && r.issues > 0)
      .map((r) => r.id)
      .sort();
  const infoCount = (d: RwdData, id: string) =>
    runRwdConformance(d).rules.find((r) => r.id === id)!.issues;
  const broken = (fn: (d: RwdData) => void) => {
    const d = structuredClone(clean);
    fn(d);
    return d;
  };
  const withDeath = (d: RwdData) => T(d)['death']![0]!['person_id'] as number;

  const cases: [string, (d: RwdData) => void, string[]][] = [
    ['RW-S001', (d) => void (d.src.A.encounter[0]!['encounter_date'] = '2020-02-30'), ['RW-S001']],
    ['RW-S002', (d) => void (d.src.A.med_admin[0]!['patient_id'] = 'A-999999'), ['RW-S002']],
    ['RW-S003', (d) => void (d.src.B.drug_given[0]!['DrugCode'] = 'OSK-RX-ZZZ'), ['RW-S003']],
    ['RW-S004', (d) => void (d.src.B.visit[3]!['VisitDate'] = '01/01/2026'), ['RW-S004']],
    [
      'RW-C001',
      (d) => void (T(d)['visit_occurrence']![1]!['visit_occurrence_id'] = 1),
      ['RW-C001'],
    ],
    [
      'RW-C002',
      (d) => void (T(d)['measurement']![0]!['measurement_concept_id'] = 123),
      ['RW-C002'],
    ],
    [
      'RW-C003',
      (d) => void (T(d)['observation']![0]!['observation_date'] = '2000-01-01'),
      ['RW-C003'],
    ],
    [
      'RW-C004',
      (d) => {
        const pid = withDeath(d);
        const dd = iso(T(d)['death']!.find((r) => r['person_id'] === pid)!['death_date']);
        const v = T(d)['visit_occurrence']!.find((r) => r['person_id'] === pid)!;
        v['visit_start_date'] = v['visit_end_date'] = addDays(dd, 1);
      },
      ['RW-C003', 'RW-C004'],
    ],
    [
      'RW-C005',
      (d) => {
        const v = T(d)['visit_occurrence']!;
        v.splice(1, 0, { ...v[0]!, visit_occurrence_id: 999_999 });
      },
      ['RW-C005', 'RW-X001'],
    ],
    [
      'RW-C006',
      (d) => {
        const adv = T(d)['condition_occurrence']!.find(
          (c) => c['condition_status_source_value'] === 'ADVANCED' && c['person_id'] === 5,
        )!;
        const index = iso(adv['condition_start_date']);
        const lo = addDays(index, -75);
        T(d)['visit_occurrence'] = T(d)['visit_occurrence']!.filter(
          (v) =>
            v['person_id'] !== 5 ||
            iso(v['visit_start_date']) < lo ||
            iso(v['visit_start_date']) > index,
        );
      },
      ['RW-C006', 'RW-X001'],
    ],
    [
      'RW-C007',
      (d) => {
        const e = T(d)['episode']!.find((x) => x['episode_number'] === 2)!;
        e['episode_number'] = 3;
      },
      ['RW-C007', 'RW-X003'],
    ],
    [
      'RW-C008',
      (d) => {
        const c = T(d)['condition_occurrence']!.find(
          (x) => x['osk_date_imputed'] === null && !iso(x['condition_start_date']).endsWith('-15'),
        )!;
        c['osk_date_imputed'] = 'D15';
      },
      ['RW-C008'],
    ],
    ['RW-C009', (d) => void (T(d)['death']![0]!['cause'] = 'x'), ['RW-C009']],
    [
      'RW-C010',
      (d) => {
        const c = T(d)['condition_occurrence']!;
        const adv = c.find(
          (x) => x['condition_status_source_value'] === 'ADVANCED' && x['person_id'] === 7,
        )!;
        const prim = c.find(
          (x) => x['condition_status_source_value'] === 'INITIAL' && x['person_id'] === 7,
        )!;
        prim['condition_start_date'] = addDays(iso(adv['condition_start_date']), 1);
        prim['osk_date_imputed'] = null;
      },
      ['RW-C010'],
    ],
    [
      'RW-A001',
      (d) => void d.anl.datasets.ADSL.push({ ...d.anl.datasets.ADSL[0]! }),
      ['RW-A001', 'RW-X002'],
    ],
    [
      'RW-A002',
      (d) => void (d.anl.datasets.ADTTE.find((r) => r['PARAMCD'] === 'RWTTNT')!['CNSR'] = 2),
      ['RW-A002'],
    ],
    [
      'RW-A003',
      (d) => {
        const t = d.anl.datasets.ADTTE.find((r) => r['PARAMCD'] === 'RWTTNT')!;
        const os = d.anl.datasets.ADTTE.find(
          (r) => r['PARAMCD'] === 'RWOS' && r['USUBJID'] === t['USUBJID'],
        )!;
        t['ADT'] = (os['ADT'] as number) + 10;
        t['AVAL'] = (t['ADT'] as number) - (t['STARTDT'] as number);
      },
      ['RW-A003'],
    ],
    ['RW-A004', (d) => void ((d.anl.datasets.ADSL[0]!['NLOT'] as number) += 1), ['RW-A004']],
    [
      'RW-A005',
      (d) => void (d.anl.datasets.ADSL.find((r) => r['DTHFL'] === 'N')!['DTHFL'] = 'Y'),
      ['RW-A005'],
    ],
    [
      'RW-A006',
      (d) =>
        void (d.anl.datasets.ADSL.find((r) => r['CANCTYPE'] === 'BREAST')!['EGFR'] = 'NEGATIVE'),
      ['RW-A006'],
    ],
    [
      'RW-X001',
      (d) => {
        // a component given on the same day as another one, inside a line
        const ds = T(d)['drug_exposure']!;
        const k = ds.findIndex(
          (x, i) =>
            i > 0 &&
            ds[i - 1]!['person_id'] === x['person_id'] &&
            ds[i - 1]!['drug_exposure_start_date'] === x['drug_exposure_start_date'],
        );
        ds.splice(k, 1);
      },
      ['RW-X001'],
    ],
    ['RW-X002', (d) => void ((d.anl.datasets.ADSL[0]!['LSTRECDT'] as number) += 1), ['RW-X002']],
    ['RW-X003', (d) => void (d.anl.datasets.ADLOT[0]!['REGIMEN'] = 'OSK-RX-L99'), ['RW-X003']],
  ];

  it('covers every ERROR rule', () => {
    const covered = new Set(cases.map(([id]) => id));
    for (const r of RWD_RULES.filter((x) => x.severity === 'ERROR'))
      expect(covered.has(r.id), r.id).toBe(true);
  });

  it.each(cases)('%s', (_, fn, expected) => {
    expect(errorRules(broken(fn))).toEqual(expected);
  });

  it('RW-S005 / RW-S006 count each deliberate feature once', () => {
    const dup = broken((d) => void d.src.B.visit.push({ ...d.src.B.visit[0]! }));
    expect(infoCount(dup, 'RW-S005')).toBe(infoCount(clean, 'RW-S005') + 1);
    expect(errorRules(dup)).toEqual([]);
    const month = broken((d) => {
      const r = d.src.A.diagnosis.find((x) => /^\d{4}-\d{2}-\d{2}$/.test(String(x['dx_date'])))!;
      r['dx_date'] = String(r['dx_date']).slice(0, 7);
    });
    expect(infoCount(month, 'RW-S006')).toBe(infoCount(clean, 'RW-S006') + 1);
  });

  it('a rule that throws is reported as one ERROR, not hidden', () => {
    const d = broken(
      (x) => void ((x.cdm.tables as unknown as Record<string, unknown>)['episode'] = 7),
    );
    const r = runRwdConformance(d);
    expect(r.rules.some((x) => x.crashed)).toBe(true);
    expect(r.totals.ERROR).toBeGreaterThan(0);
  });
});
