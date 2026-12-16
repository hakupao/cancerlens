import type { Locator, Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { createTranslator } from 'next-intl';
import { run } from '../src/engine/aggregate/index.ts';
import {
  dimFields,
  extentOf,
  factsOf,
  formsFor,
  INTERVALS,
  metricsFor,
  niceWidth,
  orientable,
  readParams,
  sameConfig,
  SOURCES,
  summaryFields,
  toBody,
  withWidths,
  writeParams,
  type Config,
  type Dim,
  type Metric,
} from '../src/ui/builder/config.ts';
import { DEFAULT_PRESET, PRESETS } from '../src/ui/builder/presets.ts';
import { DEFAULT_DRAW, show } from '../src/ui/charts/build/index.ts';
import { jointCounts } from '../src/ui/views/joint.ts';
import type { Ctx } from '../src/ui/charts/build/types.ts';
import { makeFormat } from '../src/ui/charts/format.ts';
import { makeLabels } from '../src/ui/charts/labels.ts';
import { namePalette } from '../src/ui/charts/tokens.ts';
import { Rng } from '../src/pipeline/generate/rng.ts';
import { ITT, preparedData, RAS_WILD_LEFT } from './engine';
import { expect, int, LOCALES, test, waitForData } from './fixtures';

/**
 * The chart builder (Charts page) and the dashboard: configurations made by clicking and by
 * address, the address as the state, "Add to dashboard" and the dashboard page, the stored list
 * when it is broken or the storage fails, the first paint, the layout and the keyboard.
 */

const ID = 'charts-arm-bor';
/** The tiles of the default preset, shown when nothing is stored (Step 18). */
const DEFAULT_TILES = PRESETS[DEFAULT_PRESET].length;
const EN = JSON.parse(readFileSync(new URL('../src/i18n/en.json', import.meta.url), 'utf8'));
const tr = createTranslator({ locale: 'en', messages: EN, namespace: 'chart' as never });
const tt = (k: string, v?: Record<string, string | number>) =>
  (tr as (a: string, b?: unknown) => string)(k, v);
const CTX: Ctx = {
  palette: namePalette(),
  labels: makeLabels(EN, tt, makeFormat('en', tt('nr'))),
  mode: 'light',
  width: 900,
  labelWidth: 120,
};

const widthOf = (f: string) => niceWidth(extentOf(preparedData(), f));
const resolve = (c: Config): Config => withWidths(c, widthOf);
const configOfQuery = (q: string) => resolve(readParams(new URLSearchParams(q)));

/** What the engine and the chart layer give for a configuration, outside the page. */
function expectation(c: Config, group: unknown = ITT) {
  const body = toBody(c);
  const r = run(preparedData(), { ...body, group });
  if (!r.ok)
    return { error: r.errors[0]!.code, summary: '', state: 'error', numbers: [] as number[] };
  const shown = show(
    'aggregate',
    r,
    body,
    { ...DEFAULT_DRAW, form: c.form, orientation: c.orientation },
    { ...CTX, joint: jointCounts(preparedData(), { ...body, group }) },
  );
  const table = 'table' in shown && shown.table ? shown.table : null;
  return {
    error: null,
    summary: 'summary' in shown ? shown.summary : '',
    state: shown.state === 'empty' ? `empty:${shown.reason}` : shown.state,
    numbers: table
      ? table.rows.flatMap((row) => row.cells.filter((x) => x.value !== null).map((x) => x.value!))
      : [],
    count: r.group.count,
  };
}

const tile = (page: Page, id = ID) => page.getByTestId(`view-${id}`);
const builder = (page: Page) => page.getByTestId('builder');
/** Draws of a tile's chart so far (0 when it shows no chart; never waits). */
const renders = async (page: Page, id = ID) =>
  page.evaluate(
    (id) =>
      Number(
        document
          .querySelector(`[data-testid="view-${id}"] .cl-chart`)
          ?.getAttribute('data-rendered') ?? 0,
      ),
    id,
  );

/** The numbers of a tile's table view (switching to the table and back). */
async function tableNumbers(page: Page, id = ID, back = true): Promise<number[]> {
  const t = tile(page, id);
  await t.getByTestId('as-table').click();
  const cells = t.getByTestId('tile-table').locator('td[data-value]');
  await expect(cells.first()).toBeAttached();
  const v = await cells.evaluateAll((tds) =>
    tds.map((td) => Number(td.getAttribute('data-value'))),
  );
  if (back) await t.getByRole('button', { name: /^(Chart|グラフ|图)$/ }).click();
  return v;
}

/** The configuration in the page's address. */
const pageConfig = async (page: Page) => configOfQuery(new URL(page.url()).searchParams.toString());

/** Go to an address on the same page without loading it again. */
async function goClient(page: Page, query: string) {
  await page.evaluate((q) => {
    window.history.pushState(null, '', `${window.location.pathname}${q ? `?${q}` : ''}`);
  }, query);
}

/** Pick a field in the picker of dimension n. */
async function pickDim(page: Page, n: 1 | 2, field: string) {
  await builder(page).getByTestId(`builder-d${n}`).getByTestId('x-field').click();
  const search = page.locator(
    '[data-testid=x-picker][data-state=open] [data-testid=x-field-search]',
  );
  await search.fill(field.slice(field.indexOf('.') + 1));
  await page.locator(`[data-testid=x-field-option][data-field="${field}"]`).first().click();
}

/** Make a configuration with the controls, from the default chart. */
async function applyByClicks(page: Page, c: Config) {
  await goClient(page, '');
  const b = builder(page);
  await expect(b.getByTestId('builder-source')).toHaveValue('ADSL');
  if (c.source !== 'ADSL') await b.getByTestId('builder-source').selectOption(c.source);
  const mk = 'summary' in c.metric ? 'summary' : c.metric.count;
  if (mk !== 'subjects') await b.getByTestId('builder-metric').selectOption(mk);
  if ('summary' in c.metric) await b.getByTestId('builder-summary').selectOption(c.metric.summary);
  if (await b.getByTestId('builder-d2-clear').count())
    await b.getByTestId('builder-d2-clear').click();
  if (c.d1) await pickDim(page, 1, c.d1.field);
  else await b.getByTestId('builder-d1-clear').click();
  const opts = async (n: 1 | 2, d: Dim) => {
    const box = b.getByTestId(`builder-d${n}`);
    if (d.width !== undefined && d.width !== widthOf(d.field))
      await box.getByTestId('builder-width').fill(String(d.width));
    if (d.interval && d.interval !== 'month')
      await box.getByTestId(`builder-d${n}-interval`).selectOption(d.interval);
    if (!d.missing) await box.getByTestId(`builder-d${n}-missing`).uncheck();
  };
  if (c.d1) await opts(1, c.d1);
  if (c.d2) {
    await pickDim(page, 2, c.d2.field);
    await opts(2, c.d2);
  }
  const fs = tile(page).getByTestId('form-switch');
  if ((await fs.locator('[aria-pressed=true]').getAttribute('data-form')) !== c.form)
    await fs.locator(`button[data-form=${c.form}]`).click();
  if (c.orientation === 'h') await tile(page).getByRole('button', { name: 'Horizontal' }).click();
}

/** The chart is drawn (or the tile shows a state of the data), with no engine error. */
async function settled(page: Page, want: ReturnType<typeof expectation>, before: number) {
  const t = tile(page);
  if (want.state === 'chart') {
    // the tile shows this chart (its summary), and it is drawn
    await expect(t.getByTestId('tile-summary')).toHaveText(want.summary, { timeout: 15_000 });
    await expect(t.locator('.cl-chart')).toBeVisible();
    await expect.poll(() => renders(page)).toBeGreaterThanOrEqual(Math.min(before, 1));
  } else await expect(t.getByTestId('tile-empty')).toBeVisible();
  await expect(t.getByTestId('tile-error')).toHaveCount(0);
  await expect(page.getByTestId('builder-note')).toHaveCount(0);
}

test.describe.configure({ mode: 'parallel' });

let warnings: string[] = [];
test.beforeEach(async ({ page }) => {
  // These tests were written for a dashboard that starts empty (Step 16). Since Step 18 a reader
  // who has never changed it sees the default preset (dashboard.spec.ts): an emptied dashboard is
  // stored here before each page, unless the test stores its own value.
  await page.addInitScript(() => {
    if (localStorage.getItem('cl-dashboard') === null)
      localStorage.setItem('cl-dashboard', '{"version":2,"tiles":[],"layout":[]}');
  });
  warnings = [];
  page.on('console', (m) => {
    if (m.type() === 'warning') warnings.push(m.text());
  });
});
test.afterEach(() => expect(warnings, 'console warnings').toEqual([]));

// ---------- configurations made by clicking ----------

/** 44 configurations, stratified: every source, field kind and level, metric, form, direction,
 * a hidden missing bucket, a custom width, every period. */
const CLICKED = [
  'd1=ADSL.SEX',
  'd1=ADSL.SEX&form=pie',
  'd1=ADSL.RACE&o=h',
  'd1=ADSL.STAGEDX&d2=ADSL.SEX&form=stacked',
  'd1=ADSL.ECOGBL&d2=DERIVED.BOR&form=stacked100&o=h',
  'd1=ADSL.REGION1&d1m=0&d2=ADSL.SEX&form=pie',
  'd1=ADSL.DTHFL',
  'd1=ADSL.LIVMETFL&d2=ADSL.TRT01P&form=stacked',
  'd1=DERIVED.AEWORST&d2=ADSL.TRT01A',
  'd1=DERIVED.PFSEVFL&form=pie',
  'd1=ADSL.AGE&form=histogram',
  'd1=ADSL.AGE&d1w=10&form=histogram',
  'd1=ADSL.BSLD&d1w=50&d2=ADSL.SEX&form=stacked100',
  'd1=ADSL.METORGN&form=pie',
  'd1=ADSL.RANDDT&form=line',
  'd1=ADSL.RANDDT&d1i=quarter&d2=ADSL.TRT01P&form=line',
  'd1=ADSL.RANDDT&d1i=year&form=stacked&d2=ADSL.SEX',
  'd1=ADSL.DIAGDT&d1i=year',
  'd1=ADSL.RANDDT&d1i=week',
  'd1=ADSL.SITEID',
  'm=summary&mf=ADSL.AGE',
  'd1=ADSL.TRT01P&m=summary&mf=ADSL.AGE',
  'd1=ADSL.TRT01P&d2=ADSL.SEX&m=summary&mf=ADSL.BSLD&o=h',
  'd1=ADSL.STAGEDX&d1m=0&m=summary&mf=ADSL.TRTDURD',
  'src=ADAE&d1=ADAE.AEBODSYS&o=h',
  'src=ADAE&d1=ADSL.TRT01A',
  'src=ADAE&d1=ADAE.ATOXGRN&d2=ADSL.TRT01A',
  'src=ADAE&d1=ADAE.AESER&m=records&form=pie',
  'src=ADAE&d1=ADSL.TRT01A&d2=ADAE.ATOXGRN&m=records&form=stacked100',
  'src=ADAE&d1=ADAE.ASTDT&d1i=quarter&form=line',
  'src=ADAE&d1=ADAE.ASTDY&m=records&form=histogram',
  'src=ADAE&d1=ADAE.AEREL&m=summary&mf=ADAE.ADURN',
  'src=ADRS&d1=ADRS.AVISIT&d2=ADRS.AVALC&m=records&form=stacked',
  'src=ADRS&d1=ADRS.AVALC&d2=ADSL.TRT01P',
  'src=ADRS&d1=ADRS.ADY&m=records&d1w=50&form=histogram',
  'src=ADRS&d1=ADRS.PARAMCD&m=summary&mf=ADRS.ADY&o=h',
  'src=ADTR&d1=ADTR.AVISIT&m=summary&mf=ADTR.PCHG',
  'src=ADTR&d1=ADTR.PCHG&m=records&form=histogram',
  'src=ADTR&d1=ADTR.ANL01FL&m=records&form=pie',
  'src=ADTR&d1=ADTR.ADT&m=records&form=line&d1i=month',
  'src=ADTTE&d1=ADTTE.PARAMCD&d2=ADTTE.CNSR&m=records&form=stacked',
  'src=ADTTE&d1=ADTTE.EVNTDESC&o=h',
  'src=ADTTE&d1=ADSL.TRT01P&d2=ADTTE.PARAMCD&m=summary&mf=ADTTE.AVAL',
  'src=ADTTE&d1=ADTTE.AVAL&m=records&form=histogram&d1w=100',
];

test('the clicked configurations cover every source, kind, metric, form and direction', () => {
  const cs = CLICKED.map(configOfQuery);
  expect(new Set(cs.map((c) => c.source)).size).toBe(5);
  expect(new Set(cs.map((c) => c.form)).size).toBe(7);
  expect(new Set(cs.map((c) => ('summary' in c.metric ? 'summary' : c.metric.count))).size).toBe(3);
  const kinds = new Set(
    cs
      .flatMap((c) => [c.d1, c.d2])
      .filter(Boolean)
      .map((d) => factsOf(d!.field)!.kind),
  );
  expect([...kinds].sort()).toEqual(['category', 'date', 'flag', 'number', 'ordinal']);
  expect(cs.some((c) => c.orientation === 'h')).toBe(true);
  expect(cs.some((c) => [c.d1, c.d2].some((d) => d && !d.missing))).toBe(true);
  expect(new Set(cs.flatMap((c) => [c.d1?.interval, c.d2?.interval]).filter(Boolean))).toEqual(
    new Set(INTERVALS),
  );
  // every clicked configuration is one the address reads back as it is
  for (const q of CLICKED)
    expect(
      formsFor(toBody(configOfQuery(q))).find((s) => s.form === configOfQuery(q).form)!.ok,
      q,
    ).toBe(true);
});

for (let part = 0; part < 4; part++)
  test(`clicked configurations ${part + 1} / 4: drawn, and the table is the engine's`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await page.goto('/en/charts/');
    await waitForData(page);
    for (const q of CLICKED.filter((_, i) => i % 4 === part)) {
      const want = configOfQuery(q);
      const exp = expectation(want);
      const before = await renders(page);
      await test.step(`click ${q}`, () => applyByClicks(page, want));
      await expect
        .poll(async () => sameConfig(await pageConfig(page), want), { message: q })
        .toBe(true);
      await settled(page, exp, before);
      await expect.poll(() => tableNumbers(page), { message: q }).toEqual(exp.numbers);
    }
  });

// ---------- configurations by address ----------

/** 320 configurations of the enumeration (seeded), each run without error. */
function sample(): string[] {
  const rng = new Rng(20261202);
  const pick = <T>(xs: readonly T[]): T => xs[rng.int(0, xs.length - 1)]!;
  const out: string[] = [];
  const dim = (source: (typeof SOURCES)[number], not?: string): Dim => {
    const field = pick(dimFields(source).filter((f) => f !== not));
    const f = factsOf(field)!;
    return {
      field,
      missing: f.noMissing || rng.next() < 0.8,
      ...(f.kind === 'number' ? { width: widthOf(field) } : {}),
      ...(f.kind === 'date' ? { interval: pick(INTERVALS) } : {}),
    };
  };
  while (out.length < 320) {
    const source = pick(SOURCES);
    const mk = pick(metricsFor(source));
    const metric: Metric =
      mk === 'summary' ? { summary: pick(summaryFields(source)) } : ({ count: mk } as Metric);
    const d1 = mk === 'summary' && rng.next() < 0.15 ? null : dim(source);
    const d2 = d1 && rng.next() < 0.5 ? dim(source, d1.field) : null;
    const spec = { source, d1, d2, metric };
    const ok = formsFor(toBody(spec)).filter((s) => s.ok);
    const form = pick(ok).form;
    const c: Config = {
      ...spec,
      form,
      orientation: orientable(form) && rng.next() < 0.3 ? 'h' : 'v',
    };
    const e = expectation(c);
    // run errors are tested on their own; tables of thousands of rows are left to Node
    if (e.error || e.numbers.length > 5000) continue;
    out.push(writeParams(c));
  }
  return out;
}

for (let part = 0; part < 4; part++)
  test(`320 configurations by address, part ${part + 1} / 4 (one page, the address changed in place)`, async ({
    page,
    consoleErrors,
  }) => {
    test.setTimeout(120_000);
    const qs = sample().filter((_, i) => i % 4 === part);
    await page.goto('/en/charts/');
    await waitForData(page);
    const loads = await page.evaluate(() => performance.getEntriesByType('navigation').length);
    for (const q of qs) {
      const want = configOfQuery(q);
      const exp = expectation(want);
      const before = await renders(page);
      await goClient(page, q);
      await test.step(q, () => settled(page, exp, before));
      await expect.poll(() => tableNumbers(page), { message: q }).toEqual(exp.numbers);
      expect(consoleErrors, q).toEqual([]);
    }
    // the page was not loaded again
    expect(await page.evaluate(() => performance.getEntriesByType('navigation').length)).toBe(
      loads,
    );
    console.log(`BY ADDRESS ${qs.length}`);
  });

// ---------- the address is the state ----------

test('no parameter is the default chart, and its address has none', async ({ page }) => {
  await page.goto('/en/charts/');
  await waitForData(page);
  await expect(tile(page).locator('.cl-panel__title')).toHaveText(
    'Treatment arm × Best overall response · Patients',
  );
  await expect(tile(page).getByTestId('form-switch').locator('[aria-pressed=true]')).toHaveText(
    'Grouped',
  );
  expect(new URL(page.url()).search).toBe('');
  // a control and back to the default: the address is empty again
  await tile(page).getByRole('button', { name: 'Pie', exact: true }).click();
  await expect.poll(() => new URL(page.url()).search).toBe('?form=pie');
  await tile(page).getByRole('button', { name: 'Grouped', exact: true }).click();
  await expect.poll(() => new URL(page.url()).search).toBe('');
});

test('reload, Back / Forward and a language switch keep the chart', async ({ page }) => {
  await page.goto('/en/charts/');
  await waitForData(page);
  const b = builder(page);
  await b.getByTestId('builder-d2-clear').click();
  await pickDim(page, 1, 'ADSL.AGE');
  await expect.poll(async () => (await pageConfig(page)).d1?.field).toBe('ADSL.AGE');
  await b.getByTestId('builder-d1').getByTestId('builder-width').fill('10');
  await tile(page).getByRole('button', { name: 'Histogram', exact: true }).click();
  await expect.poll(async () => (await pageConfig(page)).form).toBe('histogram');
  const q = new URL(page.url()).search;
  expect(q).toContain('d1w=10');
  const nums = await tableNumbers(page);
  await page.reload();
  await waitForData(page);
  expect(new URL(page.url()).search).toBe(q);
  await expect(tile(page).getByTestId('form-switch').locator('[aria-pressed=true]')).toHaveText(
    'Histogram',
  );
  expect(await tableNumbers(page)).toEqual(nums);
  // Back: grouped, width 10; Back: width default; Forward twice: as before
  await page.goBack();
  await expect.poll(async () => (await pageConfig(page)).form).toBe('grouped');
  await expect(b.getByTestId('builder-width')).toHaveValue('10');
  await page.goBack();
  await expect(b.getByTestId('builder-width')).toHaveValue(String(widthOf('ADSL.AGE')));
  await page.goForward();
  await page.goForward();
  await expect.poll(() => new URL(page.url()).search).toBe(q);
  await expect(tile(page).getByTestId('form-switch').locator('[aria-pressed=true]')).toHaveText(
    'Histogram',
  );
  // another language: the same address, the same numbers
  await page.getByRole('link', { name: '中文' }).click();
  await page.waitForURL('**/zh/charts/**');
  expect(new URL(page.url()).search).toBe(q);
  await expect(tile(page).getByTestId('form-switch').locator('[aria-pressed=true]')).toHaveText(
    '直方图',
  );
  expect(await tableNumbers(page)).toEqual(nums);
});

test('Back right after a control (no reload): the chart before it', async ({ page }) => {
  await page.goto('/en/charts/');
  await waitForData(page);
  const pressed = tile(page).getByTestId('form-switch').locator('[aria-pressed=true]');
  await tile(page).getByRole('button', { name: 'Pie', exact: true }).click();
  await expect.poll(() => new URL(page.url()).search).toBe('?form=pie');
  await expect(pressed).toHaveText('Pie');
  await page.goBack();
  await expect.poll(() => new URL(page.url()).search).toBe('');
  await expect(pressed).toHaveText('Grouped');
  await page.goForward();
  await expect(pressed).toHaveText('Pie');
  // a checkbox, then Back
  const missing = builder(page).getByTestId('builder-d2-missing');
  await expect(missing).toBeChecked();
  await missing.uncheck();
  await expect.poll(() => new URL(page.url()).search).toContain('d2m=0');
  await page.goBack();
  await expect.poll(() => new URL(page.url()).search).toBe('?form=pie');
  await expect(missing).toBeChecked();
  await expect(pressed).toHaveText('Pie');
});

test('odd addresses fall back and the address stays as written', async ({ page }) => {
  for (const [q, d1] of [
    ['d1=NOPE&form=pie', 'ADSL.TRT01P'],
    ['src=XYZ&d1=ADSL.SEX&d1w=abc&o=diagonal', 'ADSL.SEX'],
    ['d1=ADSL.AGE&d1w=-5', 'ADSL.AGE'],
    ['src=ADSL&d1=ADTR.PCHG', 'ADSL.TRT01P'],
  ] as const) {
    await page.goto(`/en/charts/?${q}`);
    await waitForData(page);
    await expect(tile(page).locator('.cl-chart')).toBeVisible();
    await expect(tile(page).getByTestId('tile-error')).toHaveCount(0);
    expect(new URL(page.url()).search).toBe(`?${q}`);
    await expect(builder(page).getByTestId('builder-d1').getByTestId('x-field')).toHaveAttribute(
      'data-field',
      d1,
    );
  }
  // a width written wrong is the default width
  await page.goto('/en/charts/?d1=ADSL.AGE&d1w=-5');
  await waitForData(page);
  await expect(builder(page).getByTestId('builder-width')).toHaveValue(String(widthOf('ADSL.AGE')));
});

// ---------- run-time limits and the form switch ----------

test('a bin width too small: the error under the box, the last chart kept, no engine text', async ({
  page,
}) => {
  await page.goto('/en/charts/?d1=ADSL.AGE');
  await waitForData(page);
  const nums = await tableNumbers(page);
  const box = builder(page).getByTestId('builder-d1').getByTestId('builder-width');
  await box.fill('0.01');
  const err = builder(page).getByTestId('x-error');
  await expect(err).toHaveText(/Too many bins for these values/);
  await expect(box).toHaveAttribute('aria-invalid', 'true');
  expect(await box.getAttribute('aria-describedby')).toContain(await err.getAttribute('id'));
  await expect(tile(page).getByTestId('tile-error')).toHaveCount(0);
  expect(await tableNumbers(page)).toEqual(nums);
  await expect(tile(page).getByTestId('add-dashboard')).toHaveAttribute('aria-disabled', 'true');
  // text that is not a number: what to type, and the chart unchanged
  await box.fill('abc');
  await expect(
    builder(page).getByTestId('x-error').filter({ hasText: 'Enter a bin width above 0' }),
  ).toBeVisible();
  // opened as an address: no earlier chart, a sentence instead
  await page.goto('/en/charts/?d1=ADSL.AGE&d1w=0.01');
  await waitForData(page);
  await expect(page.getByTestId('builder-cannot')).toBeVisible();
  await expect(builder(page).getByTestId('x-error')).toHaveText(/Too many bins/);
  await expect(page.getByTestId('tile-error')).toHaveCount(0);
  await box.fill('5');
  await expect(tile(page).locator('.cl-chart')).toBeVisible();
});

test('too many cells: shown at dimension 2', async ({ page }) => {
  await page.goto('/en/charts/?d1=ADSL.USUBJID&d2=ADSL.RANDDT&d2i=week');
  await waitForData(page);
  const err = builder(page).getByTestId('builder-d2').getByTestId('x-error');
  await expect(err).toHaveText(/Too many categories to count together/);
  await expect(builder(page).getByTestId('builder-d2').getByTestId('x-field')).toHaveAttribute(
    'aria-invalid',
    'true',
  );
  await expect(page.getByTestId('tile-error')).toHaveCount(0);
});

test('unavailable forms: visible, marked, with the reason; a forced fallback is read out', async ({
  page,
}) => {
  await page.goto('/en/charts/?form=pie');
  await waitForData(page);
  const fs = tile(page).getByTestId('form-switch');
  const hist = fs.locator('button[data-form=histogram]');
  await expect(hist).toHaveAttribute('aria-disabled', 'true');
  const why = await hist.getAttribute('aria-describedby');
  await expect(page.locator(`[id="${why}"]`)).toHaveText(
    'A histogram needs a number as the only dimension.',
  );
  // it stays in the same control, in the lighter ink only: no strike-through, no dashed box
  // (D71 B-4); an available one keeps the normal ink
  const look = (l: Locator) =>
    l.evaluate((el) => {
      const cs = getComputedStyle(el);
      return [cs.textDecorationLine, cs.outlineStyle, cs.color];
    });
  const ink3 = await page.evaluate(() => {
    const probe = document.createElement('span');
    probe.style.color = 'var(--cl-ink-3)';
    document.body.append(probe);
    const c = getComputedStyle(probe).color;
    probe.remove();
    return c;
  });
  expect(await look(hist)).toEqual(['none', 'none', ink3]);
  const grouped = await look(fs.locator('button[data-form=grouped]'));
  expect(grouped.slice(0, 2)).toEqual(['none', 'none']);
  expect(grouped[2]).not.toBe(ink3);
  await expect(hist.locator('xpath=..')).toHaveAttribute('data-testid', 'form-switch');
  // hover and keyboard focus say why, on the line under the switch
  await hist.hover();
  await expect(tile(page).getByTestId('form-why')).toContainText('Histogram: A histogram needs');
  await page.mouse.move(0, 0);
  await expect(tile(page).getByTestId('form-why')).toHaveText('');
  await hist.focus();
  await expect(tile(page).getByTestId('form-why')).toContainText('Histogram: A histogram needs');
  await hist.dispatchEvent('click');
  await expect(fs.locator('[aria-pressed=true]')).toHaveText('Pie');
  // hiding the missing bucket of the slices makes the pie unavailable: grouped bars, said once
  await builder(page).getByTestId('builder-d2-missing').uncheck();
  await expect(fs.locator('[aria-pressed=true]')).toHaveText('Grouped');
  await expect(page.getByTestId('builder-live')).toHaveText(
    /^Pie cannot show this chart; it is now Grouped\. .* · Patients, Grouped, 467 patients\.$/,
    { timeout: 5_000 },
  );
  await expect(fs.locator('button[data-form=pie]')).toHaveAttribute('aria-disabled', 'true');
});

test('opened by address, nothing is read out; a change is read out once, 600 ms later', async ({
  page,
}) => {
  await page.goto('/en/charts/?d1=ADSL.SEX');
  await waitForData(page);
  await page.waitForTimeout(900);
  await expect(page.getByTestId('builder-live')).toHaveText('');
  await tile(page).getByRole('button', { name: 'Pie', exact: true }).click();
  await page.waitForTimeout(300);
  await expect(page.getByTestId('builder-live')).toHaveText('');
  await expect(page.getByTestId('builder-live')).toHaveText('Sex · Patients, Pie, 467 patients.');
});

test('an Inspector edit: the notice with Restore, and "Add to dashboard" says why it is off', async ({
  page,
}) => {
  await page.goto('/en/charts/');
  await waitForData(page);
  await tile(page).getByTestId('tile-inspect').click();
  const editor = page.getByTestId('request-editor');
  await editor.fill(
    JSON.stringify({
      v: 1,
      type: 'aggregate',
      source: 'ADSL',
      by: [{ field: 'ADSL.SEX', empty: false }],
      metric: { count: 'subjects' },
    }),
  );
  await page.getByTestId('request-run').click();
  await expect(builder(page).getByTestId('builder-edited')).toBeVisible();
  const add = tile(page).getByTestId('add-dashboard');
  await expect(add).toHaveAttribute('aria-disabled', 'true');
  await expect(tile(page).getByTestId('add-dashboard-why')).toHaveText(
    /Restore it in the inspector first/,
  );
  await builder(page)
    .getByTestId('builder-edited')
    .getByRole('button', { name: 'Restore' })
    .click();
  await expect(builder(page).getByTestId('builder-edited')).toHaveCount(0);
  await expect(add).not.toHaveAttribute('aria-disabled', 'true');
  // a control replaces an edit, as before
  await page.getByTestId('request-editor').fill(
    JSON.stringify({
      v: 1,
      type: 'aggregate',
      source: 'ADSL',
      by: [{ field: 'ADSL.SEX', empty: false }],
      metric: { count: 'subjects' },
    }),
  );
  await page.getByTestId('request-run').click();
  await expect(builder(page).getByTestId('builder-edited')).toBeVisible();
  await tile(page).getByRole('button', { name: 'Pie', exact: true }).click();
  await expect(builder(page).getByTestId('builder-edited')).toHaveCount(0);
});

test('an Inspector edit does not outlive the page: back on Charts, the address draws', async ({
  page,
}) => {
  await page.goto('/en/charts/?d1=ADSL.SEX');
  await waitForData(page);
  await tile(page).getByTestId('tile-inspect').click();
  await page.getByTestId('request-editor').fill(
    JSON.stringify({
      v: 1,
      type: 'aggregate',
      source: 'ADSL',
      by: [{ field: 'ADSL.RACE', empty: false }],
      metric: { count: 'subjects' },
    }),
  );
  await page.getByTestId('request-run').click();
  await expect(builder(page).getByTestId('builder-edited')).toBeVisible();
  await page.keyboard.press('Escape');
  await page
    .getByRole('navigation', { name: 'Modules' })
    .getByRole('link', { name: 'Dashboard' })
    .click();
  await page.waitForURL('**/en/dashboard/');
  // back by the navigation (no reload: the views' store is the same)
  await page
    .getByRole('navigation', { name: 'Modules' })
    .getByRole('link', { name: 'Charts' })
    .click();
  await page.waitForURL('**/en/charts/');
  await expect(tile(page).locator('.cl-panel__title')).toHaveText(
    'Treatment arm × Best overall response · Patients',
  );
  await expect(builder(page).getByTestId('builder-edited')).toHaveCount(0);
  expect(await tableNumbers(page)).toEqual(expectation(configOfQuery('')).numbers);
});

// ---------- dashboard ----------

async function dashboardTiles(page: Page) {
  return page.getByTestId('dash-grid').locator('[data-testid^=view-dash-]');
}

test('add -> dashboard -> open in Charts -> remove -> undo; the same numbers on both pages', async ({
  page,
}) => {
  await page.goto('/en/charts/?d1=ADSL.ECOGBL&d2=ADSL.SEX&form=stacked');
  await waitForData(page);
  const nums = await tableNumbers(page);
  await tile(page).getByTestId('add-dashboard').click();
  await expect(tile(page).getByTestId('open-dashboard')).toBeFocused();
  await expect(tile(page).getByTestId('add-dashboard-done')).toContainText('On the dashboard');
  await expect(tile(page, 'charts-age').getByTestId('add-dashboard')).toBeVisible();
  await tile(page, 'charts-age').getByTestId('add-dashboard').click();
  await tile(page).getByTestId('open-dashboard').click();
  await page.waitForURL('**/en/dashboard/');
  const tiles = await dashboardTiles(page);
  await expect(tiles).toHaveCount(2);
  const first = tiles.nth(0);
  await expect(first.locator('.cl-panel__title')).toHaveText(
    'ECOG performance status × Sex · Patients',
  );
  const dashId = (await first.getAttribute('data-testid'))!.slice('view-'.length);
  expect(await tableNumbers(page, dashId)).toEqual(nums);
  await expect(first.locator('.cl-chart')).toBeVisible();
  // open in Charts: the builder is this chart
  await first.getByTestId('dash-open').click();
  await page.waitForURL('**/en/charts/**');
  expect(new URL(page.url()).searchParams.get('form')).toBe('stacked');
  expect(await tableNumbers(page)).toEqual(nums);
  await expect(tile(page).getByTestId('add-dashboard-done')).toBeVisible();
  await page
    .getByRole('navigation', { name: 'Modules' })
    .getByRole('link', { name: 'Dashboard' })
    .click();
  await page.waitForURL('**/en/dashboard/');
  // remove the first, undo: back at its place
  await (await dashboardTiles(page)).nth(0).getByTestId('dash-remove').click();
  await expect(await dashboardTiles(page)).toHaveCount(1);
  await expect(page.getByTestId('dash-undo')).toBeFocused();
  await expect(page.getByTestId('dash-status')).toContainText('Removed.');
  await page.getByTestId('dash-undo').click();
  await expect(await dashboardTiles(page)).toHaveCount(2);
  await expect((await dashboardTiles(page)).nth(0)).toHaveAttribute(
    'data-testid',
    `view-${dashId}`,
  );
  await expect((await dashboardTiles(page)).nth(0).getByTestId('dash-open')).toBeFocused();
  // the Charts page's age example is kept as itself (Step 43, triage 16.1): its own title
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('cl-dashboard')!));
  expect(stored.version).toBe(3);
  expect(stored.tiles.map((t: { view: string; draw?: unknown }) => t.draw ?? t.view)).toEqual([
    { form: 'stacked', orientation: 'v' },
    'age',
  ]);
  await expect((await dashboardTiles(page)).nth(1).locator('.cl-panel__title')).toHaveText(
    'Age at informed consent',
  );
});

test('undo lasts 10 s', async ({ page }) => {
  await page.clock.install();
  await page.goto('/en/charts/?d1=ADSL.SEX');
  await waitForData(page);
  await tile(page).getByTestId('add-dashboard').click();
  await page.goto('/en/dashboard/');
  await waitForData(page);
  await page.getByTestId('dash-remove').click();
  await expect(page.getByTestId('dash-undo')).toBeVisible();
  await page.clock.runFor(9_500);
  await expect(page.getByTestId('dash-undo')).toBeVisible();
  await page.clock.runFor(1_000);
  await expect(page.getByTestId('dash-undo')).toHaveCount(0);
  await expect(page.getByTestId('dash-empty')).toBeVisible();
});

test('a group applied elsewhere: the dashboard and the Charts page count it', async ({ page }) => {
  await page.goto('/en/charts/?d1=ADSL.SEX');
  await waitForData(page);
  await tile(page).getByTestId('add-dashboard').click();
  await page.evaluate(
    (g) =>
      (
        window as unknown as { cancerlens: { group: { set: (x: unknown) => boolean } } }
      ).cancerlens.group.set(g),
    RAS_WILD_LEFT,
  );
  await expect(page.getByTestId('group-current')).toHaveText('222');
  const want = expectation(configOfQuery('d1=ADSL.SEX'), RAS_WILD_LEFT).numbers;
  expect(await tableNumbers(page)).toEqual(want);
  await page
    .getByRole('navigation', { name: 'Modules' })
    .getByRole('link', { name: 'Dashboard' })
    .click();
  await page.waitForURL('**/en/dashboard/');
  const id = (await (await dashboardTiles(page)).nth(0).getAttribute('data-testid'))!.slice(5);
  expect(await tableNumbers(page, id)).toEqual(want);
  expect(want.reduce((a, b) => a + b, 0)).toBe(222);
});

test('the same chart is not added twice; a full dashboard says why', async ({ page }) => {
  const tiles = Array.from({ length: 24 }, (_, i) => ({
    id: `t${i}`,
    kind: 'aggregate',
    body: {
      v: 1,
      type: 'aggregate',
      source: 'ADSL',
      by: [{ field: 'ADSL.AGE', bins: { width: i + 1 } }],
      metric: { count: 'subjects' },
    },
    draw: { form: 'grouped', orientation: 'v' },
  }));
  await page.addInitScript(
    (v) => {
      if (!sessionStorage.getItem('seeded')) {
        localStorage.setItem('cl-dashboard', v);
        sessionStorage.setItem('seeded', '1');
      }
    },
    JSON.stringify({ version: 1, tiles }),
  );
  await page.goto('/en/charts/?d1=ADSL.AGE&d1w=3');
  await waitForData(page);
  await expect(tile(page).getByTestId('add-dashboard-done')).toBeVisible();
  await goClient(page, 'd1=ADSL.SEX');
  const add = tile(page).getByTestId('add-dashboard');
  await expect(add).toHaveAttribute('aria-disabled', 'true');
  await expect(tile(page).getByTestId('add-dashboard-why')).toHaveText(
    'The dashboard is full (24 charts): remove one there first.',
  );
  await add.dispatchEvent('click');
  expect(
    await page.evaluate(() => JSON.parse(localStorage.getItem('cl-dashboard')!).tiles.length),
  ).toBe(24);
});

test.describe('dashboard storage that fails', () => {
  test('a whole value that cannot be read: cleared, one sentence, the default preset', async ({
    page,
  }) => {
    await page.addInitScript(() =>
      localStorage.setItem('cl-dashboard', '{"version":1,"tiles":{}}'),
    );
    await page.goto('/en/dashboard/');
    await waitForData(page);
    await expect(page.getByTestId('dash-notice')).toHaveText(
      'The dashboard could not be read, so the default dashboard is shown.',
    );
    // Step 18: a value that cannot be read is no dashboard at all, so the default preset shows
    await expect(await dashboardTiles(page)).toHaveCount(DEFAULT_TILES);
    expect(await page.evaluate(() => localStorage.getItem('cl-dashboard'))).toBeNull();
  });

  test('single tiles that cannot be read: removed, the others kept', async ({ page }) => {
    const good = {
      id: 'a',
      kind: 'aggregate',
      body: {
        v: 1,
        type: 'aggregate',
        source: 'ADSL',
        by: [{ field: 'ADSL.SEX' }],
        metric: { count: 'subjects' },
      },
      draw: { form: 'pie', orientation: 'v' },
    };
    const bad = [
      { ...good, id: 'b', body: { ...good.body, where: {} } },
      { ...good, id: 'c', draw: { form: 'line', orientation: 'v' } },
      { ...good, id: 'a' },
    ];
    await page.addInitScript(
      (v) => localStorage.setItem('cl-dashboard', v),
      JSON.stringify({ version: 1, tiles: [good, ...bad] }),
    );
    await page.goto('/en/dashboard/');
    await waitForData(page);
    await expect(page.getByTestId('dash-notice')).toHaveText(
      '3 charts could not be read and were removed.',
    );
    await expect(await dashboardTiles(page)).toHaveCount(1);
    expect(
      await page.evaluate(() => JSON.parse(localStorage.getItem('cl-dashboard')!).tiles.length),
    ).toBe(1);
  });

  test('storage that cannot be read at all: the dashboard says so, adding is off', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      Object.defineProperty(window, 'localStorage', {
        get: () => {
          throw new Error('SecurityError');
        },
      });
    });
    await page.goto('/en/dashboard/');
    await waitForData(page);
    await expect(page.getByTestId('dash-notice')).toContainText(
      'does not let the site keep anything',
    );
    await page.goto('/en/charts/');
    await waitForData(page);
    await expect(tile(page).getByTestId('add-dashboard')).toHaveAttribute('aria-disabled', 'true');
    await expect(tile(page).getByTestId('add-dashboard-why')).toContainText('cannot be used');
  });

  test('storage full or not writable: the add fails with one sentence, nothing changes', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      const orig = Storage.prototype.setItem;
      Storage.prototype.setItem = function (k: string, v: string) {
        if (k === 'cl-dashboard') {
          const e = new Error('full');
          e.name = 'QuotaExceededError';
          throw e;
        }
        return orig.call(this, k, v);
      };
    });
    await page.goto('/en/charts/');
    await waitForData(page);
    await tile(page).getByTestId('add-dashboard').click();
    await expect(tile(page).getByTestId('add-dashboard-msg')).toHaveText(
      'The browser’s storage is full, so the chart was not added.',
    );
    await expect(tile(page).getByTestId('add-dashboard')).toBeVisible();
  });

  test('another tab adds a chart: this tab reads it again', async ({ browser }) => {
    const ctx = await browser.newContext();
    const a = await ctx.newPage();
    const b = await ctx.newPage();
    // (a new context: nothing stored, so both tabs start from the default preset)
    await a.goto('/en/dashboard/');
    await waitForData(a);
    await expect(a.getByTestId('dash-grid').locator('[data-testid^=view-dash-]')).toHaveCount(
      DEFAULT_TILES,
    );
    await b.goto('/en/charts/?d1=ADSL.SEX');
    await waitForData(b);
    await b.getByTestId(`view-${ID}`).getByTestId('add-dashboard').click();
    await expect(a.getByTestId('dash-grid').locator('[data-testid^=view-dash-]')).toHaveCount(
      DEFAULT_TILES + 1,
    );
    await ctx.close();
  });
});

// ---------- first paint ----------

async function slow(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 6 });
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', {
    offline: false,
    latency: 150,
    downloadThroughput: 400_000,
    uploadThroughput: 200_000,
  });
}

test('opened with an address: the default chart never appears, not even for a frame', async ({
  page,
}) => {
  test.setTimeout(90_000);
  await slow(page);
  await page.addInitScript(() => {
    const seen = ((window as unknown as { __seen: string[] }).__seen = [] as string[]);
    const look = () => {
      const t = document.querySelector('[data-testid=view-charts-arm-bor] .cl-panel__title');
      if (t) seen.push(t.textContent ?? '');
      const live = document.querySelector('[data-testid=builder-live]');
      if (live?.textContent) seen.push(`live:${live.textContent}`);
      requestAnimationFrame(look);
    };
    new MutationObserver(look).observe(document, {
      subtree: true,
      childList: true,
      characterData: true,
    });
    requestAnimationFrame(look);
  });
  await page.goto('/en/charts/?d1=ADSL.SEX&form=pie');
  await waitForData(page);
  await expect(tile(page).locator('.cl-chart')).toBeVisible();
  const seen = await page.evaluate(() => (window as unknown as { __seen: string[] }).__seen);
  expect(seen.length).toBeGreaterThan(5);
  expect(new Set(seen)).toEqual(new Set(['Sex · Patients']));
});

test('a default width in the address: no request with another width is ever run', async ({
  page,
}) => {
  test.setTimeout(90_000);
  await slow(page);
  await page.addInitScript(() => {
    const w = window as unknown as { __alerts: number };
    w.__alerts = 0;
    // every node ever added, even one removed again before the next paint
    const sel = '[data-testid=tile-error], [data-testid=builder-note]';
    new MutationObserver((records) => {
      for (const r of records)
        for (const n of r.addedNodes)
          if (n instanceof Element && (n.matches(sel) || n.querySelector(sel))) w.__alerts++;
    }).observe(document, { subtree: true, childList: true });
  });
  // a width of 1 day would be over 10,000 cells (685 days × 39 terms)
  await page.goto('/en/charts/?src=ADAE&d1=ADAE.ASTDY&d2=ADAE.AEDECOD');
  await waitForData(page);
  await expect(tile(page).locator('.cl-chart')).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { __alerts: number }).__alerts)).toBe(0);
  await expect(builder(page).getByTestId('builder-width')).toHaveValue(
    String(widthOf('ADAE.ASTDY')),
  );
});

test('a dashboard with tiles: the empty state never appears while it is read', async ({ page }) => {
  test.setTimeout(90_000);
  await slow(page);
  await page.addInitScript(() => {
    localStorage.setItem(
      'cl-dashboard',
      JSON.stringify({
        version: 1,
        tiles: [
          {
            id: 'a',
            kind: 'aggregate',
            body: {
              v: 1,
              type: 'aggregate',
              source: 'ADSL',
              by: [{ field: 'ADSL.SEX' }],
              metric: { count: 'subjects' },
            },
            draw: { form: 'pie', orientation: 'v' },
          },
        ],
      }),
    );
    const w = window as unknown as { __empty: number; __frames: number };
    w.__empty = 0;
    w.__frames = 0;
    const look = () => {
      w.__frames++;
      if (document.querySelector('[data-testid=dash-empty]')) w.__empty++;
      requestAnimationFrame(look);
    };
    new MutationObserver(
      () => document.querySelector('[data-testid=dash-empty]') && w.__empty++,
    ).observe(document, { subtree: true, childList: true });
    requestAnimationFrame(look);
  });
  await page.goto('/en/dashboard/');
  await waitForData(page);
  await expect(page.locator('[data-testid^=view-dash-] .cl-chart')).toBeVisible();
  const r = await page.evaluate(() => {
    const w = window as unknown as { __empty: number; __frames: number };
    return { __empty: w.__empty, __frames: w.__frames };
  });
  expect(r.__frames).toBeGreaterThan(5);
  expect(r.__empty).toBe(0);
});

// ---------- layout ----------

/** Every control and button of the builder inside the visible rectangle of its container. */
async function outside(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const bad: string[] = [];
    const root = document.querySelector('[data-testid=view-charts-arm-bor]')!;
    const els = root.querySelectorAll<HTMLElement>(
      '.cl-build button, .cl-build select, .cl-build input, .cl-build label, .cl-build__forms button, [data-testid=add-dashboard], [data-testid=as-table]',
    );
    for (const el of els) {
      const r = el.getBoundingClientRect();
      if (!r.width) continue;
      // the nearest element that clips or the tile
      let box: HTMLElement | null = el.parentElement;
      while (
        box &&
        box !== root &&
        getComputedStyle(box).overflowX === 'visible' &&
        getComputedStyle(box).overflowY === 'visible'
      )
        box = box.parentElement;
      const c = (box ?? root).getBoundingClientRect();
      const tl = root.getBoundingClientRect();
      for (const [inner, outer, name] of [
        [r, c, 'container'],
        [r, tl, 'tile'],
      ] as const)
        if (
          inner.left < outer.left - 1 ||
          inner.right > outer.right + 1 ||
          inner.top < outer.top - 1 ||
          inner.bottom > outer.bottom + 1
        )
          bad.push(
            `${name}: ${el.tagName} ${el.textContent?.slice(0, 30)} ${JSON.stringify([Math.round(inner.left), Math.round(inner.right)])} in ${JSON.stringify([Math.round(outer.left), Math.round(outer.right)])}`,
          );
      if (parseFloat(getComputedStyle(el).fontSize) < 12)
        bad.push(`font ${el.tagName} ${el.textContent}`);
    }
    if (document.documentElement.scrollWidth > window.innerWidth)
      bad.push(`page ${document.documentElement.scrollWidth}`);
    return bad;
  });
}

for (const width of [375, 768, 1024, 1440])
  test(`layout at ${width}: every control inside its container, three languages, no page overflow`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    for (const locale of LOCALES) {
      // the widest state: two dimensions with options, a summary field, a date and a number
      await page.goto(
        `/${locale}/charts/?src=ADTR&d1=ADTR.ADT&d1i=quarter&d2=ADTR.PCHG&d2w=20&d2m=0&m=summary&mf=ADTR.PCHGNAD&o=h`,
      );
      await waitForData(page);
      await expect(tile(page).locator('.cl-chart')).toBeVisible();
      expect(await outside(page), `${locale} ${width}`).toEqual([]);
      await goClient(page, 'd1=ADSL.AGE&d1w=0.01');
      await expect(builder(page).getByTestId('x-error')).toBeVisible();
      expect(await outside(page), `${locale} ${width} error`).toEqual([]);
    }
  });

for (const width of [375, 768, 1024, 1440])
  test(`dashboard and add bars at ${width}: the ⓘ beside the title, the actions apart from the caption`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(() => {
      const t = (id: string, by: unknown[], form: string) => ({
        id,
        kind: 'aggregate',
        body: { v: 1, type: 'aggregate', source: 'ADSL', by, metric: { count: 'subjects' } },
        draw: { form, orientation: 'v' },
      });
      localStorage.setItem(
        'cl-dashboard',
        JSON.stringify({
          version: 1,
          tiles: [t('a', [{ field: 'ADSL.STAGEDX' }, { field: 'ADSL.SEX' }], 'stacked100')],
        }),
      );
    });
    const check = () =>
      page.evaluate(() =>
        [...document.querySelectorAll<HTMLElement>('.cl-tile')].flatMap((tile) => {
          const bad: string[] = [];
          const h2 = tile.querySelector('.cl-panel__title')!.getBoundingClientRect();
          const info = tile.querySelector('[data-testid=tile-method]')!.getBoundingClientRect();
          // the ⓘ sits on the title's first line, not on a line of its own
          if (info.top > h2.top + 8) bad.push(`ⓘ below the title (${info.top} > ${h2.top})`);
          const tools = tile.querySelector('.cl-tile__tools')!.getBoundingClientRect();
          const cap = tile.querySelector('.cl-panel__cap')!.getBoundingClientRect();
          if (cap.top - tools.bottom < 8 && cap.top > tools.top)
            bad.push(`caption ${Math.round(cap.top - tools.bottom)} px under the actions`);
          if (tools.right > tile.getBoundingClientRect().right + 1)
            bad.push('actions out of the tile');
          return bad.map((b) => `${tile.dataset['testid']}: ${b}`);
        }),
      );
    for (const locale of LOCALES) {
      await page.goto(`/${locale}/dashboard/`);
      await waitForData(page);
      await expect(page.locator('[data-testid^=view-dash-] .cl-chart')).toBeVisible();
      expect(await check(), `${locale} dashboard ${width}`).toEqual([]);
      await page.goto(`/${locale}/charts/`);
      await waitForData(page);
      expect(await check(), `${locale} charts ${width}`).toEqual([]);
    }
  });

// ---------- keyboard ----------

async function tabTo(page: Page, target: Locator, max = 60) {
  for (let i = 0; i < max; i++) {
    if (await target.evaluate((el) => el === document.activeElement).catch(() => false)) return;
    await page.keyboard.press('Tab');
  }
  throw new Error(`not reached with Tab: at ${await focused(page)}`);
}
const focused = (page: Page) =>
  page.evaluate(() => {
    const a = document.activeElement as HTMLElement | null;
    return a
      ? `${a.tagName.toLowerCase()}${a.dataset['testid'] ? `[${a.dataset['testid']}]` : ''} ${(a.getAttribute('aria-label') ?? a.textContent ?? '').trim().slice(0, 40)}`
      : 'none';
  });

test('the keyboard alone: source, dimensions, width, form, add, dashboard, back, remove, undo', async ({
  page,
}) => {
  test.setTimeout(90_000);
  const log: string[] = [];
  await page.goto('/en/charts/');
  await waitForData(page);
  const b = builder(page);
  // 1 source: ADAE (type-ahead on the list)
  await tabTo(page, b.getByTestId('builder-source'));
  await page.keyboard.type('Adverse');
  await expect.poll(async () => (await pageConfig(page)).source).toBe('ADAE');
  log.push(`source -> ${await focused(page)}`);
  // 2 metric: records
  await tabTo(page, b.getByTestId('builder-metric'));
  await page.keyboard.type('Number of r');
  await expect.poll(async () => (await pageConfig(page)).metric).toEqual({ count: 'records' });
  log.push(`metric -> ${await focused(page)}`);
  // 3 dimension 1: Analysis Start Relative Day
  await tabTo(page, b.getByTestId('builder-d1').getByTestId('x-field'));
  await page.keyboard.press('Enter');
  await page.keyboard.type('ASTDY');
  await page.keyboard.press('Enter');
  // at once, no waiting: the pick hands the focus to the button before it writes the address
  expect(await focused(page)).toMatch(/^button\[x-field\] /);
  await expect.poll(async () => (await pageConfig(page)).d1?.field).toBe('ADAE.ASTDY');
  expect(await focused(page)).toMatch(/^button\[x-field\] /);
  await expect(page.getByTestId('x-picker')).toHaveCount(0);
  log.push(`dimension 1 -> ${await focused(page)}`);
  // 4 width
  await tabTo(page, b.getByTestId('builder-width'));
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('50');
  await expect.poll(async () => (await pageConfig(page)).d1?.width).toBe(50);
  log.push(`width -> ${await focused(page)}`);
  expect(await focused(page)).toContain('builder-width');
  // 5 dimension 2: arm
  await tabTo(page, b.getByTestId('builder-d2').getByTestId('x-field'));
  await page.keyboard.press('Enter');
  await page.keyboard.type('TRT01A');
  await page.keyboard.press('Enter');
  expect(await focused(page)).toMatch(/^button\[x-field\] /);
  await expect.poll(async () => (await pageConfig(page)).d2?.field).toBe('ADSL.TRT01A');
  expect(await focused(page)).toMatch(/^button\[x-field\] /);
  await expect(page.getByTestId('x-picker')).toHaveCount(0);
  log.push(`dimension 2 -> ${await focused(page)}`);
  // 6 form: stacked
  await tabTo(page, tile(page).getByTestId('form-switch').locator('button[data-form=stacked]'));
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await pageConfig(page)).form).toBe('stacked');
  log.push(`form -> ${await focused(page)}`);
  // 7 add to the dashboard: the focus goes to "Open dashboard"
  await tabTo(page, tile(page).getByTestId('add-dashboard'));
  await page.keyboard.press('Enter');
  await expect(tile(page).getByTestId('open-dashboard')).toBeFocused();
  log.push(`add -> ${await focused(page)}`);
  // 8 open the dashboard
  await page.keyboard.press('Enter');
  await page.waitForURL('**/en/dashboard/');
  await waitForData(page);
  log.push(`open dashboard -> ${await focused(page)}`);
  // 9 open in Charts
  const t0 = (await dashboardTiles(page)).nth(0);
  await tabTo(page, t0.getByTestId('dash-open'));
  await page.keyboard.press('Enter');
  await page.waitForURL('**/en/charts/**');
  await expect.poll(async () => (await pageConfig(page)).form).toBe('stacked');
  log.push(`open in Charts -> ${await focused(page)}`);
  // back to the dashboard by the navigation
  await tabTo(
    page,
    page.getByRole('navigation', { name: 'Modules' }).getByRole('link', { name: 'Dashboard' }),
  );
  await page.keyboard.press('Enter');
  await page.waitForURL('**/en/dashboard/');
  // 10 remove: the focus goes to Undo
  await tabTo(page, (await dashboardTiles(page)).nth(0).getByTestId('dash-remove'));
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('dash-undo')).toBeFocused();
  log.push(`remove -> ${await focused(page)}`);
  // 11 undo: the focus goes to the tile, back at its place
  await page.keyboard.press('Enter');
  await expect((await dashboardTiles(page)).nth(0).getByTestId('dash-open')).toBeFocused();
  log.push(`undo -> ${await focused(page)}`);
  console.log(`KEYBOARD\n${log.join('\n')}`);
  expect(log.every((l) => !l.endsWith('-> body '))).toBe(true);
});

test('the dashboard counts in three languages; titles follow the language', async ({ page }) => {
  await page.goto('/en/charts/?d1=ADSL.SEX&m=summary&mf=ADSL.AGE');
  await waitForData(page);
  await tile(page).getByTestId('add-dashboard').click();
  for (const [locale, title] of [
    ['ja', '性別 · 年齢の中央値と範囲'],
    ['zh', '性别 · 年龄的中位数与范围'],
  ] as const) {
    await page.goto(`/${locale}/dashboard/`);
    await waitForData(page);
    await expect(page.locator('[data-testid^=view-dash-] .cl-panel__title')).toHaveText(title);
    expect(int(await page.getByTestId('group-current').textContent())).toBe(467);
  }
});

// ---------- fix round 1 ----------

const nav = (page: Page, name: string) =>
  page.getByRole('navigation', { name: 'Modules' }).getByRole('link', { name, exact: true });
const activeTestId = (page: Page) =>
  page.evaluate(() => {
    const a = document.activeElement as HTMLElement | null;
    return a === document.body ? 'BODY' : (a?.dataset['testid'] ?? a?.tagName ?? 'none');
  });

test('M1: after a change, the navigation link to Charts is the default chart again', async ({
  page,
}) => {
  await page.goto('/en/charts/');
  await waitForData(page);
  const b = builder(page);
  // a list
  await b.getByTestId('builder-source').selectOption('ADAE');
  await expect.poll(() => new URL(page.url()).search).toBe('?src=ADAE');
  await nav(page, 'Charts').click();
  await expect.poll(() => new URL(page.url()).search).toBe('');
  await expect(b.getByTestId('builder-source')).toHaveValue('ADSL');
  await expect(tile(page).locator('.cl-panel__title')).toHaveText(
    'Treatment arm × Best overall response · Patients',
  );
  // a checkbox
  const missing = b.getByTestId('builder-d2-missing');
  await missing.uncheck();
  await expect.poll(() => new URL(page.url()).search).toContain('d2m=0');
  await nav(page, 'Charts').click();
  await expect.poll(() => new URL(page.url()).search).toBe('');
  await expect(missing).toBeChecked();
  expect(sameConfig(await pageConfig(page), configOfQuery(''))).toBe(true);
});

test('M2: a dashboard tile the current group cannot count says so in words, three languages', async ({
  page,
}) => {
  const small = {
    v: 1,
    population: 'ITT',
    where: {
      and: [
        { field: 'ADSL.SEX', op: 'in', value: ['F'] },
        { field: 'ADSL.STAGEDX', op: 'in', value: ['I'] },
      ],
    },
  };
  await page.goto('/en/charts/');
  await waitForData(page);
  await page.evaluate(
    (g) =>
      (
        window as unknown as { cancerlens: { group: { set: (x: unknown) => boolean } } }
      ).cancerlens.group.set(g),
    small,
  );
  await goClient(page, 'd1=ADSL.USUBJID&d2=ADSL.RANDDT&d2i=week');
  await expect(tile(page).locator('.cl-chart')).toBeVisible();
  await tile(page).getByTestId('add-dashboard').click();
  await expect(tile(page).getByTestId('open-dashboard')).toBeVisible();
  await page.evaluate(() =>
    (
      window as unknown as { cancerlens: { group: { reset: () => void } } }
    ).cancerlens.group.reset(),
  );
  for (const [l, text] of [
    ['en', 'This chart cannot be counted for the current group.'],
    ['ja', 'このチャートは現在のグループでは集計できません。'],
    ['zh', '这张图在当前组下无法计数。'],
  ] as const) {
    await page.goto(`/${l}/dashboard/`);
    await waitForData(page);
    await expect(page.getByTestId('dash-cannot')).toContainText(text);
    await expect(page.getByTestId('tile-error')).toHaveCount(0);
    await expect(page.locator('main')).not.toContainText('TOO_MANY_BUCKETS');
    await expect(page.locator('main')).not.toContainText('cells; at most');
    await expect(page.getByTestId('dash-open')).toBeVisible();
  }
});

test('M2: a stored bin width the data cannot take is a tile that cannot be read', async ({
  page,
}) => {
  await page.addInitScript(() =>
    localStorage.setItem(
      'cl-dashboard',
      JSON.stringify({
        version: 1,
        tiles: [
          {
            id: 'w',
            kind: 'aggregate',
            body: {
              v: 1,
              type: 'aggregate',
              source: 'ADSL',
              by: [{ field: 'ADSL.AGE', bins: { width: 0.0001 } }],
              metric: { count: 'subjects' },
            },
            draw: { form: 'grouped', orientation: 'v' },
          },
        ],
      }),
    ),
  );
  await page.goto('/en/dashboard/');
  await waitForData(page);
  await expect(page.getByTestId('dash-notice')).toHaveText(
    '1 chart could not be read and was removed.',
  );
  await expect(page.getByTestId('dash-empty')).toBeVisible();
  await expect(page.getByTestId('tile-error')).toHaveCount(0);
});

test('M2: any tile says the two limits of the data in words (the Inspector, too)', async ({
  page,
}) => {
  await page.goto('/ja/charts/');
  await waitForData(page);
  await tile(page, 'charts-age').getByTestId('tile-inspect').click();
  await page.getByTestId('request-editor').fill(
    JSON.stringify({
      v: 1,
      type: 'aggregate',
      source: 'ADSL',
      by: [{ field: 'ADSL.AGE', bins: { width: 0.001 } }],
      metric: { count: 'subjects' },
    }),
  );
  await page.getByTestId('request-run').click();
  await expect(tile(page, 'charts-age').getByTestId('tile-limit')).toHaveText(
    /このリクエストは現在のグループでは集計できません/,
  );
  await expect(tile(page, 'charts-age').getByTestId('tile-error')).toHaveCount(0);
});

test('M3: a control that goes away hands the focus on (strict, no waiting)', async ({ page }) => {
  await page.goto('/en/charts/?d1=ADSL.SEX&d2=ADSL.RACE');
  await waitForData(page);
  const b = builder(page);
  // Remove dimension 2 -> its picker
  await b.getByTestId('builder-d2-clear').focus();
  await page.keyboard.press('Enter');
  expect(
    await page.evaluate(() => document.activeElement?.closest('[data-testid=builder-d2]') !== null),
  ).toBe(true);
  expect(await activeTestId(page)).toBe('x-field');
  // a summary: Remove dimension 1 -> its picker
  await goClient(page, 'd1=ADSL.SEX&m=summary&mf=ADSL.AGE');
  await b.getByTestId('builder-d1-clear').focus();
  await page.keyboard.press('Enter');
  expect(
    await page.evaluate(() => document.activeElement?.closest('[data-testid=builder-d1]') !== null),
  ).toBe(true);
  expect(await activeTestId(page)).toBe('x-field');
  // Restore (the Inspector's edit) -> the first control
  await tile(page).getByTestId('tile-inspect').click();
  await page.getByTestId('request-editor').fill(
    JSON.stringify({
      v: 1,
      type: 'aggregate',
      source: 'ADSL',
      by: [{ field: 'ADSL.SEX', empty: false }],
      metric: { count: 'subjects' },
    }),
  );
  await page.getByTestId('request-run').click();
  await b.getByTestId('builder-restore').focus();
  await page.keyboard.press('Enter');
  expect(await activeTestId(page)).toBe('builder-source');
});

test('M3: Undo runs out while it has the focus: the status line takes it', async ({ page }) => {
  await page.clock.install();
  await page.goto('/en/charts/?d1=ADSL.SEX');
  await waitForData(page);
  await tile(page).getByTestId('add-dashboard').click();
  await page.goto('/en/dashboard/');
  await waitForData(page);
  await page.getByTestId('dash-remove').click();
  await expect(page.getByTestId('dash-undo')).toBeFocused();
  await page.clock.runFor(10_500);
  await expect(page.getByTestId('dash-undo')).toHaveCount(0);
  expect(await activeTestId(page)).toBe('dash-status');
});

test('M3: the builder swaps its tile for the note and back: the focused box keeps the focus', async ({
  page,
}) => {
  await page.goto('/en/charts/?d1=ADSL.AGE&d1w=0.01');
  await waitForData(page);
  await expect(page.getByTestId('builder-note')).toBeVisible();
  const box = builder(page).getByTestId('builder-width');
  await box.focus();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('5');
  await expect(tile(page).locator('.cl-chart')).toBeVisible();
  expect(await activeTestId(page)).toBe('builder-width');
});

for (const [name, raw, sentence] of [
  ['a whole value', '{', 'The dashboard could not be read, so the default dashboard is shown.'],
  [
    'single tiles',
    JSON.stringify({
      version: 1,
      tiles: [
        {
          id: 'a',
          kind: 'aggregate',
          body: {
            v: 1,
            type: 'aggregate',
            source: 'ADSL',
            by: [{ field: 'ADSL.SEX' }],
            metric: { count: 'subjects' },
          },
          draw: { form: 'pie', orientation: 'v' },
        },
        // a chart of a known kind that is not valid (another kind is kept unread, Step 43)
        { id: 'b', kind: 'aggregate', body: {}, draw: {} },
      ],
    }),
    '1 chart could not be read and was removed.',
  ],
] as const)
  test(`M5: ${name} that cannot be read, Charts first: the dashboard still says so; adding says so too`, async ({
    page,
  }) => {
    await page.addInitScript((v) => {
      if (!sessionStorage.getItem('seeded')) {
        localStorage.setItem('cl-dashboard', v);
        sessionStorage.setItem('seeded', '1');
      }
    }, raw);
    await page.goto('/en/charts/');
    await waitForData(page);
    // the Charts page only reads: the stored value is as it was
    expect(await page.evaluate(() => localStorage.getItem('cl-dashboard'))).toBe(raw);
    await page.goto('/en/dashboard/');
    await waitForData(page);
    await expect(page.getByTestId('dash-notice')).toHaveText(sentence);
    // the same from Charts: adding cleans the value and says the same sentence beside the button
    await page.evaluate((v) => localStorage.setItem('cl-dashboard', v), raw);
    await page.goto('/en/charts/?d1=ADSL.RACE');
    await waitForData(page);
    await tile(page).getByTestId('add-dashboard').click();
    await expect(tile(page).getByTestId('add-dashboard-note')).toHaveText(sentence);
  });

test('U4: a control keeps the parameters that are not the builder’s', async ({ page }) => {
  await page.goto('/en/charts/?theme=dark');
  await waitForData(page);
  await tile(page).getByRole('button', { name: 'Pie', exact: true }).click();
  await expect.poll(() => new URL(page.url()).searchParams.get('form')).toBe('pie');
  expect(new URL(page.url()).searchParams.get('theme')).toBe('dark');
});

test('D3: another tab clears the storage (a storage event without a key): read again', async ({
  browser,
}) => {
  const ctx = await browser.newContext();
  const a = await ctx.newPage();
  await a.goto('/en/charts/?d1=ADSL.SEX');
  await waitForData(a);
  await a.getByTestId(`view-${ID}`).getByTestId('add-dashboard').click();
  await a.goto('/en/dashboard/');
  await waitForData(a);
  // (a new context: the first add stored the default preset with the chart)
  await expect(a.locator('[data-testid^=view-dash-]')).toHaveCount(DEFAULT_TILES + 1);
  const b = await ctx.newPage();
  await b.goto('/en/');
  await b.evaluate(() => localStorage.clear());
  // nothing stored any more: the default preset (Step 18)
  await expect(a.locator('[data-testid^=view-dash-]')).toHaveCount(DEFAULT_TILES);
  await ctx.close();
});

test('A6: "Add to dashboard" that cannot be used is described by its reason', async ({ page }) => {
  await page.goto('/en/charts/?d1=ADSL.AGE');
  await waitForData(page);
  await builder(page).getByTestId('builder-width').fill('0.01');
  const add = tile(page).getByTestId('add-dashboard');
  await expect(add).toHaveAttribute('aria-disabled', 'true');
  const id = await add.getAttribute('aria-describedby');
  expect(id).toBeTruthy();
  await expect(page.locator(`[id="${id}"]`)).toHaveText('Fix the option marked above first.');
});

test('O2: "Open in Charts" keeps the direction of a horizontal chart', async ({ page }) => {
  await page.goto('/en/charts/?d1=ADSL.RACE&o=h');
  await waitForData(page);
  await tile(page).getByTestId('add-dashboard').click();
  await page.goto('/en/dashboard/');
  await waitForData(page);
  await page.getByTestId('dash-open').click();
  await page.waitForURL('**/en/charts/**');
  expect(new URL(page.url()).searchParams.get('o')).toBe('h');
  await expect(tile(page).getByRole('button', { name: 'Horizontal' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
});

test('L2: a change of direction alone, or of the missing bucket alone, is read out', async ({
  page,
}) => {
  await page.goto('/en/charts/?d1=ADSL.SEX');
  await waitForData(page);
  // every change of what is read out, counted
  await page.evaluate(() => {
    const w = window as unknown as { __said: string[] };
    w.__said = [];
    const el = document.querySelector('[data-testid=builder-live]')!;
    new MutationObserver(() => w.__said.push(el.textContent ?? '')).observe(el, {
      subtree: true,
      childList: true,
      characterData: true,
    });
  });
  const said = () => page.evaluate(() => (window as unknown as { __said: string[] }).__said);
  const sentence = /^Sex · Patients, Grouped, 467 patients\.\u200b?$/;
  await tile(page).getByRole('button', { name: 'Horizontal' }).click();
  await expect.poll(async () => (await said()).length).toBe(1);
  expect((await said())[0]).toMatch(sentence);
  // the same sentence again: read out again
  await builder(page).getByTestId('builder-d1-missing').uncheck();
  await expect.poll(async () => (await said()).length).toBe(2);
  expect((await said())[1]).toMatch(sentence);
  expect((await said())[1]).not.toBe((await said())[0]);
});

test('L12: direction buttons of a form without one: visible, marked, with the reason', async ({
  page,
}) => {
  await page.goto('/en/charts/?form=pie');
  await waitForData(page);
  const h = tile(page).getByRole('button', { name: 'Horizontal' });
  await expect(h).toHaveAttribute('aria-disabled', 'true');

  const id = await h.getAttribute('aria-describedby');
  await expect(page.locator(`[id="${id}"]`)).toHaveText('Pie has no direction.');
  // marked by its lighter ink only (D71 B-4): no dashed box, no strike-through
  expect(
    await h.evaluate((el) => [
      getComputedStyle(el).outlineStyle,
      getComputedStyle(el).textDecorationLine,
    ]),
  ).toEqual(['none', 'none']);
  // not `disabled`: the keyboard reaches it and the reason is read
  expect(await h.getAttribute('disabled')).toBeNull();
  await h.focus();
  await expect(h).toBeFocused();
  await h.dispatchEvent('click');
  expect(new URL(page.url()).searchParams.get('o')).toBeNull();
});

test('L7: a module not fetched ahead is fetched on intent, and marked at once when clicked', async ({
  page,
}) => {
  await page.goto('/en/');
  await waitForData(page);
  const fetched = () =>
    page.evaluate(() =>
      performance
        .getEntriesByType('resource')
        .map((e) => new URL(e.name).pathname)
        .filter((p) => p.startsWith('/en/analysis/')),
    );
  expect(await fetched()).toEqual([]);
  await nav(page, 'Analysis').hover();
  await expect.poll(fetched).not.toEqual([]);
  // the click is answered at once, before the page is there
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', {
    offline: false,
    latency: 300,
    downloadThroughput: 200_000,
    uploadThroughput: 200_000,
  });
  const t0 = Date.now();
  await nav(page, 'Charts').click();
  await expect(nav(page, 'Charts')).toHaveAttribute('data-pending', 'true', { timeout: 500 });
  const marked = Date.now() - t0;
  await page.waitForURL('**/en/charts/');
  await expect(nav(page, 'Charts')).not.toHaveAttribute('data-pending', 'true');
  console.log(
    `L7 click to mark ${marked} ms; to the page ${Date.now() - t0} ms (300 ms latency, 1.6 Mbps)`,
  );
});

test('M4: a rate by two subject-level dimensions is over each combination (KVR · CR 11 / 11)', async ({
  page,
}) => {
  await page.goto('/en/charts/?src=ADAE');
  await waitForData(page);
  const want = expectation(configOfQuery('src=ADAE'));
  expect(await tableNumbers(page)).toEqual(want.numbers);
  await expect(tile(page).locator('.cl-chart')).toContainText(
    'Share of patients in the combination',
  );
  await tile(page).getByTestId('as-table').click();
  await expect(tile(page).getByTestId('tile-table')).toContainText(
    'KVR-3318: patients in the combination (denominator)',
  );
  await expect(tile(page).locator('.cl-panel__cap')).toContainText(
    'share of the patients in that combination of Treatment arm and Best overall response',
  );
});

test('fix 2: a dashboard tile is run with the current group, not the default one', async ({
  page,
}) => {
  // USUBJID × month of randomization: 468 × 20 cells in ITT (fits), 592 × 20 in SCREENED (does not)
  await page.goto('/en/charts/?d1=ADSL.USUBJID&d2=ADSL.RANDDT');
  await waitForData(page);
  // it counts in the default group (more than 600 cells: shown as a table)
  await expect(tile(page).getByTestId('tile-empty')).toBeVisible();
  await expect(builder(page).getByTestId('x-error')).toHaveCount(0);
  await tile(page).getByTestId('add-dashboard').click();
  await page.evaluate(
    (g) =>
      (
        window as unknown as { cancerlens: { group: { set: (x: unknown) => boolean } } }
      ).cancerlens.group.set(g),
    { v: 1, population: 'SCREENED', where: { and: [] } },
  );
  await page.goto('/en/dashboard/');
  await waitForData(page);
  await expect(page.getByTestId('dash-cannot')).toContainText(
    'This chart cannot be counted for the current group.',
  );
  await expect(page.getByTestId('tile-limit')).toHaveCount(0);
  await expect(page.getByTestId('tile-error')).toHaveCount(0);
});

test('fix 2: a navigation link opened elsewhere (a modifier, another button) leaves no pending mark', async ({
  page,
}) => {
  await page.goto('/en/');
  await waitForData(page);
  const link = nav(page, 'Analysis');
  for (const modifiers of [['ControlOrMeta'], ['Shift'], ['Alt']] as const) {
    await link.click({ modifiers: [...modifiers] }).catch(() => undefined);
    await page.waitForTimeout(200);
    await expect(link).not.toHaveAttribute('data-pending', 'true');
  }
  await link.click({ button: 'middle' }).catch(() => undefined);
  await page.waitForTimeout(200);
  await expect(link).not.toHaveAttribute('data-pending', 'true');
  expect(new URL(page.url()).pathname).toBe('/en/');
});

test('fix 3: a width that fits a small group but not all the data cannot be added, and the dashboard drops nothing', async ({
  page,
}) => {
  // 7 patients: 65 or over, female, stage II
  const small = {
    v: 1,
    population: 'ITT',
    where: {
      and: [
        { field: 'ADSL.AGE', op: 'between', value: { min: 65 } },
        { field: 'ADSL.SEX', op: 'in', value: ['F'] },
        { field: 'ADSL.STAGEDX', op: 'in', value: ['II'] },
      ],
    },
  };
  // a chart already on the dashboard, to see that nothing is dropped
  await page.goto('/en/charts/?d1=ADSL.SEX');
  await waitForData(page);
  await tile(page).getByTestId('add-dashboard').click();
  await expect(tile(page).getByTestId('open-dashboard')).toBeVisible();
  await page.evaluate(
    (g) =>
      (
        window as unknown as { cancerlens: { group: { set: (x: unknown) => boolean } } }
      ).cancerlens.group.set(g),
    small,
  );
  await expect(page.getByTestId('group-current')).toHaveText('7');
  await goClient(page, 'd1=ADSL.AGE&d1w=0.03');
  // drawn in this group, no error
  await expect(tile(page).getByTestId('tile-summary')).toContainText('7');
  await expect(builder(page).getByTestId('x-error')).toHaveCount(0);
  // but not kept: the reason beside the button, and a note under the box
  const add = tile(page).getByTestId('add-dashboard');
  await expect(add).toHaveAttribute('aria-disabled', 'true');
  const why = tile(page).getByTestId('add-dashboard-why');
  await expect(why).toBeVisible();
  await expect(why).toHaveText(/more than 1,000 bins over all the data/);
  expect(await add.getAttribute('aria-describedby')).toBe(await why.getAttribute('id'));
  const note = builder(page).getByTestId('builder-width-note');
  await expect(note).toBeVisible();
  expect(
    await builder(page).getByTestId('builder-width').getAttribute('aria-describedby'),
  ).toContain((await note.getAttribute('id'))!);
  await add.dispatchEvent('click');
  const stored = await page.evaluate(() => localStorage.getItem('cl-dashboard'));
  expect(JSON.parse(stored!).tiles).toHaveLength(1);
  // the dashboard keeps what it had and says nothing is wrong
  await page.goto('/en/dashboard/');
  await waitForData(page);
  await expect(page.locator('[data-testid^=view-dash-]')).toHaveCount(1);
  await expect(page.getByTestId('dash-notice')).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('cl-dashboard'))).toBe(stored);
});

test('fix 3: a pending mark is dropped after 15 s when the page never comes', async ({ page }) => {
  await page.clock.install();
  await page.goto('/en/');
  await waitForData(page);
  // the page's code never arrives: the navigation does not happen
  await page.route('**/en/analysis/**', () => undefined);
  const link = nav(page, 'Analysis');
  await link.click();
  await expect(link).toHaveAttribute('data-pending', 'true');
  await page.clock.runFor(14_000);
  await expect(link).toHaveAttribute('data-pending', 'true');
  await page.clock.runFor(1_500);
  await expect(link).not.toHaveAttribute('data-pending', 'true');
  await page.unrouteAll({ behavior: 'ignoreErrors' });
});

test('fix 3: a pending mark is dropped when the page is shown again from the browser cache', async ({
  page,
}) => {
  await page.goto('/en/');
  await waitForData(page);
  await page.route('**/en/analysis/**', () => undefined);
  const link = nav(page, 'Analysis');
  await link.click();
  await expect(link).toHaveAttribute('data-pending', 'true');
  await page.evaluate(() =>
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })),
  );
  await expect(link).not.toHaveAttribute('data-pending', 'true');
  await page.unrouteAll({ behavior: 'ignoreErrors' });
});

for (const locale of LOCALES)
  test(`fix 3b: at 375, the reason beside "Add to dashboard" sits close above the caption (${locale})`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 1000 });
    await page.goto(`/${locale}/charts/`);
    await waitForData(page);
    await page.evaluate(
      (g) =>
        (
          window as unknown as { cancerlens: { group: { set: (x: unknown) => boolean } } }
        ).cancerlens.group.set(g),
      {
        v: 1,
        population: 'ITT',
        where: {
          and: [
            { field: 'ADSL.AGE', op: 'between', value: { min: 65 } },
            { field: 'ADSL.SEX', op: 'in', value: ['F'] },
            { field: 'ADSL.STAGEDX', op: 'in', value: ['II'] },
          ],
        },
      },
    );
    await goClient(page, 'd1=ADSL.AGE&d1w=0.03');
    const why = tile(page).getByTestId('add-dashboard-why');
    await expect(why).toBeVisible();
    const gap = await page.evaluate(() => {
      const t = document.querySelector('[data-testid=view-charts-arm-bor]')!;
      const w = t.querySelector('[data-testid=add-dashboard-why]')!.getBoundingClientRect();
      const c = t.querySelector('.cl-panel__cap')!.getBoundingClientRect();
      const tile = t.getBoundingClientRect();
      const tools = t.querySelector('.cl-tile__tools')!.getBoundingClientRect();
      // the chart / table switch (in the title bar, D74) may take a line of its own under the
      // reason: then the reason sits close above it, and it close above the caption
      const s = t.querySelector('.cl-tile__tools > .cl-seg')!.getBoundingClientRect();
      const under = s.top >= w.bottom - 0.5;
      return {
        gap: (under ? s.top : c.top) - w.bottom,
        segGap: under ? c.top - s.bottom : 0,
        out: tools.right > tile.right + 1 || tools.left < tile.left - 1,
      };
    });
    expect(gap.segGap).toBeGreaterThanOrEqual(0);
    expect(gap.segGap).toBeLessThanOrEqual(24);
    expect(gap.gap).toBeGreaterThanOrEqual(0);
    expect(gap.gap).toBeLessThanOrEqual(24);
    expect(gap.out).toBe(false);
    // the box's label names the unit in the language shown
    const label = { en: 'Bin width (years)', ja: '階級の幅（歳）', zh: '组距（岁）' }[locale];
    await expect(builder(page).getByText(label, { exact: true })).toBeVisible();
  });

test('fix 4: the message of "Add to dashboard" belongs to its chart', async ({ page }) => {
  await page.goto('/en/charts/?d1=ADSL.SEX');
  await waitForData(page);
  await tile(page).getByTestId('add-dashboard').click();
  await expect(tile(page).getByTestId('add-dashboard-done')).toContainText(
    'Added to the dashboard.',
  );
  // another chart: no old message
  await goClient(page, 'd1=ADSL.RACE');
  await expect(tile(page).getByTestId('add-dashboard')).toBeVisible();
  await expect(tile(page).getByTestId('add-dashboard-msg')).toHaveText('');
  await expect(tile(page).getByTestId('add-dashboard-msg')).toBeHidden();
  // a failed write, then a chart that cannot be kept: only the reason
  await page.evaluate(() => {
    const orig = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k: string, v: string) {
      if (k === 'cl-dashboard') {
        const e = new Error('full');
        e.name = 'QuotaExceededError';
        throw e;
      }
      return orig.call(this, k, v);
    };
  });
  await tile(page).getByTestId('add-dashboard').click();
  await expect(tile(page).getByTestId('add-dashboard-msg')).toHaveText(
    'The browser’s storage is full, so the chart was not added.',
  );
  await goClient(page, 'd1=ADSL.AGE&d1w=0.01');
  await expect(tile(page).getByTestId('add-dashboard-why')).toHaveText(
    'Fix the option marked above first.',
  );
  await expect(tile(page).getByTestId('add-dashboard-msg')).toHaveText('');
});

test.describe('375 wide: the form switch wraps and every button takes its own taps (D71 C-5)', () => {
  test.use({ viewport: { width: 375, height: 740 } });
  test('each edge of each form button hits that button', async ({ page }) => {
    await page.goto('/en/charts/');
    await waitForData(page);
    const fs = tile(page).getByTestId('form-switch');
    await expect(fs.locator('button')).toHaveCount(7);
    const off = await fs.evaluate((sw) =>
      [...sw.querySelectorAll('button')].flatMap((b) => {
        b.scrollIntoView({ block: 'center' });
        const r = b.getBoundingClientRect();
        return (
          [
            [r.left + 1, r.top + r.height / 2],
            [r.right - 1, r.top + r.height / 2],
            [r.left + r.width / 2, r.top + 1],
            [r.left + r.width / 2, r.bottom - 1],
          ] as const
        )
          .filter(([x, y]) => {
            const hit = document.elementFromPoint(x, y);
            return !(hit === b || b.contains(hit));
          })
          .map(([x, y]) => `${b.textContent} @ ${Math.round(x)},${Math.round(y)}`);
      }),
    );
    expect(off).toEqual([]);
    // the switch does wrap at this width (rows 2 px apart)
    const tops = await fs
      .locator('button')
      .evaluateAll((bs) => bs.map((b) => Math.round(b.getBoundingClientRect().top)));
    expect(new Set(tops).size).toBeGreaterThan(1);
  });
});
