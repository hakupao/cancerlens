import type { Page } from '@playwright/test';
import { expect, test, tile, waitForData } from './fixtures';
import type { Row } from '../src/pipeline/adam/types.ts';
import { PUBLISHED_SEED, runPipeline } from '../src/pipeline/index.ts';
import { setGroup } from './home';

/**
 * The analysis page's tumour genomics section (Step 41): the OncoPrint of the ORV-Seq9 panel and
 * the lollipop plot of one gene in the three languages; the default group's numbers against
 * counts made here straight from the ADGF rows (`src/ui/analysis/genomics.test.ts` checks the
 * shaping in Node); the current group (one arm, the RAS wild-type patients, screened patients
 * without panel results, no patient); the gene in the address; the OncoPrint's reading by pointer
 * and keyboard; the table views; no large layout shift when the page opens scrolled to the
 * section; and the screenshot baselines of the two charts.
 */
test.describe.configure({ mode: 'parallel' });

const d = runPipeline(PUBLISHED_SEED).adam.datasets as Record<string, Row[]>;
const ADGF = d['ADGF']!;
const ADSL = d['ADSL']!;
/** Patients of `ids` with an alteration of `gene`, counted from the rows. */
const altered = (ids: Set<string>, gene: string) =>
  ADGF.filter(
    (r) => ids.has(String(r['USUBJID'])) && r['PARAMCD'] === gene && r['AVALC'] !== 'NONE',
  ).length;
const ids = (f: (r: Row) => boolean) =>
  new Set(ADSL.filter((r) => r['ITTFL'] === 'Y' && f(r)).map((r) => String(r['USUBJID'])));

const ready = async (page: Page) => {
  await waitForData(page);
  await expect(tile(page, 'analysis-lollipop').locator('.cl-chart[data-rendered]')).toBeAttached({
    timeout: 30_000,
  });
  await expect(page.getByTestId('onco')).toBeAttached({ timeout: 30_000 });
};

const TITLES = {
  en: ['OncoPrint: alterations of the ORV-Seq9 panel', 'KRAS: where the protein is changed'],
  ja: ['OncoPrint：ORV-Seq9 パネルの遺伝子変化', 'KRAS：タンパク質のどこが変わったか'],
  zh: ['OncoPrint：ORV-Seq9 面板的基因改变', 'KRAS：蛋白质哪里发生了改变'],
} as const;

for (const l of ['en', 'ja', 'zh'] as const)
  test(`${l}: both tiles drawn, with their titles, legends and a summary; the same numbers`, async ({
    page,
  }) => {
    await page.goto(`/${l}/analysis/`);
    await ready(page);
    const [onco, lolli] = TITLES[l];
    await expect(tile(page, 'analysis-oncoprint').locator('h3')).toHaveText(onco);
    await expect(tile(page, 'analysis-lollipop').locator('h3')).toHaveText(lolli);
    for (const id of ['analysis-oncoprint', 'analysis-lollipop'])
      await expect(tile(page, id).getByTestId('tile-summary')).not.toBeEmpty();
    // the legend names the three classes and "not altered" with their shapes
    await expect(page.locator('.cl-onco__legend li')).toHaveCount(4);
    await expect(page.locator('.cl-onco__legend svg rect')).toHaveCount(7);
    // the same numbers in every language
    expect(
      await page
        .getByTestId('onco-pct')
        .evaluateAll((es) => es.map((e) => (e as HTMLElement).dataset['altered'])),
    ).toEqual(['309', '235', '166', '82', '44', '37', '23', '15', '15']);
  });

test('the default group: rows, shares, arms and the table views against the ADGF rows', async ({
  page,
}) => {
  await page.goto('/en/analysis/');
  await ready(page);
  const itt = ids(() => true);
  const genes = page.getByTestId('onco-gene');
  expect(
    await genes.evaluateAll((es) => es.map((e) => (e as HTMLElement).dataset['gene'])),
  ).toEqual(['APC', 'TP53', 'KRAS', 'SMAD4', 'PIK3CA', 'BRAF', 'FBXW7', 'NRAS', 'ERBB2']);
  for (const g of ['APC', 'TP53', 'KRAS', 'ERBB2'])
    await expect(
      page.locator(`[data-testid=onco-gene][data-gene=${g}] [data-testid=onco-pct]`),
    ).toHaveText(`${((altered(itt, g) / 467) * 100).toFixed(1)}%`);
  const arms = page.getByTestId('onco-arm');
  expect(await arms.evaluateAll((es) => es.map((e) => (e as HTMLElement).dataset['n']))).toEqual([
    '236',
    '231',
  ]);
  await expect(arms.first()).toContainText('KVR-3318 (n = 236)');
  // one path per gene and class drawn, plus one background bar per gene, per arm
  expect(await page.locator('.cl-onco__svg').first().locator('rect, path').count()).toBeLessThan(
    9 + 27 + 1,
  );
  // the Inspector: drawn from the data, the variables read, the patients drawn
  const o = tile(page, 'analysis-oncoprint');
  await o.hover();
  await o.getByTestId('tile-inspect').click();
  const drawer = page.getByRole('region', { name: 'Inspector' });
  await expect(drawer.getByTestId('inspector-data')).toContainText('no engine request');
  await expect(drawer.getByTestId('inspector-data')).toContainText('ADGF.AVALC');
  await expect(drawer.getByTestId('inspector-data-rows')).toHaveText('467 patients drawn');
  await page.keyboard.press('Escape');
  // the table view: n (%) per arm and in total
  await o.getByTestId('as-table').click();
  await expect(o.locator('thead th')).toHaveText([
    'Gene',
    'Alteration',
    'KVR-3318 (n = 236)',
    'Control (n = 231)',
    'Total (n = 467)',
  ]);
  const kras = o.locator('tbody tr', { hasText: 'KRAS' }).first();
  const exp = ids((r) => r['TRT01P'] === 'KVR-3318 + Chemotherapy + Biologic');
  await expect(kras.locator('td').nth(1)).toHaveAttribute(
    'data-value',
    String(altered(exp, 'KRAS')),
  );
  await expect(kras.locator('td').nth(3)).toHaveText('166 (35.5%)');
  // the lollipop's table: every KRAS change, the patients adding up to KRAS's altered patients
  const t = tile(page, 'analysis-lollipop');
  await t.getByTestId('as-table').click();
  await expect(t.locator('thead th')).toHaveText([
    'Protein change',
    'Position (codon)',
    'Class',
    'KVR-3318: patients',
    'Control: patients',
    'Total',
  ]);
  const totals = await t
    .locator('tbody tr td:nth-child(6)')
    .evaluateAll((es) => es.map((e) => Number(e.getAttribute('data-value'))));
  expect(totals.reduce((a, b) => a + b, 0)).toBe(166);
  // (NRAS has a p.G12D too)
  const g12d = ADGF.filter((r) => r['PARAMCD'] === 'KRAS' && r['AACHG'] === 'p.G12D').length;
  await expect(t.locator('tbody tr', { hasText: 'p.G12D' }).locator('td').nth(4)).toHaveText(
    String(g12d),
  );
  await t.getByRole('button', { name: 'Chart', exact: true }).click();
  await expect(page.getByTestId('lolli-count')).toHaveText(
    'KRAS: 166 patients with a change, of 467 with panel results (35.5%), at 4 codons.',
  );
});

test('the gene in the address, one history entry per choice; by arm', async ({ page }) => {
  await page.goto('/en/analysis/');
  await ready(page);
  const t = tile(page, 'analysis-lollipop');
  // ERBB2 has no protein position: not offered
  await expect(page.getByTestId('lolli-gene').getByRole('button')).toHaveCount(8);
  const h = await page.evaluate(() => history.length);
  await t.getByRole('button', { name: 'TP53', exact: true }).click();
  await expect(page).toHaveURL(/[?&]gene=TP53\b/);
  expect(await page.evaluate(() => history.length)).toBe(h + 1);
  await expect(t.locator('h3')).toHaveText('TP53: where the protein is changed');
  await expect(t.getByRole('button', { name: 'TP53', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  // two classes: the legend shows both heads' shapes
  await expect(t.locator('.cl-lolli__legend li')).toHaveText([
    'Missense (one amino acid changed)',
    'Truncating (stop or frameshift)',
  ]);
  await expect(t.locator('.cl-lolli__legend path')).toHaveCount(1);
  await t.getByTestId('lolli-byarm').check();
  await expect(page.getByTestId('lolli-dir')).toContainText('KVR-3318 above the axis');
  await expect(t.getByTestId('tile-summary')).toContainText('235 patients of 467');
  await page.goBack();
  await expect(page).not.toHaveURL(/gene=/);
  await expect(t.locator('h3')).toHaveText('KRAS: where the protein is changed');
  // an address the page cannot read: the default
  await page.goto('/en/analysis/?gene=ERBB2');
  await ready(page);
  await expect(t.locator('h3')).toHaveText('KRAS: where the protein is changed');
});

test('the OncoPrint reading: pointer, keyboard (both arms), Escape, read out', async ({ page }) => {
  await page.goto('/en/analysis/');
  await ready(page);
  const reading = page.getByTestId('onco-reading');
  await expect(reading).toHaveText(/^Point at a column/);
  const svg = page.locator('.cl-onco__svg').first();
  await svg.scrollIntoViewIfNeeded();
  const box = (await svg.boundingBox())!;
  await page.mouse.move(box.x + 1, box.y + 10);
  // the first column of KVR-3318: an APC-altered patient (the top gene's block comes first)
  await expect(reading).toHaveText(/^ORVANTA-301-\S+ · KVR-3318: .*APC p\./);
  const layer = page.getByTestId('onco-layer');
  await layer.focus();
  await page.keyboard.press('Home');
  await expect(layer).toHaveAttribute('data-at', '0');
  await page.keyboard.press('End');
  await expect(layer).toHaveAttribute('data-at', '466');
  // the last control patient: no alteration of the panel (the columns' order puts them last)
  const none = ADGF.filter(
    (r) =>
      r['TRTP'] === 'Chemotherapy + Biologic' &&
      !ADGF.some((x) => x['USUBJID'] === r['USUBJID'] && x['AVALC'] !== 'NONE'),
  );
  const last = [...new Set(none.map((r) => String(r['USUBJID'])))].sort().at(-1)!;
  await expect(reading).toHaveAttribute('data-id', last);
  await expect(reading).toHaveText(`${last} · Control: no alteration in the panel.`);
  await expect(page.getByTestId('onco-live')).toHaveText(
    `${last} · Control: no alteration in the panel.`,
  );
  await page.keyboard.press('ArrowLeft');
  await expect(layer).toHaveAttribute('data-at', '465');
  // Page Up: ten back
  await page.keyboard.press('PageUp');
  await expect(layer).toHaveAttribute('data-at', '455');
  await page.keyboard.press('Escape');
  await expect(layer).not.toHaveAttribute('data-at');
  await expect(reading).toHaveText(/^Point at a column/);
});

test('the current group: one arm, RAS wild-type, no panel results, no patient', async ({
  page,
}) => {
  await page.goto('/en/analysis/');
  await ready(page);
  // "by arm" on, then one arm: the box is unchecked and disabled, as the chart is
  await page.getByTestId('lolli-byarm').check();
  // one arm: one panel, the shares of that arm
  await setGroup(page, {
    v: 1,
    population: 'ITT',
    where: { field: 'ADSL.TRT01P', op: 'in', value: ['Chemotherapy + Biologic'] },
  });
  await expect(page.getByTestId('onco-arm')).toHaveCount(1);
  const ctl = ids((r) => r['TRT01P'] === 'Chemotherapy + Biologic');
  await expect(
    page.locator('[data-testid=onco-gene][data-gene=TP53] [data-testid=onco-pct]'),
  ).toHaveText(`${((altered(ctl, 'TP53') / ctl.size) * 100).toFixed(1)}%`);
  await expect(page.getByTestId('lolli-byarm')).toBeDisabled();
  await expect(page.getByTestId('lolli-byarm')).not.toBeChecked();
  const t = tile(page, 'analysis-lollipop');
  await expect(t.getByTestId('tile-summary')).toContainText(
    `${altered(ctl, 'KRAS')} patients of ${ctl.size}`,
  );
  // RAS wild-type: no KRAS change to draw, said in words; TP53 still drawn
  await setGroup(page, {
    v: 1,
    population: 'ITT',
    where: { field: 'ADSL.RASSTAT', op: 'in', value: ['WILD-TYPE'] },
  });
  await expect(t.getByTestId('tile-empty')).toHaveText(
    'No patient of the current group has a KRAS protein change, so there is nothing to draw.',
  );
  await expect(
    page.locator('[data-testid=onco-gene][data-gene=KRAS] [data-testid=onco-pct]'),
  ).toHaveText('0.0%');
  await t.getByRole('button', { name: 'TP53', exact: true }).click();
  await expect(t.locator('.cl-chart[data-rendered]')).toBeAttached();
  const wild = ids((r) => r['RASSTAT'] === 'WILD-TYPE');
  await expect(t.getByTestId('tile-summary')).toContainText(
    `${altered(wild, 'TP53')} patients of ${wild.size}`,
  );
  // screened patients, none randomized: no panel results
  await setGroup(page, {
    v: 1,
    population: 'SCREENED',
    where: { field: 'ADSL.RANDFL', op: 'is', value: 'N' },
  });
  for (const id of ['analysis-oncoprint', 'analysis-lollipop'])
    await expect(tile(page, id).getByTestId('tile-empty')).toHaveText(
      'No patient of the current group has panel results (the panel tests randomized patients only), so there is nothing to draw.',
    );
  // every screened patient: the randomized ones counted, the others said
  await setGroup(page, { v: 1, population: 'SCREENED', where: { and: [] } });
  await expect(page.getByTestId('onco-untested')).toHaveText(
    '124 patients of the current group without panel results (not randomized) are not counted here.',
  );
  await expect(page.getByTestId('onco-arm')).toHaveCount(2);
  // nobody
  await setGroup(page, {
    v: 1,
    population: 'ITT',
    where: { field: 'ADSL.AGE', op: 'lt', value: 0 },
  });
  for (const id of ['analysis-oncoprint', 'analysis-lollipop'])
    await expect(tile(page, id).getByTestId('tile-empty')).toHaveText(
      'The current group has no patients, so there is nothing to draw.',
    );
});

test('a pointer over the OncoPrint never scrolls the page; a key scrolls only the box', async ({
  browser,
}) => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 700 } });
  await page.goto('/en/analysis/');
  await ready(page);
  // the chart's top 60 px in view at the bottom of the window
  const svg = page.locator('.cl-onco__svg').first();
  const top = await svg.evaluate((e) => e.getBoundingClientRect().top + window.scrollY);
  await page.evaluate((y) => window.scrollTo(0, y - 700 + 60), top);
  const before = await page.evaluate(() => window.scrollY);
  const box = (await svg.boundingBox())!;
  for (const dx of [5, 60, 200]) await page.mouse.move(box.x + dx, box.y + 10);
  await expect(page.getByTestId('onco-reading')).toHaveAttribute('data-id', /ORVANTA/);
  expect(await page.evaluate(() => window.scrollY)).toBe(before);
  await page.close();
  // a phone: the panels scroll sideways, the hint names the arm further right; End scrolls the
  // box (not the page) to the last patient
  const phone = await browser.newPage({ viewport: { width: 375, height: 900 } });
  await phone.goto('/en/analysis/');
  await ready(phone);
  await expect(phone.getByTestId('onco-more')).toHaveText(
    '→ The chart is wider than the screen: scroll it sideways to see Control (n = 231).',
  );
  const layer = phone.getByTestId('onco-layer');
  await layer.focus();
  const y = await phone.evaluate(() => window.scrollY);
  await phone.keyboard.press('End');
  const scroll = phone.locator('.cl-onco__scroll');
  await expect
    .poll(() => scroll.evaluate((e) => e.scrollLeft + e.clientWidth >= e.scrollWidth - 2))
    .toBe(true);
  expect(await phone.evaluate(() => window.scrollY)).toBe(y);
  await phone.keyboard.press('Home');
  await expect.poll(() => scroll.evaluate((e) => e.scrollLeft)).toBe(0);
  await phone.close();
});

test('terms: the classes, the codon and the protein change are explained in the captions', async ({
  page,
}) => {
  await page.goto('/en/analysis/');
  await ready(page);
  const term = (id: string, key: string) =>
    tile(page, id).locator(`[data-testid=term][data-term=${key}]`);
  for (const k of ['missense', 'truncating', 'amplification'])
    await expect(term('analysis-oncoprint', k)).toHaveCount(1);
  for (const k of ['codon', 'protein_change'])
    await expect(term('analysis-lollipop', k)).toHaveCount(1);
  await term('analysis-lollipop', 'protein_change').focus();
  await expect(page.getByTestId('term-pop')).toContainText('p.G12D');
});

test('plain language: a how-to line on both tiles, the classes in everyday words', async ({
  page,
}) => {
  await page.goto('/en/analysis/?plain=1');
  await ready(page);
  for (const id of ['analysis-oncoprint', 'analysis-lollipop'])
    await expect(tile(page, id).getByTestId('tile-howto')).not.toBeEmpty();
  await expect(page.locator('.cl-onco__legend li').first()).toHaveText(
    'One building block swapped',
  );
  await expect(tile(page, 'analysis-oncoprint').locator('h3')).toHaveText(
    'Which genes are changed, patient by patient',
  );
});

test.describe('reserved heights', () => {
  for (const width of [375, 1280])
    test(`opened scrolled to the genomics section at ${width} px: no large layout shift`, async ({
      browser,
    }) => {
      const page = await browser.newPage({ viewport: { width, height: 900 } });
      await page.addInitScript(() => {
        const w = window as unknown as { __cls: number };
        w.__cls = 0;
        new PerformanceObserver((list) => {
          for (const e of list.getEntries() as unknown as {
            value: number;
            hadRecentInput: boolean;
          }[])
            if (!e.hadRecentInput) w.__cls += e.value;
        }).observe({ type: 'layout-shift', buffered: true });
        // the browser's scroll restoration, once the section is there
        const go = () => {
          const el = document.getElementById('analysis-genomics');
          if (el) window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 100);
          else requestAnimationFrame(go);
        };
        requestAnimationFrame(go);
      });
      await page.goto('/en/analysis/');
      await expect(
        page.locator('[data-testid=view-analysis-lollipop] .cl-chart[data-rendered]'),
      ).toBeAttached({ timeout: 30_000 });
      await page.waitForTimeout(500);
      const cls = await page.evaluate(() => (window as unknown as { __cls: number }).__cls);
      expect(cls, `${width}`).toBeLessThan(0.1);
      await page.close();
    });
});

test.describe('screenshot baselines', () => {
  test.use({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
  for (const mode of ['light', 'dark'] as const)
    test(`the two charts, ${mode}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: mode });
      await page.goto('/en/analysis/');
      await ready(page);
      const tall = await page.evaluate(() => Math.ceil(document.documentElement.scrollHeight));
      await page.setViewportSize({ width: 1280, height: tall });
      await page.addStyleTag({ content: '.cl-chart { will-change: transform; }' });
      await page.mouse.move(0, 0);
      await page.evaluate(() => document.fonts.ready);
      await expect(page.locator('.cl-onco__grid')).toHaveScreenshot(`oncoprint-${mode}.png`);
      await expect(tile(page, 'analysis-lollipop').locator('.cl-chart')).toHaveScreenshot(
        `lollipop-${mode}.png`,
      );
    });
});
