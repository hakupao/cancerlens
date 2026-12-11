import type { Page } from '@playwright/test';
import { expect, test, waitForData } from './fixtures';

/**
 * The dashboard's layout (Step 18), `pnpm e2e:analysis`: at 375 / 768 / 1024 / 1440 px × en / ja /
 * zh × light / dark, the default preset and a dashboard of every chart form at its minimum size
 * and every fixed view of the Analysis page at its minimum (part B) and every view of the cohort's
 * pages at its minimum (part C, Step 44b) (nothing scrolls inside them on
 * the grid) (the narrowest a reader can make it): every control and text inside its tile, on the grid the
 * chart's texts inside the chart, text at least 12 px, and on the grid whole-pixel tile heights and at least
 * 220 px for each chart, the handles inside their tiles, no sideways scroll of the page.
 */
test.describe.configure({ mode: 'parallel' });

const ARM = { field: 'ADSL.TRT01P', missing: false };
const s = (by: unknown[], source = 'ADSL', metric: unknown = { count: 'subjects' }) => ({
  v: 1,
  type: 'aggregate',
  source,
  by,
  metric,
});
const FORMS = (
  [
    ['g', s([ARM, { field: 'DERIVED.BOR' }]), 'grouped', 'v'],
    ['st', s([ARM, { field: 'ADSL.STAGEDX' }]), 'stacked', 'v'],
    ['s100', s([ARM, { field: 'ADSL.ECOGBL' }]), 'stacked100', 'v'],
    ['pie', s([ARM, { field: 'ADSL.REGION1' }]), 'pie', 'v'],
    ['hist', s([{ field: 'ADSL.AGE', bins: { width: 5 } }]), 'histogram', 'v'],
    ['line', s([{ field: 'ADSL.RANDDT', interval: 'month' }]), 'line', 'v'],
    ['range', s([ARM, { field: 'ADSL.SEX' }], 'ADSL', { summary: 'ADSL.AGE' }), 'range', 'v'],
    ['gh', s([{ field: 'ADAE.AEBODSYS' }, ARM], 'ADAE'), 'grouped', 'h'],
    [
      'rh',
      s([{ field: 'ADSL.REGION1' }, { field: 'ADSL.SEX' }], 'ADSL', { summary: 'ADSL.AGE' }),
      'range',
      'h',
    ],
    ['s100h', s([{ field: 'ADSL.STAGEDX' }, { field: 'DERIVED.BOR' }]), 'stacked100', 'h'],
  ] as const
).map(([id, body, form, orientation]) => ({
  id,
  kind: 'aggregate',
  body,
  draw: { form, orientation },
}));
/** Every form at the minimum size, two to a row. */
const SMALLEST = JSON.stringify({
  version: 2,
  tiles: FORMS,
  layout: FORMS.map((t, i) => ({
    id: t.id,
    x: (i % 2) * 3,
    y: Math.floor(i / 2) * 11,
    w: 3,
    h: 11,
  })),
});

/** Every fixed view of the Analysis page with every parameter, at its minimum size (part B). */
const V = (id: string, view: string, params: unknown, w: number, h: number) => ({
  t: { id, kind: 'view', view, params },
  w,
  h,
});
const VIEWS = [
  V('kmP', 'km', { ep: 'PFS' }, 4, 14),
  V('kmO', 'km', { ep: 'OS' }, 4, 14),
  V('foP', 'forest', { ep: 'PFS' }, 6, 26),
  V('foO', 'forest', { ep: 'OS' }, 6, 26),
  V('bbB', 'borbar', { cbor: false }, 3, 10),
  V('bbC', 'borbar', { cbor: true }, 3, 10),
  V('bfA', 'aebutterfly', { g3: false }, 6, 17),
  V('bf3', 'aebutterfly', { g3: true }, 6, 17),
];
let y = 0;
const SMALLEST_VIEWS = JSON.stringify({
  version: 2,
  tiles: VIEWS.map((v) => v.t),
  layout: VIEWS.map((v) => {
    const e = { id: v.t.id, x: 0, y, w: v.w, h: v.h };
    y += v.h;
    return e;
  }),
});

/** Every cohort view at its minimum size (Step 44b, part C), the KM curves and the cumulative
 * incidence split by the field whose notes run longest in Japanese (RECEPTOR, review M2). */
const C = (id: string, view: string, params: unknown, w: number, h: number) => ({
  t: { id, dataset: 'rwd', view, params },
  w,
  h,
});
const COHORT = [
  C('rwS', 'rwSurvival', {}, 5, 16),
  C('rwC', 'rwCancers', {}, 3, 10),
  C('rwY', 'rwYears', {}, 3, 12),
  C('rwH', 'rwCompleteness', {}, 4, 14),
  C('rwA', 'rwAge', {}, 3, 12),
  C('rwG', 'rwStage', {}, 3, 11),
  C('rwE', 'rwEcog', {}, 3, 12),
  C('rwM', 'rwMarkers', {}, 3, 14),
  C('rwT', 'rwTesting', {}, 3, 13),
  C('rwF', 'rwFlow', { cancer: 'NSCLC' }, 6, 15),
  C('rwK', 'rwKm', { ep: 'rwttnt', by: 'ADSL.RECEPTOR' }, 5, 17),
  C('rwI', 'rwCif', { by: 'ADSL.RECEPTOR', cause: 'death' }, 3, 21),
];
let yc = 0;
const SMALLEST_COHORT = JSON.stringify({
  version: 3,
  tiles: COHORT.map((v) => v.t),
  layout: COHORT.map((v) => {
    const e = { id: v.t.id, x: 0, y: yc, w: v.w, h: v.h };
    yc += v.h;
    return e;
  }),
});

const problems = (page: Page, grid: boolean) =>
  page.evaluate((grid) => {
    const out: string[] = [];
    const outside = (r: DOMRect, b: DOMRect, d = 0.5) =>
      r.left < b.left - d || r.right > b.right + d || r.top < b.top - d || r.bottom > b.bottom + d;
    if (document.documentElement.scrollWidth > innerWidth) out.push('page scrolls sideways');
    for (const t of document.querySelectorAll<HTMLElement>('[data-testid=dash-grid] section')) {
      const id = t.getAttribute('data-view') ?? t.getAttribute('data-testid');
      const box = (t.closest('[data-testid^=dash-cell-]') ?? t) as HTMLElement;
      const tb = box.getBoundingClientRect();
      // on the grid (a narrow page's column has the tiles' own heights, as before Step 18)
      if (grid && Math.abs(tb.height - Math.round(tb.height)) > 0.01)
        out.push(`${id} height ${tb.height}`);
      if (t.scrollHeight > t.clientHeight + 1) out.push(`${id} content taller than its tile`);
      // a fixed view at its minimum on the grid: nothing scrolls inside, up or sideways
      const body = t.querySelector<HTMLElement>('.cl-tile__body');
      const scroll = t.querySelector<HTMLElement>('.cl-tile__scroll');
      const fixed = /^dash-(km|fo|bb|bf|rw)/.test(id ?? '');
      if (grid && fixed && body && body.scrollHeight > body.clientHeight + 1)
        out.push(`${id} scrolls inside (${body.scrollHeight} > ${body.clientHeight})`);
      if (grid && scroll && scroll.scrollWidth > scroll.clientWidth + 1)
        out.push(`${id} scrolls sideways`);
      for (const e of t.querySelectorAll<HTMLElement>(
        'h2, p, button, a, .cl-legend li, .cl-chart, .cl-dash__resize',
      )) {
        if (e.closest('.cl-sr-only')) continue;
        const r = e.getBoundingClientRect();
        if (r.width === 0 && r.height === 0) continue;
        if (e.tagName !== 'svg' && parseFloat(getComputedStyle(e).fontSize) < 12)
          out.push(`${id} ${e.tagName} font`);
        // a KM or forest plot narrower than its layout scrolls sideways inside its tile below
        // 1024 px, as on the analysis page: the box that scrolls is what must be in the tile
        const sc = e.closest<HTMLElement>('.cl-tile__scroll');
        const r2 = sc && sc.scrollWidth > sc.clientWidth + 1 ? sc.getBoundingClientRect() : r;
        if (outside(r2, tb)) out.push(`${id} ${e.tagName}.${e.className} outside its tile`);
      }
      const corner = box.querySelector('.cl-dash__resize');
      if (grid && (!corner || outside(corner.getBoundingClientRect(), tb)))
        out.push(`${id} corner`);
      const grip = t.querySelector('[data-testid=dash-grip]');
      if (grid && !grip) out.push(`${id} no handle`);
      const chart = t.querySelector<HTMLElement>('.cl-chart');
      if (!chart) continue;
      const cr = chart.getBoundingClientRect();
      // the y-axis name sits 2 px over the chart's top edge on every page (inside the tile)
      for (const x of chart.querySelectorAll('text')) {
        const r = x.getBoundingClientRect();
        // (also on a narrow page: a horizontal bar chart's axis name is on a line of its own under
        // the ticks there since Step 22, D60 ④)
        if (r.width && outside(r, cr, 3)) out.push(`${id} "${x.textContent}" outside the chart`);
        if (parseFloat(getComputedStyle(x).fontSize) < 12) out.push(`${id} chart text < 12 px`);
      }
      // the response bar and the butterfly and forest plots have their own heights
      if (grid && cr.height < 220 && !/^dash-(bb|bf|fo)/.test(id ?? ''))
        out.push(`${id} chart ${cr.height} px`);
    }
    return out;
  }, grid);

for (const width of [375, 768, 1024, 1440])
  for (const mode of ['light', 'dark'] as const)
    test(`dashboard at ${width}, ${mode}: default preset and every form at its minimum, three languages`, async ({
      page,
    }) => {
      test.setTimeout(240_000);
      await page.emulateMedia({ colorScheme: mode });
      await page.setViewportSize({ width, height: 900 });
      for (const value of [null, SMALLEST, SMALLEST_VIEWS, SMALLEST_COHORT]) {
        await page.addInitScript(
          (v: { value: string | null }) => {
            if (v.value === null) localStorage.removeItem('cl-dashboard');
            else localStorage.setItem('cl-dashboard', v.value);
          },
          { value },
        );
        for (const locale of ['en', 'ja', 'zh']) {
          await page.goto(`/${locale}/dashboard/`);
          await waitForData(page);
          const n =
            value === null
              ? 5
              : value === SMALLEST
                ? FORMS.length
                : value === SMALLEST_VIEWS
                  ? VIEWS.length
                  : COHORT.length - 1; // the completeness matrix is a table
          await expect
            .poll(() => page.locator('[data-testid=dash-grid] .cl-chart[data-rendered]').count(), {
              timeout: 60_000,
            })
            .toBe(n);
          await page.waitForTimeout(300);
          const grid = width >= 1024;
          await expect(page.getByTestId('dash-grid')).toHaveAttribute(
            'data-mode',
            grid ? 'grid' : 'list',
          );
          expect(
            await problems(page, grid),
            `${locale} ${value === null ? 'default' : value === SMALLEST ? 'smallest' : value === SMALLEST_VIEWS ? 'views' : 'cohort'}`,
          ).toEqual([]);
        }
      }
    });
