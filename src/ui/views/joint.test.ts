import { createTranslator } from 'next-intl';
import { describe, expect, it } from 'vitest';
import type { AggregateResult } from '../../engine/aggregate/index.ts';
import { run } from '../../engine/aggregate/index.ts';
import { prepare, type Prepared } from '../../engine/query/index.ts';
import en from '../../i18n/en.json';
import { PUBLISHED_SEED, runPipeline } from '../../pipeline/index.ts';
import { aggregateBuild } from '../charts/build/aggregate.ts';
import type { Ctx } from '../charts/build/types.ts';
import { makeFormat } from '../charts/format.ts';
import { makeLabels } from '../charts/labels.ts';
import { namePalette } from '../charts/tokens.ts';
import { ARM_BY_BOR } from '../pages/requests.ts';
import { jointCounts } from './joint.ts';
import { compose } from './registry.ts';

const t = createTranslator({ locale: 'en', messages: en as never, namespace: 'chart' as never });
const tt = (k: string, v?: Record<string, string | number>) =>
  (t as (a: string, b?: unknown) => string)(k, v);
const CTX: Ctx = {
  palette: namePalette(),
  labels: makeLabels(en as unknown as Record<string, unknown>, tt, makeFormat('en', tt('nr'))),
  mode: 'light',
  width: 900,
  labelWidth: 120,
};
const ITT = { v: 1, population: 'ITT', where: { and: [] } };
const ALL = { v: 1, population: 'SCREENED', where: { and: [] } };

type Bars = { series: { data: { value: number; raw: number }[] }[] };
/** The bars of a rate chart: [share, patients with records] per (series, x). */
function bars(P: Prepared, body: Record<string, unknown>, group: unknown) {
  const req = compose(body, group as never);
  const r = run(P, req) as AggregateResult;
  const joint = jointCounts(P, req);
  const b = aggregateBuild(r, body, 'grouped', 'v', { ...CTX, joint });
  if (b.state !== 'chart') throw new Error(b.state);
  return { b, o: b.option as unknown as Bars & { yAxis: { name: string } }, joint };
}

describe('a rate by two subject-level dimensions: over the combination’s patients', () => {
  /**
   * Six patients, by hand: arm A {CR, CR, PD}, arm B {CR, PD, PD}; adverse events for A·CR
   * (1 of 2), A·PD (1 of 1), B·CR (1 of 1), none in B·PD (0 of 2). Over the combination: A·CR
   * 1/2 = 50%, A·PD 1/1 = 100%, B·CR 1/1 = 100%, B·PD 0/2 = 0%. (Over the response category,
   * the old denominator, A·CR would be 1/3 and B·CR 1/3: the arms would look the same.)
   */
  it('six patients worked out by hand', () => {
    const subj = [
      ['A', 'CR'],
      ['A', 'CR'],
      ['A', 'PD'],
      ['B', 'CR'],
      ['B', 'PD'],
      ['B', 'PD'],
    ];
    const P = prepare({
      datasets: {
        ADSL: subj.map(([arm, stage], i) => ({
          USUBJID: `S-${i}`,
          TRT01P: arm === 'A' ? 'KVR-3318 + Chemotherapy + Biologic' : 'Chemotherapy + Biologic',
          // a subject-level ordinal stands in for the response (its values are I..IV)
          STAGEDX: stage === 'CR' ? 'I' : 'IV',
        })),
        ADAE: [0, 2, 3].map((i) => ({ USUBJID: `S-${i}`, AEDECOD: 'Diarrhoea' })),
      } as never,
    });
    const body = {
      v: 1,
      type: 'aggregate',
      source: 'ADAE',
      by: [
        { field: 'ADSL.TRT01P', missing: false },
        { field: 'ADSL.STAGEDX', missing: false },
      ],
      metric: { count: 'subjects' },
    };
    const { o, b, joint } = bars(P, body, ALL);
    // series = stages (I, II, III, IV); x = arms (A, B)
    expect(o.series.map((s) => s.data.map((d) => [d.value, d.raw]))).toEqual([
      [
        [0.5, 1],
        [1, 1],
      ],
      [
        [null, 0],
        [null, 0],
      ],
      [
        [null, 0],
        [null, 0],
      ],
      [
        [1, 1],
        [0, 0],
      ],
    ]);
    expect(o.yAxis.name).toBe('Share of patients in the combination');
    // the table: the counts, then one row per arm with the combinations' patients
    expect(joint!.get(JSON.stringify(['Chemotherapy + Biologic', 'IV']))).toBe(2);
    const rows = b.table.rows.map((r) => [r.head, r.cells.map((c) => c.value)]);
    expect(rows.slice(-2)).toEqual([
      ['KVR-3318: patients in the combination (denominator)', [2, 0, 0, 1, null]],
      ['Control: patients in the combination (denominator)', [1, 0, 0, 2, null]],
    ]);
  });

  it('the published seed: the four cells of the review (every patient of the cell has an AE)', () => {
    const P = prepare(runPipeline(PUBLISHED_SEED).adam);
    const body = { ...ARM_BY_BOR, source: 'ADAE' };
    const { o } = bars(P, body, ITT);
    // series: CR, PR, SD, PD, NE; x: KVR-3318 arm, control
    const at = (j: number, i: number) => o.series[j]!.data[i]!;
    expect(at(0, 0)).toMatchObject({ value: 1, raw: 11 }); // KVR · CR: 11 / 11
    expect(at(0, 1)).toMatchObject({ value: 1, raw: 5 }); // control · CR: 5 / 5
    expect(at(2, 0).value).toBe(1); // KVR · SD
    expect(at(2, 1).value).toBe(1); // control · SD
  });

  it('only such a request has joint denominators', () => {
    const P = prepare(runPipeline(PUBLISHED_SEED).adam);
    const req = (body: Record<string, unknown>) => compose(body, ITT as never);
    expect(jointCounts(P, req(ARM_BY_BOR))).toBeNull();
    expect(
      jointCounts(P, req({ ...ARM_BY_BOR, source: 'ADAE', metric: { count: 'records' } })),
    ).toBeNull();
    expect(
      jointCounts(
        P,
        req({
          ...ARM_BY_BOR,
          source: 'ADAE',
          by: [{ field: 'ADAE.AEDECOD' }, { field: 'ADSL.SEX' }],
        }),
      ),
    ).toBeNull();
    expect(
      jointCounts(P, req({ ...ARM_BY_BOR, source: 'ADAE', by: [{ field: 'ADSL.SEX' }] })),
    ).toBeNull();
    const j = jointCounts(P, req({ ...ARM_BY_BOR, source: 'ADAE' }))!;
    // the combinations' patients add up to the group
    expect([...j.values()].reduce((a, b) => a + b, 0)).toBe(467);
  });

  it('without them (no data layer), the bars are counts, not a rate over a mixed total', () => {
    const P = prepare(runPipeline(PUBLISHED_SEED).adam);
    const body = { ...ARM_BY_BOR, source: 'ADAE' };
    const r = run(P, compose(body, ITT as never)) as AggregateResult;
    const b = aggregateBuild(r, body, 'grouped', 'v', CTX);
    if (b.state !== 'chart') throw new Error(b.state);
    const o = b.option as unknown as Bars & { yAxis: { name: string } };
    expect(o.yAxis.name).toBe('Patients');
    expect(o.series[0]!.data[0]!.value).toBe(11);
  });
});
