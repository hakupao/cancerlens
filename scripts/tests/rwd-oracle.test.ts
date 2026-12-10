import { beforeAll, describe, expect, it } from 'vitest';
import {
  RWD_PUBLISHED_SEED,
  RWD_SPEC,
  runRwd,
  type RwdData,
} from '../../src/pipeline/rwd/index.ts';

/**
 * An independent reading of the two source exports (plain JavaScript dates, its own parsing),
 * compared patient by patient with the analysis layer: index date, recorded death, last record,
 * rwOS, age, cancer, metastases and the EGFR result. It shares no code with cdm.ts / analysis.ts.
 */
const DAY = 86_400_000;
const days = (y: number, m: number, d: number) => Date.UTC(y, m - 1, d) / DAY;
const fromA = (s: string) => {
  const p = s.split('-').map(Number);
  return days(p[0]!, p[1]!, p.length === 3 ? p[2]! : 15);
};
const fromB = (s: string) => {
  const p = s.split('/').map(Number);
  return p.length === 3 ? days(p[2]!, p[1]!, p[0]!) : days(p[1]!, p[0]!, 15);
};

interface Expect {
  sys: string;
  cancer: string;
  index: number;
  death: number | null;
  last: number;
  age: number;
  mets: number;
  egfr: string | null;
}

function oracle(d: RwdData): Map<string, Expect> {
  const out = new Map<string, Expect>();
  const bump = (id: string, day: number) => {
    const e = out.get(id)!;
    if (day > e.last) e.last = day;
  };
  const age = (idx: number, y: number, m: number, dd: number) => {
    const t = new Date(idx * DAY);
    const before = t.getUTCMonth() + 1 < m || (t.getUTCMonth() + 1 === m && t.getUTCDate() < dd);
    return t.getUTCFullYear() - y - (before ? 1 : 0);
  };
  const births = new Map<string, [number, number, number]>();
  for (const r of d.src.A.patient)
    births.set(String(r['patient_id']), [Number(r['birth_year']), 7, 1]);
  for (const r of d.src.B.pat) {
    const [dd, m, y] = String(r['BirthDate']).split('/').map(Number);
    births.set(String(r['PatID']), [y!, m!, dd!]);
  }
  const start = (id: string, sys: string) =>
    out.set(id, {
      sys,
      cancer: '',
      index: NaN,
      death: null,
      last: -Infinity,
      age: 0,
      mets: 0,
      egfr: null,
    });
  for (const id of births.keys()) start(id, id.startsWith('A-') ? 'A' : 'B');
  const dx = [
    ...d.src.A.diagnosis.map((r) => ({
      id: String(r['patient_id']),
      kind: String(r['dx_kind']),
      code: String(r['dx_code']),
      day: fromA(String(r['dx_date'])),
    })),
    ...d.src.B.problem.map((r) => ({
      id: String(r['PatID']),
      kind: String(r['ProblemType']).toUpperCase(),
      code: String(r['ProblemCode']),
      day: fromB(String(r['OnsetDate'])),
    })),
  ];
  // the index first: a month-only initial diagnosis counts as the 15th, but not after the index
  for (const x of dx)
    if (x.kind === 'ADVANCED') {
      const e = out.get(x.id)!;
      e.index = x.day;
      e.cancer = x.code.replace('OSK-DX-', '');
    }
  for (const x of dx) {
    const e = out.get(x.id)!;
    if (x.kind === 'METASTASIS') e.mets += 1;
    bump(x.id, Math.min(x.day, e.index));
  }
  for (const r of d.src.A.encounter)
    bump(String(r['patient_id']), fromA(String(r['encounter_date'])));
  for (const r of d.src.B.visit) bump(String(r['PatID']), fromB(String(r['VisitDate'])));
  for (const r of d.src.A.med_admin) bump(String(r['patient_id']), fromA(String(r['admin_date'])));
  for (const r of d.src.B.drug_given) bump(String(r['PatID']), fromB(String(r['GivenDate'])));
  for (const r of d.src.A.biomarker) {
    bump(String(r['patient_id']), fromA(String(r['collected_date'])));
    if (r['test_name'] === 'EGFR')
      out.get(String(r['patient_id']))!.egfr = String(r['result_text']);
  }
  for (const r of d.src.B.lab_test) {
    bump(String(r['PatID']), fromB(String(r['SampleDate'])));
    if (r['TestName'] === 'EGFR mutation')
      out.get(String(r['PatID']))!.egfr = r['Result'] === 'Detected' ? 'POSITIVE' : 'NEGATIVE';
  }
  for (const r of d.src.A.death) {
    const day = fromA(String(r['death_date']));
    out.get(String(r['patient_id']))!.death = day;
    bump(String(r['patient_id']), day);
  }
  for (const r of d.src.B.deceased) {
    const day = fromB(String(r['DeathDate']));
    out.get(String(r['PatID']))!.death = day;
    bump(String(r['PatID']), day);
  }
  for (const [id, e] of out) {
    const [y, m, dd] = births.get(id)!;
    e.age = age(e.index, y, m, dd);
    if (e.cancer === 'NSCLC' && e.egfr === null) e.egfr = 'NOT TESTED';
  }
  return out;
}

describe('independent reading of the source exports agrees with the analysis layer', () => {
  let d: RwdData;
  let want: Map<string, Expect>;
  beforeAll(() => {
    d = runRwd(RWD_PUBLISHED_SEED);
    want = oracle(d);
  }, 60_000);

  it('ADSL, patient by patient', () => {
    expect(d.anl.datasets.ADSL).toHaveLength(want.size);
    for (const s of d.anl.datasets.ADSL) {
      const e = want.get(String(s['SUBJID']))!;
      expect(
        [
          s['SRCSYS'],
          s['CANCTYPE'],
          s['INDEXDT'],
          s['DTHDT'],
          s['LSTRECDT'],
          s['AGE'],
          s['NMETS'],
          s['EGFR'],
        ],
        String(s['SUBJID']),
      ).toEqual([
        e.sys,
        e.cancer,
        e.index,
        e.death,
        e.last,
        e.age,
        e.mets,
        e.cancer === 'NSCLC' ? e.egfr : null,
      ]);
    }
  });

  it('rwOS, patient by patient', () => {
    const subj = new Map(d.anl.datasets.ADSL.map((s) => [s['USUBJID'], String(s['SUBJID'])]));
    const os = d.anl.datasets.ADTTE.filter((r) => r['PARAMCD'] === 'RWOS');
    expect(os).toHaveLength(want.size);
    for (const r of os) {
      const e = want.get(subj.get(r['USUBJID'])!)!;
      const end = e.death ?? e.last;
      expect([r['STARTDT'], r['ADT'], r['AVAL'], r['CNSR']]).toEqual([
        e.index,
        end,
        end - e.index,
        e.death === null ? 1 : 0,
      ]);
    }
  });

  /**
   * Treatment-line endpoints, written again from the rules of docs/rwd-data-spec.md §9: the lines
   * (start, end, components) are read from the CDM `episode` table; the administration dates
   * come from the sources (own parsing), death and last record from the reading above.
   */
  it('rwTTNT, every rwTTD and ADLOT, patient by patient', () => {
    const iso = (s: unknown) => {
      const [y, m, dd] = String(s).split('-').map(Number);
      return days(y!, m!, dd!);
    };
    const subjOf = new Map(
      d.cdm.tables.person.map((p) => [p['person_id'], String(p['person_source_value'])]),
    );
    const adminDays = new Map<string, number[]>();
    const addAdmin = (id: string, day: number) => {
      const l = adminDays.get(id);
      if (l) l.push(day);
      else adminDays.set(id, [day]);
    };
    for (const r of d.src.A.med_admin)
      addAdmin(String(r['patient_id']), fromA(String(r['admin_date'])));
    for (const r of d.src.B.drug_given) addAdmin(String(r['PatID']), fromB(String(r['GivenDate'])));
    type Line = { start: number; end: number; comps: string };
    const linesOf = new Map<string, Line[]>();
    for (const e of [...d.cdm.tables.episode].sort(
      (a, b) => (a['episode_number'] as number) - (b['episode_number'] as number),
    )) {
      const id = subjOf.get(e['person_id'])!;
      const l = linesOf.get(id) ?? [];
      l.push({
        start: iso(e['episode_start_date']),
        end: iso(e['episode_end_date']),
        comps: String(e['episode_source_value']),
      });
      linesOf.set(id, l);
    }
    const classOf = (cancer: string, comps: string) =>
      RWD_SPEC.cancers[cancer as 'NSCLC'].regimens.find(
        (r) => [...r.components].sort().join('+') === comps,
      ) ?? null;

    const usubj = new Map(
      d.anl.datasets.ADSL.map((s) => [String(s['SUBJID']), String(s['USUBJID'])]),
    );
    const tte = new Map(d.anl.datasets.ADTTE.map((r) => [`${r['USUBJID']}|${r['PARAMCD']}`, r]));
    const lot = new Map(d.anl.datasets.ADLOT.map((r) => [`${r['USUBJID']}|${r['LOT']}`, r]));
    let checkedTtd = 0;
    for (const [id, e] of want) {
      const u = usubj.get(id)!;
      const ls = linesOf.get(id) ?? [];
      const ttnt = tte.get(`${u}|RWTTNT`);
      if (ls.length === 0) {
        expect(ttnt, id).toBeUndefined();
        continue;
      }
      const first = ls[0]!;
      const second = ls[1];
      const nt =
        second !== undefined ? [second.start, 0] : e.death !== null ? [e.death, 0] : [e.last, 1];
      expect([ttnt!['STARTDT'], ttnt!['ADT'], ttnt!['CNSR']], `${id} RWTTNT`).toEqual([
        first.start,
        ...nt,
      ]);
      ls.forEach((l, k) => {
        const cls = classOf(e.cancer, l.comps);
        const disc = l.end + (cls ? cls.cycleDays : 28);
        const next = ls[k + 1]?.start;
        const candidates = [
          disc,
          ...(next === undefined ? [] : [next]),
          ...(e.death === null ? [] : [e.death]),
        ];
        const end = Math.min(...candidates);
        const want2 = end > e.last && e.death === null ? [e.last, 1] : [end, 0];
        const r = tte.get(`${u}|RWTTD${k + 1}`)!;
        expect([r['STARTDT'], r['ADT'], r['CNSR'], r['AVAL']], `${id} RWTTD${k + 1}`).toEqual([
          l.start,
          want2[0],
          want2[1],
          want2[0]! - l.start,
        ]);
        const a = lot.get(`${u}|${k + 1}`)!;
        const dates = new Set((adminDays.get(id) ?? []).filter((x) => x >= l.start && x <= l.end));
        expect(
          [
            a['LOTSDT'],
            a['LOTEDT'],
            a['REGIMEN'],
            a['REGCLASS'],
            a['NADMDT'],
            a['LOTDUR'],
            a['NEXTLOT'],
          ],
          `${id} ADLOT ${k + 1}`,
        ).toEqual([
          l.start,
          l.end,
          l.comps,
          cls ? cls.class : 'UNCLASSIFIED',
          dates.size,
          l.end - l.start + 1,
          k + 1 < ls.length ? 'Y' : 'N',
        ]);
        checkedTtd += 1;
      });
    }
    expect(checkedTtd).toBe(d.anl.datasets.ADLOT.length);
  });
});
