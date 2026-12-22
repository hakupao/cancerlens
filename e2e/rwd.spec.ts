import type { Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import {
  expect,
  HTML_LANG,
  LOCALES,
  RWD_GOLDEN,
  RWD_PAGES,
  test,
  tile,
  waitForData,
  waitForRwd,
} from './fixtures';

/**
 * The real-world cohort's overview (Step 44a): its own section (`/{lang}/rwd/`, D78), its data
 * generated on its pages only (F1), its own current group, its fingerprints in the footer, and
 * a first paint that does not move.
 */
const O = 'https://cancerlens.bojiang.org';
const P = RWD_PAGES[0];
const NAV = { en: 'Modules', ja: 'モジュール', zh: '模块' } as const;
/** The pair of studies at the module row's start (Step 58): the way to the other study. */
const TO_RWD = { en: 'Real-world', ja: 'リアルワールド', zh: '真实世界' } as const;
const TO_TRIAL = { en: 'Trial', ja: '臨床試験', zh: '临床试验' } as const;
const SEED = { en: 'Seed 1', ja: 'シード 1', zh: '种子 1' } as const;
const TRIAL_SEED = { en: 'Seed 1016', ja: 'シード 1016', zh: '种子 1016' } as const;
/** A string of the cohort's generator and conformance code only (a rule id). */
const COHORT_CODE = 'RW-S001';

/** The scripts the page fetched, with their text. */
async function scripts(page: Page): Promise<{ url: string; text: string }[]> {
  const urls = await page.evaluate(() =>
    performance
      .getEntriesByType('resource')
      .map((e) => e.name)
      .filter((u) => /\.(js|ts)(\?|$)/.test(new URL(u).pathname)),
  );
  return Promise.all(
    urls.map(async (url) => ({ url, text: await (await page.request.get(url)).text() })),
  );
}

for (const locale of LOCALES) {
  test(`${locale}: the cohort overview opens directly and after a reload, in its own section @smoke`, async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const url = `/${locale}/${P.path}`;
    for (const step of ['open', 'reload'] as const) {
      const res = step === 'open' ? await page.goto(url) : await page.reload();
      expect(res?.status(), step).toBe(200);
      await expect(page.locator('html')).toHaveAttribute('lang', HTML_LANG[locale]);
      await expect(page.locator('h1')).toHaveText(P.h1[locale]);
      const nav = page.getByRole('navigation', { name: NAV[locale] });
      // the section's pages only (the trial's seven modules are not in its row), and the pair of
      // studies (this one and the way back)
      await expect(nav.locator('[aria-current="page"]')).toHaveText(P.nav[locale]);
      await expect(nav.getByRole('link')).toHaveCount(5);
      await expect(nav.getByTestId('section-switch')).toHaveText(TO_TRIAL[locale]);
      await expect(nav.getByTestId('section-switch')).toHaveAttribute('href', `/${locale}/`);
      await expect(page.locator('.cl-strip__id .cl-study')).toHaveText('OSKELAN-RW');
      await expect(page.getByTestId('rwd-banner')).toBeVisible();
    }
    await waitForRwd(page);
    // the strip's size and checks are the cohort's
    await expect(page.getByTestId('group-all')).toHaveText('2,600');
    await expect(page.getByTestId('group-current')).toHaveText('2,600');
    await expect(page.getByTestId('conformance')).toContainText('25');
    // the footer: the cohort's note and seed, its three layers reproduced
    const foot = page.locator('footer.cl-foot');
    await expect(foot).toContainText('OSKELAN-RW');
    await expect(foot).not.toContainText('KVR-3318');
    await expect(foot).toContainText(SEED[locale]);
    await expect(foot.getByTestId('foot-fingerprints')).toHaveAttribute('data-state', 'reproduced');
    // the five figures
    await expect(page.getByTestId('rwd-kpi-patients').getByTestId('rwd-kpi-value')).toHaveText(
      '2,600',
    );
    await expect(page.getByTestId('rwd-kpi-cancers').getByTestId('rwd-kpi-value')).toHaveText('4');
    // the language alternates of the page
    const alternates = await page
      .locator('link[rel="alternate"][hreflang]')
      .evaluateAll((els) =>
        els.map((e) => `${e.getAttribute('hreflang')} ${e.getAttribute('href')}`),
      );
    expect(alternates.sort()).toEqual(
      [`en ${O}/en/rwd/`, `ja ${O}/ja/rwd/`, `zh-Hans ${O}/zh/rwd/`, `x-default ${O}/`].sort(),
    );
  });
}

test('the trial pages link to the cohort and keep their own seven modules', async ({ page }) => {
  for (const locale of LOCALES) {
    await page.goto(`/${locale}/analysis/`);
    const nav = page.getByRole('navigation', { name: NAV[locale] });
    await expect(nav.getByRole('link')).toHaveCount(9);
    const to = nav.getByTestId('section-switch');
    await expect(to).toHaveText(TO_RWD[locale]);
    await expect(to).toHaveAttribute('href', `/${locale}/rwd/`);
    await expect(page.locator('.cl-strip__id .cl-study')).toHaveText('ORVANTA-301');
  }
});

test('F1: only the cohort pages generate the cohort; the footer follows the section both ways @smoke', async ({
  page,
}) => {
  test.setTimeout(120_000);
  // a trial page: the trial's footer, and no cohort code fetched
  await page.goto('/en/');
  await waitForData(page);
  await page.waitForLoadState('networkidle');
  const foot = page.locator('footer.cl-foot');
  await expect(foot).toContainText(TRIAL_SEED.en);
  for (const s of await scripts(page)) expect(s.text.includes(COHORT_CODE), s.url).toBe(false);
  // to the cohort by the module row (client-side): its fingerprints are checked there
  await page.getByTestId('section-switch').click();
  await page.waitForURL('**/en/rwd/');
  await waitForRwd(page);
  await expect(foot).toContainText(SEED.en);
  await expect(foot).toContainText('OSKELAN-RW');
  // and back: the trial's footer again, reproduced, without generating anything again
  await page.getByTestId('section-switch').click();
  await page.waitForURL(/\/en\/$/);
  await expect(foot).toContainText(TRIAL_SEED.en);
  await expect(foot.getByTestId('foot-fingerprints')).toHaveAttribute('data-state', 'reproduced');
  await expect(page.getByTestId('group-all')).toHaveText('467');
});

test('the cohort fingerprints are the committed ones, and the box keeps its width', async ({
  page,
}) => {
  await page.goto('/en/rwd/');
  const fp = page.locator('footer [data-testid=foot-fingerprints]');
  await expect(fp).toBeAttached();
  const before = await fp.boundingBox();
  await waitForRwd(page);
  expect((await fp.boundingBox())!.width).toBeCloseTo(before!.width, 0);
  // the page compares with the golden files' values (a mismatch would read "n of 3")
  for (const [layer, sha] of Object.entries(RWD_GOLDEN))
    expect(sha, layer).toMatch(/^[0-9a-f]{64}$/);
  await expect(fp.locator('.cl-status--good')).toContainText('3 of 3 reproduced');
});

test("the cohort page's own worker computes the three committed fingerprints @hash", async ({
  page,
}) => {
  // the page shows only "3 of 3": keep every layer's fingerprint its workers send (the trial's
  // worker may start on this page too; its layers have other names)
  await page.addInitScript(() => {
    const seen: Record<string, string> = {};
    (window as unknown as { seenHashes: typeof seen }).seenHashes = seen;
    window.Worker = class extends Worker {
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options);
        this.addEventListener('message', (e: MessageEvent) => {
          const m = e.data as { type?: string; hashes?: Record<string, string> };
          if (m.type === 'checked') Object.assign(seen, m.hashes);
        });
      }
    };
  });
  await page.goto('/en/rwd/');
  const layers = () =>
    page.evaluate(() => {
      const { src, cdm, anl } = (window as unknown as { seenHashes: Record<string, string> })
        .seenHashes;
      return { src, cdm, anl };
    });
  await expect.poll(async () => (await layers()).anl, { timeout: 45_000 }).toBeTruthy();
  expect(await layers()).toEqual(RWD_GOLDEN);
  await waitForRwd(page);
  await expect(
    page.locator('footer [data-testid=foot-fingerprints] .cl-status--good'),
  ).toContainText('3 of 3 reproduced');
});

test('the groups are apart: the trial group never reaches the cohort, nor the reverse @smoke', async ({
  page,
}) => {
  test.setTimeout(90_000);
  const trial = JSON.stringify({
    state: {
      group: { v: 1, population: 'ITT', where: { field: 'ADSL.SEX', op: 'in', value: ['F'] } },
    },
    version: 1,
  });
  // a trial-shaped group under the cohort's key is not read as the cohort's
  const wrong = JSON.stringify({
    state: { group: { v: 1, population: 'ITT', where: { and: [] } } },
    version: 1,
  });
  await page.addInitScript(
    ([t, w]) => {
      if (sessionStorage.getItem('seeded')) return;
      sessionStorage.setItem('seeded', '1');
      localStorage.setItem('cl-group', t!);
      localStorage.setItem('cl-rwd-group', w!);
    },
    [trial, wrong],
  );
  await page.goto('/en/rwd/');
  await waitForRwd(page);
  await expect(page.getByTestId('group-all')).toHaveText('2,600');
  await expect(page.getByTestId('group-current')).toHaveText('2,600');
  await expect(page.getByTestId('rwd-kpi-patients').getByTestId('rwd-kpi-value')).toHaveText(
    '2,600',
  );
  // the Inspector shows the cohort's group, not the trial's
  await tile(page, 'rwd-composition').getByTestId('tile-inspect').click();
  await expect(page.getByTestId('inspector-data')).toBeVisible();
  const shown = await page.getByTestId('request-group').innerText();
  expect(shown).toContain('"where"');
  expect(shown).not.toContain('ITT');
  expect(shown).not.toContain('ADSL.SEX');
  // neither key was rewritten by the cohort page
  expect(
    await page.evaluate(() => [
      localStorage.getItem('cl-group'),
      localStorage.getItem('cl-rwd-group'),
    ]),
  ).toEqual([trial, wrong]);
  // the trial still has its own group
  await page.goto('/en/explore/');
  await waitForData(page);
  await expect(page.getByTestId('group-all')).toHaveText('467');
  await expect(page.getByTestId('group-current')).not.toHaveText('467');
});

test('no dead link: every link of the cohort page opens', async ({ page }) => {
  test.setTimeout(90_000);
  for (const locale of LOCALES) {
    await page.goto(`/${locale}/rwd/`);
    await waitForRwd(page);
    const hrefs = await page
      .locator('a[href]')
      .evaluateAll((as) => [...new Set(as.map((a) => (a as HTMLAnchorElement).href))]);
    for (const href of hrefs) {
      const u = new URL(href);
      if (u.origin !== new URL(page.url()).origin) continue;
      const res = await page.request.get(u.pathname);
      expect(res.status(), href).toBe(200);
    }
  }
});

test('the views: chart and table carry the same numbers; the matrix is variables × cancers', async ({
  page,
}) => {
  await page.goto('/en/rwd/');
  await waitForRwd(page);
  const km = tile(page, 'rwd-km');
  await expect(km.locator('.cl-chart[data-rendered]')).toBeAttached();
  await expect(km.getByTestId('risk-table').locator('.cl-risk__row')).toHaveCount(4);
  // the medians table: one row per cancer, recorded deaths summing to the figure above
  const deaths = await page
    .getByTestId('rwd-survival-table')
    .locator('tbody tr')
    .evaluateAll((rows) => rows.map((r) => Number(r.querySelectorAll('td')[1]!.dataset['value'])));
  expect(deaths).toHaveLength(4);
  const total = await page.getByTestId('rwd-kpi-deaths').getByTestId('rwd-kpi-value').innerText();
  expect(deaths.reduce((a, b) => a + b, 0)).toBe(Number(total.replace(/,/g, '')));
  // the matrix: 11 variables × 4 cancers, each cell's share as text; markers of other cancers
  // do not apply
  const heat = page.getByTestId('rwd-heat');
  await expect(heat.locator('thead th')).toHaveCount(5);
  await expect(heat.locator('tbody tr')).toHaveCount(11);
  await expect(heat.locator('td[data-level="na"]')).toHaveCount(6 * 3);
  for (const t of await heat.locator('td:not([data-level="na"]) [aria-hidden]').allInnerTexts())
    expect(t).toMatch(/^\d+\.\d%$/);
  // the table view of the composition
  const comp = tile(page, 'rwd-composition');
  await comp.getByTestId('as-table').click();
  await expect(comp.getByTestId('tile-table').locator('tbody tr')).toHaveCount(4);
});

test.describe('the numbers at risk stand apart', () => {
  for (const width of [1440, 1024, 390] as const)
    test(`${width} px, three languages`, async ({ browser }) => {
      test.setTimeout(90_000);
      for (const locale of LOCALES) {
        const page = await browser.newPage({ viewport: { width, height: 900 } });
        await page.goto(`/${locale}/rwd/`);
        await waitForRwd(page);
        const km = tile(page, 'rwd-km');
        await expect(km.locator('.cl-chart[data-rendered]')).toBeAttached();
        const rows = km.getByTestId('risk-table').locator('.cl-risk__row');
        await expect(rows).toHaveCount(4);
        // every number is placed (after the chart is drawn at its width) …
        await expect(rows.first().locator('.cl-risk__n')).not.toHaveCount(0);
        for (let i = 0; i < 4; i++) {
          const boxes = await rows
            .nth(i)
            .locator('.cl-risk__n')
            .evaluateAll((els) =>
              els.map((e) => {
                const r = e.getBoundingClientRect();
                return [r.left, r.right] as const;
              }),
            );
          expect(boxes.length, `${locale} ${width} row ${i}`).toBeGreaterThan(3);
          // … and no two neighbours overlap
          for (let k = 1; k < boxes.length; k++)
            expect(boxes[k]![0], `${locale} ${width} row ${i}: ${k}`).toBeGreaterThan(
              boxes[k - 1]![1],
            );
        }
        await page.close();
      }
    });
});

test('the median follow-up says how it is computed', async ({ page }) => {
  await page.goto('/en/rwd/');
  const how = page.getByTestId('rwd-kpi-followup').getByTestId('rwd-kpi-method');
  await expect(how).toHaveAccessibleName('How the median follow-up is computed');
  await expect(how).toHaveAccessibleDescription(/^Reverse Kaplan–Meier/);
  await how.focus();
  await expect(page.getByRole('tooltip')).toContainText('Reverse Kaplan–Meier');
});

test.describe('the first paint does not move', () => {
  for (const [width, height] of [
    [1440, 3000],
    [1024, 3600],
    [390, 6000],
  ] as const)
    test(`${width} px`, async ({ browser }) => {
      test.setTimeout(90_000);
      for (const locale of LOCALES) {
        const page = await browser.newPage({ viewport: { width, height } });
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
        });
        await page.goto(`/${locale}/rwd/`);
        await waitForRwd(page);
        await expect(
          page.locator('[data-testid=view-rwd-km] .cl-chart[data-rendered]'),
        ).toBeAttached({ timeout: 30_000 });
        await page.waitForTimeout(500);
        const cls = await page.evaluate(() => (window as unknown as { __cls: number }).__cls);
        expect(cls, `${locale} ${width}`).toBeLessThan(0.1);
        // nothing wider than the screen
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth),
          `${locale} ${width}`,
        ).toBeLessThanOrEqual(width);
        await page.close();
      }
    });
});

test.describe('when the cohort worker cannot run', () => {
  test.use({ allowConsoleErrors: true });
  test('its code does not arrive: an alert, the footer says not checked, the tiles a dash', async ({
    page,
    context,
  }) => {
    test.setTimeout(60_000);
    await context.route('**/_next/static/chunks/*.js', async (r) => {
      try {
        const res = await r.fetch();
        const body = await res.text();
        if (body.includes(COHORT_CODE)) await r.abort();
        else await r.fulfill({ response: res, body });
      } catch {
        // the page went away while the script was being read (the end of the test)
      }
    });
    await page.goto('/en/rwd/');
    await expect(page.getByTestId('data-error')).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('footer [data-testid=foot-fingerprints]')).toHaveAttribute(
      'data-state',
      'failed',
    );
    await expect(page.getByTestId('group-current')).toHaveText('–');
    await context.unrouteAll({ behavior: 'ignoreErrors' });
  });
});

test.describe('screenshot baselines', () => {
  test.use({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  for (const mode of ['light', 'dark'] as const)
    test(`the cohort's KM curves and completeness matrix, ${mode}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: mode });
      await page.goto('/en/rwd/');
      await waitForRwd(page);
      await expect(
        page.locator('[data-testid=view-rwd-km] .cl-chart[data-rendered]'),
      ).toBeAttached();
      const tall = await page.evaluate(() => Math.ceil(document.documentElement.scrollHeight));
      await page.setViewportSize({ width: 1440, height: tall });
      await page.evaluate(() => document.fonts.ready);
      await page.addStyleTag({ content: '.cl-chart { will-change: transform; }' });
      await page.mouse.move(0, 0);
      await expect(tile(page, 'rwd-km').locator('.cl-chart')).toHaveScreenshot(
        `rwd-km-${mode}.png`,
      );
      await expect(page.getByTestId('rwd-heat')).toHaveScreenshot(`rwd-heat-${mode}.png`);
    });
});

test('the dictionary has the cohort texts in every language', () => {
  for (const l of LOCALES) {
    const d = JSON.parse(readFileSync(new URL(`../src/i18n/${l}.json`, import.meta.url), 'utf8'));
    expect(Object.keys(d.rwd.cancer).sort()).toEqual(['BREAST', 'NSCLC', 'PROSTATE', 'RCC']);
  }
});
