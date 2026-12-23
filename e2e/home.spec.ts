import type { Page, Route } from '@playwright/test';
import { aeChoice } from '../src/ui/charts/build/ae.ts';
import { aeBody, FOLLOW_UP, TABLE1 } from '../src/ui/pages/requests.ts';
import { engine } from './engine';
import { expect, fetched, test, waitForData } from './fixtures';
import {
  aeGeometry,
  aeShapes,
  analysisAe,
  analysisNumbers,
  baselineCounts,
  CHART_CODE,
  homeAe,
  homeNumbers,
  homeReady,
  GROUPS,
  notWhole,
  rects,
  riskNumbers,
  setGroup,
  tile,
} from './home';

/**
 * The overview (Step 19a): the key results equal the Analysis page's, each tile's link opens its
 * module with the tile's state and the same numbers, the chart code arrives after the first paint
 * into frames of its final size, and a failed load says so with a retry. The combinations
 * (groups × languages × widths × themes) are in `home.combo.ts`.
 */

test('the key results and every tile: the same numbers as the Analysis page and the engine', async ({
  page,
}) => {
  test.setTimeout(90_000);
  await page.goto('/en/');
  await homeReady(page);
  const h = await homeNumbers(page);
  // the literal anchors of seed 1016 (docs/request-protocol.md §4.6 examples 9, 10, 12)
  expect(h.hr).toBe('0.73');
  expect(h.ci).toBe('0.57–0.92');
  expect(h.p).toBe('0.008');
  expect(h.total).toBe('467');
  expect(h.n).toEqual(['236', '231']);
  const ro = page.getByTestId('home-readout');
  for (const [id, want] of [
    ['pfs', ['11.2', '9.3']],
    ['orr', ['64.0%', '51.1%']],
    ['os', ['NR', 'NR']],
    ['ae', ['87.9%', '77.2%']],
  ] as const)
    for (const i of [0, 1]) await expect(ro.getByTestId(`ro-${id}-${i}`)).toHaveText(want[i]!);
  await expect(ro.getByTestId('ro-fu-value')).toHaveText('15.0 months');
  await expect(ro.getByTestId('ro-plain')).toHaveText(
    'Estimated: about 27% lower risk of progression or death with KVR-3318 than with Control (95% CI: 8% to 43% lower).',
  );
  await expect(ro.getByTestId('ro-orr-note')).toContainText(
    'Difference: +12.9 percentage points (95% CI +4.0 to +21.8).',
  );
  await expect(ro.getByTestId('ro-os-note')).toContainText(
    'Deaths: 46 | 59. HR 0.72 (95% CI 0.49–1.06), p 0.095. At this data cut-off overall survival is an early (interim) look',
  );
  // grade ≥ 3: counted in the safety population (460 treated), whatever the group's population
  await expect(ro.getByTestId('ro-ae-pop')).toHaveAttribute('data-population', 'SAF');
  await expect(ro.getByTestId('ro-ae-pop')).toHaveAttribute('data-n', '460');
  // the butterfly tile runs in the safety population too (its ⓘ says which patients)
  await tile(page, 'home-ae').getByTestId('tile-method').click();
  await expect(page.getByTestId('method-popover')).toContainText(
    'Safety population: 460 patients of the current group who received study treatment',
  );
  await page.keyboard.press('Escape');
  // the follow-up: the engine's reverse Kaplan-Meier median of the group
  const fu = engine<{ curves: { median: { t: number } }[] }>(FOLLOW_UP);
  expect(Number(h.fu)).toBe(fu.curves[0]!.median.t);
  // the baseline counts: Table 1's total column, counted independently by the engine
  const t1 = engine<{
    rows: { field: string; levels?: { key: unknown; total: number }[] }[];
  }>(TABLE1);
  const base = await baselineCounts(page);
  expect(base.length).toBeGreaterThan(15);
  for (const [field, key, n] of base) {
    const row = t1.rows.find((r) => r.field === field)!;
    expect(row.levels!.find((l) => String(l.key) === key)!.total, `${field} ${key}`).toBe(n);
  }
  const ages = await tile(page, 'home-baseline')
    .getByTestId('base-bin')
    .evaluateAll((els) => els.map((e) => Number(e.getAttribute('data-value'))));
  expect(ages.reduce((a, b) => a + b, 0)).toBe(467);
  const homeRisk = await riskNumbers(tile(page, 'home-km'));
  const homeCounts = await tile(page, 'home-response').getByTestId('tile-counts').textContent();
  const homeFlow = await tile(page, 'home-flow').getByTestId('tile-summary').textContent();
  const ae = await homeAe(page);
  const aeSummary = await tile(page, 'home-ae').getByTestId('tile-summary').textContent();
  // the top 8 terms of the safety population by the butterfly plot's order (engine)
  const terms = engine<Parameters<typeof aeChoice>[0]>(aeBody('term', false, false), {
    v: 1,
    population: 'SAF',
    where: { and: [] },
  });
  expect(ae.rows.map((r) => r[0])).toEqual(aeChoice(terms).all.slice(0, 8));
  expect(ae.rows).toHaveLength(8);
  const geo = await aeGeometry(page);
  expect(geo.problems).toEqual([]);
  expect(geo.bars).toBe(18);
  // each bar and the legend carry the arm's shape too (not colour alone)
  expect(await aeShapes(page)).toEqual({ bars: 18, marks: 18, legend: 2 });

  const a = await analysisNumbers(page);
  expect(a.pfs!.hr).toBe(h.hr);
  expect(a.pfs!.p).toBe(h.p);
  expect(a.pfs!.pfs).toEqual(h.pfsByArm);
  expect(a.orr!.n).toEqual(h.n);
  expect(a.orr!.orr).toEqual(h.orr);
  expect(a.ae).toEqual(h.ae);
  expect(a.os).toEqual(h.osByArm);
  expect(a.risk).toEqual(homeRisk);
  await page.goto('/en/analysis/');
  await waitForData(page);
  await expect(tile(page, 'analysis-response').getByTestId('tile-counts')).toHaveText(homeCounts!);
  await expect(tile(page, 'analysis-flow').getByTestId('tile-summary')).toHaveText(homeFlow!);
  // the AE table of the Analysis page: the same request, so the same summary and shares
  await expect(tile(page, 'analysis-aetable').getByTestId('tile-summary')).toHaveText(aeSummary!);
  const a2 = await analysisAe(
    page,
    ae.rows.map((r) => r[0] as string),
  );
  expect(a2.rows).toEqual(ae.rows.map(([k, bars]) => [k, (bars as string[][]).map((b) => b[1])]));
  expect(a2.g3).toEqual((ae.g3[0] as string[][]).map((b) => b[1]));
});

/** The element is in the viewport, below the sticky shell. */
async function inView(page: Page, selector: string) {
  await expect
    .poll(async () =>
      page.evaluate((sel) => {
        const el = document.querySelector(sel);
        if (!el) return 'missing';
        const r = el.getBoundingClientRect();
        const shell = document.querySelector<HTMLElement>('.cl-shell')!.offsetHeight;
        return r.top >= shell - 1 && r.top < window.innerHeight - 40 ? 'in view' : `top ${r.top}`;
      }, selector),
    )
    .toBe('in view');
}

test.describe('each tile opens its module with its state and the same number', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/en/');
    await homeReady(page);
  });
  const follow = async (page: Page, id: string) => {
    const link = page.getByTestId(id).getByTestId('tile-dest');
    await expect(link).toHaveCount(1);
    await link.click();
  };

  test('KM on OS: the Analysis page on OS, its curves in view, the same numbers at risk', async ({
    page,
  }) => {
    const km = tile(page, 'home-km');
    await km.getByTestId('endpoint').getByRole('button', { name: 'OS' }).click();
    await expect(km.locator('h2')).toHaveText('Overall survival (OS)');
    await expect(km.locator('.cl-chart')).toHaveAttribute('data-rendered', /\d/);
    await expect(km.getByTestId('tile-dest')).toHaveAttribute(
      'href',
      '/en/analysis/?ep=OS#analysis-km-title',
    );
    const risk = await riskNumbers(km);
    await follow(page, 'view-home-km');
    await page.waitForURL('**/en/analysis/?ep=OS#analysis-km-title');
    const a = tile(page, 'analysis-km');
    await expect(a.getByTestId('endpoint').locator('[aria-pressed=true]')).toHaveText('OS');
    await expect(a.locator('.cl-chart')).toHaveAttribute('data-rendered', /\d/);
    await inView(page, '#analysis-km-title');
    expect(await riskNumbers(a)).toEqual(risk);
  });

  test('KM on PFS (the default): no parameter', async ({ page }) => {
    await expect(tile(page, 'home-km').getByTestId('tile-dest')).toHaveAttribute(
      'href',
      '/en/analysis/#analysis-km-title',
    );
  });

  test('key results: the comparison of the arms in view, the same hazard ratio', async ({
    page,
  }) => {
    const hr = await page.getByTestId('ro-hr').textContent();
    await follow(page, 'home-readout');
    await page.waitForURL('**/en/analysis/#analysis-tte-title');
    await expect(tile(page, 'analysis-tte').getByTestId('tte-hr')).toHaveText(hr!);
    await inView(page, '#analysis-tte-title');
  });

  test('best overall response: the response section in view, the same counts', async ({ page }) => {
    const orr = await page.getByTestId('ro-orr-0').getAttribute('data-value');
    const counts = await tile(page, 'home-response').getByTestId('tile-counts').textContent();
    await follow(page, 'view-home-response');
    await page.waitForURL('**/en/analysis/#analysis-resp');
    await expect(
      tile(page, 'analysis-orr').locator('[data-testid=orr-rate] td').first(),
    ).toHaveAttribute('data-estimate', orr!);
    await expect(tile(page, 'analysis-response').getByTestId('tile-counts')).toHaveText(counts!);
    await inView(page, '#analysis-resp');
  });

  test('subsequent therapy: its tile in view, the same flow', async ({ page }) => {
    const s = await tile(page, 'home-flow').getByTestId('tile-summary').textContent();
    await follow(page, 'view-home-flow');
    await page.waitForURL('**/en/analysis/#analysis-flow-title');
    await expect(tile(page, 'analysis-flow').getByTestId('tile-summary')).toHaveText(s!);
    await inView(page, '#analysis-flow-title');
  });

  test('adverse events: the safety section in view, the same butterfly plot', async ({ page }) => {
    const s = await tile(page, 'home-ae').getByTestId('tile-summary').textContent();
    await follow(page, 'view-home-ae');
    await page.waitForURL('**/en/analysis/#analysis-safety');
    await expect(tile(page, 'analysis-aetable').getByTestId('tile-summary')).toHaveText(s!);
    await inView(page, '#analysis-safety');
  });

  test('baseline: the Explore page with the same group and count', async ({ page }) => {
    const n = await tile(page, 'home-baseline')
      .getByTestId('base-total')
      .getAttribute('data-value');
    expect(n).toBe('467');
    await follow(page, 'view-home-baseline');
    await page.waitForURL('**/en/explore/');
    await expect(page.getByTestId('x-group-count')).toHaveText(n!);
  });
});

/** Hold the scripts that carry the chart code until `release()`. */
async function holdChartCode(page: Page) {
  const held: Route[] = [];
  let open = false;
  await page.route('**/_next/static/chunks/*.js', async (route) => {
    const got = await fetched(route);
    if (got === null) return;
    const { res, body } = got;
    if (!open && CHART_CODE.test(body)) {
      held.push(route);
      return;
    }
    await route.fulfill({ response: res, body });
  });
  return {
    count: () => held.length,
    release: async () => {
      open = true;
      for (const r of held.splice(0)) await r.continue();
    },
  };
}

for (const width of [375, 1024, 1440]) {
  test(`${width} px: nothing moves when the data arrives or when the chart code does`, async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width, height: 900 });
    const hold = await holdChartCode(page);
    await page.goto('/en/');
    // before the data: the frames and the key results' skeletons
    const early = await rects(page);
    await waitForData(page);
    await expect(page.getByTestId('home-readout')).not.toHaveAttribute('aria-busy', 'true');
    await expect.poll(() => hold.count()).toBeGreaterThan(0);
    expect(await page.locator('[data-frame=true]').count()).toBe(5);
    const withData = await rects(page);
    expect(withData).toEqual(early);
    expect(notWhole(withData)).toEqual([]);
    // a frame has the parts of its tile: the same header, caption and controls
    const parts = () =>
      page.evaluate(() =>
        [...document.querySelectorAll('[data-view^=home-]')].map((t) =>
          [
            '.cl-panel__title',
            '.cl-panel__cap',
            '.cl-tile__bar',
            '.cl-tile__tools',
            '[data-testid=tile-method]',
          ].map((sel) => {
            const e = t.querySelector(sel);
            return e ? `${e.textContent}|${e.childElementCount}` : null;
          }),
        ),
      );
    const framed = await parts();
    await hold.release();
    await homeReady(page);
    const drawn = await rects(page);
    expect(drawn).toEqual(withData);
    expect(notWhole(drawn)).toEqual([]);
    expect(await parts()).toEqual(framed);
  });
}

test('a focused PFS / OS button keeps the focus when its tile replaces the frame', async ({
  page,
}) => {
  const hold = await holdChartCode(page);
  await page.goto('/en/');
  await waitForData(page);
  await expect.poll(() => hold.count()).toBeGreaterThan(0);
  const frame = tile(page, 'home-km');
  await expect(frame).toHaveAttribute('data-frame', 'true');
  await frame.getByTestId('endpoint').getByRole('button', { name: 'OS' }).click();
  await expect(frame.getByRole('heading', { level: 2 })).toHaveText('Overall survival (OS)');
  await hold.release();
  await homeReady(page);
  const km = tile(page, 'home-km');
  await expect(km.getByTestId('endpoint').getByRole('button', { name: 'OS' })).toBeFocused();
  await expect(km.getByTestId('endpoint').locator('[aria-pressed=true]')).toHaveText('OS');
});

test.describe('without Web Workers, the chart code held', () => {
  test.use({ allowConsoleErrors: true });
  test('the frames say "–", no skeleton is left', async ({ page }) => {
    await page.addInitScript(() => {
      delete (window as unknown as { Worker?: unknown }).Worker;
    });
    const hold = await holdChartCode(page);
    await page.goto('/en/');
    await expect(page.getByTestId('data-error')).toBeVisible();
    await expect.poll(() => hold.count()).toBeGreaterThan(0);
    await expect(page.locator('[data-frame=true]')).toHaveCount(5);
    await expect(page.locator('.cl-skeleton')).toHaveCount(0);
    await expect(page.locator('[data-frame=true] [data-pending=failed]')).toHaveCount(5);
    await expect(page.locator('[aria-busy=true]')).toHaveCount(0);
  });
});

test.describe('when the chart code does not arrive', () => {
  test.use({ allowConsoleErrors: true });
  test('each frame says so, a retry loads it', async ({ page }) => {
    let fail = true;
    await page.route('**/_next/static/chunks/*.js', async (route) => {
      const got = await fetched(route);
      if (got === null) return;
      const { res, body } = got;
      if (fail && /home-baseline/.test(body)) return route.abort();
      await route.fulfill({ response: res, body });
    });
    await page.goto('/en/');
    await waitForData(page);
    await expect(page.getByTestId('home-code-failed')).toHaveCount(5);
    await expect(page.getByTestId('home-code-failed').first()).toContainText(
      'The charts could not be loaded.',
    );
    // the key results and the fingerprints do not depend on it
    await expect(page.getByTestId('ro-hr')).toHaveText('0.73');
    await expect(page.locator('.cl-skeleton')).toHaveCount(0);
    fail = false;
    await page.getByTestId('home-code-retry').first().click();
    await homeReady(page);
    await expect(page.getByTestId('home-code-failed')).toHaveCount(0);
    // the focus does not fall to the page: it is in the tile whose "Try again" was pressed
    expect(
      await page.evaluate(
        () => document.activeElement?.closest('[data-view]')?.getAttribute('data-view') ?? null,
      ),
    ).toBe('home-response');
  });
});

test('the PFS / OS switch: the curves, title and link follow; the key results stay on PFS', async ({
  page,
}) => {
  await page.goto('/en/');
  await homeReady(page);
  const km = tile(page, 'home-km');
  const pfsRisk = await riskNumbers(km);
  await km.getByTestId('endpoint').getByRole('button', { name: 'OS' }).click();
  await expect(km.getByTestId('endpoint').locator('[aria-pressed=true]')).toHaveText('OS');
  await expect(km.locator('.cl-panel__cap')).toContainText('How long patients lived.');
  await expect.poll(() => riskNumbers(km)).not.toEqual(pfsRisk);
  await expect(page.getByTestId('ro-hr')).toHaveText('0.73');
  await km.getByTestId('endpoint').getByRole('button', { name: 'PFS' }).click();
  await expect.poll(() => riskNumbers(km)).toEqual(pfsRisk);
});

test('a malformed anchor on the Analysis page is ignored, the page renders', async ({ page }) => {
  // `#%` and `#100%` are not valid escapes: decoding them throws, which must not break the page
  for (const path of ['/en/analysis/#%', '/zh/analysis/#100%', '/ja/analysis/#%E0%A4%A']) {
    await page.goto(path);
    await waitForData(page);
    await expect(page.getByTestId('view-analysis-km')).toBeVisible();
    expect(await page.locator('[data-view]').count()).toBeGreaterThanOrEqual(14);
  }
});

test('key results with no patients and with one arm: every value without an estimate is "–"', async ({
  page,
}) => {
  await page.goto('/en/');
  await homeReady(page);
  const ro = page.getByTestId('home-readout');
  await setGroup(page, GROUPS.none);
  await expect(ro.getByTestId('ro-total')).toHaveAttribute('data-value', '0');
  await expect(ro.getByTestId('ro-hr')).toHaveText('–');
  await expect(ro.getByTestId('ro-ci')).toHaveText('–');
  await expect(ro.getByTestId('ro-p')).toHaveText('–');
  for (const i of [0, 1]) {
    await expect(ro.getByTestId(`ro-n-${i}`)).toHaveText('0');
    for (const id of ['pfs', 'orr', 'os', 'ae'])
      await expect(ro.getByTestId(`ro-${id}-${i}`)).toHaveText('–');
  }
  // the follow-up: "–" as the others, never "NR" (not reached) and no unit
  await expect(ro.getByTestId('ro-fu-value')).toHaveText('–');
  // one arm (control only): the other arm's values are "–", the control's are numbers
  await setGroup(page, {
    v: 1,
    population: 'ITT',
    where: { field: 'ADSL.TRT01P', op: 'in', value: ['Chemotherapy + Biologic'] },
  });
  await expect(ro.getByTestId('ro-total')).toHaveAttribute('data-value', '231');
  await expect(ro.getByTestId('ro-hr')).toHaveText('–');
  await expect(ro.getByTestId('ro-n-0')).toHaveText('0');
  await expect(ro.getByTestId('ro-n-1')).toHaveText('231');
  for (const id of ['pfs', 'orr', 'os', 'ae']) {
    await expect(ro.getByTestId(`ro-${id}-0`)).toHaveText('–');
    await expect(ro.getByTestId(`ro-${id}-1`)).not.toHaveText('–');
  }
  await expect(ro.getByTestId('ro-fu-value')).toHaveText(/^\d+\.\d months$/);
});

test('the screened population: the key results say why the arms do not add up to the total', async ({
  page,
}) => {
  await page.goto('/en/');
  await homeReady(page);
  await setGroup(page, GROUPS.screened);
  const ro = page.getByTestId('home-readout');
  await expect(ro.getByTestId('ro-total')).toHaveAttribute('data-value', '591');
  await expect(ro.getByTestId('ro-no-arm')).toHaveText(
    '124 of them were not randomized and have no arm, so the two columns do not add up to the total.',
  );
  await expect(ro.getByTestId('ro-n-note')).toHaveText(
    '591 in total: All screened patients. 124 of them were not randomized and have no arm, so the two columns do not add up to the total.',
  );
  await setGroup(page, { v: 1, population: 'ITT', where: { and: [] } });
  await expect(ro.getByTestId('ro-no-arm')).toHaveCount(0);
});

test("before the chart code: OS chosen in the frame, the frame's link carries it", async ({
  page,
}) => {
  const hold = await holdChartCode(page);
  await page.goto('/en/');
  await waitForData(page);
  await expect.poll(() => hold.count()).toBeGreaterThan(0);
  const frame = tile(page, 'home-km');
  await expect(frame).toHaveAttribute('data-frame', 'true');
  await expect(frame.getByTestId('tile-dest')).toHaveAttribute(
    'href',
    '/en/analysis/#analysis-km-title',
  );
  await frame.getByTestId('endpoint').getByRole('button', { name: 'OS' }).click();
  await expect(frame.getByTestId('tile-dest')).toHaveAttribute(
    'href',
    '/en/analysis/?ep=OS#analysis-km-title',
  );
  await expect(frame).toHaveAttribute('data-frame', 'true');
});

test("the key results' Inspector lists every request behind them, grade ≥ 3 with its group", async ({
  page,
}) => {
  await page.goto('/en/');
  await homeReady(page);
  await page.getByTestId('home-readout').getByTestId('tile-inspect').click();
  const related = page.getByTestId('request-related').locator('pre');
  await expect(related).toHaveCount(4);
  await expect(related.nth(3)).toContainText('"population":"SAF"');
  await expect(related.nth(3)).toContainText('"ADAE.ATOXGRN"');
});

/** The screen failures only (SCREENED, not randomized): patients in the group, none in any
 * analysis. Expected texts per language: the patients' note as two sentences, every value "–". */
const SCREEN_FAILURES = {
  v: 1,
  population: 'SCREENED',
  where: { field: 'ADSL.ITTFL', op: 'is', value: 'N' },
};
const NOTE = {
  en: [
    '124 in total: All screened patients.',
    ' ',
    '124 of them were not randomized and have no arm, so the two columns do not add up to the total.',
  ],
  ja: [
    '合計 124 人：スクリーニングされた全患者。',
    '',
    'うち 124 人はランダム化されておらず群がないため、2 つの列の合計は総数になりません。',
  ],
  zh: [
    '共 124 人：全部筛选患者。',
    '',
    '其中 124 人未经随机化、不属于任何治疗组，因此两列之和不等于总数。',
  ],
} as const;
for (const l of ['en', 'ja', 'zh'] as const)
  test(`screen failures only, ${l}: the note is two whole sentences, every value is "–"`, async ({
    page,
  }) => {
    await page.goto(`/${l}/`);
    await homeReady(page);
    await setGroup(page, SCREEN_FAILURES);
    const ro = page.getByTestId('home-readout');
    await expect(ro.getByTestId('ro-total')).toHaveAttribute('data-value', '124');
    await expect(ro.getByTestId('ro-n-note')).toHaveText(NOTE[l].join(''));
    await expect(ro.getByTestId('ro-hr')).toHaveText('–');
    for (const i of [0, 1]) {
      await expect(ro.getByTestId(`ro-n-${i}`)).toHaveText('0');
      for (const id of ['pfs', 'orr', 'os', 'ae'])
        await expect(ro.getByTestId(`ro-${id}-${i}`)).toHaveText('–');
    }
    // no survival record among them: no follow-up estimate (never "NR")
    await expect(ro.getByTestId('ro-fu-value')).toHaveText('–');
  });
