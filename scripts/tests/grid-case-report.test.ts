import { describe, expect, it } from 'vitest';
import { PUBLISHED_SEED, runPipeline } from '../../src/pipeline/index.ts';
import { caseReport, CaseReportError } from '../../src/ui/grid/caseReport.ts';
import { buildGridData, tableKey } from '../../src/ui/grid/dataset.ts';
import { COLUMN_SPECS } from '../../src/ui/grid/specs.ts';

/** The subject panel's case report on every subject of the published seed. */
const data = runPipeline(PUBLISHED_SEED);
const grid = buildGridData(COLUMN_SPECS, data);
const dm = data.sdtm.domains.DM as unknown as Record<string, string>[];
const sv = data.sdtm.domains.SV as unknown as Record<string, string | number>[];
const forms = data.cdash.forms as unknown as Record<string, Record<string, unknown>[]>;

describe('case report', () => {
  it('every CDASH record of every subject appears exactly once, and no other record', () => {
    let records = 0;
    for (const d of dm) {
      const r = caseReport(grid, d['USUBJID']!);
      const seen = new Map<string, number>();
      const add = (form: string, i: number) => {
        const k = `${form}#${i}`;
        seen.set(k, (seen.get(k) ?? 0) + 1);
      };
      for (const v of [...r.visits, ...r.contacts])
        for (const f of v.forms) for (const i of f.rows) add(f.table.meta.table, i);
      for (const f of r.noVisit) for (const i of f.rows) add(f.table.meta.table, i);
      const expected: string[] = [];
      for (const [form, rows] of Object.entries(forms))
        rows.forEach((row, i) => {
          if (row['SITEID'] === d['SITEID'] && row['SUBJID'] === d['SUBJID'])
            expected.push(`${form}#${i}`);
        });
      expect([...seen.keys()].sort(), d['USUBJID']).toEqual(expected.sort());
      expect(
        [...seen.values()].every((n) => n === 1),
        d['USUBJID'],
      ).toBe(true);
      records += expected.length;
    }
    expect(records).toBe(Object.values(forms).reduce((a, r) => a + r.length, 0));
  });

  it('visits in the order of the subject SV records, by VISITNUM', () => {
    let longest = 0;
    for (const d of dm) {
      const r = caseReport(grid, d['USUBJID']!);
      const own = sv
        .filter((s) => s['USUBJID'] === d['USUBJID'])
        .sort((a, b) => (a['VISITNUM'] as number) - (b['VISITNUM'] as number))
        .map((s) => s['VISIT']);
      // SV also lists planned scans that were skipped (no form): those have no block
      expect(
        r.visits.map((v) => v.visit),
        d['USUBJID'],
      ).toEqual(own.filter((v) => r.visits.some((x) => x.visit === v)));
      longest = Math.max(longest, r.visits.length);
    }
    // long enough that name order (CYCLE 10 before CYCLE 2) would differ
    expect(longest).toBeGreaterThan(20);
  });

  it('forms without a visit and contacts that are not visits have their own sections', () => {
    const ids = new Set<string>();
    let contacts = 0;
    for (const d of dm) {
      const r = caseReport(grid, d['USUBJID']!);
      for (const f of r.noVisit) ids.add(f.table.meta.table);
      const own = new Set(sv.filter((x) => x['USUBJID'] === d['USUBJID']).map((x) => x['VISIT']));
      for (const c of r.contacts) {
        contacts += c.forms.reduce((a, f) => a + f.rows.length, 0);
        expect(c.forms.map((f) => f.table.meta.table)).toEqual(['F18']);
        // only records whose visit is not in this subject's SV, and that M-SV leaves out
        expect(own.has(c.visit), `${d['USUBJID']} ${c.visit}`).toBe(false);
        for (const f of c.forms)
          for (const i of f.rows) {
            expect(f.table.index.rows[i]!['VISIT']).toBe(c.visit);
            expect(f.table.index.rows[i]!['SSORRES']).toBe('UNKNOWN');
          }
      }
    }
    expect([...ids].sort()).toEqual(['F08', 'F13', 'F15', 'F17', 'F19']);
    expect(contacts).toBe(84);
  });

  it('a record without a visit number for any other reason is an error, not a contact', () => {
    const f04 = grid.byKey.get(tableKey('cdash', 'F04'))!;
    const i = f04.index.bySubject.get(dm[0]!['USUBJID']!)![0]!;
    const row = f04.index.rows[i]!;
    const before = row['VISIT'];
    row['VISIT'] = 'WEEK 999 TUMOR ASSESSMENT';
    try {
      expect(() => caseReport(grid, dm[0]!['USUBJID']!)).toThrow(CaseReportError);
    } finally {
      row['VISIT'] = before!;
    }
    // and an F18 contact that was reached is a visit: a missing SV record for it is an error too
    const f18 = grid.byKey.get(tableKey('cdash', 'F18'))!;
    const j = f18.index.rows.findIndex((x) => x['SSORRES'] === 'ALIVE');
    const r18 = f18.index.rows[j]!;
    const v = r18['VISIT'];
    r18['VISIT'] = 'SURVIVAL FOLLOW-UP 99';
    try {
      expect(() => caseReport(grid, f18.index.subject[j]!)).toThrow(CaseReportError);
    } finally {
      r18['VISIT'] = v!;
    }
  });

  it('a screen failure has a report; a SUBJID shared with other sites shows only its own site', () => {
    const adsl = data.adam.datasets.ADSL as unknown as Record<string, string>[];
    const failed = adsl.find((x) => x['RANDFL'] !== 'Y')!;
    const r = caseReport(grid, failed['USUBJID']!);
    expect(r.visits.map((v) => v.visit)).toEqual(['SCREENING']);
    const shared = dm.find((x) => dm.some((y) => y !== x && y['SUBJID'] === x['SUBJID']))!;
    const own = caseReport(grid, shared['USUBJID']!);
    const f01 = grid.byKey.get(tableKey('cdash', 'F01'))!;
    const rows = own.visits
      .flatMap((v) => v.forms)
      .filter((f) => f.table === f01)
      .flatMap((f) => f.rows);
    expect(rows.map((i) => f01.index.rows[i]!['SITEID'])).toEqual([shared['SITEID']]);
  });
});
