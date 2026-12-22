import type { Locator, Page } from '@playwright/test';
import {
  expect,
  HTML_LANG,
  int,
  LOCALES,
  RWD_PAGES,
  test,
  tile,
  waitForData,
  waitForRwd,
} from './fixtures';

/**
 * The cohort's search page (Step 44c, `/{lang}/rwd/explore/`): the trial's condition builder on
 * the cohort's fields, a current group of its own (`cl-rwd-group`) that the strip and the
 * overview follow, the distributions of that group with their table views, the treatment-line
 * flow, one patient's time line, and a first paint that does not move.
 */
const P = RWD_PAGES[1];
const NAV = { en: 'Modules', ja: 'モジュール', zh: '模块' } as const;
const EXAMPLE = {
  v: 1,
  where: {
    and: [
      { field: 'ADSL.CANCTYPE', op: 'in', value: ['NSCLC'] },
      { field: 'ADSL.EGFR', op: 'in', value: ['POSITIVE'] },
    ],
  },
};
const stored = (group: unknown) => JSON.stringify({ state: { group }, version: 1 });
const VIEWS = ['rwdx-age', 'rwdx-stage', 'rwdx-markers', 'rwdx-rate', 'rwdx-ecog'] as const;

const node = (page: Page, path: string) =>
  page.locator(`[data-testid="x-node"][data-path="${path}"]`);

/** The numbers of a table view's column (its cells' engine values). */
async function column(t: Locator, i: number): Promise<number[]> {
  return t
    .locator('tbody tr')
    .evaluateAll(
      (rows, k) => rows.map((r) => Number(r.querySelectorAll('td')[k]!.getAttribute('data-value'))),
      i,
    );
}

async function asTable(page: Page, id: string): Promise<Locator> {
  const t = tile(page, id);
  await t.getByTestId('as-table').click();
  return t.getByTestId('tile-table');
}

for (const locale of LOCALES) {
  test(`${locale}: the search page opens directly, in the cohort's section, with every view @smoke`, async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const res = await page.goto(`/${locale}/${P.path}`);
    expect(res?.status()).toBe(200);
    await expect(page.locator('html')).toHaveAttribute('lang', HTML_LANG[locale]);
    await expect(page.locator('h1')).toHaveText(P.h1[locale]);
    const nav = page.getByRole('navigation', { name: NAV[locale] });
    // the cohort's three pages and the pair of studies (Step 58)
    await expect(nav.getByRole('link')).toHaveCount(5);
    await expect(nav.locator('[aria-current="page"]')).toHaveText(P.nav[locale]);
    await expect(page.locator('.cl-strip__id .cl-study')).toHaveText('OSKELAN-RW');
    await waitForRwd(page);
    await expect(page.getByTestId('group-current')).toHaveText('2,600');
    await expect(page.getByTestId('x-group-count')).toHaveText('2,600');
    // no "exists": the cohort registers no record dataset
    await expect(page.getByTestId('x-add-exists')).toHaveCount(0);
    await expect(page.getByTestId('x-population')).toHaveCount(0);
    for (const id of [...VIEWS, 'rwdx-flow'])
      await expect(tile(page, id).locator('.cl-chart[data-rendered]')).toBeAttached();
    await expect(
      page.getByTestId('rwd-timeline').locator('[data-kind="lot"]').first(),
    ).toBeAttached();
    // the field list: the cohort's fields, named in the language, never the trial's
    await page.getByTestId('x-add-leaf').click();
    await node(page, 'where.and[0]').getByTestId('x-field').click();
    const picker = page.getByTestId('x-picker');
    await expect(picker.locator('[data-field="ADSL.CANCTYPE"]').first()).toBeVisible();
    await expect(picker.locator('[data-field="ADSL.ITTFL"]')).toHaveCount(0);
    await expect(picker.locator('[data-field="ADSL.NLOT"]')).toHaveCount(0);
    await page.keyboard.press('Escape');
    // the timeline tile's ⓘ (its variables, a CDM column among them) and its Inspector
    const tl = tile(page, 'rwdx-timeline');
    await tl.getByTestId('tile-method').click();
    await expect(page.getByTestId('method-popover')).toContainText('visit_occurrence');
    await page.keyboard.press('Escape');
    await tl.getByTestId('tile-inspect').click();
    await expect(page.getByTestId('inspector-data')).toBeVisible();
    await expect(page.getByTestId('request-group')).toContainText('"where"');
    await page.keyboard.press('Escape');
  });
}

test('build a group, apply it: the strip, the overview and the views follow; the trial group does not @smoke', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const trial = stored({
    v: 1,
    population: 'ITT',
    where: { field: 'ADSL.SEX', op: 'in', value: ['F'] },
  });
  await page.addInitScript((t) => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.setItem('cl-group', t);
  }, trial);
  await page.goto('/en/rwd/explore/');
  await waitForRwd(page);
  // a condition through the inputs: lung cancer
  await page.getByTestId('x-add-leaf').click();
  await node(page, 'where.and[0]').getByTestId('x-field').click();
  await page.getByTestId('x-field-search').fill('Cancer');
  await page.getByTestId('x-picker').locator('[data-field="ADSL.CANCTYPE"]').first().click();
  await node(page, 'where.and[0]').locator('input[data-value="NSCLC"]').check();
  await expect(page.getByTestId('x-group-count')).toHaveText('910');
  await expect(page.getByTestId('x-unapplied')).toBeVisible();
  // not applied yet: the views and the strip still count every patient
  await expect(page.getByTestId('group-current')).toHaveText('2,600');
  await page.getByTestId('x-apply').click();
  await expect(page.getByTestId('group-current')).toHaveText('910');
  await expect(page.getByTestId('rwd-group-head')).toHaveText(
    'Current group: 910 of 2,600 patients.',
  );
  await expect(page.getByTestId('rwd-group-where')).toHaveText('Cancer: Lung (NSCLC)');
  const stage = await asTable(page, 'rwdx-stage');
  expect(await column(stage, 0)).toEqual([910, 0, 0, 0]);
  // stored under the cohort's key only, in its own envelope; the trial's key untouched
  expect(
    await page.evaluate(() => [
      localStorage.getItem('cl-group'),
      localStorage.getItem('cl-rwd-group'),
    ]),
  ).toEqual([
    trial,
    stored({ v: 1, where: { and: [{ field: 'ADSL.CANCTYPE', op: 'in', value: ['NSCLC'] }] } }),
  ]);
  // the overview counts the group, its curves keep the cancer's colour (lung: the first)
  await page.getByTestId('rwd-group-head').waitFor();
  await page
    .getByRole('navigation', { name: NAV.en })
    .getByRole('link', { name: 'Overview' })
    .click();
  await page.waitForURL('**/en/rwd/');
  await expect(page.getByTestId('rwd-kpi-patients').getByTestId('rwd-kpi-value')).toHaveText('910');
  await expect(page.getByTestId('rwd-kpi-cancers').getByTestId('rwd-kpi-value')).toHaveText('1');
  await expect(page.getByTestId('rwd-group-change')).toHaveAttribute('href', '/en/rwd/explore/');
  // after a reload too
  await page.reload();
  await waitForRwd(page);
  await expect(page.getByTestId('group-current')).toHaveText('910');
  // the example (lung, EGFR positive): 110
  await page.goto('/en/rwd/explore/');
  await waitForRwd(page);
  await page.getByTestId('x-example').click();
  await expect(page.getByTestId('x-group-count')).toHaveText('110');
  await page.getByTestId('x-apply').click();
  await expect(page.getByTestId('group-current')).toHaveText('110');
  expect(await page.evaluate(() => localStorage.getItem('cl-rwd-group'))).toBe(stored(EXAMPLE));
  // the trial keeps its own group
  await page.goto('/en/explore/');
  await waitForData(page);
  await expect(page.getByTestId('group-all')).toHaveText('467');
  await expect(page.getByTestId('group-current')).not.toHaveText('467');
  // back to every patient
  await page.goto('/en/rwd/explore/');
  await waitForRwd(page);
  await page.getByTestId('x-reset').click();
  await expect(page.getByTestId('group-current')).toHaveText('2,600');
  await expect(page.getByTestId('rwd-group-head')).toHaveText(
    'Current group: all 2,600 patients of the cohort.',
  );
});

test('a stored cohort group the engine rejects is ignored and left as it is @smoke', async ({
  page,
}) => {
  const bad = stored({ v: 1, where: { field: 'ADSL.NLOT', op: 'gt', value: 1 } });
  await page.addInitScript((b) => localStorage.setItem('cl-rwd-group', b), bad);
  await page.goto('/en/rwd/explore/');
  await waitForRwd(page);
  await expect(page.getByTestId('group-current')).toHaveText('2,600');
  expect(await page.evaluate(() => localStorage.getItem('cl-rwd-group'))).toBe(bad);
});

test('the distributions: each table view adds up to the group', async ({ page }) => {
  test.setTimeout(90_000);
  await page.addInitScript(
    (g) => localStorage.setItem('cl-rwd-group', g),
    stored({
      v: 1,
      where: { field: 'ADSL.SEX', op: 'in', value: ['F'] },
    }),
  );
  await page.goto('/en/rwd/explore/');
  await waitForRwd(page);
  const n = int(await page.getByTestId('group-current').textContent());
  expect(n).toBe(1205);
  // age: the total column adds up to the group
  const age = await asTable(page, 'rwdx-age');
  expect((await column(age, 0)).reduce((a, b) => a + b, 0)).toBe(n);
  // stage and ECOG: per cancer, the levels (not recorded included) add up to its patients
  for (const id of ['rwdx-stage', 'rwdx-ecog']) {
    const t = await asTable(page, id);
    const cols = (await t.locator('thead th').count()) - 1;
    const patients = await column(t, 0);
    expect(
      patients.reduce((a, b) => a + b, 0),
      id,
    ).toBe(n);
    const sums = patients.map(() => 0);
    for (let k = 1; k < cols; k++) (await column(t, k)).forEach((v, i) => (sums[i]! += v));
    expect(sums, id).toEqual(patients);
  }
  // markers: tested + not tested = the cancer's patients; prostate (no woman) has none
  const m = await asTable(page, 'rwdx-markers');
  const pts = await column(m, 0);
  const tested = await column(m, 1);
  const not = await column(m, 3);
  pts.forEach((p, i) => expect(tested[i]! + not[i]!).toBe(p));
  expect(await m.locator('tbody tr').count()).toBe(7);
  // the testing rate: one row per test, seven years
  const r = await asTable(page, 'rwdx-rate');
  await expect(r.locator('tbody tr')).toHaveCount(4);
  await expect(r.locator('thead th')).toHaveCount(8);
});

test('the treatment-line flow: one cancer at a time, every patient with a line ends somewhere', async ({
  page,
}) => {
  test.setTimeout(90_000);
  await page.goto('/en/rwd/explore/');
  await waitForRwd(page);
  const flow = tile(page, 'rwdx-flow');
  for (const cancer of ['NSCLC', 'BREAST', 'PROSTATE', 'RCC']) {
    await flow.locator(`[data-cancer="${cancer}"]`).click();
    await expect(flow.locator(`[data-cancer="${cancer}"]`)).toHaveAttribute('aria-pressed', 'true');
    await flow.getByRole('button', { name: 'Table' }).click();
    const t = flow.getByTestId('tile-table');
    const rows = await t
      .locator('tbody tr')
      .evaluateAll((trs) =>
        trs.map(
          (r) =>
            [
              r.querySelector('th')!.textContent!,
              Number(r.querySelector('td')!.getAttribute('data-value')),
            ] as const,
        ),
      );
    // nodes are "step · name"; links "step · name → step · name"
    const nodes = rows.filter(([h]) => !h.includes(' → '));
    expect(rows.length - nodes.length, cancer).toBeGreaterThan(0);
    const first = nodes
      .filter(([h]) => h.startsWith('First line · '))
      .reduce((a, [, v]) => a + v, 0);
    const ends = nodes
      .filter(([h]) =>
        / · (Recorded death|Records stopped|No next line yet|A fourth line)$/.test(h),
      )
      .reduce((a, [, v]) => a + v, 0);
    expect(first, cancer).toBeGreaterThan(0);
    expect(ends, cancer).toBe(first);
    expect(
      rows.some(([h]) => h === 'Without any treatment line (not drawn)'),
      cancer,
    ).toBe(true);
    await flow.getByRole('button', { name: 'Chart' }).click();
    await expect(flow.getByTestId('tile-notes')).toContainText('have no treatment line');
  }
});

test('one patient over time: lines, visits, long gaps; previous, next and the table view', async ({
  page,
}) => {
  test.setTimeout(90_000);
  await page.goto('/en/rwd/explore/');
  await waitForRwd(page);
  const tl = page.getByTestId('rwd-timeline');
  const first = await tl.getAttribute('data-subject');
  expect(first).toMatch(/^OSKELAN-RW-\d{5}$/);
  // the patient a group starts with has two lines or more and a long gap
  expect(await tl.locator('[data-kind="lot"]').count()).toBeGreaterThanOrEqual(2);
  const days = await tl
    .locator('[data-kind="gap"]')
    .evaluateAll((g) => g.map((x) => Number(x.getAttribute('data-days'))));
  expect(days.length).toBeGreaterThan(0);
  for (const d of days) expect(d).toBeGreaterThan(180);
  const ticks = await tl.getByTestId('rwd-visits').locator('[data-kind="visit"]').count();
  expect(ticks).toBeGreaterThan(3);
  // every part is inside its SVG
  for (const svg of await tl.locator('svg.cl-tl__svg').all()) {
    const w = Number(await svg.getAttribute('width'));
    for (const x of await svg
      .locator('[data-x]')
      .evaluateAll((e) => e.map((n) => Number(n.getAttribute('data-x'))))) {
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThanOrEqual(w);
    }
  }
  await page.getByTestId('rwdx-patient-next').click();
  await expect(tl).not.toHaveAttribute('data-subject', first!);
  await page.getByTestId('rwdx-patient-prev').click();
  await expect(tl).toHaveAttribute('data-subject', first!);
  await page.getByTestId('rwdx-patient-gap').click();
  await expect(tl).not.toHaveAttribute('data-subject', first!);
  await expect(tl.locator('[data-kind="gap"]').first()).toBeAttached();
  // the table view lists every visit, line, gap and the end
  const view = tile(page, 'rwdx-timeline');
  const parts =
    (await tl.locator('[data-kind="lot"]').count()) +
    (await tl.locator('[data-kind="gap"]').count()) +
    (await tl.getByTestId('rwd-visits').locator('[data-kind="visit"]').count()) +
    1;
  const before = await view.getByTestId('rwdx-before').count();
  await view.getByTestId('as-table').click();
  const rowsN = await view.getByTestId('tile-table').locator('tbody tr').count();
  if (before === 0) expect(rowsN).toBe(parts);
  else expect(rowsN).toBeGreaterThan(parts);
});

test('no dead link on the search page, in three languages', async ({ page }) => {
  test.setTimeout(90_000);
  for (const locale of LOCALES) {
    await page.goto(`/${locale}/rwd/explore/`);
    await waitForRwd(page);
    const hrefs = await page
      .locator('a[href]')
      .evaluateAll((as) => [...new Set(as.map((a) => (a as HTMLAnchorElement).href))]);
    for (const href of hrefs) {
      const u = new URL(href);
      if (u.origin !== new URL(page.url()).origin) continue;
      expect((await page.request.get(u.pathname)).status(), href).toBe(200);
    }
  }
});

test.describe('the first paint does not move', () => {
  for (const [width, height] of [
    [1440, 4200],
    [1024, 6000],
    [390, 9000],
  ] as const)
    test(`${width} px, every patient and a stored group`, async ({ browser }) => {
      test.setTimeout(150_000);
      for (const group of [null, EXAMPLE])
        for (const locale of LOCALES) {
          const page = await browser.newPage({ viewport: { width, height } });
          await page.addInitScript(
            (g) => {
              if (g) localStorage.setItem('cl-rwd-group', g);
              const w = window as unknown as { __cls: number };
              w.__cls = 0;
              new PerformanceObserver((list) => {
                for (const e of list.getEntries() as unknown as {
                  value: number;
                  hadRecentInput: boolean;
                }[])
                  if (!e.hadRecentInput) w.__cls += e.value;
              }).observe({ type: 'layout-shift', buffered: true });
            },
            group ? stored(group) : null,
          );
          for (const path of ['rwd/explore/', 'rwd/']) {
            await page.goto(`/${locale}/${path}`);
            await waitForRwd(page);
            await page.waitForTimeout(800);
            const cls = await page.evaluate(() => (window as unknown as { __cls: number }).__cls);
            expect(cls, `${locale} ${width} ${path} ${group ? 'group' : 'all'}`).toBeLessThan(0.1);
            expect(
              await page.evaluate(() => document.documentElement.scrollWidth),
              `${locale} ${width} ${path}`,
            ).toBeLessThanOrEqual(width);
            await page.evaluate(() => ((window as unknown as { __cls: number }).__cls = 0));
          }
          await page.close();
        }
    });
});

test.describe('screenshot baselines', () => {
  test.use({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  for (const mode of ['light', 'dark'] as const)
    test(`the cohort's line flow and a patient's time line, ${mode}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: mode });
      await page.goto('/en/rwd/explore/');
      await waitForRwd(page);
      await expect(tile(page, 'rwdx-flow').locator('.cl-chart[data-rendered]')).toBeAttached();
      const tall = await page.evaluate(() => Math.ceil(document.documentElement.scrollHeight));
      await page.setViewportSize({ width: 1440, height: tall });
      await page.evaluate(() => document.fonts.ready);
      await page.addStyleTag({ content: '.cl-chart { will-change: transform; }' });
      await page.mouse.move(0, 0);
      await expect(tile(page, 'rwdx-flow').locator('.cl-chart')).toHaveScreenshot(
        `rwdx-flow-${mode}.png`,
      );
      await expect(page.getByTestId('rwd-timeline')).toHaveScreenshot(`rwdx-timeline-${mode}.png`);
    });
});

test.describe('the line flow’s names never touch', () => {
  for (const width of [1440, 1024, 390] as const)
    test(`${width} px, three languages, every cancer`, async ({ browser }) => {
      test.setTimeout(120_000);
      for (const locale of LOCALES) {
        const page = await browser.newPage({ viewport: { width, height: 900 } });
        await page.goto(`/${locale}/rwd/explore/`);
        await waitForRwd(page);
        const flow = tile(page, 'rwdx-flow');
        for (const cancer of ['NSCLC', 'BREAST', 'PROSTATE', 'RCC']) {
          await flow.locator(`[data-cancer="${cancer}"]`).click();
          await expect(flow.locator(`[data-cancer="${cancer}"]`)).toHaveAttribute(
            'aria-pressed',
            'true',
          );
          await expect(flow.locator('.cl-chart[data-rendered]')).toBeAttached();
          const r = await flow.locator('.cl-chart svg').evaluate((svg) => {
            const boxes = [...svg.querySelectorAll('text')]
              .filter((x) => (x.textContent ?? '').trim())
              .map((x) => {
                const b = x.getBoundingClientRect();
                return { l: b.left, t: b.top, r: b.right, b: b.bottom, s: x.textContent ?? '' };
              });
            const bad: string[] = [];
            for (let i = 0; i < boxes.length; i++)
              for (let j = i + 1; j < boxes.length; j++) {
                const a = boxes[i]!;
                const c = boxes[j]!;
                const ox = Math.min(a.r, c.r) - Math.max(a.l, c.l);
                const oy = Math.min(a.b, c.b) - Math.max(a.t, c.t);
                if (ox > 1 && oy > 1) bad.push(`${a.s} × ${c.s}`);
              }
            return { n: boxes.length, bad };
          });
          // the four columns' headings and at least one name per column
          expect(r.n, `${locale} ${width} ${cancer}`).toBeGreaterThan(8);
          expect(r.bad, `${locale} ${width} ${cancer}`).toEqual([]);
        }
        await page.close();
      }
    });
});

test('the builder says what it does not offer; a group of one cancer opens its own line flow', async ({
  page,
}) => {
  await page.addInitScript(
    (g) => localStorage.setItem('cl-rwd-group', g),
    stored({ v: 1, where: { field: 'ADSL.CANCTYPE', op: 'in', value: ['BREAST'] } }),
  );
  await page.goto('/en/rwd/explore/');
  await waitForRwd(page);
  await expect(page.getByTestId('rwdx-not-offered')).toContainText('treatment lines');
  await expect(tile(page, 'rwdx-flow').locator('[data-cancer="BREAST"]')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  // the patients to choose from: id, cancer and lines
  await expect(page.getByTestId('rwdx-patient-select').locator('option').first()).toHaveText(
    /^OSKELAN-RW-\d{5} · Breast · (no line|\d+ lines?)$/,
  );
  await page.getByTestId('x-reset').click();
  await expect(page.getByTestId('x-empty')).toHaveText(
    'No condition: every patient of the cohort.',
  );
});
