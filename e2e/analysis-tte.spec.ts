/* eslint-disable @typescript-eslint/no-explicit-any -- the reference JSON is read untyped */
import { readFileSync } from 'node:fs';
import type { Locator, Page } from '@playwright/test';
import type { ForestResult, KmResult, TteResult } from '../src/engine/analysis/index.ts';
import { readAt, stopsOf } from '../src/ui/analysis/crosshairReading.ts';
import { subgroupGroup } from '../src/ui/analysis/subgroup.ts';
import { makeFormat } from '../src/ui/charts/format.ts';
import { forestBody, kmBody, tteBody } from '../src/ui/pages/requests.ts';
import { engine, ITT } from './engine';
import { expect, test, waitForData } from './fixtures';

/**
 * The analysis page, time-to-event section (Step 17a part B): every number shown equals the
 * reference of scripts/reference/page_reference.py, written with the page's own formatting rules
 * (and, for the stratified PFS comparison, as literal strings from request-protocol §4.6); the
 * crosshair's three readings; the forest plot's rows show their subgroup on the curves and the
 * comparison; the address; the group limits; the keyboard path.
 */
const EX = JSON.parse(
  readFileSync(new URL('../scripts/reference/page-expected.json', import.meta.url), 'utf8'),
) as any;
const f = makeFormat('en');
const tile = (page: Page, id: string) => page.getByTestId(`view-${id}`);
const chartOf = (page: Page, id: string) => tile(page, id).locator('.cl-chart');
async function drawn(page: Page, id: string) {
  await expect(chartOf(page, id)).toHaveAttribute('data-rendered', /\d/, { timeout: 30_000 });
}
const riskNumbers = (t: Locator) =>
  t
    .getByTestId('risk-table')
    .locator('.cl-risk__row')
    .evaluateAll((rows) =>
      rows.map((r) => [...r.querySelectorAll('.cl-risk__n')].map((n) => n.textContent)),
    );
const focusIsNotBody = (page: Page) =>
  page.evaluate(() => document.activeElement !== null && document.activeElement !== document.body);

test.describe('page numbers = the reference', () => {
  test('literal strings of request-protocol §4.6 example 9 (PFS, stratified)', async ({ page }) => {
    await page.goto('/en/analysis/');
    await waitForData(page);
    const ro = tile(page, 'analysis-tte').getByTestId('tte-readout');
    await expect(ro.getByTestId('tte-hr')).toHaveText('0.73');
    await expect(ro).toContainText('95% CI 0.57–0.92');
    await expect(ro.getByTestId('tte-p')).toHaveText('p, stratified log-rank test 0.008');
    await expect(ro.locator('td')).toHaveText(['236', '231', '131', '158', '11.2', '9.3']);
  });

  test('the readout says whether its hazard ratio is stratified (D58 ②), plain wording too', async ({
    page,
  }) => {
    const label = (p: Page) =>
      tile(p, 'analysis-tte').getByTestId('tte-readout').locator('.cl-readout__k').first();
    for (const [locale, strat, unstrat] of [
      ['en', 'PFS hazard ratio (HR, stratified)', 'PFS hazard ratio (HR, unstratified)'],
      ['zh', 'PFS 风险比（HR，分层）', 'PFS 风险比（HR，不分层）'],
      ['ja', 'PFS のハザード比（HR、層別）', 'PFS のハザード比（HR、層別なし）'],
    ] as const) {
      await page.goto(`/${locale}/analysis/`);
      await waitForData(page);
      await expect(label(page)).toHaveText(strat);
      // a subgroup picked on the forest plot: unstratified
      await page.goto(`/${locale}/analysis/?sub=ADSL.SEX:M`);
      await waitForData(page);
      await expect(label(page)).toHaveText(unstrat);
    }
    // plain wording: the same rule, without the statistical terms
    await page.goto('/en/analysis/?plain=1');
    await waitForData(page);
    await expect(label(page)).toHaveText(/taking the assignment features into account$/);
    await page.goto('/en/analysis/?plain=1&sub=ADSL.SEX:M');
    await waitForData(page);
    await expect(label(page)).toHaveText(/without the assignment features$/);
  });

  test('three endpoints: risk tables and the comparison (n, events, medians, HR, CI, p)', async ({
    page,
  }) => {
    let shown = 0;
    for (const ep of ['PFS', 'OS', 'DOR'] as const) {
      await page.goto(ep === 'PFS' ? '/en/analysis/' : `/en/analysis/?ep=${ep}`);
      await waitForData(page);
      await drawn(page, 'analysis-km');
      const km = EX.km[`${ep}|TRT01P`];
      const want = km.curves.map((c: { atRisk: number[] }) => c.atRisk.map((n) => f.int(n)));
      expect(await riskNumbers(tile(page, 'analysis-km'))).toEqual(want);
      shown += want.flat().length;
      const t = EX.tte[ep];
      const ro = tile(page, 'analysis-tte').getByTestId('tte-readout');
      await expect(ro.getByTestId('tte-hr')).toHaveText(f.hr(t.stratified.hr));
      await expect(ro).toContainText(
        `95% CI ${f.range(t.stratified.lower, t.stratified.upper, f.hr)}`,
      );
      await expect(ro.getByTestId('tte-p').locator('b')).toHaveText(f.p(t.stratified.p));
      const arms = t.arms as {
        n: number;
        events: number;
        median_statsmodels: number | null;
        median_lifelines: number | null;
      }[];
      await expect(ro.locator('td')).toHaveText([
        ...arms.map((a) => f.int(a.n)),
        ...arms.map((a) => f.int(a.events)),
        ...arms.map((a) => f.months(a.median_lifelines === null ? null : a.median_statsmodels)),
      ]);
      shown += 9;
      // the forest plot follows the endpoint: its title and caption too (M3)
      const forest = tile(page, 'analysis-forest');
      await expect(forest.getByRole('heading')).toHaveText(
        `${{ PFS: 'PFS', OS: 'OS', DOR: 'DoR' }[ep]} by subgroup`,
      );
      await expect(forest.locator('.cl-panel__cap')).toContainText(
        {
          PFS: 'the effect on progression-free survival',
          OS: 'the effect on overall survival',
          DOR: 'the duration of response looks similar',
        }[ep],
      );
      if (ep === 'DOR')
        await expect(tile(page, 'analysis-km').getByTestId('km-dor-note')).toHaveText(
          `${km.excludedNoRecord} patients without a response are not in this chart: duration of response only exists for responders.`,
        );
    }
    console.log(`PAGE NUMBERS (endpoints): ${shown}`);
  });

  test('two other groupings (sex, ECOG): risk tables and medians in the table view', async ({
    page,
  }) => {
    let shown = 0;
    for (const by of ['SEX', 'ECOGBL'])
      for (const ep of ['PFS', 'OS'] as const) {
        await page.goto(`/en/analysis/?${ep === 'OS' ? 'ep=OS&' : ''}km=ADSL.${by}`);
        await waitForData(page);
        await drawn(page, 'analysis-km');
        const w = EX.km[`${ep}|${by}`];
        const t = tile(page, 'analysis-km');
        // the risk table lists the levels with patients (no empty curve is drawn)
        expect(await riskNumbers(t)).toEqual(
          w.curves
            .filter((c: { n: number }) => c.n > 0)
            .map((c: { atRisk: number[] }) => c.atRisk.map((n) => f.int(n))),
        );
        await t.getByTestId('as-table').click();
        const rows = t.getByTestId('tile-table').locator('tbody tr');
        await expect(rows).toHaveCount(w.curves.length);
        for (const [i, c] of (w.curves as any[]).entries()) {
          const cells = rows.nth(i).locator('td');
          await expect(cells.nth(0)).toHaveText(f.int(c.n));
          await expect(cells.nth(1)).toHaveText(f.int(c.events));
          const med = c.n === 0 || c.median_lifelines === null ? null : c.median_statsmodels;
          await expect(cells.nth(2)).toHaveText(c.n === 0 ? f.months(null) : f.months(med));
          shown += 3 + c.atRisk.length;
        }
        await expect(tile(page, 'analysis-tte')).toContainText('whatever the curves are drawn by');
      }
    console.log(`PAGE NUMBERS (groupings): ${shown}`);
  });

  test('other languages, spot checks (ja, zh)', async ({ page }) => {
    for (const [loc, tag] of [
      ['ja', 'ja'],
      ['zh', 'zh'],
    ] as const) {
      const g = makeFormat(tag);
      await page.goto(`/${loc}/analysis/?ep=OS`);
      await waitForData(page);
      const ro = tile(page, 'analysis-tte').getByTestId('tte-readout');
      await expect(ro.getByTestId('tte-hr')).toHaveText(g.hr(EX.tte.OS.stratified.hr));
      await expect(ro.getByTestId('tte-p').locator('b')).toHaveText(g.p(EX.tte.OS.stratified.p));
    }
  });
});

test.describe('crosshair', () => {
  test('three positions: an event time, a censoring-only time, before the first event', async ({
    page,
  }) => {
    await page.goto('/en/analysis/');
    await waitForData(page);
    await drawn(page, 'analysis-km');
    const km = engine<KmResult>(kmBody('PFS'));
    const stops = stopsOf(km.curves);
    const x = tile(page, 'analysis-km').getByTestId('crosshair');
    const box = x.getByTestId('crosshair-readout');
    const check = async (t: number) => {
      await expect(x).toHaveAttribute('data-t', String(t));
      await expect(box.getByTestId('xhair-time')).toHaveText(
        `Month ${f.num(t / 30.4375, 1)} (day ${f.int(t)})`,
      );
      for (const [i, c] of km.curves.entries()) {
        const r = readAt(c, t);
        const row = box.getByTestId('xhair-row').nth(i);
        await expect(row.getByTestId('xhair-s')).toHaveText(f.pct(r.surv));
        await expect(row.getByTestId('xhair-ci')).toHaveText(
          r.lower === null ? '—' : `${f.pct(r.lower)}–${f.pct(r.upper)}`,
        );
        await expect(row.getByTestId('xhair-risk')).toHaveText(`${f.int(r.atRisk)} at risk`);
        await expect(row.getByTestId('xhair-events')).toHaveText(`${f.int(r.events)} events`);
        // at a row time the reading is that row of the engine
        const at = c.rows.find((x) => x.t === t);
        if (at) {
          expect(r.surv).toBe(at.surv);
          expect(r.atRisk).toBe(at.nRisk);
        }
      }
    };
    // a stop where the first curve has an event, one where nothing but censoring happens
    const c0 = km.curves[0]!;
    const ev = c0.rows.find((r) => r.nEvent > 0 && r.t > 30)!.t;
    const cens = stops.find((t) =>
      km.curves.every((c) => !c.rows.some((r) => r.t === t && r.nEvent > 0)),
    )!;
    await x.focus();
    await page.keyboard.press('Home');
    await expect(x).toHaveAttribute('data-t', String(stops[0]));
    for (const target of [cens, ev]) {
      await page.keyboard.press('Home');
      for (let i = 0; i < stops.indexOf(target); i++) await page.keyboard.press('ArrowRight');
      await check(target);
    }
    // the risk table marks the column of the last risk time at or before t, and names it (L1)
    await expect(tile(page, 'analysis-km').locator('.cl-risk__n[data-mark=true]')).toHaveCount(
      km.curves.length,
    );
    await page.keyboard.press('End');
    await check(stops[stops.length - 1]!);
    // at the end: the last risk time at or before the line, not month 0; the note names it
    const end = stops[stops.length - 1]!;
    const want = Math.max(...km.riskTimes.filter((t) => t <= end));
    expect(want).toBeGreaterThan(0);
    const marked = tile(page, 'analysis-km').locator('.cl-risk__n[data-mark=true]');
    await expect(marked.first()).toHaveAttribute('data-t', String(want));
    await expect(tile(page, 'analysis-km').getByTestId('risk-mark-note')).toHaveText(
      ` · marked: the column of month ${f.monthsShort(want)}, the last at or before the line`,
    );
    await page.keyboard.press('Escape');
    await expect(box).toHaveCount(0);
    // before the first event: a tap at the left edge (day 0): S = 100%, no interval
    const bb = (await x.boundingBox())!;
    await page.mouse.click(bb.x + 0.1, bb.y + 20);
    const t0 = Number(await x.getAttribute('data-t'));
    expect(t0).toBeLessThan(Math.min(...km.curves.map((c) => c.rows.find((r) => r.nEvent > 0)!.t)));
    await check(t0);
    await expect(box.getByTestId('xhair-ci').first()).toHaveText('—');
    // read out once, 600 ms after the last move, the last sentence only
    const live = tile(page, 'analysis-km').getByTestId('xhair-live');
    await expect(live).toContainText(`(day ${t0})`);
  });

  test('read out: 600 ms debounce, only the last position', async ({ page }) => {
    await page.clock.install();
    await page.goto('/en/analysis/');
    await waitForData(page);
    await drawn(page, 'analysis-km');
    const x = tile(page, 'analysis-km').getByTestId('crosshair');
    const live = tile(page, 'analysis-km').getByTestId('xhair-live');
    await x.focus();
    for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowRight');
    await page.clock.runFor(300);
    await expect(live).toHaveText('');
    await page.clock.runFor(400);
    const t = await x.getAttribute('data-t');
    await expect(live).toContainText(`(day ${t})`);
  });
});

test.describe('forest plot → curves and comparison', () => {
  test('every row (PFS and OS): KM n and events per arm = the row; the comparison = the row', async ({
    page,
  }) => {
    test.setTimeout(240_000);
    let rowsChecked = 0;
    for (const ep of ['PFS', 'OS'] as const) {
      await page.goto(ep === 'PFS' ? '/en/analysis/?' : '/en/analysis/?ep=OS');
      await waitForData(page);
      await drawn(page, 'analysis-forest');
      // every level, the empty ones too
      await tile(page, 'analysis-forest').getByText('Show levels without patients').click();
      const forest = engine<ForestResult>(forestBody(ep));
      const buttons = tile(page, 'analysis-forest').getByTestId('forest-row');
      await expect(buttons).toHaveCount(forest.rows.length + 1);
      const km = tile(page, 'analysis-km');
      await km.getByTestId('as-table').click();
      for (const [i, row] of forest.rows.entries()) {
        const b = buttons.nth(i + 1);
        await b.click();
        await expect(b).toHaveAttribute('aria-pressed', 'true');
        await expect(km.getByTestId('km-subgroup')).toBeVisible();
        const sub = { field: row.field!, key: row.missing ? null : row.key };
        const g = subgroupGroup(ITT as never, sub);
        if (!g.ok) throw new Error(g.code);
        // the KM of the subgroup is the km request run on its own with that group
        const alone = engine<KmResult>(kmBody(ep), g.group);
        if (row.n === 0) {
          // an empty level: said in words, nothing drawn
          await expect(km.getByTestId('tile-empty')).toHaveText(
            'This subgroup has no patients in the current group, so there is nothing to draw.',
          );
          expect(alone.curves.every((c) => c.n === 0)).toBe(true);
          rowsChecked++;
          continue;
        }
        const trs = km.getByTestId('tile-table').locator('tbody tr');
        await expect(trs).toHaveCount(alone.curves.length);
        for (const [j, c] of alone.curves.entries()) {
          const arm = row.arms.find((a) => a.key === c.key)!;
          expect(c.n, `${row.field} ${row.key}`).toBe(arm.n);
          expect(c.events).toBe(arm.events);
          await expect(trs.nth(j).locator('td').nth(0)).toHaveText(f.int(arm.n));
          await expect(trs.nth(j).locator('td').nth(1)).toHaveText(f.int(arm.events));
        }
        const ro = tile(page, 'analysis-tte');
        if (row.status === 'ok') {
          await expect(ro.getByTestId('tte-hr')).toHaveText(f.hr(row.hr));
          await expect(ro).toContainText(`95% CI ${f.range(row.lower, row.upper, f.hr)}`);
          const tte = engine<TteResult>(tteBody(ep, false), g.group);
          expect(Math.abs(tte.hr!.estimate! - row.hr!)).toBeLessThan(1e-12);
          expect(Math.abs(tte.hr!.lower! - row.lower!)).toBeLessThan(1e-12);
        } else await expect(ro.getByTestId('tte-hr')).toHaveCount(0);
        await expect(ro).toContainText('unstratified');
        rowsChecked++;
      }
      // the same row again cancels; the overall row cancels
      await buttons.nth(1).click();
      await buttons.nth(1).click();
      await expect(km.getByTestId('km-subgroup')).toHaveCount(0);
      await buttons.nth(1).click();
      await buttons.nth(0).click();
      await expect(km.getByTestId('km-subgroup')).toHaveCount(0);
      await expect(buttons.nth(0)).toHaveAttribute('aria-pressed', 'true');
    }
    console.log(`FOREST ROWS LINKED: ${rowsChecked}`);
    expect(rowsChecked).toBeGreaterThanOrEqual(50);
  });

  test('a subgroup brings the curves back to the arms and says so; × gives the focus to the row', async ({
    page,
  }) => {
    await page.goto('/en/analysis/?km=ADSL.SEX');
    await waitForData(page);
    await drawn(page, 'analysis-forest');
    const row = tile(page, 'analysis-forest').locator(
      '[data-testid=forest-row][data-field="ADSL.ECOGBL"][data-key="1"]',
    );
    await row.click();
    await expect(page).toHaveURL(/sub=ADSL.ECOGBL%3A1$/);
    await expect(page.getByTestId('analysis-live')).toHaveText(
      'Curves are by treatment arm again, for the chosen subgroup.',
    );
    const km = tile(page, 'analysis-km');
    await expect(km.getByTestId('km-subgroup')).toHaveText(
      /^Subgroup: ECOG performance status = ECOG 1×$/,
    );
    await km.getByTestId('km-subgroup-x').click();
    await expect(row).toBeFocused();
    await expect(page).toHaveURL(/\/analysis\/$/);
  });

  test('a current group at the size limit: a sentence, never the engine text', async ({ page }) => {
    await page.goto('/en/analysis/');
    await waitForData(page);
    // 12 levels deep: nothing more can be nested inside
    let node: unknown = { field: 'ADSL.SEX', op: 'in', value: ['F'] };
    for (let i = 0; i < 11; i++) node = { and: [node] };
    const ok = await page.evaluate(
      (where) =>
        (
          window as unknown as { cancerlens: { group: { set: (g: unknown) => boolean } } }
        ).cancerlens.group.set({ v: 1, population: 'ITT', where }),
      node,
    );
    expect(ok).toBe(true);
    await tile(page, 'analysis-forest').getByTestId('forest-row').nth(1).click();
    const km = tile(page, 'analysis-km');
    await expect(km.getByTestId('km-subgroup-error')).toHaveText(
      /cannot be added to the current group/,
    );
    await expect(page.locator('body')).not.toContainText('TOO_DEEP');
    await expect(km.getByTestId('km-subgroup')).toHaveCount(0);
  });
});

test.describe('address', () => {
  test('state in the address: reload, Back / Forward, language, bad values', async ({ page }) => {
    await page.goto('/en/analysis/?ep=OS&km=ADSL.SEX&t1=1&theme=dark');
    await waitForData(page);
    const km = tile(page, 'analysis-km');
    await expect(km.getByRole('heading')).toHaveText('Overall survival (OS)');
    await expect(km.getByTestId('km-by').getByTestId('x-field')).toHaveAttribute(
      'data-field',
      'ADSL.SEX',
    );
    // the field's name, never its code (M7, D35)
    await expect(km.getByTestId('km-by').getByTestId('x-field')).toHaveText('Sex▾');
    await expect(tile(page, 'analysis-table1').getByTestId('t1-tests')).toBeChecked();
    await km.getByRole('button', { name: 'DoR', exact: true }).click();
    await expect(page).toHaveURL(/\?theme=dark&ep=DOR&km=ADSL.SEX&t1=1$/);
    await page.goBack();
    await expect(km.getByRole('heading')).toHaveText('Overall survival (OS)');
    await page.goForward();
    await expect(km.getByRole('heading')).toHaveText('Duration of response (DoR)');
    await page.getByRole('link', { name: '日本語' }).click();
    await expect(page).toHaveURL(/\/ja\/analysis\/\?.*ep=DOR/);
    await expect(tile(page, 'analysis-km').getByRole('heading')).toHaveText('奏効期間（DoR）');
    await expect(tile(page, 'analysis-km').getByTestId('km-by').getByTestId('x-field')).toHaveText(
      '性別▾',
    );
    // each bad value falls back on its own; the address stays as written
    await page.goto('/en/analysis/?ep=XX&km=ADSL.AGE&sub=ADSL.SEX:Q&t1=yes');
    await waitForData(page);
    await expect(km.getByRole('heading')).toHaveText('Progression-free survival (PFS)');
    await expect(km.getByTestId('km-by').getByTestId('x-field')).toHaveAttribute(
      'data-field',
      'ADSL.TRT01P',
    );
    await expect(km.getByTestId('km-by').getByTestId('x-field')).toHaveText('Treatment arm▾');
    await expect(km.getByTestId('km-subgroup')).toHaveCount(0);
    await expect(tile(page, 'analysis-table1').getByTestId('t1-tests')).not.toBeChecked();
    expect(page.url()).toContain('ep=XX&km=ADSL.AGE&sub=ADSL.SEX:Q&t1=yes');
    // sub wins over km; a number value keeps its type; the missing level
    await page.goto('/en/analysis/?km=ADSL.SEX&sub=ADSL.ECOGBL:0');
    await waitForData(page);
    await expect(km.getByTestId('km-by').getByTestId('x-field')).toHaveAttribute(
      'data-field',
      'ADSL.TRT01P',
    );
    await expect(km.getByTestId('km-subgroup')).toContainText('ECOG 0');
    await expect(
      tile(page, 'analysis-forest').locator('[data-testid=forest-row][aria-pressed=true]'),
    ).toHaveAttribute('data-key', '0');
  });

  test('opened with an address: the default view never appears (slow CPU and network)', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 6 });
    await cdp.send('Network.enable');
    await cdp.send('Network.emulateNetworkConditions', {
      offline: false,
      latency: 150,
      downloadThroughput: 400_000,
      uploadThroughput: 200_000,
    });
    await page.addInitScript(() => {
      const seen = ((window as unknown as { __seen: string[] }).__seen = [] as string[]);
      const look = () => {
        const t = document.querySelector('[data-testid=view-analysis-km] .cl-panel__title');
        if (t) seen.push(t.textContent ?? '');
        requestAnimationFrame(look);
      };
      new MutationObserver(look).observe(document, {
        subtree: true,
        childList: true,
        characterData: true,
      });
      requestAnimationFrame(look);
    });
    await page.goto('/en/analysis/?ep=OS');
    await waitForData(page);
    await drawn(page, 'analysis-km');
    const seen = await page.evaluate(() => (window as unknown as { __seen: string[] }).__seen);
    expect(seen.length).toBeGreaterThan(5);
    expect(new Set(seen)).toEqual(new Set(['Overall survival (OS)']));
  });
});

test('too many curves (an Inspector edit by patient id): a sentence, not the engine text', async ({
  page,
}) => {
  await page.goto('/en/analysis/');
  await waitForData(page);
  const t = tile(page, 'analysis-km');
  await t.hover();
  await t.getByTestId('tile-inspect').click();
  const drawer = page.getByRole('region', { name: 'Inspector' });
  await drawer.getByTestId('request-editor').fill(JSON.stringify(kmBody('PFS', 'ADSL.USUBJID')));
  await drawer.getByTestId('request-run').click();
  await expect(t.getByTestId('tile-limit')).toHaveText(/too many values to draw one curve each/);
  await expect(t).not.toContainText('curves; at most');
  await expect(t).not.toContainText('TOO_MANY_BUCKETS');
});

test('keyboard path: endpoint → grouping → crosshair → forest row → cancel → Table 1 → CONSORT → set → undo', async ({
  page,
}) => {
  test.setTimeout(90_000);
  await page.goto('/en/analysis/');
  await waitForData(page);
  await drawn(page, 'analysis-forest');
  const log: string[] = [];
  const note = async (what: string) => {
    expect(await focusIsNotBody(page), what).toBe(true);
    log.push(
      `${what}: ${await page.evaluate(() => document.activeElement?.outerHTML.slice(0, 90))}`,
    );
  };
  const km = tile(page, 'analysis-km');
  await km.getByRole('button', { name: 'OS', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(km.getByRole('heading')).toHaveText('Overall survival (OS)');
  await note('endpoint OS');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await expect(km.getByTestId('km-by').getByTestId('x-field')).toBeFocused();
  await page.keyboard.press('Enter');
  await page.keyboard.type('SEX');
  await page.keyboard.press('Enter');
  await expect(km.getByTestId('km-by').getByTestId('x-field')).toBeFocused();
  await expect(km.getByTestId('km-by').getByTestId('x-field')).toHaveAttribute(
    'data-field',
    'ADSL.SEX',
  );
  await note('grouping SEX');
  await km.getByTestId('crosshair').focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowLeft');
  await expect(km.getByTestId('crosshair-readout')).toBeVisible();
  await note('crosshair');
  const row = tile(page, 'analysis-forest').getByTestId('forest-row').nth(3);
  await row.focus();
  await page.keyboard.press('Space');
  await expect(row).toHaveAttribute('aria-pressed', 'true');
  await note('forest row');
  await page.keyboard.press('Enter');
  await expect(row).toHaveAttribute('aria-pressed', 'false');
  await expect(km.getByTestId('km-subgroup')).toHaveCount(0);
  await note('cancel subgroup');
  const t1 = tile(page, 'analysis-table1').getByTestId('t1-tests');
  await t1.focus();
  await page.keyboard.press('Space');
  await expect(t1).toBeChecked();
  await note('table 1 tests');
  const box = tile(page, 'analysis-consort').locator('[data-box="randomized|Y"]');
  await box.focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('group-current')).toHaveText('467');
  await expect(tile(page, 'analysis-consort').getByTestId('consort-undo')).toBeFocused();
  await note('set as current group');
  await page.keyboard.press('Enter');
  await expect(box).toBeFocused();
  await note('undo');
  console.log(log.join('\n'));
});

test('layout: 375 / 768 / 1024 / 1440 × three languages — inside the tiles, text ≥ 12 px, no page overflow', async ({
  page,
}) => {
  test.setTimeout(180_000);
  for (const width of [375, 768, 1024, 1440])
    for (const loc of ['en', 'ja', 'zh']) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`/${loc}/analysis/?sub=ADSL.SEX:F&t1=1`);
      await waitForData(page);
      await drawn(page, 'analysis-km');
      const x = tile(page, 'analysis-km').getByTestId('crosshair');
      await x.focus();
      await page.keyboard.press('End');
      const bad = await page.evaluate(() => {
        const out: string[] = [];
        if (document.documentElement.scrollWidth > window.innerWidth) out.push('page overflow');
        const sel = [
          '[data-testid=consort] button, [data-testid=consort] li',
          '[data-testid=table1] th, [data-testid=table1] td, [data-testid=table1] .cl-t1__mark',
          '[data-testid=km-subgroup]',
          '[data-testid=km-by]',
          '[data-testid=crosshair-readout] span, [data-testid=crosshair-readout] div',
          '[data-testid=endpoint] button',
        ].join(', ');
        for (const e of document.querySelectorAll<HTMLElement>(sel)) {
          const r = e.getBoundingClientRect();
          if (r.width === 0) continue;
          const fs = parseFloat(getComputedStyle(e).fontSize);
          if (fs < 12) out.push(`font ${fs} ${e.className}`);
          // inside the nearest clipping container (a scroller) and the tile
          const t = e.closest('.cl-tile')!.getBoundingClientRect();
          const clip = e.closest(
            '.cl-t1__scroll, .cl-tile__scroll, .cl-risk',
          ) as HTMLElement | null;
          // a scroller's content box: what can be scrolled into view
          const cr = clip ? clip.getBoundingClientRect() : t;
          const c = clip
            ? new DOMRect(cr.left - clip.scrollLeft, cr.top, clip.scrollWidth, cr.height)
            : t;
          const inX = (b: DOMRect) => r.left >= b.left - 0.5 && r.right <= b.right + 0.5;
          if (!clip && !inX(t))
            out.push(
              `outside tile ${e.dataset['testid'] ?? e.className} ${r.left}-${r.right} / ${t.left}-${t.right}`,
            );
          if (clip && clip.classList.contains('cl-t1__scroll')) continue; // scrolls sideways
          if (clip && !inX(c) && !inX(t)) out.push(`outside ${e.className}`);
        }
        return out;
      });
      expect(bad, `${width} ${loc}`).toEqual([]);
    }
});

test('curves by another field: one line type each, in the legend and the reading (M5)', async ({
  page,
}) => {
  await page.goto('/en/analysis/?ep=DOR&km=ADSL.SEX');
  await waitForData(page);
  await drawn(page, 'analysis-km');
  const km = tile(page, 'analysis-km');
  const dashes = await km
    .locator('.cl-legend line')
    .evaluateAll((els) => els.map((e) => e.getAttribute('stroke-dasharray') ?? 'solid'));
  expect(dashes.length).toBe(2);
  expect(new Set(dashes).size).toBe(2);
  await km.getByTestId('crosshair').focus();
  await page.keyboard.press('End');
  const read = await km
    .getByTestId('crosshair-readout')
    .locator('line')
    .evaluateAll((els) => els.map((e) => e.getAttribute('stroke-dasharray') ?? 'solid'));
  expect(read).toEqual(dashes);
});

test('curves by another field: a colour each by place, repeating after four, the same in the chart, the legend, the risk table and the reading; the arms keep theirs (Step 17a-2)', async ({
  page,
}) => {
  test.setTimeout(120_000);
  // every colour as the browser resolves it, so a hex of the SVG and a var() of the legend compare
  const colours = (l: Locator, prop: 'stroke' | 'attr') =>
    l.evaluateAll(
      (els, p) =>
        els.map((e) => {
          const probe = document.createElement('i');
          probe.style.color =
            p === 'attr' ? (e.getAttribute('stroke') ?? '') : getComputedStyle(e).stroke;
          document.body.append(probe);
          const c = getComputedStyle(probe).color;
          probe.remove();
          return c;
        }),
      prop,
    );
  const tokens = (names: string[]) =>
    page.evaluate((ns) => {
      const cs = getComputedStyle(document.documentElement);
      return ns.map((n) => {
        const probe = document.createElement('i');
        probe.style.color = cs.getPropertyValue(`--cl-${n}`).trim();
        document.body.append(probe);
        const c = getComputedStyle(probe).color;
        probe.remove();
        return c;
      });
    }, names);
  for (const theme of ['light', 'dark'] as const) {
    await page.addInitScript((t) => localStorage.setItem('cl-theme', t), theme);
    for (const by of ['SEX', 'ECOGBL', 'PRIMSITE', 'COUNTRY', 'TRT01P']) {
      await page.goto(by === 'TRT01P' ? '/en/analysis/' : `/en/analysis/?km=ADSL.${by}`);
      await waitForData(page);
      await drawn(page, 'analysis-km');
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      const km = tile(page, 'analysis-km');
      const legend = await colours(km.locator('.cl-legend line'), 'stroke');
      const n = legend.length;
      expect(n, by).toBeGreaterThan(1);
      const want = await tokens(
        by === 'TRT01P'
          ? ['arm-exp', 'arm-ctl']
          : Array.from({ length: n }, (_, i) => `cat-${(i % 4) + 1}`),
      );
      const why = `${theme} ${by}`;
      expect(legend, why).toEqual(want);
      if (by !== 'TRT01P') {
        for (let i = 1; i < n; i++) expect(legend[i], `${why} ${i}`).not.toBe(legend[i - 1]);
        const arms = await tokens(['arm-exp', 'arm-ctl']);
        for (const c of legend) expect(arms, why).not.toContain(c);
      }
      // the curves in the chart: the 2 px strokes with a path (not the empty series of the median
      // guides), in the order drawn
      const curves = await colours(
        chartOf(page, 'analysis-km').locator('svg path[fill="none"][stroke-width="2"]:not([d=""])'),
        'attr',
      );
      expect(curves, why).toEqual(want);
      expect(await colours(km.getByTestId('risk-table').locator('line'), 'stroke'), why).toEqual(
        want,
      );
      await km.getByTestId('crosshair').focus();
      await page.keyboard.press('Home');
      await expect(km.getByTestId('crosshair-readout')).toBeVisible();
      expect(
        await colours(km.getByTestId('crosshair-readout').locator('line'), 'stroke'),
        why,
      ).toEqual(want);
    }
  }
});

test('from 600 px the reading sits beside the line: in view, on the side with more room, at least 160 px, never over the line; hidden with the line scrolled away (M8, N-M1)', async ({
  browser,
}) => {
  test.setTimeout(120_000);
  let checked = 0;
  for (const width of [600, 768, 1024, 1440]) {
    const ctx = await browser.newContext({ viewport: { width, height: 800 }, hasTouch: true });
    const page = await ctx.newPage();
    await page.goto('/en/analysis/?ep=OS&km=ADSL.ECOGBL');
    await waitForData(page);
    await drawn(page, 'analysis-km');
    const km = tile(page, 'analysis-km');
    const x = km.getByTestId('crosshair');
    const scroller = km.locator('.cl-tile__scroll');
    await x.scrollIntoViewIfNeeded();
    await expect(km.getByTestId('xhair-area')).toBeHidden();
    const check = async (what: string) => {
      const r = await page.evaluate(() => {
        const t = document.querySelector('[data-view=analysis-km]')!;
        const s = t.querySelector('.cl-tile__scroll')!.getBoundingClientRect();
        const box = t.querySelector<HTMLElement>('[data-testid=crosshair-readout]')!;
        const b = box.getBoundingClientRect();
        const l = t.querySelector('.cl-xhair__line')!.getBoundingClientRect();
        return {
          place: box.dataset['place'],
          s0: s.left,
          s1: s.right,
          b0: b.left,
          b1: b.right,
          bt: b.top,
          bb: b.bottom,
          x: l.left,
          lt: l.top,
          lb: l.bottom,
        };
      });
      const why = `${width} ${what} ${JSON.stringify(r)}`;
      expect(r.x, why).toBeGreaterThanOrEqual(r.s0 - 0.5);
      expect(r.x, why).toBeLessThanOrEqual(r.s1 + 0.5);
      // in the part in view
      expect(r.b0, why).toBeGreaterThanOrEqual(r.s0 - 0.5);
      expect(r.b1, why).toBeLessThanOrEqual(r.s1 + 0.5);
      // on the side with more room, beside the line, at least 160 px wide
      const roomLeft = r.x - r.s0;
      const roomRight = r.s1 - r.x;
      expect(r.place, why).toBe(roomLeft > roomRight ? 'left' : 'right');
      if (r.place === 'left') expect(r.b1, why).toBeLessThanOrEqual(r.x - 7.5);
      else expect(r.b0, why).toBeGreaterThanOrEqual(r.x + 7.5);
      expect(r.b1 - r.b0, why).toBeGreaterThanOrEqual(160);
      const across = r.x > r.b0 - 0.5 && r.x < r.b1 + 0.5;
      const overlapsY = r.bt < r.lb - 0.5 && r.bb > r.lt + 0.5;
      expect(across && overlapsY, `covers the line: ${why}`).toBe(false);
      checked++;
    };
    await x.focus();
    for (const key of ['Home', 'End', 'ArrowLeft', 'ArrowLeft', 'Home']) {
      await page.keyboard.press(key);
      await check(`key ${key}`);
    }
    await page.keyboard.press('Escape');
    for (const left of [0, 10_000]) {
      await scroller.evaluate((e, l) => (e.scrollLeft = l), left);
      const s = (await scroller.boundingBox())!;
      const b = (await x.boundingBox())!;
      const from = Math.max(s.x, b.x) + 2;
      const to = Math.min(s.x + s.width, b.x + b.width) - 2;
      for (let i = 0; i <= 8; i++) {
        const px = from + ((to - from) * i) / 8;
        await page.touchscreen.tap(px, b.y + 40);
        await check(`tap ${left} ${i}`);
        await page.mouse.move(px, b.y + 60);
        await check(`mouse ${left} ${i}`);
      }
    }
    // the line placed, then the chart scrolled until the line is out of view: the reading goes
    // with it. From 600 px the chart scrolls at most 40 px, less than the plot's margins, so the
    // line cannot leave the view by itself; a narrower tile (set here) shows the rule.
    if (width === 768) {
      await scroller.evaluate((e) => (e.style.maxWidth = '420px'));
      await scroller.evaluate((e) => (e.scrollLeft = e.scrollWidth));
      const s = (await scroller.boundingBox())!;
      const b = (await x.boundingBox())!;
      await page.mouse.move(0, 0);
      await page.touchscreen.tap(Math.min(s.x + s.width, b.x + b.width) - 3, b.y + 40);
      await check('tap at the right edge');
      await scroller.evaluate((e) => (e.scrollLeft = 0));
      const box = km.getByTestId('crosshair-readout');
      await expect(box).toHaveAttribute('data-place', 'hidden');
      await expect(box).toBeHidden();
      checked++;
      await scroller.evaluate((e) => (e.scrollLeft = e.scrollWidth));
      await expect(box).toBeVisible();
      await check('scrolled back');
    }
    await ctx.close();
  }
  console.log(`CROSSHAIR PLACES CHECKED: ${checked}`);
});

test('below 600 px the reading is in the page under the risk table: every row readable (N2-M1)', async ({
  browser,
}) => {
  test.setTimeout(180_000);
  let rows = 0;
  for (const width of [320, 375, 414])
    for (const loc of ['en', 'ja', 'zh'])
      for (const by of ['RACE', 'PRIMSITE', 'COUNTRY']) {
        const ctx = await browser.newContext({ viewport: { width, height: 800 }, hasTouch: true });
        const page = await ctx.newPage();
        await page.goto(`/${loc}/analysis/?km=ADSL.${by}`);
        await waitForData(page);
        await drawn(page, 'analysis-km');
        const km = tile(page, 'analysis-km');
        const area = km.getByTestId('xhair-area');
        // before a time is chosen: one line says how
        await expect(area.locator('.cl-xhair__prompt')).toBeVisible();
        const x = km.getByTestId('crosshair');
        const curves = await km.locator('.cl-risk__row').count();
        const readable = async (what: string) => {
          await expect(area.getByTestId('crosshair-readout')).toBeVisible();
          await expect(area.locator('.cl-xhair__prompt')).toBeHidden();
          await expect(area.getByTestId('xhair-row')).toHaveCount(curves);
          // every row inside every clipping box around it (the page itself scrolls)
          const bad = await area.getByTestId('xhair-row').evaluateAll((els) =>
            els.flatMap((e) => {
              const r = e.getBoundingClientRect();
              const out: string[] = [];
              for (let a = e.parentElement; a && a !== document.body; a = a.parentElement) {
                const st = getComputedStyle(a);
                if (st.overflowX === 'visible' && st.overflowY === 'visible') continue;
                const c = a.getBoundingClientRect();
                if (r.left < c.left - 0.5 || r.right > c.right + 0.5) out.push(`x ${a.className}`);
                if (r.top < c.top - 0.5 || r.bottom > c.bottom + 0.5) out.push(`y ${a.className}`);
              }
              if (r.left < -0.5 || r.right > window.innerWidth + 0.5) out.push('page width');
              return out;
            }),
          );
          expect(bad, `${width} ${loc} ${by} ${what}`).toEqual([]);
          rows += curves;
        };
        await x.focus();
        await page.keyboard.press('End');
        await readable('End');
        await page.keyboard.press('Escape');
        // a tap in the part of the plot in view (the chart scrolls sideways in its tile)
        await km.locator('.cl-tile__scroll').evaluate((e) => (e.scrollLeft = e.scrollWidth));
        await x.scrollIntoViewIfNeeded();
        const b = (await x.boundingBox())!;
        const s = (await km.locator('.cl-tile__scroll').boundingBox())!;
        await page.touchscreen.tap(Math.max(s.x, b.x) + 20, b.y + 40);
        await readable('tap');
        await ctx.close();
      }
  console.log(`NARROW READING ROWS CHECKED: ${rows}`);
});

test('599 px, the widest narrow layout: the reading is in the page under the risk table, every row visible', async ({
  browser,
}) => {
  const ctx = await browser.newContext({ viewport: { width: 599, height: 800 }, hasTouch: true });
  const page = await ctx.newPage();
  await page.goto('/en/analysis/?km=ADSL.RACE');
  await waitForData(page);
  await drawn(page, 'analysis-km');
  const km = tile(page, 'analysis-km');
  const area = km.getByTestId('xhair-area');
  await expect(area.locator('.cl-xhair__prompt')).toBeVisible();
  await km.getByTestId('crosshair').focus();
  await page.keyboard.press('End');
  const box = area.getByTestId('crosshair-readout');
  await expect(box).toBeVisible();
  await expect(box).toHaveAttribute('data-place', 'flow');
  await expect(area.locator('.cl-xhair__prompt')).toBeHidden();
  const rows = area.getByTestId('xhair-row');
  await expect(rows).toHaveCount(await km.locator('.cl-risk__row').count());
  for (const row of await rows.all()) {
    await row.scrollIntoViewIfNeeded();
    // in view once scrolled to (sub-pixel tolerance), and inside every clipping box around it
    await expect(row).toBeInViewport({ ratio: 0.95 });
  }
  const clipped = await rows.evaluateAll((els) =>
    els.flatMap((e) => {
      const r = e.getBoundingClientRect();
      const out: string[] = [];
      for (let a = e.parentElement; a && a !== document.body; a = a.parentElement) {
        const st = getComputedStyle(a);
        if (st.overflowX === 'visible' && st.overflowY === 'visible') continue;
        const c = a.getBoundingClientRect();
        if (
          r.left < c.left - 0.5 ||
          r.right > c.right + 0.5 ||
          r.top < c.top - 0.5 ||
          r.bottom > c.bottom + 0.5
        )
          out.push(a.className);
      }
      if (r.left < -0.5 || r.right > window.innerWidth + 0.5) out.push('page width');
      return out;
    }),
  );
  expect(clipped).toEqual([]);
  await ctx.close();
});

test('narrow, the table view: no reading area under it', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 375, height: 800 }, hasTouch: true });
  const page = await ctx.newPage();
  await page.goto('/en/analysis/?km=ADSL.RACE');
  await waitForData(page);
  await drawn(page, 'analysis-km');
  const km = tile(page, 'analysis-km');
  await expect(km.getByTestId('xhair-area')).toBeVisible();
  await km.getByTestId('as-table').click();
  await expect(km.getByTestId('tile-table')).toBeVisible();
  await expect(km.getByTestId('xhair-area')).toHaveCount(0);
  await expect(km.getByTestId('crosshair-readout')).toHaveCount(0);
  // back to the chart: the area and its prompt again
  await km.getByRole('button', { name: 'Chart', exact: true }).click();
  await expect(km.getByTestId('xhair-area').locator('.cl-xhair__prompt')).toBeVisible();
  await ctx.close();
});

test('the reading takes each curve by its level, an empty level between (DCSREAS) (N2-L2)', async ({
  page,
}) => {
  const en = JSON.parse(readFileSync(new URL('../src/i18n/en.json', import.meta.url), 'utf8')) as {
    values: Record<string, Record<string, string>>;
  };
  await page.goto('/en/analysis/?ep=OS&km=ADSL.DCSREAS');
  await waitForData(page);
  await drawn(page, 'analysis-km');
  const km = engine<KmResult>(kmBody('OS', 'ADSL.DCSREAS'));
  // an empty level sits between levels with patients
  const ns = km.curves.map((c) => c.n);
  const firstEmpty = ns.indexOf(0);
  expect(firstEmpty).toBeGreaterThan(-1);
  expect(ns.slice(firstEmpty).some((n) => n > 0)).toBe(true);
  const x = tile(page, 'analysis-km').getByTestId('crosshair');
  await x.focus();
  await page.keyboard.press('End');
  const t = Number(await x.getAttribute('data-t'));
  const shown = km.curves.filter((c) => c.n > 0);
  const rows = tile(page, 'analysis-km').getByTestId('xhair-row');
  await expect(rows).toHaveCount(shown.length);
  for (const [i, c] of shown.entries()) {
    const label = c.missing
      ? 'Missing'
      : (en.values['ADSL_DCSREAS']![String(c.key)] ?? String(c.key));
    const r = readAt(c, t);
    await expect(rows.nth(i)).toContainText(label);
    await expect(rows.nth(i).getByTestId('xhair-s')).toHaveText(f.pct(r.surv));
    await expect(rows.nth(i).getByTestId('xhair-risk')).toHaveText(`${f.int(r.atRisk)} at risk`);
  }
});

test('the names right of the plot stay inside the chart, long ones too (N2-L2); below 600 px the legend names the curves (D60 ④)', async ({
  browser,
}) => {
  for (const [width, loc] of [
    [375, 'en'],
    [375, 'ja'],
    [1440, 'en'],
  ] as const) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    for (const by of ['REGION1', 'RACE', 'PRIMSITE', 'DCTREAS', 'METORGGR']) {
      await page.goto(`/${loc}/analysis/?km=ADSL.${by}`);
      await waitForData(page);
      await drawn(page, 'analysis-km');
      const names = await tile(page, 'analysis-km').locator('.cl-legend li').allInnerTexts();
      expect(names.length, by).toBeGreaterThan(1);
      const out = await tile(page, 'analysis-km')
        .locator('.cl-chart')
        .evaluate((el, want) => {
          const c = el.querySelector('svg')!.getBoundingClientRect();
          const texts = [...el.querySelectorAll('svg text')];
          const found = want.map((w) => texts.find((t) => t.textContent === w.trim()));
          return {
            missing: found.filter((t) => !t).length,
            outside: found.filter((t) => {
              if (!t) return false;
              const r = t.getBoundingClientRect();
              return r.right > c.right + 0.5 || r.left < c.left - 0.5;
            }).length,
          };
        }, names);
      // below 600 px no column of names: the plot takes its room (the legend above names them)
      expect(out, `${width} ${loc} ${by}`).toEqual({
        missing: width < 600 ? names.length : 0,
        outside: 0,
      });
      // the plot between the two columns of names keeps at least 340 px; on a phone (D61 ①) the
      // chart fits its tile instead, the plot from the y axis' labels to the edge (239 px at 375)
      const plot = (await tile(page, 'analysis-km').getByTestId('crosshair').boundingBox())!;
      expect(plot.width, `${width} ${by} plot`).toBeGreaterThanOrEqual(width < 600 ? 238 : 339);
      if (width < 600)
        expect(
          await tile(page, 'analysis-km')
            .locator('.cl-tile__scroll')
            .evaluate((e) => e.scrollWidth - e.clientWidth),
          `${width} ${by} scroll`,
        ).toBe(0);
    }
    await page.close();
  }
});

test('curves by a field with empty levels: only the levels with patients are drawn (N-M2)', async ({
  page,
}) => {
  await page.goto('/en/analysis/?ep=OS&km=ADSL.ECOGBL');
  await waitForData(page);
  await drawn(page, 'analysis-km');
  const km = tile(page, 'analysis-km');
  await expect(km.locator('.cl-legend')).toHaveText(/ECOG 0.*ECOG 1/);
  await expect(km.locator('.cl-legend')).not.toContainText('ECOG 2');
  await expect(km.locator('.cl-risk__row')).toHaveCount(2);
  await expect(km.getByTestId('tile-notes')).toHaveText(
    'Not drawn, no patients in the group: ECOG 2, ECOG 3, ECOG 4.',
  );
  await expect(km.locator('.cl-chart svg text', { hasText: 'ECOG 3' })).toHaveCount(0);
  await km.getByTestId('crosshair').focus();
  await page.keyboard.press('End');
  await expect(km.getByTestId('xhair-row')).toHaveCount(2);
  await expect(km.getByTestId('crosshair-readout')).not.toContainText('100.0%');
  // the table view keeps every level (ECOG 2–4 with n = 0)
  await km.getByTestId('as-table').click();
  await expect(km.getByTestId('tile-table').locator('tbody tr')).toHaveCount(5);
});

test('many curves: each named at its end, the names apart (L-N3)', async ({ page }) => {
  await page.goto('/en/analysis/?km=ADSL.PRIMSITE');
  await waitForData(page);
  await drawn(page, 'analysis-km');
  const boxes = await tile(page, 'analysis-km')
    .locator('.cl-chart svg text')
    .evaluateAll((els) =>
      els
        .map((e) => ({ t: e.textContent ?? '', r: e.getBoundingClientRect() }))
        .map((x) => ({
          t: x.t,
          top: x.r.top,
          bottom: x.r.bottom,
          left: x.r.left,
          right: x.r.right,
        })),
    );
  const names = [
    'Caecum',
    'Ascending colon',
    'Hepatic flexure',
    'Transverse colon',
    'Splenic flexure',
    'Descending colon',
    'Sigmoid colon',
    'Rectosigmoid junction',
    'Rectum',
  ];
  const ends = names.map((n) => boxes.find((b) => b.t === n));
  expect(ends.every((e) => e !== undefined)).toBe(true);
  for (let i = 0; i < ends.length; i++)
    for (let j = i + 1; j < ends.length; j++) {
      const [a, b] = [ends[i]!, ends[j]!];
      const apart =
        a.bottom <= b.top + 0.5 ||
        b.bottom <= a.top + 0.5 ||
        a.right <= b.left + 0.5 ||
        b.right <= a.left + 0.5;
      expect(apart, `${a.t} / ${b.t} ${JSON.stringify([a, b])}`).toBe(true);
    }
});
