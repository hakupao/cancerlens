import { toAdam } from '../../src/pipeline/adam/index.ts';
import type { PipelineResult } from '../../src/pipeline/run.ts';
import type { CdashData } from '../../src/pipeline/generate/index.ts';
import { toSdtm, type Row } from '../../src/pipeline/sdtm/index.ts';
import { miniCdash } from './sdtm-fixture.ts';

/**
 * A small hand-written pipeline output for the conformance rule tests: the CDASH input of the
 * SDTM rule tests (sdtm-fixture.ts, three subjects), with the few changes that make it a clean
 * study for every rule (the planned cut-off, the biologic the rule assigns, a survival follow-up
 * on schedule), mapped to SDTM and derived to ADaM.
 */
export function miniPipeline(): PipelineResult {
  const c = structuredClone(miniCdash()) as unknown as {
    meta: Record<string, unknown>;
    forms: Record<string, Row[]>;
  };
  const f = c.forms;
  const of = (form: string, site: string) => (f[form] ?? []).filter((r) => r['SITEID'] === site);
  c.meta['DCUTDT'] = '2024-12-05';
  // 101-0001 (A): RAS / BRAF wild-type, left-sided: the rule gives an anti-EGFR antibody.
  for (const r of of('F08', '101')) r['BIOLOGIC'] = 'CETUXIMAB';
  for (const r of of('F12', '101')) if (r['EXTRT'] === 'BEVACIZUMAB') r['EXTRT'] = 'CETUXIMAB';
  // End of treatment 14 days after the last dose, survival follow-up every 84 days after it.
  for (const r of of('F16', '101')) r['DSSTDAT'] = '09-APR-2023';
  for (const r of of('F18', '101')) {
    if (r['VISIT'] === 'SURVIVAL FOLLOW-UP 1') r['SSDAT'] = '02-JUL-2023';
    if (r['VISIT'] === 'SURVIVAL FOLLOW-UP 2') r['SSDAT'] = '24-SEP-2023';
  }
  // 102-0001 (B): randomized, never dosed, died: same rule, and no survival contact form.
  for (const r of of('F08', '102')) r['BIOLOGIC'] = 'PANITUMUMAB';
  f['F18'] = (f['F18'] ?? []).filter((r) => r['SITEID'] !== '102');
  // The genomic panel (F20) and ORV-BM1 (F21) of the two randomized subjects, at the F07 visit.
  // A: APC truncated, TP53 missense, the rest not detected, ORV-BM1 120.5 U/mL. B: only an ERBB2
  // amplification (RAS and BRAF wild-type), ORV-BM1 not done.
  const visit = (site: string): Row => {
    const r = of('F07', site)[0]!;
    return { SITEID: site, SUBJID: '0001', VISIT: r['VISIT'] ?? null, VISDAT: r['VISDAT'] ?? null };
  };
  const panel = (site: string, changes: Record<string, string>, amplified: boolean) => {
    const v = visit(site);
    const date = of('F07', site)[0]!['GFDAT'] ?? null;
    const rows: Row[] = [];
    const row = (sym: string, test: string, detail: string, res: string) =>
      rows.push({ ...v, GFSYM: sym, GFTEST: test, GFTSTDTL: detail, GFORRES: res, GFDAT: date });
    for (const g of ['APC', 'TP53', 'PIK3CA', 'SMAD4', 'FBXW7']) {
      const c = changes[g];
      row(g, 'Short Variation', 'DETECTION', c ? 'DETECTED' : 'NOT DETECTED');
      if (c) row(g, 'Short Variation', 'PREDICTED AMINO ACID CHANGE', c);
    }
    row('ERBB2', 'Copy Number Amplification', 'DETECTION', amplified ? 'DETECTED' : 'NOT DETECTED');
    return rows;
  };
  f['F20'] = [
    ...panel('101', { APC: 'p.R1450*', TP53: 'p.R175H' }, false),
    ...panel('102', {}, true),
  ];
  const lb = (site: string, value: string | null) => ({
    ...visit(site),
    LBTEST: 'ORV-BM1 Serum Level',
    LBORRES: value,
    LBORRESU: value === null ? null : 'U/mL',
    LBSTAT: value === null ? 'NOT DONE' : null,
    LBDAT: visit(site)['VISDAT'] ?? null,
  });
  f['F21'] = [lb('101', '120.5'), lb('102', null)];
  const cdash = c as unknown as CdashData;
  const sdtm = toSdtm(cdash);
  return { cdash, sdtm, adam: toAdam(sdtm) };
}
