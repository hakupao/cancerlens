import { beforeAll, describe, expect, it } from 'vitest';
import { run, validateRequest } from '../../engine/aggregate/index.ts';
import { prepare, type Prepared } from '../../engine/query/index.ts';
import { Rng } from '../../pipeline/generate/rng.ts';
import { PUBLISHED_SEED, runPipeline } from '../../pipeline/index.ts';
import { AGE_BINS, ARM_BY_BOR, ENROLMENT } from '../pages/requests.ts';
import { compose, type Body } from '../views/registry.ts';
import {
  binsFit,
  chartKey,
  configOf,
  DEFAULT_CONFIG,
  dimFields,
  expressible,
  extentOf,
  factsOf,
  FORMS,
  formsFor,
  fromBody,
  INTERVALS,
  metricsFor,
  niceWidth,
  normalizeDraw,
  readParams,
  runProblem,
  sameChartKey,
  sameConfig,
  SOURCES,
  summaryFields,
  toBody,
  withWidths,
  writeParams,
  type AggForm,
  type Config,
  type Dim,
  type Metric,
  type Source,
} from './config.ts';

const G = { v: 1, population: 'ITT', where: { and: [] } };
const params = (s: string) => new URLSearchParams(s);
const okForms = (body: unknown) =>
  formsFor(body)
    .filter((s) => s.ok)
    .map((s) => s.form);
const reasons = (body: unknown) =>
  Object.fromEntries(formsFor(body).map((s) => [s.form, s.reason]));

const ADSL = (by: unknown[], metric: unknown = { count: 'subjects' }): Body => ({
  v: 1,
  type: 'aggregate',
  source: 'ADSL',
  by,
  metric,
});
const REC = (source: string, by: unknown[], metric: unknown = { count: 'subjects' }): Body => ({
  v: 1,
  type: 'aggregate',
  source,
  by,
  metric,
});

describe('fields and metrics', () => {
  it('ADSL offers the subject-level fields only; a record source adds its own', () => {
    const adsl = dimFields('ADSL');
    expect(adsl.every((f) => factsOf(f)!.table === null)).toBe(true);
    expect(adsl).toContain('ADSL.AGE');
    expect(adsl).toContain('DERIVED.BOR');
    for (const src of SOURCES.filter((s) => s !== 'ADSL')) {
      const f = dimFields(src);
      expect(f.filter((x) => factsOf(x)!.table === null)).toEqual(adsl);
      expect(
        f.filter((x) => factsOf(x)!.table !== null).every((x) => x.startsWith(`${src}.`)),
      ).toBe(true);
      expect(f.some((x) => x.startsWith(`${src}.`))).toBe(true);
    }
  });

  it('summaries use the number fields of the source itself; records only with a record source', () => {
    expect(summaryFields('ADSL')).toEqual([
      'ADSL.AGE',
      'ADSL.TRTDURD',
      'ADSL.METORGN',
      'ADSL.BSLD',
      'ADSL.ORVBM1BL',
    ]);
    expect(summaryFields('ADAE')).toEqual(['ADAE.ASTDY', 'ADAE.AENDY', 'ADAE.ADURN']);
    expect(summaryFields('ADTTE')).toEqual(['ADTTE.AVAL']);
    expect(metricsFor('ADSL')).toEqual(['subjects', 'summary']);
    expect(metricsFor('ADAE')).toEqual(['subjects', 'records', 'summary']);
  });
});

describe('request <-> configuration', () => {
  it('the default chart is ARM_BY_BOR, grouped, vertical', () => {
    expect(toBody(DEFAULT_CONFIG)).toEqual(ARM_BY_BOR);
    expect(DEFAULT_CONFIG.form).toBe('grouped');
    expect(DEFAULT_CONFIG.orientation).toBe('v');
  });

  it('the three requests of the Charts page are expressible', () => {
    for (const b of [ARM_BY_BOR, AGE_BINS, ENROLMENT]) {
      expect(expressible(b)).toBe(true);
      expect(toBody(fromBody(b)!)).toEqual(b);
    }
  });

  it('what the controls cannot make is not expressible', () => {
    const bad: unknown[] = [
      null,
      [],
      { ...ARM_BY_BOR, group: G },
      { ...ARM_BY_BOR, v: 2 },
      { ...ARM_BY_BOR, type: 'flow' },
      { ...ARM_BY_BOR, source: 'DERIVED' },
      { ...ARM_BY_BOR, extra: 1 },
      REC('ADAE', [{ field: 'ADAE.AEDECOD' }], { count: 'subjects' }) && {
        ...REC('ADAE', [{ field: 'ADAE.AEDECOD' }]),
        where: { field: 'ADAE.AESER', op: 'is', value: 'Y' },
      },
      ADSL([{ field: 'ADSL.AGE', bins: { breaks: [40, 60, 80] } }]),
      ADSL([{ field: 'ADSL.AGE', bins: { width: 5, origin: 2 } }]),
      ADSL([{ field: 'ADSL.AGE', bins: { width: 0 } }]),
      ADSL([{ field: 'ADSL.SEX', empty: false }]),
      ADSL([{ field: 'ADSL.SEX', missing: 'no' }]),
      ADSL([{ field: 'ADSL.DTHFL', missing: false }]),
      ADSL([{ field: 'ADSL.RANDDT' }]),
      ADSL([{ field: 'ADSL.RANDDT', interval: 'day' }]),
      ADSL([{ field: 'ADAE.AEDECOD' }]),
      REC('ADAE', [{ field: 'ADRS.AVALC' }]),
      ADSL([]),
      ADSL([{ field: 'ADSL.SEX' }, { field: 'ADSL.SEX' }]),
      ADSL([{ field: 'ADSL.SEX' }, { field: 'ADSL.AGEGR1' }, { field: 'ADSL.RACE' }]),
      ADSL([{ field: 'ADSL.SEX' }], { count: 'records' }),
      ADSL([{ field: 'ADSL.SEX' }], { summary: 'ADSL.SEX' }),
      REC('ADAE', [{ field: 'ADSL.SEX' }], { summary: 'ADSL.AGE' }),
      ADSL([{ field: 'ADSL.SEX' }], { count: 'subjects', summary: 'ADSL.AGE' }),
    ];
    for (const b of bad) expect(expressible(b), JSON.stringify(b)).toBe(false);
  });

  it('written-out defaults read back as the same canonical request', () => {
    const b = ADSL([{ field: 'ADSL.SEX', missing: true }]);
    expect(expressible(b)).toBe(true);
    expect(chartKey(toBody(fromBody(b)!))).toBe(chartKey(b));
  });

  it('a summary needs no dimension; a count does', () => {
    expect(fromBody(ADSL([], { summary: 'ADSL.AGE' }))).not.toBeNull();
    expect(fromBody(ADSL([]))).toBeNull();
  });
});

describe('formsFor', () => {
  const SEX = { field: 'ADSL.SEX' };
  const ARM = { field: 'ADSL.TRT01P' };
  const AGE = { field: 'ADSL.AGE', bins: { width: 5 } };
  const RAND = { field: 'ADSL.RANDDT', interval: 'month' };
  const TERM = { field: 'ADAE.AEDECOD' };
  const ID = { field: 'ADSL.USUBJID' };

  it('the rule table', () => {
    // [request, available forms]
    const table: [Body, AggForm[]][] = [
      [ARM_BY_BOR, ['grouped', 'stacked', 'stacked100', 'pie']],
      [ADSL([SEX]), ['grouped', 'pie']],
      [ADSL([{ ...SEX, missing: false }]), ['grouped']],
      [ADSL([SEX, { field: 'DERIVED.BOR', missing: false }]), ['grouped', 'stacked', 'stacked100']],
      [ADSL([{ field: 'ADSL.RACE' }, SEX]), ['grouped', 'stacked', 'stacked100']],
      [ADSL([AGE]), ['grouped', 'histogram']],
      [ADSL([AGE, SEX]), ['grouped', 'stacked', 'stacked100']],
      [ADSL([RAND]), ['grouped', 'line']],
      [ADSL([RAND, ARM]), ['grouped', 'stacked', 'stacked100', 'line']],
      [ADSL([ID]), ['grouped']],
      [ADSL([ARM, ID]), ['grouped', 'stacked', 'stacked100']],
      [ADSL([], { summary: 'ADSL.AGE' }), ['range']],
      [ADSL([ARM, SEX], { summary: 'ADSL.AGE' }), ['range']],
      [REC('ADAE', [TERM]), ['grouped', 'line'].filter((f) => f !== 'line') as AggForm[]],
      [REC('ADAE', [{ field: 'ADAE.ASTDT', interval: 'month' }]), ['grouped', 'line']],
      [REC('ADAE', [{ field: 'ADAE.ASTDT', interval: 'month' }, ARM]), ['grouped']],
      [REC('ADAE', [ARM]), ['grouped']],
      [REC('ADAE', [TERM], { count: 'records' }), ['grouped', 'pie']],
      [REC('ADAE', [ARM, TERM], { count: 'records' }), ['grouped', 'stacked', 'stacked100', 'pie']],
      [
        REC('ADAE', [{ field: 'ADAE.ASTDY', bins: { width: 50 } }], { count: 'records' }),
        ['grouped', 'histogram'],
      ],
      [REC('ADAE', [{ field: 'ADAE.ASTDY', bins: { width: 50 } }]), ['grouped']],
      [REC('ADAE', [TERM], { summary: 'ADAE.ADURN' }), ['range']],
    ];
    for (const [b, forms] of table) expect(okForms(b), JSON.stringify(b)).toEqual(forms);
  });

  it('each unavailable form says why', () => {
    expect(reasons(ADSL([SEX]))).toMatchObject({
      stacked: 'needTwo',
      stacked100: 'needTwo',
      histogram: 'histogram',
      line: 'line',
      range: 'count',
    });
    expect(reasons(ADSL([], { summary: 'ADSL.AGE' }))).toMatchObject({
      grouped: 'summary',
      pie: 'summary',
      range: null,
    });
    expect(reasons(REC('ADAE', [TERM, ARM]))).toMatchObject({
      stacked: 'overlap',
      pie: 'overlap',
      histogram: 'overlap',
      line: 'rate',
    });
    expect(reasons(ADSL([{ ...SEX, missing: false }])).pie).toBe('pieHidden');
    expect(reasons(ADSL([SEX, { ...ARM, missing: false }])).pie).toBe('pieHidden');
    expect(reasons(ADSL([{ ...ARM, missing: false }, SEX])).pie).toBe(null);
    expect(reasons(ADSL([{ field: 'ADSL.RACE' }, SEX])).pie).toBe('pieRows');
    expect(reasons(ADSL([RAND, SEX])).pie).toBe('pieRows');
    expect(reasons(ADSL([ID])).pie).toBe('pieMany');
    expect(reasons(ADSL([{ field: 'ADSL.SITEID' }])).pie).toBe('pieMany');
    expect(reasons(ADSL([{ field: 'ADSL.ECOGBL' }, SEX])).pie).toBe('pieRows');
    expect(reasons(ADSL([{ field: 'ADSL.REGION1' }, SEX])).pie).toBe(null);
    expect(reasons(ADSL([{ field: 'ADSL.DTHFL' }, SEX])).pie).toBe(null);
    // the first dimension's missing bucket is a pie too: 4 values and a shown missing one make 5
    expect(
      reasons(
        REC('ADTTE', [{ field: 'ADTTE.CNSDTDSC' }, { field: 'ADTTE.PARAMCD' }], {
          count: 'records',
        }),
      ).pie,
    ).toBe('pieRows');
    expect(
      reasons(
        REC('ADTTE', [{ field: 'ADTTE.CNSDTDSC', missing: false }, { field: 'ADTTE.PARAMCD' }], {
          count: 'records',
        }),
      ).pie,
    ).toBe(null);
  });

  it('a form is drawn in a direction only when it has one; the first available form otherwise', () => {
    expect(normalizeDraw(ARM_BY_BOR, { form: 'pie', orientation: 'h' })).toEqual({
      form: 'pie',
      orientation: 'v',
    });
    expect(normalizeDraw(ARM_BY_BOR, { form: 'stacked', orientation: 'h' })).toEqual({
      form: 'stacked',
      orientation: 'h',
    });
    expect(normalizeDraw(ARM_BY_BOR, { form: 'line', orientation: 'h' })).toEqual({
      form: 'grouped',
      orientation: 'h',
    });
    expect(
      normalizeDraw(ADSL([], { summary: 'ADSL.AGE' }), { form: 'pie', orientation: 'h' }),
    ).toEqual({
      form: 'range',
      orientation: 'h',
    });
    expect(sameChartKey(ARM_BY_BOR, { form: 'pie', orientation: 'h' })).toBe(
      sameChartKey(ARM_BY_BOR, { form: 'pie', orientation: 'v' }),
    );
    expect(sameChartKey(ARM_BY_BOR, { form: 'grouped', orientation: 'h' })).not.toBe(
      sameChartKey(ARM_BY_BOR, { form: 'grouped', orientation: 'v' }),
    );
  });
});

describe('address', () => {
  it('no parameter (or only foreign ones) is the default chart', () => {
    expect(sameConfig(readParams(params('')), DEFAULT_CONFIG)).toBe(true);
    expect(sameConfig(readParams(params('theme=dark&x=1')), DEFAULT_CONFIG)).toBe(true);
    expect(writeParams(DEFAULT_CONFIG)).toBe('');
  });

  it('the default chart written out in full reads as the default, and writes no parameter', () => {
    const c = readParams(params('d1=ADSL.TRT01P&d1m=0&d2=DERIVED.BOR'));
    expect(sameConfig(c, DEFAULT_CONFIG)).toBe(true);
    expect(writeParams(c)).toBe('');
  });

  it('a count without a usable first dimension takes the default dimensions', () => {
    const pie = readParams(params('form=pie'));
    expect(toBody(pie)).toEqual(ARM_BY_BOR);
    expect(pie.form).toBe('pie');
    for (const q of ['d1=NOPE', 'd1=', 'd2=ADSL.SEX', 'd1=ADAE.AEDECOD', 'o=h']) {
      const c = readParams(params(q));
      expect(toBody(c), q).toEqual(ARM_BY_BOR);
    }
    expect(readParams(params('o=h')).orientation).toBe('h');
    const ae = readParams(params('src=ADAE&m=records'));
    expect(toBody(ae)).toEqual({ ...ARM_BY_BOR, source: 'ADAE', metric: { count: 'records' } });
  });

  it('the address is short: defaults are not written', () => {
    for (const q of [
      'd1=ADSL.SEX',
      'm=summary&mf=ADSL.AGE',
      'src=ADAE&d1=ADAE.AEDECOD&m=records',
      'd1=ADSL.RANDDT&form=line',
      'd1=ADSL.AGE&d1w=5&form=histogram',
      'form=pie',
      'src=ADAE&m=records',
    ])
      expect(writeParams(readParams(params(q)))).toBe(q);
  });

  it('a bin width is written and read as a decimal, never with an exponent', () => {
    expect(readParams(params('d1=ADSL.AGE&d1w=5e-7')).d1!.width).toBeUndefined();
    expect(readParams(params('d1=ADSL.AGE&d1w=0.0000005')).d1!.width).toBe(5e-7);
    const c = readParams(params('d1=ADSL.AGE&d1w=0.0000005'));
    expect(writeParams(c)).toBe('d1=ADSL.AGE&d1w=0.0000005');
    expect(writeParams({ ...c, d1: { ...c.d1!, width: 3e21 } })).toBe(
      'd1=ADSL.AGE&d1w=3000000000000000000000',
    );
  });

  it('a lone first dimension is that dimension alone, its missing bucket shown', () => {
    expect(toBody(readParams(params('d1=ADSL.TRT01P')))).toEqual(ADSL([{ field: 'ADSL.TRT01P' }]));
  });

  it('values that cannot be read fall back or are left out', () => {
    const c = readParams(
      params('src=XYZ&d1=ADSL.SEX&d1m=maybe&d2=ADSL.SEX&m=records&form=sankey&o=diagonal'),
    );
    expect(c.source).toBe('ADSL');
    expect(c.d1).toEqual({ field: 'ADSL.SEX', missing: true });
    expect(c.d2).toBeNull();
    expect(c.metric).toEqual({ count: 'subjects' });
    expect(c.form).toBe('grouped');
    expect(c.orientation).toBe('v');
    // a width that is not a number above 0 is left to the default; a period falls back to month
    for (const w of ['abc', '-5', '0', '1e400', '', '5px', ' 5', 'NaN', 'Infinity'])
      expect(readParams(params(`d1=ADSL.AGE&d1w=${encodeURIComponent(w)}`)).d1!.width, w).toBe(
        undefined,
      );
    expect(readParams(params('d1=ADSL.AGE&d1w=2.5')).d1!.width).toBe(2.5);
    expect(readParams(params('d1=ADSL.RANDDT&d1i=day')).d1!.interval).toBe('month');
    // a summary field that is not a number of the source: patients
    expect(readParams(params('d1=ADSL.SEX&m=summary&mf=ADAE.ADURN')).metric).toEqual({
      count: 'subjects',
    });
    // a record field with source ADSL: not allowed, so the default dimensions
    expect(toBody(readParams(params('src=ADSL&d1=ADTR.PCHG')))).toEqual(ARM_BY_BOR);
    // a flag without a missing bucket cannot hide one
    expect(readParams(params('d1=ADSL.DTHFL&d1m=0')).d1!.missing).toBe(true);
    // a form that cannot draw it: the first available one
    expect(readParams(params('d1=ADSL.SEX&form=stacked')).form).toBe('grouped');
    expect(readParams(params('m=summary&mf=ADSL.AGE&form=pie')).form).toBe('range');
    // a direction on a form without one
    expect(readParams(params('d1=ADSL.SEX&form=pie&o=h')).orientation).toBe('v');
    // long values are ignored
    expect(readParams(params(`d1=${'A'.repeat(300)}`)).d1!.field).toBe('ADSL.TRT01P');
  });

  it('round trip: 2,000 random configurations -> address -> the same configuration', () => {
    const rng = new Rng(20261201);
    const pick = <T>(xs: readonly T[]): T => xs[rng.int(0, xs.length - 1)]!;
    const widths = [0.1, 0.5, 1, 2, 2.5, 5, 7, 10, 12.5, 25, 100, 1e-7, 3e21, 0.30000000000000004];
    const dim = (source: Source, not?: string): Dim => {
      const field = pick(dimFields(source).filter((f) => f !== not));
      const f = factsOf(field)!;
      const d: Dim = { field, missing: f.noMissing ? true : rng.next() < 0.7 };
      if (f.kind === 'number') d.width = rng.next() < 0.85 ? pick(widths) : undefined;
      if (f.kind === 'date') d.interval = pick(INTERVALS);
      return d;
    };
    const seen = { forms: new Set<string>(), sources: new Set<string>(), h: 0, hidden: 0, none: 0 };
    let n = 0;
    while (n < 2000) {
      const source = pick(SOURCES);
      const mk = pick(metricsFor(source));
      const metric: Metric =
        mk === 'summary' ? { summary: pick(summaryFields(source)) } : ({ count: mk } as Metric);
      const d1 = mk === 'summary' && rng.next() < 0.2 ? null : dim(source);
      const d2 = d1 && rng.next() < 0.6 ? dim(source, d1.field) : null;
      const spec = { source, d1, d2, metric };
      const body = toBody(withWidths(spec, () => 1));
      const forms = okForms(body);
      const form = pick(forms);
      const c: Config = {
        ...spec,
        ...normalizeDraw(body, { form, orientation: pick(['v', 'h'] as const) }),
      };
      const back = readParams(params(writeParams(c)));
      expect(back, writeParams(c)).toEqual(c);
      expect(writeParams(back)).toBe(writeParams(c));
      seen.forms.add(c.form);
      seen.sources.add(source);
      if (c.orientation === 'h') seen.h++;
      if (d1 && !d1.missing) seen.hidden++;
      if (!d1) seen.none++;
      n++;
    }
    expect([...seen.forms].sort()).toEqual([...FORMS].sort());
    expect(seen.sources.size).toBe(5);
    expect(seen.h).toBeGreaterThan(100);
    expect(seen.hidden).toBeGreaterThan(100);
    expect(seen.none).toBeGreaterThan(20);
  });

  it('configOf reads a stored chart back to the controls (and back to the same request)', () => {
    const c = configOf(AGE_BINS, { form: 'histogram', orientation: 'v' })!;
    expect(c.d1).toEqual({ field: 'ADSL.AGE', width: 5, missing: true });
    expect(c.form).toBe('histogram');
    expect(toBody(readParams(params(writeParams(c))))).toEqual(AGE_BINS);
    expect(configOf({ ...AGE_BINS, where: {} }, { form: 'grouped', orientation: 'v' })).toBeNull();
  });
});

describe('default width and run-time problems', () => {
  let P: Prepared;
  beforeAll(() => {
    P = prepare(runPipeline(PUBLISHED_SEED).adam);
  }, 60_000);

  it('niceWidth: about 10 bins of a tidy width', () => {
    expect(niceWidth({ min: 34, max: 86, integers: true })).toBe(5);
    expect(niceWidth({ min: 1, max: 4, integers: true })).toBe(1);
    expect(niceWidth({ min: 1, max: 769, integers: true })).toBe(100);
    expect(niceWidth({ min: -100, max: 36.6, integers: false })).toBe(20);
    expect(niceWidth({ min: 0, max: 1, integers: false })).toBe(0.1);
    expect(niceWidth({ min: 0.001, max: 0.0042, integers: false })).toBe(0.0005);
    expect(niceWidth({ min: 0, max: 25, integers: false })).toBe(2.5);
    expect(niceWidth({ min: 0, max: 25, integers: true })).toBe(2);
    expect(niceWidth({ min: 5, max: 5, integers: true })).toBe(1);
    expect(niceWidth(null)).toBe(1);
    // no tidy width gives 8 to 12 bins: the closest, the wider on a tie (1-685 days: 7 bins of
    // 100, not 14 of 50)
    expect(niceWidth({ min: 1, max: 685, integers: true })).toBe(100);
    // every number field of the data: 7 to 14 bins, or one per value for small whole numbers
    for (const src of SOURCES)
      for (const f of dimFields(src).filter((x) => factsOf(x)!.kind === 'number')) {
        const e = extentOf(P, f)!;
        const w = niceWidth(e);
        const bins = Math.floor(e.max / w) - Math.floor(e.min / w) + 1;
        if (e.integers && e.max - e.min < 8) expect(w, f).toBe(1);
        else expect(bins, `${f} ${w}`).toBeGreaterThanOrEqual(7);
        expect(bins, `${f} ${w}`).toBeLessThanOrEqual(14);
      }
  });

  it('extentOf: whole data, subject- or record-level', () => {
    expect(extentOf(P, 'ADSL.AGE')).toEqual({ min: 34, max: 86, integers: true });
    expect(extentOf(P, 'ADTR.PCHG')!.integers).toBe(false);
    expect(extentOf(P, 'ADSL.SEX')).toBeNull();
    expect(extentOf(P, 'NOPE.X')).toBeNull();
  });

  it('binsFit: at most 1,000 bins over the whole data of the field, the edge included', () => {
    const e = extentOf(P, 'ADSL.AGE')!;
    const bins = (w: number) => Math.floor(e.max / w) - Math.floor(e.min / w) + 1;
    // widths that give exactly 999, 1000 and 1001 bins over the whole data
    const widthFor = (n: number) => {
      // scan widths around the whole span over n bins, in steps of a millionth
      for (let i = 49_000; i < 56_000; i++) {
        const w = i / 1_000_000;
        if (bins(w) === n) return w;
      }
      throw new Error(`no width for ${n}`);
    };
    const age = (w: number) => ({ ...AGE_BINS, by: [{ field: 'ADSL.AGE', bins: { width: w } }] });
    expect(binsFit(P, age(widthFor(999)))).toBe(true);
    expect(binsFit(P, age(widthFor(1000)))).toBe(true);
    expect(binsFit(P, age(widthFor(1001)))).toBe(false);
    expect(binsFit(P, age(0.0001))).toBe(false);
    expect(binsFit(P, ARM_BY_BOR)).toBe(true);
    expect(binsFit(P, { ...AGE_BINS, where: {} })).toBe(false);
  });

  it('runProblem: each limit at its control', () => {
    const errOf = (body: Body, group: unknown = G) => {
      const r = run(P, compose(body, group as never));
      expect(validateRequest(compose(body, group as never))).toEqual([]);
      if (r.ok) throw new Error('expected an error');
      return r.errors;
    };
    const age = (w: number) => ADSL([{ field: 'ADSL.AGE', bins: { width: w } }]);
    const c = (body: Body) => fromBody(body)!;
    let b = age(0.01);
    expect(runProblem(errOf(b), c(b))).toEqual({ control: 'd1w', key: 'tooManyBins' });
    // a width too small to separate the values: one patient, so a single bin, whose edges meet
    const one = {
      v: 1,
      population: 'ITT',
      where: { field: 'ADSL.USUBJID', op: 'in', value: [P.ids[0]] },
    };
    b = ADSL([{ field: 'ADSL.SEX' }, { field: 'ADSL.AGE', bins: { width: 1e-15 } }]);
    expect(runProblem(errOf(b, one), c(b))).toEqual({ control: 'd2w', key: 'tinyBins' });
    b = ADSL([{ field: 'ADSL.SEX' }, { field: 'ADSL.AGE', bins: { width: 1e-14 } }]);
    expect(runProblem(errOf(b), c(b))).toEqual({ control: 'd2w', key: 'tooManyBins' });
    b = ADSL([{ field: 'ADSL.USUBJID' }, { field: 'ADSL.RANDDT', interval: 'week' }]);
    expect(runProblem(errOf(b), c(b))).toEqual({ control: 'd2', key: 'tooManyCells' });
    expect(
      runProblem(
        [{ code: 'TOO_MANY_BUCKETS', path: 'by[0]' }],
        c(ADSL([{ field: 'ADSL.RANDDT', interval: 'week' }])),
      ),
    ).toEqual({
      control: 'd1i',
      key: 'tooManyPeriods',
    });
    expect(
      runProblem(
        [{ code: 'TOO_MANY_BUCKETS', path: 'by[1]' }],
        c(ADSL([{ field: 'ADSL.SEX' }, { field: 'ADSL.USUBJID' }])),
      ),
    ).toEqual({
      control: 'd2',
      key: 'tooManyCells',
    });
    expect(runProblem([{ code: 'X', path: '' }], c(ADSL([{ field: 'ADSL.SEX' }])))).toEqual({
      control: 'd1',
      key: 'other',
    });
  });
});
