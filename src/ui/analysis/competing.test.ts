/**
 * The further analyses of the analysis page (competing risks, ORV-BM1 cut-point): the data
 * shaping against the Step 39 reference numbers of the published seed (default group: every ITT
 * patient), the step-function reading of a curve, the states a group can reach (empty, no value,
 * one arm, an empty side), the table views and the address keys.
 */
import { createTranslator } from 'next-intl';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Cif } from '../../engine/analysis/competing.ts';
import { PUBLISHED_SEED, runPipeline } from '../../pipeline/index.ts';
import type { Row } from '../../pipeline/adam/types.ts';
import en from '../../i18n/en.json';
import type { Ctx } from '../charts/build/types.ts';
import { makeFormat } from '../charts/format.ts';
import { makeLabels, type T } from '../charts/labels.ts';
import { ARM_CTL, ARM_EXP, namePalette } from '../charts/tokens.ts';
import { DEFAULT_STATE, readCif, readCut, readState, writeState } from './address.ts';
import { cifAt, cifRun, cutRow, cutRun, type Sets } from './competing.ts';
import { cifBuild, cifTable, cutBuild, cutTable, sideStatus, yTop } from './competingBuild.ts';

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
const tCif = translator('competing.cif');
const tCut = translator('competing.cut');
const ctx: Ctx = {
  palette: namePalette(),
  labels: makeLabels(messages, tChart, makeFormat('en', tChart('nr'))),
  mode: 'light',
  width: 900,
  labelWidth: 0,
};

let sets: Sets;
let itt: Set<string>;
beforeAll(() => {
  const d = runPipeline(PUBLISHED_SEED).adam.datasets as Record<string, Row[]>;
  sets = { adsl: d['ADSL']!, adtte: d['ADTTE']! };
  itt = new Set(sets.adsl.filter((r) => r['ITTFL'] === 'Y').map((r) => String(r['USUBJID'])));
}, 60_000);

const r1 = (x: number | null) => (x === null ? null : Math.round(x * 1000) / 10);

describe('competing risks (Step 39 reference numbers, every ITT patient)', () => {
  it('CIF-A: counts per arm, the curves at 6, 12, 18 and 24 months, Gray stratified', () => {
    const r = cifRun(sets, itt, 'pfs');
    expect([r.n, r.events, r.competing]).toEqual([467, 267, 22]);
    expect(r.arms.map((a) => [a.key, a.cif.n])).toEqual([
      [ARM_EXP, 236],
      [ARM_CTL, 231],
    ]);
    const at = (arm: number, t: number) => {
      const x = cifAt(r.arms[arm]!.cif, t);
      return [r1(x.cif), r1(x.lower), r1(x.upper)];
    };
    expect(at(0, 182)).toEqual([23.9, 18.5, 29.6]);
    expect(at(0, 365)).toEqual([47.5, 40.3, 54.4]);
    expect(at(1, 547)).toEqual([70.6, 62.3, 77.5]);
    expect(at(1, 730)).toEqual([90.4, 82.2, 95.0]);
    expect(r.gray!.status).toBe('ok');
    expect(r.gray!.statistic!).toBeCloseTo(3.9642, 4);
    expect(r.gray!.p!).toBeCloseTo(0.0465, 4);
    expect(r.gray!.strata).toBeGreaterThan(1);
    // the table's times: every 3 months from 0 through the last time
    expect(r.times[0]).toBe(0);
    expect(r.times[1]).toBeCloseTo(91.3125, 6);
  });
  it('CIF-B by cause: events of interest and competing, Gray stratified', () => {
    const want = {
      pd: [79, 26, 0.8407],
      ae: [7, 98, 1.3927],
      other: [19, 86, 0.777],
    } as const;
    for (const [c, [ev, comp, stat]] of Object.entries(want)) {
      const r = cifRun(sets, itt, c as 'pd' | 'ae' | 'other');
      expect([r.n, r.events, r.competing], c).toEqual([467, ev, comp]);
      expect(r.gray!.statistic!, c).toBeCloseTo(stat, 4);
    }
    const pd = cifRun(sets, itt, 'pd');
    const x = cifAt(pd.arms[1]!.cif, 730);
    expect([r1(x.cif), r1(x.lower), r1(x.upper)]).toEqual([39.4, 24.6, 53.8]);
  });
  it('a group without patients, and a group of one arm', () => {
    const none = cifRun(sets, new Set(), 'pfs');
    expect([none.n, none.gray, none.times]).toEqual([0, null, []]);
    const kvr = new Set(
      sets.adsl
        .filter((r) => r['ITTFL'] === 'Y' && r['TRT01P'] === ARM_EXP)
        .map((r) => String(r['USUBJID'])),
    );
    const one = cifRun(sets, kvr, 'pfs');
    expect(one.arms.map((a) => a.cif.n)).toEqual([236, 0]);
    expect(one.gray!.status).toBe('one-group');
    // the table view has the arm with patients only, as the chart (no column of 0% for the other)
    const table = cifTable(one, ctx, tCif);
    expect(table.columns.map((c) => c.label)).toEqual([
      'Month',
      'KVR-3318: cumulative incidence',
      'KVR-3318: 95% CI',
      'KVR-3318: at risk',
    ]);
    expect(table.rows.every((r) => r.cells.length === 3)).toBe(true);
    expect(cifBuild(one, ctx, tCif, { band: true, title: 'T' }).summary).toMatch(
      /^T: KVR-3318, 236 patients, \d+ events of interest, \d+ competing events\.$/,
    );
  });
});

describe('a curve read at a time', () => {
  const c: Cif = {
    n: 4,
    cause: 1,
    events: 2,
    competing: 1,
    level: 0.95,
    rows: [
      {
        t: 10,
        nRisk: 4,
        nEvent: 1,
        nCompeting: 0,
        nCensor: 0,
        cif: 0.25,
        se: 0.2,
        lower: 0.1,
        upper: 0.5,
      },
      {
        t: 20,
        nRisk: 3,
        nEvent: 0,
        nCompeting: 1,
        nCensor: 0,
        cif: 0.25,
        se: 0.2,
        lower: 0.1,
        upper: 0.5,
      },
      {
        t: 30,
        nRisk: 2,
        nEvent: 1,
        nCompeting: 0,
        nCensor: 1,
        cif: 0.625,
        se: null,
        lower: null,
        upper: null,
      },
    ],
  };
  it('the estimate from the last row at or before t; at risk from the first row at or after t', () => {
    expect(cifAt(c, 0)).toEqual({ cif: 0, lower: null, upper: null, atRisk: 4 });
    expect(cifAt(c, 10)).toEqual({ cif: 0.25, lower: 0.1, upper: 0.5, atRisk: 4 });
    // between rows: the estimate of the row before, the at-risk count of the row after
    expect(cifAt(c, 15)).toEqual({ cif: 0.25, lower: 0.1, upper: 0.5, atRisk: 3 });
    expect(cifAt(c, 30)).toEqual({ cif: 0.625, lower: null, upper: null, atRisk: 2 });
    expect(cifAt(c, 31)).toEqual({ cif: 0.625, lower: null, upper: null, atRisk: 0 });
  });
});

describe('ORV-BM1 cut-point (Step 39 reference numbers)', () => {
  const hr = (x: number | null) => (x === null ? null : Math.round(x * 100) / 100);
  it('13 cuts; P20, P50 and P80 as the reference; the overall ratio', () => {
    const r = cutRun(sets, itt)!;
    expect(r.n).toBe(449);
    expect(r.rows.map((x) => x.percent)).toEqual([
      20, 25, 30, 35, 40, 45, 50, 55, 60, 65, 70, 75, 80,
    ]);
    expect(hr(r.overall.hr)).toBe(0.7);
    const p20 = cutRow(r, 20);
    expect(p20.cut).toBe(65);
    expect([p20.high.n, p20.high.n1, p20.high.n0, p20.high.events]).toEqual([360, 182, 178, 220]);
    expect([hr(p20.high.cox.hr), hr(p20.high.cox.lower), hr(p20.high.cox.upper)]).toEqual([
      0.65, 0.5, 0.85,
    ]);
    expect([p20.low.n, p20.low.events, hr(p20.low.cox.hr)]).toEqual([89, 58, 0.94]);
    expect(p20.interaction!.p).toBeCloseTo(0.216, 3);
    const p50 = cutRow(r, 50);
    expect([p50.cut, p50.high.n, p50.low.n, hr(p50.high.cox.hr), hr(p50.low.cox.hr)]).toEqual([
      100.4, 225, 224, 0.59, 0.82,
    ]);
    const p80 = cutRow(r, 80);
    expect([p80.cut, p80.high.n, hr(p80.high.cox.hr), hr(p80.high.cox.lower)]).toEqual([
      150.9, 91, 0.41, 0.23,
    ]);
    expect(p80.interaction!.z).toBeCloseTo(-2.23, 2);
  });
  it('states a group can reach: no value, one patient (one arm above, nobody below)', () => {
    expect(cutRun(sets, new Set())).toBeNull();
    const notItt = sets.adsl.find((r) => r['ITTFL'] !== 'Y')!;
    expect(cutRun(sets, new Set([String(notItt['USUBJID'])]))).toBeNull();
    const one = sets.adsl.find((r) => r['ITTFL'] === 'Y' && typeof r['ORVBM1BL'] === 'number')!;
    const r = cutRun(sets, new Set([String(one['USUBJID'])]))!;
    const row = cutRow(r, 50);
    expect(row.high.status).toBe('one-arm');
    expect(row.low.status).toBe('empty');
    expect(row.interaction).toBeNull();
    expect(sideStatus(row.low, tCut)).toMatch(/^No patient on this side/);
    expect(sideStatus(row.high, tCut)).toMatch(/one arm only/);
    const b = cutBuild(r, 50, ctx, tCut);
    expect(b.summary).toMatch(
      /at or above it 1 patient, hazard ratio Patients of one arm only: nothing to compare; below it 0 patients, /,
    );
  });
});

describe('the views', () => {
  it('competing risks: a row per 3 months, per arm the estimate, its interval and at risk', () => {
    const r = cifRun(sets, itt, 'pfs');
    const t = cifTable(r, ctx, tCif);
    expect(t.columns.map((c) => c.label)).toEqual([
      'Month',
      'KVR-3318: cumulative incidence',
      'KVR-3318: 95% CI',
      'KVR-3318: at risk',
      'Control: cumulative incidence',
      'Control: 95% CI',
      'Control: at risk',
    ]);
    expect(t.rows.length).toBe(r.times.length);
    expect(t.rows[0]!.cells.map((c) => c.value)).toEqual([0, null, 236, 0, null, 231]);
    const b = cifBuild(r, ctx, tCif, { band: true, title: 'T' });
    expect(b.legend.map((l) => [l.label, l.token, l.dash])).toEqual([
      ['KVR-3318', 'arm-exp', null],
      ['Control', 'arm-ctl', [6, 4]],
    ]);
    // the consistency check reads ", n patients, " per arm from the summary
    expect(b.summary).toMatch(/KVR-3318, 236 patients, 120|KVR-3318, 236 patients, \d+ events/);
    expect(b.summary).toMatch(/Control, 231 patients, /);
    // the axis' top: the smallest of the steps above every estimate and interval end
    expect((b.option['yAxis'] as { max: number }).max).toBe(1);
    expect(yTop([0.012, 0.049])).toEqual({ max: 0.05, interval: 0.01 });
    expect(yTop([0.051])).toEqual({ max: 0.1, interval: 0.02 });
    const ae = cifBuild(cifRun(sets, itt, 'ae'), ctx, tCif, { band: true, title: 'T' });
    expect((ae.option['yAxis'] as { max: number }).max).toBeLessThanOrEqual(0.1);
  });
  it('cut-point: every cut in the table view; the summary of the cut shown', () => {
    const r = cutRun(sets, itt)!;
    const t = cutTable(r, ctx, tCut);
    expect(t.rows.map((x) => x.head)).toEqual(r.rows.map((x) => `P${x.percent}`));
    expect(t.columns.length).toBe(13);
    expect(t.rows[0]!.cells[0]!.value).toBe(65);
    const b = cutBuild(r, 80, ctx, tCut);
    expect(b.summary).toBe(
      'ORV-BM1 cut at percentile 80 (150.9 U/mL): at or above it 91 patients, hazard ratio 0.41; below it 358 patients, hazard ratio 0.81.',
    );
  });
});

describe('address', () => {
  it('cif and cut: defaults left out, values read back, anything else the default', () => {
    expect(readCif(null)).toBe('pfs');
    expect(readCif('ae')).toBe('ae');
    expect(readCif('AE')).toBe('pfs');
    expect([
      readCut(null),
      readCut('20'),
      readCut('80'),
      readCut('85'),
      readCut('22'),
      readCut('5'),
    ]).toEqual([50, 20, 80, 50, 50, 50]);
    expect(writeState({ ...DEFAULT_STATE })).toBe('');
    const s = { ...DEFAULT_STATE, cif: 'other' as const, cut: 75 };
    expect(writeState(s)).toBe('cif=other&cut=75');
    expect(readState(new URLSearchParams(writeState(s)))).toEqual(s);
  });
});
