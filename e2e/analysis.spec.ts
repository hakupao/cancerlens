import type { Page } from '@playwright/test';
import type { AggregateResult, FlowResult } from '../src/engine/aggregate/index.ts';
import type { Table1Result } from '../src/engine/analysis/index.ts';
import { evaluate } from '../src/engine/query/index.ts';
import {
  AUX_KEYS,
  boxesOf,
  CONSORT_AUX,
  CONSORT_FLOW,
  consortModel,
  STUDY,
  type AuxKey,
} from '../src/ui/analysis/consortModel.ts';
import { TABLE1 } from '../src/ui/pages/requests.ts';
import { engine, preparedData, RAS_WILD_LEFT } from './engine';
import { expect, int, test, tile, waitForData } from './fixtures';

/**
 * The analysis page, population section (Step 17a part A): the CONSORT diagram describes the
 * whole study whatever the current group, every box sets exactly its patients as the current
 * group (with Undo), and the baseline table equals the engine, its tests hidden by default.
 */
const setGroup = (page: Page, g: unknown) =>
  page.evaluate(
    (x) =>
      (
        window as unknown as { cancerlens: { group: { set: (y: unknown) => boolean } } }
      ).cancerlens.group.set(x),
    g,
  );
const groupNow = (page: Page) =>
  page.evaluate(() =>
    (window as unknown as { cancerlens: { group: { get: () => unknown } } }).cancerlens.group.get(),
  );

function consortNode() {
  const flow = engine<FlowResult>(CONSORT_FLOW, STUDY);
  const aux = Object.fromEntries(
    AUX_KEYS.map((k) => [k, engine<AggregateResult>(CONSORT_AUX[k], STUDY)]),
  ) as Record<AuxKey, AggregateResult>;
  return consortModel(flow, aux)!;
}

test.describe('CONSORT', () => {
  test('describes the whole study, not the current group; badge, ⓘ and Inspector say so', async ({
    page,
  }) => {
    await page.goto('/en/analysis/');
    await waitForData(page);
    expect(await setGroup(page, RAS_WILD_LEFT)).toBe(true);
    await expect(page.getByTestId('group-current')).toHaveText('222');
    const t = tile(page, 'analysis-consort');
    const want = boxesOf(consortNode());
    const got = await t
      .locator('[data-box]')
      .evaluateAll((els) =>
        els.map((e) => [e.getAttribute('data-box'), Number(e.getAttribute('data-n'))]),
      );
    expect(got).toEqual(want.map((b) => [b.id, b.n]));
    await t.getByTestId('tile-method').click();
    const pop = page.locator('[data-testid=method-popover][data-state=open]');
    await expect(pop).toContainText('All screened patients: 591 patients in the whole study');
    await page.keyboard.press('Escape');
    // the Inspector: the fixed group, the trunk editable, the further requests read-only
    await t.hover();
    await t.getByTestId('tile-inspect').click();
    const drawer = page.getByRole('region', { name: 'Inspector' });
    await expect(drawer.getByTestId('request-group')).toContainText('"SCREENED"');
    await expect(drawer.getByTestId('request-group')).not.toContainText('RASSTAT');
    await expect(drawer.getByText('Group of this view (the whole study, fixed')).toBeVisible();
    await expect(drawer.getByTestId('request-related').locator('pre')).toHaveCount(AUX_KEYS.length);
    // an edited trunk is shown as its table, still with the whole study
    await drawer
      .getByTestId('request-editor')
      .fill(JSON.stringify({ ...CONSORT_FLOW, steps: ['ADSL.TRT01P', 'ADSL.SEX'] }));
    await drawer.getByTestId('request-run').click();
    await expect(t.getByTestId('modified')).toBeVisible();
    await expect(t.getByTestId('tile-table')).toBeVisible();
    await expect(t.getByTestId('consort')).toHaveCount(0);
    await drawer.getByTestId('request-restore').click();
    await expect(t.getByTestId('consort')).toBeVisible();
    // the same steps with another option (missing dropped) is another request: its table (L13)
    await drawer
      .getByTestId('request-editor')
      .fill(JSON.stringify({ ...CONSORT_FLOW, missing: 'drop' }));
    await drawer.getByTestId('request-run').click();
    await expect(t.getByTestId('tile-table')).toBeVisible();
    await expect(t.getByTestId('consort')).toHaveCount(0);
    await drawer.getByTestId('request-restore').click();
    await expect(t.getByTestId('consort')).toBeVisible();
  });

  test('texts for a reader: screening reasons as what happened, no codes in the ⓘ; its fields', async ({
    page,
  }) => {
    await page.goto('/en/analysis/');
    await waitForData(page);
    const t = tile(page, 'analysis-consort');
    const reasons = t.getByTestId('consort-reasons').first();
    await expect(reasons).toContainText('Why not randomized');
    await expect(reasons).toContainText('Not met: a measurable tumour (RECIST 1.1)');
    await expect(reasons).toContainText('Exclusion criterion met: dMMR / MSI-H tumour');
    await expect(reasons).toContainText('The patient withdrew consent');
    await t.getByTestId('tile-method').click();
    const pop = page.locator('[data-testid=method-popover][data-state=open]');
    // the method in words (L10); the sources list every request's fields (L14)
    await expect(pop.locator('p').nth(1)).not.toContainText(/TRT01|ADSL/);
    for (const f of ['ADSL.SCRFREAS', 'ADSL.DCTREAS', 'ADSL.SAFFL', 'ADSL.RSEVALFL'])
      await expect(pop.locator('code', { hasText: f })).toHaveCount(1);
    await page.keyboard.press('Escape');
    await page.goto('/ja/analysis/');
    await waitForData(page);
    await expect(
      tile(page, 'analysis-consort').getByTestId('consort-reasons').first(),
    ).toContainText('除外基準に該当：dMMR / MSI-H の腫瘍');
  });

  test('every box: "Set as current group" gives the box count in the strip; Undo restores', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await page.goto('/en/analysis/');
    await waitForData(page);
    const t = tile(page, 'analysis-consort');
    const boxes = boxesOf(consortNode());
    const P = preparedData();
    for (const b of boxes) {
      // the engine agrees with the box (also checked in src/ui/analysis/consortModel.test.ts)
      const e = evaluate(P, b.group);
      expect(e.ok && e.count, b.id).toBe(b.n);
      const before = await groupNow(page);
      const btn = t.locator(`[data-box="${b.id}"]`);
      await btn.click();
      const pop = page.locator('[data-testid=consort-pop][data-state=open]');
      await expect(pop.getByTestId('consort-pop-n')).toHaveText(
        `${b.n.toLocaleString('en-US')} patients`,
      );
      await pop.getByTestId('consort-set').click();
      await expect(page.getByTestId('group-current')).toHaveText(b.n.toLocaleString('en-US'));
      await expect(t.getByTestId('consort-undo')).toBeFocused();
      expect(await groupNow(page)).toEqual(b.group);
      await page.keyboard.press('Enter');
      await expect(btn).toBeFocused();
      expect(await groupNow(page)).toEqual(before);
    }
  });

  test('the condition in words; the 10 s Undo hands the focus to the status line', async ({
    page,
  }) => {
    await page.clock.install();
    await page.goto('/en/analysis/');
    await waitForData(page);
    const t = tile(page, 'analysis-consort');
    const box = t.locator('[data-box^="saf|"]').first();
    await box.focus();
    await page.keyboard.press('Enter');
    const pop = page.locator('[data-testid=consort-pop][data-state=open]');
    await expect(pop.getByTestId('consort-pop-condition')).toHaveText(/^All screened patients; /);
    // the fields by name, without the variable names (D58 ⑧)
    await expect(pop.getByTestId('consort-pop-condition')).toContainText('Actual treatment: ');
    await expect(pop.getByTestId('consort-pop-condition')).toContainText('Safety population: ');
    await expect(pop.getByTestId('consort-pop-condition')).not.toContainText(/TRT01A|SAFFL/);
    await page.keyboard.press('Tab');
    await expect(pop.getByTestId('consort-set')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(t.getByTestId('consort-undo')).toBeFocused();
    await expect(t.getByTestId('consort-status')).toContainText('Set as the current group');
    await page.clock.runFor(10_500);
    await expect(t.getByTestId('consort-undo')).toHaveCount(0);
    await expect(t.getByTestId('consort-status')).toBeFocused();
    expect(await page.evaluate(() => document.activeElement === document.body)).toBe(false);
  });
});

test.describe('Table 1', () => {
  test('numbers equal the engine for the current group; tests hidden until switched on', async ({
    page,
  }) => {
    await page.goto('/en/analysis/');
    await waitForData(page);
    for (const g of [null, RAS_WILD_LEFT]) {
      if (g) expect(await setGroup(page, g)).toBe(true);
      const want = engine<Table1Result>(TABLE1, g ?? undefined);
      const t = tile(page, 'analysis-table1');
      const tab = t.getByTestId('table1');
      await expect(tab.getByTestId('t1-col')).toHaveText(
        ['KVR-3318n = ', 'Controln = ', 'Totaln = '].map(
          (s, i) =>
            new RegExp(
              `^${s}${(i < 2 ? want.columns[i]!.n : want.total).toLocaleString('en-US')}$`,
            ),
        ),
      );
      await expect(tab.getByTestId('t1-p')).toHaveCount(0);
      // counts and shares, in reading order, from data-value / data-share
      const cells = await tab
        .locator('tbody td[data-value]')
        .evaluateAll((els) => els.map((e) => Number(e.getAttribute('data-value'))));
      const expected = want.rows.flatMap((r) =>
        r.kind === 'number'
          ? [
              ...[...r.summaries, r.total].map((s) => s.n),
              ...[...r.summaries, r.total].map((s) => s.mean ?? NaN),
              ...[...r.summaries, r.total].map((s) => s.median ?? NaN),
              ...[...r.summaries, r.total].map((s) => s.min ?? NaN),
              ...(r.summaries.some((s) => s.missing > 0)
                ? [...r.summaries, r.total].map((s) => s.missing)
                : []),
            ]
          : [
              // a value no patient of the group has is not drawn (L2)
              ...r.levels.filter((l) => l.total > 0).flatMap((l) => [...l.counts, l.total]),
              ...(r.missing.total > 0 ? [...r.missing.counts, r.missing.total] : []),
            ],
      );
      expect(cells.length).toBe(expected.length);
      cells.forEach((v, i) => expect(v, `cell ${i}`).toBeCloseTo(expected[i]!, 10));
      await t.getByTestId('t1-tests').check();
      const ps = await tab
        .getByTestId('t1-p')
        .evaluateAll((els) =>
          els.map((e) =>
            e.hasAttribute('data-value') ? Number(e.getAttribute('data-value')) : null,
          ),
        );
      expect(ps.length).toBe(want.rows.length);
      ps.forEach((p, i) => {
        const w = want.rows[i]!.test;
        if (w.status !== 'ok') expect(p).toBeNull();
        else expect(p!).toBeCloseTo(w.p!, 12);
      });
      const names = await tab.getByTestId('t1-test').allInnerTexts();
      names.forEach((n, i) => {
        const w = want.rows[i]!.test;
        const name = {
          chisq: 'χ² test',
          fisher: "Fisher's exact test",
          wilcoxon: 'Wilcoxon rank-sum test',
        }[w.name!];
        expect(n.replace('*', '')).toBe(name);
        expect(n.includes('*'), `${want.rows[i]!.field} ${n}`).toBe(
          w.name === 'chisq' && w.minExpected !== null && w.minExpected < 5,
        );
      });
      await t.getByTestId('t1-tests').uncheck();
      await expect(tab.getByTestId('t1-p')).toHaveCount(0);
      // the data table: every value (the empty ones too), and the tests only when switched on
      await t.getByTestId('as-table').click();
      const data = t.getByTestId('tile-table');
      await expect(data.locator('thead th')).toHaveCount(4);
      await expect(data.locator('tbody tr').filter({ hasText: 'ECOG 4' })).toHaveCount(1);
      await t.getByTestId('t1-tests').check();
      await expect(data.locator('thead th')).toHaveCount(6);
      await expect(data.locator('thead th').nth(4)).toHaveText('Test');
      await t.getByTestId('t1-tests').uncheck();
      await t.getByRole('button', { name: 'Table', exact: true }).click();
      await expect(tab).toBeVisible();
    }
    expect(int(await page.getByTestId('group-current').textContent())).toBe(222);
  });

  test('table semantics: caption, column and row heads; the first column stays at 375 px', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 800 });
    await page.goto('/en/analysis/');
    await waitForData(page);
    const tab = tile(page, 'analysis-table1').locator('table');
    await expect(tab.locator('caption')).toHaveText('Baseline characteristics');
    expect(await tab.locator('thead th[scope=col]').count()).toBe(4);
    expect(await tab.locator('tbody th[scope=rowgroup]').count()).toBe(
      (TABLE1['rows'] as string[]).length,
    );
    const scroller = tile(page, 'analysis-table1').locator('.cl-t1__scroll');
    const first = tab.locator('tbody th[scope=row]').first();
    const x0 = (await first.boundingBox())!.x;
    await scroller.evaluate((e) => (e.scrollLeft = 200));
    expect((await first.boundingBox())!.x).toBeCloseTo(x0, 0);
    // no sideways scroll of the page
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      375,
    );
    // CONSORT: arms stacked, every box inside its tile
    const arms = tile(page, 'analysis-consort').getByTestId('consort-arm');
    const [a, b] = [(await arms.nth(0).boundingBox())!, (await arms.nth(1).boundingBox())!];
    expect(b.y).toBeGreaterThan(a.y + a.height - 1);
    const tb = (await tile(page, 'analysis-consort').boundingBox())!;
    for (const box of await tile(page, 'analysis-consort').locator('[data-box]').all()) {
      const r = (await box.boundingBox())!;
      expect(r.x).toBeGreaterThanOrEqual(tb.x);
      expect(r.x + r.width).toBeLessThanOrEqual(tb.x + tb.width + 0.5);
    }
  });
});

test.describe('reserved heights', () => {
  for (const width of [768, 1280])
    test(`loaded with a scroll position (reload, Back) at ${width} px: no large layout shift`, async ({
      browser,
    }) => {
      for (const y of [2500, 4200]) {
        const page = await browser.newPage({ viewport: { width, height: 900 } });
        await page.addInitScript((to) => {
          const w = window as unknown as { __cls: number };
          w.__cls = 0;
          new PerformanceObserver((list) => {
            for (const e of list.getEntries() as unknown as {
              value: number;
              hadRecentInput: boolean;
            }[])
              if (!e.hadRecentInput) w.__cls += e.value;
          }).observe({ type: 'layout-shift', buffered: true });
          // the browser's scroll restoration: as soon as the page is long enough
          const go = () => {
            if (document.body && document.body.scrollHeight > to + 900) window.scrollTo(0, to);
            else requestAnimationFrame(go);
          };
          requestAnimationFrame(go);
        }, y);
        await page.goto('/en/analysis/?t1=1');
        await expect(
          page.locator('[data-testid=view-analysis-forest] .cl-chart[data-rendered]'),
        ).toBeAttached({ timeout: 30_000 });
        await page.waitForTimeout(500);
        const cls = await page.evaluate(() => (window as unknown as { __cls: number }).__cls);
        expect(cls, `${width} scrolled to ${y}`).toBeLessThan(0.1);
        await page.close();
      }
    });
});

// Step 56b: the sections are drawn one task after another only the first time the data is there
// in a page load; back on the page by a link, every tile is drawn at once, as before. (The five
// tiles drawn with code of their own - competing risks, cut-point, OncoPrint, lollipop, replay -
// show their loading state for a moment on every mount, as before Step 56b.)
const OWN_CODE = [
  'view-analysis-cif',
  'view-analysis-cutpoint',
  'view-analysis-oncoprint',
  'view-analysis-lollipop',
  'view-analysis-replay',
];
test('back on the page by a link: the tiles are drawn at once, no loading placeholder', async ({
  page,
}) => {
  test.setTimeout(90_000);
  await page.goto('/en/analysis/');
  await waitForData(page);
  await expect(tile(page, 'analysis-cutpoint').locator('.cl-chart')).toHaveAttribute(
    'data-rendered',
    /.*/,
    { timeout: 30_000 },
  );
  const nav = page.getByRole('navigation', { name: 'Modules' });
  await nav.getByRole('link', { name: 'Charts' }).click();
  await page.waitForURL('**/en/charts/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Charts');
  await page.waitForTimeout(1000);
  // from here on: the tile of every loading placeholder put on the page
  await page.evaluate(() => {
    const w = window as unknown as { __placeholders: string[] };
    w.__placeholders = [];
    new MutationObserver((list) => {
      for (const m of list)
        for (const n of m.addedNodes) {
          if (!(n instanceof Element)) continue;
          const found = n.matches('.cl-tile__skeleton')
            ? [n]
            : [...n.querySelectorAll('.cl-tile__skeleton')];
          for (const k of found)
            w.__placeholders.push(
              k.closest('[data-testid^=view-]')?.getAttribute('data-testid') ?? '?',
            );
        }
    }).observe(document.body, { childList: true, subtree: true });
  });
  await nav.getByRole('link', { name: 'Analysis' }).click();
  await page.waitForURL('**/en/analysis/');
  await expect(tile(page, 'analysis-cutpoint').locator('.cl-chart')).toHaveAttribute(
    'data-rendered',
    /.*/,
    { timeout: 30_000 },
  );
  await page.waitForTimeout(500);
  const seen = await page.evaluate(
    () => (window as unknown as { __placeholders: string[] }).__placeholders,
  );
  expect(seen.filter((id) => !OWN_CODE.includes(id))).toEqual([]);
});
