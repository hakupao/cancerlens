/**
 * The data-maturity replay on the analysis page (Step 42): the cut-offs are the specification's;
 * the last frame gives exactly the page's Kaplan-Meier and comparison results (PFS and OS, the
 * default group and groups of other populations); the shaping of each frame (patients, events,
 * medians, the stratified ratio) against the Step 39 frames; the patients and events never
 * decrease from frame to frame; a group on data a frame does not hold; the order of the fetches;
 * the table view, the summary and the charts' fixed axes; the address keys.
 */
import { createTranslator } from 'next-intl';
import { beforeAll, describe, expect, it } from 'vitest';
import { run } from '../../engine/aggregate/index.ts';
import { prepare, type Group, type Prepared } from '../../engine/query/index.ts';
import en from '../../i18n/en.json';
import {
  generate,
  PUBLISHED_SEED,
  REPLAY_CUTOFFS,
  replayFrame,
  runPipeline,
  type ReplayFrame,
} from '../../pipeline/index.ts';
import type { Row } from '../../pipeline/adam/types.ts';
import type { Ctx } from '../charts/build/types.ts';
import { makeFormat } from '../charts/format.ts';
import { makeLabels, type T } from '../charts/labels.ts';
import { ARM_CTL, ARM_EXP, namePalette } from '../charts/tokens.ts';
import { kmBody, tteBody } from '../pages/requests.ts';
import { compose } from '../views/registry.ts';
import { DEFAULT_STATE, readRcut, readState, writeState } from './address.ts';
import {
  dateIndex,
  fetchOrder,
  framePrepared,
  frameRun,
  lastTime,
  outsideFields,
  REPLAY_DATES,
  REPLAY_LAST,
  trendPoint,
  type TrendPoint,
} from './replay.ts';
import {
  framesTable,
  frameSummary,
  kmFrameBuild,
  runFrame,
  statusText,
  trendBuild,
  TREND_MAX,
  TREND_MIN,
} from './replayBuild.ts';

const messages = en as unknown as Record<string, unknown>;
const translator = (namespace: string): T => {
  const t = createTranslator({
    locale: 'en',
    messages: messages as never,
    namespace: namespace as never,
  });
  return (k, v) => (t as (a: string, b?: unknown) => string)(k, v);
};
const tChart = translator('chart');
const tr = translator('replay');
const ctx: Ctx = {
  palette: namePalette(),
  labels: makeLabels(messages, tChart, makeFormat('en', tChart('nr'))),
  mode: 'light',
  width: 900,
  labelWidth: 0,
};

const group = (population: Group['population'], where: unknown[] = []): Group =>
  ({ v: 1, population, where: { and: where } }) as Group;
const ITT = group('ITT');
const JAPAN = [{ field: 'ADSL.COUNTRY', op: 'in', value: ['JPN'] }];

let published: Prepared;
let adtte: Row[];
let frames: ReplayFrame[];
beforeAll(() => {
  const d = runPipeline(PUBLISHED_SEED).adam.datasets as Record<string, Row[]>;
  published = prepare({ datasets: d });
  adtte = d['ADTTE']!;
  const cdash = generate(PUBLISHED_SEED);
  frames = REPLAY_CUTOFFS.map((c) => replayFrame(cdash, c));
}, 120_000);

const r3 = (x: number | null | undefined) => (x == null ? null : Math.round(x * 1000) / 1000);

describe('the cut-offs', () => {
  it('are the specification’s, the last the published one', () => {
    expect([...REPLAY_DATES]).toEqual([...REPLAY_CUTOFFS]);
    expect(REPLAY_LAST).toBe('2024-12-05');
    expect(dateIndex('2023-06-05')).toBe(0);
    expect(dateIndex('2025-01-01')).toBe(-1);
  });
  it('the other frames are fetched nearest first, later before earlier at the same distance', () => {
    expect(fetchOrder(REPLAY_LAST)).toEqual([...REPLAY_DATES].reverse().slice(1));
    expect(fetchOrder('2024-03-05')).toEqual([
      '2024-06-05',
      '2023-12-05',
      '2024-09-05',
      '2023-09-05',
      '2024-12-05',
      '2023-06-05',
    ]);
    expect(fetchOrder('nonsense')).toEqual(REPLAY_DATES.slice(1));
  });
});

describe('the last frame is the page’s Kaplan-Meier and comparison', () => {
  const groups: [string, Group][] = [
    ['every ITT patient', ITT],
    ['ITT, Japan', group('ITT', JAPAN)],
    ['SAF, Japan', group('SAF', JAPAN)],
    ['SCREENED, Japan', group('SCREENED', JAPAN)],
    ['RSEVAL, age 65 or more', group('RSEVAL', [{ field: 'ADSL.AGE', op: 'gt', value: 64 }])],
  ];
  for (const ep of ['PFS', 'OS'] as const)
    for (const [name, g] of groups)
      it(`${ep}, ${name}: the same curves, counts and ratio`, () => {
        const r = frameRun(framePrepared(frames.at(-1)!), g, ep);
        const km = run(published, compose(kmBody(ep), g));
        const tte = run(published, compose(tteBody(ep, true), g));
        if (g.population !== 'SCREENED') {
          expect(r.km).toEqual(km);
          expect(r.tte).toEqual(tte);
          return;
        }
        // SCREENED: the frame holds randomized patients only, so the group's size and the screen
        // failures left out (no record) differ; the curves and the comparison are the same
        const drop = { group: null, excluded: null };
        expect({ ...r.km, ...drop }).toEqual({ ...km, ...drop });
        expect({ ...r.tte, ...drop }).toEqual({ ...tte, ...drop });
      });
});

describe('each frame (every ITT patient)', () => {
  let pfs: TrendPoint[];
  let os: TrendPoint[];
  beforeAll(() => {
    pfs = frames.map((f) => trendPoint(f.cutoff, frameRun(framePrepared(f), ITT, 'PFS').tte));
    os = frames.map((f) => trendPoint(f.cutoff, frameRun(framePrepared(f), ITT, 'OS').tte));
  });
  it('the patients and events by arm (Step 39 frames)', () => {
    expect(pfs.map((p) => p.arms.map((a) => [a.n, a.events]))).toEqual([
      [
        [92, 12],
        [91, 16],
      ],
      [
        [139, 22],
        [140, 32],
      ],
      [
        [188, 45],
        [191, 52],
      ],
      [
        [236, 67],
        [230, 90],
      ],
      [
        [236, 98],
        [231, 115],
      ],
      [
        [236, 113],
        [231, 136],
      ],
      [
        [236, 131],
        [231, 158],
      ],
    ]);
    expect(pfs[0]!.arms.map((a) => a.key)).toEqual([ARM_EXP, ARM_CTL]);
    expect(os.map((p) => p.events)).toEqual([4, 16, 24, 37, 61, 80, 105]);
  });
  it('the stratified ratio and its interval, the medians', () => {
    expect(pfs.map((p) => r3(p.hr?.estimate))).toEqual([
      0.776, 0.623, 0.785, 0.673, 0.751, 0.717, 0.726,
    ]);
    expect([r3(pfs[0]!.hr!.lower), r3(pfs[0]!.hr!.upper)]).toEqual([0.352, 1.709]);
    expect(pfs.every((p) => p.status === null && p.strata === 8)).toBe(true);
    expect(pfs.at(-1)!.arms.map((a) => a.median)).toEqual([341, 283]);
    // OS: no median reached in the first frames
    expect(os[0]!.arms.map((a) => a.median)).toEqual([null, null]);
  });
  it('the patients and the events never decrease from one cut-off to the next', () => {
    for (const s of [pfs, os])
      for (let i = 1; i < s.length; i++) {
        expect(s[i]!.n).toBeGreaterThanOrEqual(s[i - 1]!.n);
        expect(s[i]!.events).toBeGreaterThanOrEqual(s[i - 1]!.events);
      }
  });
  it('a group none of whose patients had been randomized by the first cut-off', () => {
    const late = group('ITT', [
      { field: 'ADSL.RANDDT', op: 'between', value: { min: '2024-01-01' } },
    ]);
    const p0 = trendPoint(frames[0]!.cutoff, frameRun(framePrepared(frames[0]!), late, 'PFS').tte);
    expect(p0.n).toBe(0);
    expect(p0.hr).toBeNull();
    expect(statusText(p0, tChart)).toBe(tChart('status.empty'));
    const pl = trendPoint(REPLAY_LAST, frameRun(framePrepared(frames.at(-1)!), late, 'PFS').tte);
    expect(pl.n).toBeGreaterThan(0);
  });
  it('a group of one arm: no ratio, the status in words', () => {
    const one = group('ITT', [{ field: 'ADSL.TRT01P', op: 'in', value: [ARM_EXP] }]);
    const p = trendPoint(REPLAY_LAST, frameRun(framePrepared(frames.at(-1)!), one, 'PFS').tte);
    expect(p.arms).toHaveLength(1);
    expect(p.hr).toBeNull();
    expect(p.status).toBe('levels');
    expect(statusText(p, tChart)).toBe(tChart('status.levels'));
  });
});

describe('a group on data a frame does not hold', () => {
  const cat = () => published.catalog;
  it('subject-level and time-to-event fields can be replayed', () => {
    expect(outsideFields(ITT, cat())).toEqual([]);
    expect(outsideFields(group('SAF', JAPAN), cat())).toEqual([]);
    expect(
      outsideFields(
        group('ITT', [
          { field: 'ADSL.AGE', op: 'gt', value: 64 },
          {
            exists: 'ADTTE',
            where: {
              and: [
                { field: 'ADTTE.PARAMCD', op: 'in', value: ['PFS'] },
                { field: 'ADTTE.AVAL', op: 'gt', value: 100 },
              ],
            },
          },
        ]),
        cat(),
      ),
    ).toEqual([]);
  });
  it('a response, an adverse event or a gene cannot; derived fields by their source', () => {
    expect(
      outsideFields(
        group('ITT', [
          { field: 'DERIVED.BOR', op: 'in', value: ['CR', 'PR'] },
          { not: { field: 'DERIVED.AEWORST', op: 'in', value: [5] } },
          { field: 'ADSL.SEX', op: 'in', value: ['F'] },
        ]),
        cat(),
      ),
    ).toEqual(['DERIVED.AEWORST', 'DERIVED.BOR']);
    const pfsFlag = [...cat().fields.values()].find(
      (f) => f.derived && f.derived.from.dataset === 'ADTTE',
    );
    if (pfsFlag)
      expect(
        outsideFields(group('ITT', [{ field: pfsFlag.id, op: 'is', value: 'Y' }]), cat()),
      ).toEqual([]);
    const ae = [...cat().fields.values()].find((f) => f.table === 'ADAE')!;
    expect(
      outsideFields(
        group('ITT', [{ exists: 'ADAE', where: { field: ae.id, op: 'isMissing' } }]),
        cat(),
      ),
    ).toEqual(['ADAE', ae.id].sort());
  });
});

describe('the tile: charts, table view and summary', () => {
  it('the curves keep the published x axis in every frame; the OS axis says alive', () => {
    const last = lastTime(adtte, 'PFS');
    expect(last).toBeGreaterThan(700);
    const first = runFrame(frames[0]!, ITT, 'PFS');
    const b0 = kmFrameBuild(first.km, ctx, last);
    const b6 = kmFrameBuild(runFrame(frames.at(-1)!, ITT, 'PFS').km, ctx, last);
    const x = (o: Record<string, unknown>) => (o['xAxis'] as { max: number }).max;
    expect(x(b0.option)).toBe(x(b6.option));
    expect(b0.legend.map((l) => l.label)).toEqual([
      ctx.labels.value('ADSL.TRT01P', ARM_EXP),
      ctx.labels.value('ADSL.TRT01P', ARM_CTL),
    ]);
    const os = kmFrameBuild(runFrame(frames[0]!, ITT, 'OS').km, ctx, lastTime(adtte, 'OS'));
    expect((os.option['yAxis'] as { name: string }).name).toBe(tChart('km.yOS'));
  });
  it('the trend: a point per cut-off computed, the one shown larger', () => {
    const pts: (TrendPoint | null)[] = frames.map((f, i) =>
      i % 2 === 0 ? runFrame(f, ITT, 'PFS').point : null,
    );
    const o = trendBuild(pts, 6, ctx, tr);
    const series = o['series'] as { data: unknown[] }[];
    expect(series[0]!.data).toEqual(pts.map((p) => p?.hr?.estimate ?? null));
    expect((o['xAxis'] as { data: string[] }).data).toEqual([...REPLAY_DATES]);
  });
  it('the trend’s axis is fixed: a point beyond it has no square, its interval is cut', () => {
    const wide: TrendPoint = {
      cutoff: REPLAY_DATES[0]!,
      n: 10,
      events: 3,
      arms: [],
      hr: { estimate: 12, lower: 0.05, upper: 40 },
      p: 0.5,
      status: null,
      strata: 1,
    };
    const o = trendBuild([wide, null, null, null, null, null, null], 0, ctx, tr);
    const y = o['yAxis'] as { min: number; max: number; name: string };
    expect([y.min, y.max]).toEqual([TREND_MIN, TREND_MAX]);
    expect(y.name).toBe('log scale');
    const series = o['series'] as { data: unknown[] }[];
    expect(series[0]!.data[0]).toBeNull();
    expect((series[1]!.data[0] as { value: number[] }).value).toEqual([0, 8, 0.125, 8]);
    // the same axis whatever the points
    const none = trendBuild(
      REPLAY_DATES.map(() => null),
      3,
      ctx,
      tr,
    );
    expect((none['yAxis'] as { min: number }).min).toBe(TREND_MIN);
  });
  it('the table view: every cut-off, one not computed yet said so', () => {
    const pts: (TrendPoint | null)[] = frames.map((f, i) =>
      i === 1 ? null : runFrame(f, ITT, 'PFS').point,
    );
    const t = framesTable(pts, [ARM_EXP, ARM_CTL], ctx, tr);
    expect(t.rows).toHaveLength(7);
    expect(t.columns.map((c) => c.label)).toEqual([
      'Cut-off',
      'KVR-3318: patients',
      'KVR-3318: events',
      'Control: patients',
      'Control: events',
      'Hazard ratio',
      '95% CI',
      'p, stratified log-rank test',
    ]);
    expect(t.rows[0]!.head).toBe('Jun 5, 2023');
    expect(t.rows[0]!.cells.map((c) => c.text)).toEqual([
      '92',
      '12',
      '91',
      '16',
      '0.78',
      '0.35–1.71',
      '0.527',
    ]);
    expect(t.rows[1]!.cells[4]!.text).toBe('Being computed');
    expect(t.rows[6]!.cells.slice(0, 4).map((c) => c.value)).toEqual([236, 131, 231, 158]);
    expect(r3(t.rows[6]!.cells[4]!.value)).toBe(0.726);
  });
  it('the summary names each arm’s patients as the consistency check reads them', () => {
    const p = runFrame(frames.at(-1)!, ITT, 'PFS').point;
    const s = frameSummary(p, ctx, tr, { title: 'T', date: 'Dec 5, 2024', k: 7 });
    expect([...s.matchAll(/, ([\d,]+) patients?, /g)].map((m) => Number(m[1]))).toEqual([236, 231]);
    expect(s).toContain('hazard ratio 0.73 (0.57–0.92)');
    expect(s).toMatch(/^T, cut-off Dec 5, 2024 \(7 of 7\): /);
  });
});

describe('the address', () => {
  it('rcut and rep: defaults left out, unknown values fall back on their own', () => {
    expect(readState(new URLSearchParams('')).rcut).toBe(REPLAY_LAST);
    expect(readState(new URLSearchParams('')).rep).toBe('PFS');
    const s = readState(new URLSearchParams('rcut=2023-09-05&rep=OS'));
    expect([s.rcut, s.rep]).toEqual(['2023-09-05', 'OS']);
    expect(writeState(s)).toBe('rcut=2023-09-05&rep=OS');
    expect(readRcut('2023-09-06')).toBe(REPLAY_LAST);
    expect(readRcut('2024-12-05')).toBe(REPLAY_LAST);
    expect(readState(new URLSearchParams('rep=DOR')).rep).toBe('PFS');
    expect(writeState({ ...DEFAULT_STATE, rcut: REPLAY_LAST })).toBe('');
  });
});
