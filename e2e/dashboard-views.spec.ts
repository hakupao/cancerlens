import type { Page } from '@playwright/test';
import { PRESETS } from '../src/ui/builder/presets.ts';
import { preparedData, RAS_WILD_LEFT } from './engine';
import { expect, test, waitForData } from './fixtures';

/**
 * The dashboard's fixed views of the Analysis page (Step 18 part B): every number and every mark a
 * view tile shows is the analysis page's for the same group and parameters (the default group, a
 * smaller one, one patient, none), in English in full and spot-checked in Japanese and Chinese;
 * "Open in Analysis" opens the view with the same parameters; the Inspector knows the tile; the
 * efficacy and safety presets.
 */
test.describe.configure({ mode: 'parallel' });

type V = 'km' | 'forest' | 'borbar' | 'aebutterfly';
const view = (id: string, v: V, params: Record<string, unknown>) => ({
  id,
  kind: 'view',
  view: v,
  params,
});
/** The eight tiles, and the analysis page's tile and address that show the same. */
const VIEWS = [
  { t: view('kmP', 'km', { ep: 'PFS' }), an: 'analysis-km', q: '' },
  { t: view('kmO', 'km', { ep: 'OS' }), an: 'analysis-km', q: '?ep=OS' },
  { t: view('foP', 'forest', { ep: 'PFS' }), an: 'analysis-forest', q: '' },
  { t: view('foO', 'forest', { ep: 'OS' }), an: 'analysis-forest', q: '?ep=OS' },
  { t: view('bbB', 'borbar', { cbor: false }), an: 'analysis-borbar', q: '' },
  { t: view('bbC', 'borbar', { cbor: true }), an: 'analysis-borbar', q: '?cbor=1' },
  { t: view('bfA', 'aebutterfly', { g3: false }), an: 'analysis-aebutterfly', q: '' },
  { t: view('bf3', 'aebutterfly', { g3: true }), an: 'analysis-aebutterfly', q: '?aeg3=1' },
];
const STORED = JSON.stringify({ version: 2, tiles: VIEWS.map((v) => v.t), layout: [] });

const setGroup = (page: Page, g: unknown) =>
  page.evaluate(
    (x) =>
      (
        window as unknown as { cancerlens: { group: { set: (y: unknown) => boolean } } }
      ).cancerlens.group.set(x),
    g,
  );
const where = (w: unknown) => ({ v: 1, population: 'ITT', where: w });

/** The tile has drawn its chart or says why not. */
async function settled(page: Page, view: string) {
  const s = page.locator(`[data-view=${view}]`);
  await expect
    .poll(
      () =>
        s.evaluate(
          (x) =>
            !x.hasAttribute('aria-busy') &&
            !!x.querySelector(
              '.cl-chart[data-rendered], [data-testid=tile-empty], [data-testid=tile-status], [data-testid=tile-limit], [data-testid=tile-error]',
            ),
        ),
      { timeout: 30_000 },
    )
    .toBe(true);
}

/** What a tile shows: its state, title, summary, legend, risk table, the marks drawn (filled and
 * stroked shapes, and every text in the chart but the shares a narrow bar leaves out), and its
 * data table. */
async function reading(page: Page, view: string, shares = true) {
  await settled(page, view);
  const s = page.locator(`[data-view=${view}]`);
  const out = await s.evaluate((x, shares) => {
    const txt = (sel: string) =>
      [...x.querySelectorAll(sel)].map((e) => (e as HTMLElement).innerText.trim()).join(' | ');
    const svg = x.querySelector('.cl-chart svg');
    const ps = svg ? [...svg.querySelectorAll('path')] : [];
    const fill = (p: Element) => p.getAttribute('fill');
    return {
      state:
        ['tile-empty', 'tile-status', 'tile-limit', 'tile-error']
          .filter((id) => x.querySelector(`[data-testid=${id}]`))
          .join() || (svg ? 'chart' : 'none'),
      title: txt('.cl-panel__title'),
      note: txt('[data-testid=tile-empty], [data-testid=tile-status], [data-testid=tile-limit]'),
      summary: txt('[data-testid=tile-summary]'),
      legend: txt('.cl-legend li'),
      risk: txt('[data-testid=risk-table]'),
      filled: ps.filter((p) => fill(p) && fill(p) !== 'none' && fill(p) !== 'transparent').length,
      stroked: ps.filter(
        (p) => (!fill(p) || fill(p) === 'none') && (p.getAttribute('stroke') ?? 'none') !== 'none',
      ).length,
      texts: svg
        ? [...svg.querySelectorAll('text')]
            .map((t) => t.textContent ?? '')
            .filter((t) => shares || !/^\d+(\.\d)?%$/.test(t))
            .sort()
        : [],
    };
  }, shares);
  const asTable = s.getByTestId('as-table');
  let table = '';
  if (await asTable.count()) {
    await asTable.click();
    table = (await s.getByTestId('tile-table').allInnerTexts()).join('\n');
    await s.getByRole('button', { name: /^(Chart|グラフ|图)$/ }).click();
  }
  return { ...out, table };
}

async function compare(page: Page, locale: string, group: unknown, only?: string[]) {
  await page.goto(`/${locale}/`);
  await waitForData(page);
  if (group !== null) expect(await setGroup(page, group)).toBe(true);
  const pick = VIEWS.filter((v) => !only || only.includes(v.t.id));
  await page.goto(`/${locale}/dashboard/`);
  await waitForData(page);
  const dash = new Map<string, Awaited<ReturnType<typeof reading>>>();
  for (const v of pick)
    dash.set(v.t.id, await reading(page, `dash-${v.t.id}`, v.t.view !== 'borbar'));
  for (const q of [...new Set(pick.map((v) => v.q))]) {
    await page.goto(`/${locale}/analysis/${q}`);
    await waitForData(page);
    for (const v of pick.filter((x) => x.q === q)) {
      const an = await reading(page, v.an, v.t.view !== 'borbar');
      const d = dash.get(v.t.id)!;
      expect(d, `${locale} ${v.t.id} ${JSON.stringify(group)}`).toEqual(an);
      if (group === null) expect(d.state, v.t.id).toBe('chart');
    }
  }
}

test.use({ viewport: { width: 1440, height: 1000 } });
test.beforeEach(async ({ page }) => {
  // once per test: a reload keeps what the test changed
  await page.addInitScript((v) => {
    if (sessionStorage.getItem('seeded')) return;
    localStorage.setItem('cl-dashboard', v);
    sessionStorage.setItem('seeded', '1');
  }, STORED);
});

test('the default group: every view, every parameter, the same as the analysis page (en)', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await compare(page, 'en', null);
});

test('a smaller group (RAS wild-type, left-sided) the same (en)', async ({ page }) => {
  test.setTimeout(120_000);
  await compare(page, 'en', RAS_WILD_LEFT);
});

test('one patient, no patient, and one patient outside the safety population the same (en)', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const P = preparedData();
  const saf = P.populations.get('SAF')!;
  const first = P.ids[saf.indexOf(1)]!;
  // L4: one patient of the group's population (ITT) who is not in the safety population: the
  // butterfly plot must count the safety population (on this data every other group gives the
  // same numbers in both)
  const itt = P.populations.get('ITT')!;
  const untreated = P.ids[itt.findIndex((v, i) => v === 1 && saf[i] !== 1)]!;
  expect(untreated).toBeTruthy();
  await compare(page, 'en', where({ field: 'ADSL.USUBJID', op: 'in', value: [untreated] }), [
    'bfA',
    'bf3',
    'kmP',
  ]);
  await expect(
    page.locator('[data-view=analysis-aebutterfly] [data-testid=tile-empty]'),
  ).toHaveText(/safety/i);
  await compare(page, 'en', where({ field: 'ADSL.USUBJID', op: 'in', value: [first] }));
  await compare(page, 'en', where({ or: [] }));
});

test('spot checks in Japanese and Chinese', async ({ page }) => {
  test.setTimeout(120_000);
  await compare(page, 'ja', null, ['kmP', 'bfA', 'bbC']);
  await compare(page, 'zh', null, ['foO', 'kmO', 'bf3']);
});

test('"Open in Analysis" opens the view with the tile’s parameters; the Inspector knows the tile', async ({
  page,
}) => {
  await page.goto('/en/dashboard/');
  await waitForData(page);
  // at the view's tile on the Analysis page (Step 43)
  const want: Record<string, string> = {
    kmP: '/en/analysis/#analysis-km-title',
    kmO: '/en/analysis/?ep=OS#analysis-km-title',
    foP: '/en/analysis/#analysis-forest-title',
    foO: '/en/analysis/?ep=OS#analysis-forest-title',
    bbB: '/en/analysis/#analysis-borbar-title',
    bbC: '/en/analysis/?cbor=1#analysis-borbar-title',
    bfA: '/en/analysis/#analysis-aebutterfly-title',
    bf3: '/en/analysis/?aeg3=1#analysis-aebutterfly-title',
  };
  for (const [id, href] of Object.entries(want)) {
    const a = page.getByTestId(`dash-cell-${id}`).getByTestId('dash-open');
    await expect(a).toHaveText('Open in Analysis');
    await expect(a).toHaveAttribute('href', href);
  }
  await settled(page, 'dash-kmO');
  await page.getByTestId('dash-cell-kmO').getByTestId('tile-inspect').click();
  await expect(page.getByTestId('inspector')).toBeVisible();
  await expect(page.getByTestId('inspector')).toContainText('"type": "km"');
  await expect(page.getByTestId('inspector')).toContainText('"param": "OS"');
  await page.keyboard.press('Escape');
  await page.getByTestId('dash-cell-kmO').getByTestId('dash-open').click();
  await page.waitForURL('**/en/analysis/?ep=OS#analysis-km-title');
  await expect(
    page.getByTestId('endpoint').getByRole('button', { name: 'OS', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
});

test('the efficacy and safety presets: their views drawn, kept after a reload', async ({
  page,
}) => {
  test.setTimeout(90_000);
  await page.goto('/en/dashboard/');
  await waitForData(page);
  for (const id of ['efficacy', 'safety'] as const) {
    await page.getByTestId('dash-presets').click();
    await page.getByTestId(`dash-preset-${id}`).click();
    const ids = PRESETS[id].map((p) => p.id);
    for (const t of ids) await settled(page, `dash-${t}`);
    await page.reload();
    await waitForData(page);
    for (const t of ids) {
      await settled(page, `dash-${t}`);
      await expect(page.locator(`[data-view=dash-${t}] .cl-chart[data-rendered]`)).toHaveCount(1);
    }
    const stored = JSON.parse((await page.evaluate(() => localStorage.getItem('cl-dashboard')))!);
    expect(stored.tiles.map((t: { id: string }) => t.id)).toEqual(ids);
  }
});

for (const width of [375, 768])
  test(`one column at ${width}: the views keep the analysis page's reserved heights, the page does not move`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(() => {
      const w = window as never as { first: number[] | null };
      w.first = null;
      new MutationObserver(() => {
        const ts = [...document.querySelectorAll('[data-testid=dash-grid] section')];
        if (!w.first && ts.length) w.first = ts.map((t) => t.getBoundingClientRect().height);
      }).observe(document, { childList: true, subtree: true });
    });
    await page.goto('/en/dashboard/');
    await waitForData(page);
    for (const v of VIEWS) await settled(page, `dash-${v.t.id}`);
    await page.waitForTimeout(500);
    const { first, now } = await page.evaluate(() => ({
      first: (window as never as { first: number[] }).first,
      now: [...document.querySelectorAll('[data-testid=dash-grid] section')].map(
        (t) => t.getBoundingClientRect().height,
      ),
    }));
    expect(now).toEqual(first);
  });
