import type { Page } from '@playwright/test';
import type { FlowResult } from '../src/engine/aggregate/index.ts';
import type { ResponseResult } from '../src/engine/analysis/index.ts';
import { RESPONSE, responseBody, SUBSEQUENT } from '../src/ui/pages/requests.ts';
import { ARM_CTL } from '../src/ui/charts/tokens.ts';
import { engine, ITT, preparedData, RAS_WILD_LEFT } from './engine';
import { expect, test, tile, waitForData } from './fixtures';

/**
 * The analysis page, response section (Step 17b part A): the confirmed-response switch (in the
 * address), the objective response rate table and the stacked bar (one request: the
 * best-response tile's, with the switch's parameter), subsequent therapy moved into the section.
 * Every number the page shows is compared with the engine for the current group.
 */
test.describe.configure({ mode: 'parallel' });

const setGroup = (page: Page, g: unknown) =>
  page.evaluate(
    (x) =>
      (
        window as unknown as { cancerlens: { group: { set: (y: unknown) => boolean } } }
      ).cancerlens.group.set(x),
    g,
  );
const CATS = ['CR', 'PR', 'SD', 'PD', 'NE'] as const;
type Param = 'BOR' | 'CBOR';

/** The numbers of the response result in the order of the ORR table: per category the counts
 * across the arms, then each arm's responders, then the interval ends. */
function want(r: ResponseResult) {
  const cats = [...CATS, ...(r.rows.some((x) => x.counts.missing > 0) ? ['missing' as const] : [])];
  return {
    n: r.rows.map((x) => x.n),
    counts: cats.flatMap((c) => r.rows.map((x) => x.counts[c])),
    shares: cats.flatMap((c) => r.rows.map((x) => (x.n > 0 ? x.counts[c] / x.n : null))),
    x: r.rows.map((x) => x.orr.x),
    estimate: r.rows.map((x) => x.orr.estimate),
    ci: r.rows.flatMap((x) => [x.orr.lower, x.orr.upper]),
    diff: r.difference,
  };
}

/** What the ORR table shows (its DOM), in the same order. */
async function orrShown(page: Page) {
  const t = tile(page, 'analysis-orr').getByTestId('orr-table');
  await expect(t).toBeVisible();
  return t.evaluate((el) => {
    const nums = (sel: string, a: string) =>
      [...el.querySelectorAll(sel)].map((e) => {
        const v = e.getAttribute(a);
        return v === null ? null : Number(v);
      });
    const d = el.querySelector('[data-testid=orr-diff]');
    return {
      n: nums('[data-testid=orr-col] .cl-t1__coln', 'data-value'),
      counts: nums('[data-testid=orr-cat] td', 'data-value'),
      shares: nums('[data-testid=orr-cat] td', 'data-share'),
      x: nums('[data-testid=orr-rate] td', 'data-value'),
      estimate: nums('[data-testid=orr-rate] td', 'data-estimate'),
      ci: [...el.querySelectorAll('[data-testid=orr-ci] td')].flatMap((e) => [
        Number(e.getAttribute('data-lower')),
        Number(e.getAttribute('data-upper')),
      ]),
      diff: d
        ? ['data-estimate', 'data-lower', 'data-upper'].map((a) =>
            d.getAttribute(a) === null ? null : Number(d.getAttribute(a)),
          )
        : null,
      diffText: d?.textContent ?? null,
      cats: [...el.querySelectorAll('[data-testid=orr-cat]')].map((e) =>
        e.getAttribute('data-cat'),
      ),
    };
  });
}

/** The numbers of a tile's data table view (`data-value`, in reading order). */
async function dataTable(page: Page, id: string) {
  const t = tile(page, id);
  await t.getByTestId('as-table').click();
  const cells = t.getByTestId('tile-table').locator('td[data-value]');
  await expect(cells.first()).toBeVisible();
  const v = await cells.evaluateAll((tds) =>
    tds.map((td) => Number(td.getAttribute('data-value'))),
  );
  await t.getByTestId('as-table').locator('xpath=preceding-sibling::button').click();
  return v;
}

const close = (got: (number | null)[], exp: (number | null)[], what: string) => {
  expect(got.length, what).toBe(exp.length);
  got.forEach((g, i) =>
    exp[i] === null
      ? expect(g, `${what} [${i}]`).toBeNull()
      : expect(g, `${what} [${i}]`).toBeCloseTo(exp[i]!, 12),
  );
};

async function checkSection(page: Page, param: Param, group: unknown, label: string) {
  const r = engine<ResponseResult>(responseBody(param), group);
  const w = want(r);
  const s = await orrShown(page);
  expect(s.n, `${label} n`).toEqual(w.n);
  expect(s.counts, `${label} counts`).toEqual(w.counts);
  close(s.shares, w.shares, `${label} shares`);
  expect(s.x, `${label} responders`).toEqual(w.x);
  close(s.estimate, w.estimate, `${label} ORR`);
  close(s.ci, w.ci, `${label} CI`);
  if (w.diff?.status === 'ok')
    close(s.diff!, [w.diff.estimate, w.diff.lower, w.diff.upper], `${label} difference`);
  // the stacked bar's data table: n, the counts per category, the rates, the difference
  const bar = await dataTable(page, 'analysis-borbar');
  const orrData = await dataTable(page, 'analysis-orr');
  expect(orrData, `${label} the two views' data tables`).toEqual(bar);
  const est = [
    ...r.rows.map((x) => x.orr.estimate),
    ...(w.diff?.status === 'ok' ? [w.diff.estimate] : []),
  ];
  const cats = s.cats as ((typeof CATS)[number] | 'missing')[];
  const expBar = [
    ...r.rows.map((x) => x.n),
    ...cats.flatMap((c) => r.rows.map((x) => x.counts[c])),
    ...est.filter((x) => x !== null),
  ];
  close(bar, expBar as number[], `${label} bar data table`);
  return (
    s.counts.length + s.n.length + s.x.length + s.estimate.length + s.ci.length + bar.length * 2 + 3
  );
}

test('numbers: both views equal the engine, BOR and CBOR, two groups; the best-response tile stays BOR', async ({
  page,
}) => {
  test.setTimeout(90_000);
  let compared = 0;
  await page.goto('/en/analysis/');
  await waitForData(page);
  // the best-response tile beside the forest plot and the section: the same request, the same numbers
  await expect(tile(page, 'analysis-response').getByTestId('tile-counts')).toBeVisible();
  const tileCounts = await tile(page, 'analysis-response')
    .getByTestId('tile-counts')
    .locator('td[data-value]')
    .evaluateAll((tds) => tds.map((td) => Number(td.getAttribute('data-value'))));
  const bor = engine<ResponseResult>(RESPONSE);
  const s0 = await orrShown(page);
  expect(tileCounts.slice(0, s0.counts.length)).toEqual(s0.counts);
  expect(tileCounts.slice(s0.counts.length, s0.counts.length + 2)).toEqual(s0.n);
  expect(s0.n).toEqual(bor.rows.map((x) => x.n));
  for (const [group, label] of [
    [ITT, 'all'],
    [RAS_WILD_LEFT, 'ras-left'],
  ] as const) {
    if (label !== 'all') {
      expect(await setGroup(page, group)).toBe(true);
      await expect(page.getByTestId('group-current')).toHaveText('222');
    }
    compared += await checkSection(page, 'BOR', group, `${label} BOR`);
    await page.getByTestId('resp-confirmed').check();
    await expect(page).toHaveURL(/[?&]cbor=1/);
    await expect(tile(page, 'analysis-orr').locator('h3')).toHaveText(
      'Objective response rate (confirmed)',
    );
    compared += await checkSection(page, 'CBOR', group, `${label} CBOR`);
    // the best-response tile is not switched
    const still = await tile(page, 'analysis-response')
      .getByTestId('tile-counts')
      .locator('td[data-value]')
      .evaluateAll((tds) => tds.map((td) => Number(td.getAttribute('data-value'))));
    const b = engine<ResponseResult>(RESPONSE, group);
    expect(still.slice(0, 10)).toEqual(CATS.flatMap((c) => b.rows.map((x) => x.counts[c])));
    // Back: unconfirmed again
    await page.goBack();
    await expect(page.getByTestId('resp-confirmed')).not.toBeChecked();
    await expect(tile(page, 'analysis-orr').locator('h3')).toHaveText('Objective response rate');
  }
  console.log(`RESPONSE RECONCILED ${compared} numbers`);
  expect(compared).toBeGreaterThan(150);
});

test('the published seed: the reference values and the default view', async ({ page }) => {
  await page.goto('/en/analysis/');
  await waitForData(page);
  const s = await orrShown(page);
  expect(s.x).toEqual([151, 118]);
  expect(s.n).toEqual([236, 231]);
  await expect(tile(page, 'analysis-orr').getByTestId('orr-rate')).toContainText('151 (64.0%)');
  await expect(tile(page, 'analysis-orr').getByTestId('orr-ci')).toContainText('57.5%–70.1%');
  await expect(tile(page, 'analysis-orr').getByTestId('orr-diff')).toHaveText(
    'Difference in ORR, KVR-3318 minus Control:+12.9 percentage points (95% CI +4.0 to +21.8)',
  );
  // names with their abbreviations, never a code alone
  const heads = await tile(page, 'analysis-orr').locator('tbody th[scope=row]').allTextContents();
  expect(heads).toEqual([
    'Complete response (CR)',
    'Partial response (PR)',
    'Stable disease (SD)',
    'Progressive disease (PD)',
    'Not evaluable (NE)',
    'Objective response rate (CR + PR)',
    '95% CI',
  ]);
  // the bar's share labels: only those that fit, each the engine share (read once drawn)
  await expect(tile(page, 'analysis-borbar').locator('.cl-chart[data-rendered]')).toBeAttached();
  const labels = await tile(page, 'analysis-borbar').locator('.cl-chart text').allTextContents();
  const shares = labels.filter((x) => /%$/.test(x) && !/^\d+%$/.test(x));
  // series by series (PR, then SD), each arm in turn
  expect(shares).toEqual(['59.3%', '48.9%', '24.6%', '35.1%']);
  await page.getByTestId('resp-confirmed').check();
  await expect(tile(page, 'analysis-orr').getByTestId('orr-rate')).toContainText('133 (56.4%)');
});

test('the address: cbor=1 opens confirmed without drawing unconfirmed first; a bad value falls back', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const seen = ((window as unknown as { __seen: string[] }).__seen = [] as string[]);
    const look = () => {
      const t = document.querySelector('[data-testid=view-analysis-orr] .cl-panel__title');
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
  await page.goto('/en/analysis/?ep=OS&cbor=1');
  await waitForData(page);
  await expect(tile(page, 'analysis-orr').getByTestId('orr-rate')).toContainText('133');
  const seen = await page.evaluate(() => (window as unknown as { __seen: string[] }).__seen);
  expect(seen.length).toBeGreaterThan(3);
  expect(new Set(seen)).toEqual(new Set(['Objective response rate (confirmed)']));
  await expect(page.getByTestId('resp-confirmed')).toBeChecked();
  // the other parameters are kept when the switch changes
  await page.getByTestId('resp-confirmed').uncheck();
  await expect(page).toHaveURL(/\/en\/analysis\/\?ep=OS$/);
  for (const bad of ['0', 'true', 'CBOR', ''])
    await (async () => {
      await page.goto(`/en/analysis/?cbor=${bad}`);
      await waitForData(page);
      await expect(page.getByTestId('resp-confirmed')).not.toBeChecked();
      await expect(tile(page, 'analysis-orr').getByTestId('orr-rate')).toContainText('151');
      expect(new URL(page.url()).search).toBe(`?cbor=${bad}`);
    })();
});

test('edge groups: no patient, one arm, one patient; the method popover; "Add to dashboard" only on the bar', async ({
  page,
}) => {
  await page.goto('/en/analysis/');
  await waitForData(page);
  for (const id of ['analysis-orr', 'analysis-borbar']) {
    await tile(page, id).getByTestId('tile-method').click();
    const pop = page.locator('[data-testid=method-popover][data-state=open]');
    await expect(pop).toContainText('467 patients in the current group');
    await expect(pop).toContainText('Clopper–Pearson');
    await page.keyboard.press('Escape');
    // the response bar is a chart the dashboard keeps (Step 43); the rate table is a table
    await expect(tile(page, id).locator('.cl-add')).toHaveCount(id === 'analysis-borbar' ? 1 : 0);
  }
  await setGroup(page, { v: 1, population: 'ITT', where: { or: [] } });
  await expect(page.getByTestId('group-current')).toHaveText('0');
  for (const id of ['analysis-orr', 'analysis-borbar'])
    await expect(tile(page, id).getByTestId('tile-empty')).toBeVisible();
  await setGroup(page, {
    v: 1,
    population: 'ITT',
    where: { field: 'ADSL.TRT01P', op: 'in', value: [ARM_CTL] },
  });
  await expect(tile(page, 'analysis-orr').getByTestId('orr-diff')).toHaveText(
    'A comparison needs exactly two arms in the group',
  );
  const s = await orrShown(page);
  expect(s.n).toEqual([0, 231]);
  const P = preparedData();
  const one = P.ids[P.populations.get('ITT')!.indexOf(1)]!;
  const g1 = { v: 1, population: 'ITT', where: { field: 'ADSL.USUBJID', op: 'in', value: [one] } };
  await setGroup(page, g1);
  await expect(page.getByTestId('group-current')).toHaveText('1');
  const r1 = engine<ResponseResult>(RESPONSE, g1);
  expect((await orrShown(page)).counts).toEqual(want(r1).counts);
});

test('subsequent therapy sits in the response section; node names in words, never stored codes', async ({
  page,
}) => {
  const flow = engine<FlowResult>(SUBSEQUENT);
  expect(flow.nodes.some((n) => n.key === 'NONE')).toBe(true);
  for (const l of ['en', 'ja', 'zh'] as const) {
    await page.goto(`/${l}/analysis/`);
    await waitForData(page);
    const sankey = page.locator('section[aria-labelledby=analysis-resp] [data-view=analysis-flow]');
    await expect(sankey.locator('.cl-chart[data-rendered]')).toBeAttached();
    await expect(sankey.locator('h3')).toHaveCount(1);
    const texts = await sankey.locator('.cl-chart text').allTextContents();
    expect(texts.length).toBeGreaterThan(10);
    for (const x of texts) {
      expect(x, l).not.toMatch(/\bNONE\b/);
      expect(x, l).not.toMatch(/[A-Z]{3,} [A-Z]{3,}/);
    }
    // nodes without patients are not drawn: the flow of the seed has listed values with none
    const joined = texts.join(' ');
    for (const n of flow.nodes.filter((x) => x.subjects > 0 && x.step > 0))
      expect(joined, `${l} ${String(n.key)}`).toContain(` ${n.subjects}`);
  }
});

test('layout: 375 / 768 / 1024 / 1440 × three languages × light / dark: inside the tiles, no overflow', async ({
  page,
}) => {
  test.setTimeout(120_000);
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    for (const l of ['en', 'ja', 'zh'] as const) {
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto(`/${l}/analysis/?cbor=${scheme === 'dark' ? 1 : 0}`);
      await waitForData(page);
      await expect(
        tile(page, 'analysis-borbar').locator('.cl-chart[data-rendered]'),
      ).toBeAttached();
      for (const width of [375, 768, 1024, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        await page.waitForTimeout(250);
        const bad = await page.evaluate(() => {
          const out: string[] = [];
          const section = document.querySelector('section[aria-labelledby=analysis-resp]')!;
          for (const id of ['analysis-orr', 'analysis-borbar']) {
            const t = section.querySelector(`[data-view=${id}]`)!;
            const tb = t.getBoundingClientRect();
            const clip = t.querySelector('.cl-tile__scroll, .cl-t1__scroll') ?? t;
            const cb = clip.getBoundingClientRect();
            for (const e of t.querySelectorAll<HTMLElement>(
              'h3, p, button, input, label, th, td, .cl-legend *, .cl-chart',
            )) {
              const r = e.getBoundingClientRect();
              if ((r.width === 0 && r.height === 0) || e.closest('.cl-sr-only')) continue;
              const fs = parseFloat(getComputedStyle(e).fontSize);
              if (fs < 12) out.push(`${id} ${e.tagName} font ${fs}`);
              // cells may scroll inside the table's own box; everything else stays in the tile
              const box = e.closest('.cl-t1__scroll') ? cb : tb;
              if (r.left < box.left - 0.5 || r.top < tb.top - 0.5 || r.bottom > tb.bottom + 0.5)
                out.push(`${id} ${e.tagName} ${e.textContent?.slice(0, 30)} out`);
              if (!e.closest('.cl-t1__scroll') && r.right > tb.right + 0.5)
                out.push(`${id} ${e.tagName} ${e.textContent?.slice(0, 30)} right`);
            }
          }
          for (const e of section.querySelectorAll<HTMLElement>('.cl-section__bar *')) {
            if (parseFloat(getComputedStyle(e).fontSize) < 12) out.push(`bar font ${e.tagName}`);
            if (e.getBoundingClientRect().right > window.innerWidth) out.push('bar overflow');
          }
          if (document.documentElement.scrollWidth > window.innerWidth)
            out.push('page scrolls sideways');
          return out;
        });
        expect(bad, `${scheme} ${l} ${width}`).toEqual([]);
      }
      // 375: the two arms fit (no sideways scroll); in a narrower box (longer names) the table
      // scrolls sideways with its first column held
      await page.setViewportSize({ width: 375, height: 900 });
      const scroller = tile(page, 'analysis-orr').locator('.cl-t1__scroll');
      expect(
        await scroller.evaluate((e) => e.scrollWidth - e.clientWidth),
        `${scheme} ${l} 375 fits`,
      ).toBeLessThanOrEqual(0);
      await scroller.evaluate((e) => (e.style.width = '140px'));
      const first = tile(page, 'analysis-orr').locator('tbody th[scope=row]').first();
      await expect(first).toBeVisible();
      const x0 = (await first.boundingBox())!.x;
      await scroller.evaluate((e) => (e.scrollLeft = 200));
      expect(await scroller.evaluate((e) => e.scrollLeft)).toBeGreaterThan(0);
      expect((await first.boundingBox())!.x).toBeCloseTo(x0, 0);
    }
  }
});

test('table semantics and the keyboard: caption, heads, the switch is reached and announced', async ({
  page,
}) => {
  await page.goto('/en/analysis/');
  await waitForData(page);
  const tab = tile(page, 'analysis-orr').locator('table');
  await expect(tab.locator('caption')).toHaveText('Objective response rate');
  expect(await tab.locator('thead th[scope=col]').count()).toBe(3);
  expect(await tab.locator('tbody th[scope=row]').count()).toBe(7);
  const sw = page.getByTestId('resp-confirmed');
  await sw.focus();
  await page.keyboard.press('Space');
  await expect(sw).toBeChecked();
  await expect(page.getByTestId('analysis-live')).toHaveText(
    'The response section now counts confirmed responses only.',
  );
  expect(await page.evaluate(() => document.activeElement?.getAttribute('data-testid'))).toBe(
    'resp-confirmed',
  );
  // the table region scrolls with the keyboard (focusable) and the Inspector shows the request
  await tab.locator('xpath=..').focus();
  expect(await page.evaluate(() => document.activeElement?.getAttribute('role'))).toBe('region');
  const t = tile(page, 'analysis-orr');
  await t.hover();
  await t.getByTestId('tile-inspect').click();
  const drawer = page.getByRole('region', { name: 'Inspector' });
  await expect(drawer.getByTestId('request-editor')).toHaveValue(/"param":\s*"CBOR"/);
});
