/**
 * The target of the chart builder: every combination draws, without an error. For every source,
 * every field it offers as dimension 1 (numbers with their default width, dates in the four
 * periods), dimension 2 none or one field of each kind and level, every metric of the source,
 * and every form and direction `formsFor` allows:
 * - the request is valid, and the run succeeds, except for the 10,000-cell limit on combinations
 *   with an identifier or a date by week or month (shown by the builder at dimension 2);
 * - `show()` gives a chart, or a state of the data (no patients, too many cells, nothing to draw);
 * - the chart option holds no NaN or Infinity;
 * - the table shows the numbers of the run.
 * And every form `formsFor` refuses is either not drawn or would mislead (its reason says how).
 */
import { createTranslator } from 'next-intl';
import { beforeAll, describe, expect, it } from 'vitest';
import type { AggregateResult } from '../../engine/aggregate/index.ts';
import { run, validateRequest } from '../../engine/aggregate/index.ts';
import { prepare, type Prepared } from '../../engine/query/index.ts';
import en from '../../i18n/en.json';
import { PUBLISHED_SEED, runPipeline } from '../../pipeline/index.ts';
import { DEFAULT_DRAW, show } from '../charts/build/index.ts';
import { STAT_KEYS } from '../charts/build/range.ts';
import type { Ctx, TableModel } from '../charts/build/types.ts';
import { makeFormat } from '../charts/format.ts';
import { makeLabels } from '../charts/labels.ts';
import { namePalette } from '../charts/tokens.ts';
import { compose } from '../views/registry.ts';
import { jointCounts } from '../views/joint.ts';
import {
  dimFields,
  extentOf,
  factsOf,
  formsFor,
  INTERVALS,
  metricsFor,
  niceWidth,
  orientable,
  runProblem,
  SOURCES,
  summaryFields,
  toBody,
  type Dim,
  type FormReason,
  type Metric,
} from './config.ts';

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
const G = { v: 1, population: 'ITT', where: { and: [] } };

/** Forms that aggregate.ts would draw although `formsFor` refuses them: each would mislead. */
const MISLEADING: Record<string, string> = {
  needTwo: 'stacked bars of one series: every 100% bar is full, a stack of one is a plain bar',
  histogram: 'a histogram of categories or with a second dimension draws touching bars of counts',
  line: 'a line joins categories that have no order in time',
  rate: 'the bars show shares of each category, a line would show counts under the same caption',
  overlap: 'a histogram of patients with records: a patient is in several bins',
  pieRows: 'more than four pies side by side overlap each other',
  pieMany: 'hundreds of slices of identifiers',
  pieBins: 'dozens of slices of bins or periods, an order drawn as a circle',
};

/** Every non-finite number in an option (functions skipped). */
function nonFinite(x: unknown, path = '', out: string[] = [], depth = 0): string[] {
  if (depth > 12) return out;
  if (typeof x === 'number' && !Number.isFinite(x)) out.push(path);
  else if (Array.isArray(x)) x.forEach((v, i) => nonFinite(v, `${path}[${i}]`, out, depth + 1));
  else if (x && typeof x === 'object')
    for (const [k, v] of Object.entries(x)) nonFinite(v, `${path}.${k}`, out, depth + 1);
  return out;
}

/** The numbers a table must show, read from the result. */
function expectedTable(r: AggregateResult): (number | null)[][] {
  const [d0, d1] = r.dims;
  const cell = (k: unknown[]) => r.cells.find((c) => JSON.stringify(c.key) === JSON.stringify(k))!;
  if ('summary' in r.metric)
    return r.cells.map((c) =>
      STAT_KEYS.map((k) => {
        const v = (c.value as unknown as Record<string, number | null>)[k];
        return v ?? (k === 'n' || k === 'missing' ? 0 : null);
      }),
    );
  if (!d0) return [[r.total.value as number]];
  return d0.buckets.map((b0) =>
    d1
      ? [...d1.buckets.map((b1) => cell([b0.key, b1.key]).value as number), b0.value as number]
      : [b0.value as number],
  );
}
const tableNumbers = (tm: TableModel, rows: number) =>
  tm.rows.slice(0, rows).map((r) => r.cells.filter((c) => c.text !== '').map((c) => c.value));

let P: Prepared;
beforeAll(() => {
  P = prepare(runPipeline(PUBLISHED_SEED).adam);
}, 60_000);

describe('every combination draws', () => {
  it('enumeration', () => {
    const widthOf = (f: string) => niceWidth(extentOf(P, f));
    const variants = (f: string): Dim[] => {
      const k = factsOf(f)!.kind;
      if (k === 'date') return INTERVALS.map((i) => ({ field: f, interval: i, missing: true }));
      if (k === 'number') return [{ field: f, width: widthOf(f), missing: true }];
      return [{ field: f, missing: true }];
    };
    const counts: Record<string, number> = {};
    const bump = (k: string) => (counts[k] = (counts[k] ?? 0) + 1);
    const tooMany: string[] = [];
    const misleadingSeen = new Set<string>();
    let combos = 0;
    let runs = 0;
    /** Target: every source × dimension 1 (each period) × metric, alone, draws in some form. */
    const drawsAlone = new Map<string, boolean>();
    for (const source of SOURCES) {
      const fields = dimFields(source);
      // dimension 2: none, and one field of each kind and level (identifiers apart)
      const reps: (Dim | null)[] = [null];
      const seen = new Set<string>();
      for (const f of fields) {
        const fa = factsOf(f)!;
        const key = `${fa.kind}:${fa.table ?? 'subject'}:${fa.open}`;
        if (seen.has(key)) continue;
        seen.add(key);
        reps.push({ ...variants(f)[fa.kind === 'date' ? 1 : 0]!, missing: seen.size % 2 === 0 });
      }
      const metrics: Metric[] = metricsFor(source).flatMap((mk) =>
        mk === 'summary'
          ? summaryFields(source).map((f) => ({ summary: f }))
          : [{ count: mk } as Metric],
      );
      for (const f of fields)
        for (const d1 of variants(f))
          for (const d2 of reps) {
            if (d2 && d2.field === d1.field) continue;
            for (const metric of metrics) {
              // a summary is enumerated over every field with dimension 2 none, over the first
              // summary field otherwise
              if ('summary' in metric && d2 && metric.summary !== summaryFields(source)[0])
                continue;
              const body = toBody({ source, d1, d2, metric });
              const req = compose(body, G as never);
              expect(validateRequest(req), JSON.stringify(body)).toEqual([]);
              const r = run(P, req);
              runs++;
              if (!r.ok) {
                // only the cell limit, only with an identifier or a date by week or month
                const dims = [d1, d2].filter((d): d is Dim => d !== null);
                expect(
                  r.errors.map((e) => `${e.code}@${e.path}`),
                  JSON.stringify(body),
                ).toEqual(['TOO_MANY_BUCKETS@by']);
                expect(
                  dims.some(
                    (d) =>
                      factsOf(d.field)!.open || d.interval === 'week' || d.interval === 'month',
                  ),
                  JSON.stringify(body),
                ).toBe(true);
                // the builder shows it at dimension 2
                expect(runProblem(r.errors, { d1, d2 })).toEqual({
                  control: 'd2',
                  key: 'tooManyCells',
                });
                tooMany.push(
                  `${source} ${d1.field}${d1.interval ? `/${d1.interval}` : ''} × ${d2?.field}`,
                );
                bump('run error TOO_MANY_BUCKETS');
                continue;
              }
              const aloneKey = d2
                ? null
                : `${source} ${d1.field}${d1.interval ? `/${d1.interval}` : ''} ${JSON.stringify(metric)}`;
              if (aloneKey && !drawsAlone.has(aloneKey)) drawsAlone.set(aloneKey, false);
              // a rate by two subject-level dimensions: the combinations' patients, as the tile
              const joint = jointCounts(P, req);
              const ctx = joint ? { ...CTX, joint } : CTX;
              if (joint) bump('joint denominators');
              const states = formsFor(body);
              for (const s of states) {
                const dirs = s.ok && orientable(s.form) ? (['v', 'h'] as const) : (['v'] as const);
                for (const orientation of dirs) {
                  const shown = show(
                    'aggregate',
                    r,
                    body,
                    { ...DEFAULT_DRAW, form: s.form, orientation },
                    ctx,
                  );
                  if (!s.ok) {
                    // refused: not drawn, or it would mislead
                    if (shown.state === 'chart') {
                      expect(
                        MISLEADING[s.reason!],
                        `${s.form} ${s.reason} ${JSON.stringify(body)}`,
                      ).toBeTruthy();
                      misleadingSeen.add(s.reason as FormReason);
                    }
                    bump(
                      `refused ${s.reason} -> ${shown.state === 'empty' ? `empty:${shown.reason}` : shown.state}`,
                    );
                    continue;
                  }
                  combos++;
                  if (shown.state === 'chart' && aloneKey) drawsAlone.set(aloneKey, true);
                  const key = shown.state === 'empty' ? `empty:${shown.reason}` : shown.state;
                  bump(key);
                  expect(
                    ['chart', 'empty:group', 'empty:toomany', 'empty:nodata'],
                    `${s.form} ${JSON.stringify(body)}`,
                  ).toContain(key);
                  if (shown.state === 'chart') {
                    expect(nonFinite(shown.option), `${s.form} ${JSON.stringify(body)}`).toEqual(
                      [],
                    );
                    const want = expectedTable(r as AggregateResult);
                    if (joint) {
                      // under the counts, one row per first-dimension bucket: its combinations'
                      // patients, from the ADSL count
                      const a = r as AggregateResult;
                      const den = a.dims[0]!.buckets.map((b0) =>
                        a.dims[1]!.buckets.map(
                          (b1) => joint.get(JSON.stringify([b0.key, b1.key])) ?? 0,
                        ),
                      );
                      expect(
                        tableNumbers(shown.table, shown.table.rows.length).slice(want.length),
                      ).toEqual(den);
                    }
                    expect(
                      tableNumbers(shown.table, want.length),
                      `${s.form} ${JSON.stringify(body)}`,
                    ).toEqual(want);
                  }
                }
              }
            }
          }
    }
    // a summary with no dimension at all, for every number field of every source
    for (const source of SOURCES)
      for (const f of summaryFields(source)) {
        const body = toBody({ source, d1: null, d2: null, metric: { summary: f } });
        const r = run(P, compose(body, G as never));
        expect(r.ok).toBe(true);
        const shown = show('aggregate', r, body, { ...DEFAULT_DRAW, form: 'range' }, CTX);
        drawsAlone.set(`${source} (none) ${f}`, shown.state === 'chart');
      }
    const never = [...drawsAlone].filter(([, ok]) => !ok).map(([k]) => k);
    console.log(
      `ALONE ${drawsAlone.size} source × dimension 1 × metric; never drawn: ${never.length}\n${never.join('\n')}`,
    );
    expect(never).toEqual([]);
    console.log(`COMBOS ${combos} drawn configurations (form × direction) over ${runs} runs`);
    console.log(`STATES ${JSON.stringify(counts, null, 1)}`);
    console.log(
      `TOO_MANY_BUCKETS ${tooMany.length}: ${[...new Set(tooMany.map((x) => x.split(' × ')[0]!.split('/')[0]))].join(', ')}`,
    );
    expect(combos).toBeGreaterThan(20_000);
    expect(counts['chart']).toBeGreaterThan(20_000);
    // every misleading class is met at least once, so the table above is not dead text
    expect([...misleadingSeen].sort()).toEqual(Object.keys(MISLEADING).sort());
  }, 600_000);
});
