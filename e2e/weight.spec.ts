import { readFileSync } from 'node:fs';
import { expect, LOCALES, test, waitForData } from './fixtures';
import { CHART_CODE } from './home';

/**
 * What the home page downloads, per language (compressed bytes as served by the static server).
 * Printed for the record. Only the Latin IBM Plex faces are shipped; Japanese and Chinese text
 * uses the system's fonts, so every language loads the same few font files.
 */
/**
 * The overview's JavaScript in two parts (D45 ①, Step 19a).
 *
 * Before the first paint: the scripts whose request starts before the page asks for its chart
 * code. The page sets the performance mark `cl-home-charts` (`home/HomePage.tsx` `CHARTS_MARK`)
 * just before that request, once the browser has reported the first contentful paint (paint
 * timing), so every script requested before the mark is what the first paint
 * needed (the shell, the data layer, the key results and the tiles' frames). Its cap is the
 * overview's JavaScript before the data page had its grid (232,721 bytes), plus 4 KiB, as
 * before Step 19a. Measured at Step 19a: 226,706 or 227,304 bytes in each language (the
 * worker's 598-byte loader falls before or after the mark).
 */
const HOME_FIRST_PAINT_JS_MAX = 232_721 + 4_096;
/** Everything after network idle: the first paint, then the chart code (ViewTile and the
 * builders, about 31 KB) and the ECharts runtime (217,134 bytes). Measured at Step 19a:
 * 482,287 bytes in each language (Step 19a part B and its fix rounds 1 and 2); plus 4 KiB.
 * Step 37 (trial data v2): 487,017 bytes in each language, plus the same 4 KiB. The 1,272 bytes
 * more are the field registry (spec/fields.json: ORV-BM1, the ADGF fields and the nine gene
 * alteration fields, about 480 bytes compressed) and the variable metadata the page's field
 * names read (cdash-meta, sdtmig-meta, adam-meta: F20, F21, LB, ADGF, about 480 bytes); both
 * were already on the overview, which needs them for its groups. */
const HOME_JS_MAX = 487_017 + 4_096;

for (const locale of LOCALES) {
  test(`home page bytes, ${locale}`, async ({ page }) => {
    await page.goto(`/${locale}/`);
    await waitForData(page);
    await page.waitForLoadState('networkidle');
    await page.evaluate(() => document.fonts.ready);
    const entries = await page.evaluate(() =>
      [
        ...performance.getEntriesByType('navigation'),
        ...performance.getEntriesByType('resource'),
      ].map((e) => {
        const r = e as PerformanceResourceTiming;
        return {
          name: r.name,
          bytes: r.encodedBodySize,
          type: r.initiatorType,
          start: r.startTime,
        };
      }),
    );
    const marks = await page.evaluate(() => ({
      charts: performance.getEntriesByName('cl-home-charts')[0]?.startTime ?? null,
      paint: performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? null,
    }));
    expect(marks.charts).not.toBeNull();
    expect(marks.paint).not.toBeNull();
    const sum = (re: RegExp) =>
      entries.filter((e) => re.test(new URL(e.name).pathname)).reduce((a, e) => a + e.bytes, 0);
    const count = (re: RegExp) => entries.filter((e) => re.test(new URL(e.name).pathname)).length;
    const report = {
      locale,
      html: entries.find((e) => e.type === 'navigation')?.bytes ?? 0,
      js: sum(/\.js$/),
      css: sum(/\.css$/),
      fonts: sum(/\.woff2$/),
      fontFiles: count(/\.woff2$/),
      firstPaintJs: entries
        .filter((e) => /\.js$/.test(new URL(e.name).pathname) && e.start < marks.charts!)
        .reduce((a, e) => a + e.bytes, 0),
    };
    console.log(`WEIGHT ${JSON.stringify(report)}`);
    // JavaScript of the overview, prefetched pages included (compressed). A page's code that
    // leaks into the others (a prefetched route, a module shared with the chart pages) shows
    // here first.
    // soft: a failure here still runs the checks of where the chart code is below
    expect.soft(report.firstPaintJs).toBeLessThanOrEqual(HOME_FIRST_PAINT_JS_MAX);
    expect.soft(report.js).toBeLessThanOrEqual(HOME_JS_MAX);
    // the chart code is asked for after the first paint: every script that carries it (the
    // ECharts core, ViewTile, the overview's chart module) starts after the mark, and the mark
    // comes after the first contentful paint; the page's HTML does not list or preload it
    expect(marks.charts!).toBeGreaterThanOrEqual(marks.paint!);
    const scripts = entries.filter((e) => /\.js$/.test(new URL(e.name).pathname));
    let carriers = 0;
    for (const e of scripts) {
      const text = await (await page.request.get(e.name)).text();
      // the pipeline page's workbook writer is loaded on its own click only
      expect(text.includes('xl/workbook.xml'), new URL(e.name).pathname).toBe(false);
      if (!CHART_CODE.test(text)) continue;
      carriers++;
      expect(e.start, new URL(e.name).pathname).toBeGreaterThanOrEqual(marks.charts!);
    }
    expect(carriers).toBeGreaterThanOrEqual(3);
    const html = readFileSync(new URL(`../out/${locale}/index.html`, import.meta.url), 'utf8');
    for (const src of html.match(/\/_next\/static\/chunks\/[^"' ]+\.js/g) ?? [])
      expect(
        CHART_CODE.test(readFileSync(new URL(`../out${src}`, import.meta.url), 'utf8')),
        src,
      ).toBe(false);
    // the pages whose code is large and only needed there are not fetched ahead (ModuleNav)
    expect(
      entries
        .map((e) => new URL(e.name).pathname)
        .filter((p) =>
          /^\/(en|ja|zh)\/(data|explore|charts|analysis|dashboard|pipeline|rwd)\//.test(p),
        ),
    ).toEqual([]);
    // the cohort is generated on its own pages only (F1, Step 44a): no script of the overview
    // carries its generator or conformance code (a rule id of theirs)
    for (const e of scripts)
      expect(
        (await (await page.request.get(e.name)).text()).includes('RW-S001'),
        new URL(e.name).pathname,
      ).toBe(false);
    expect(report.fontFiles).toBeLessThanOrEqual(8);
    expect(entries.every((e) => !/plex-sans-jp|IBMPlexSansJP/.test(e.name))).toBe(true);
    expect(report.fontFiles).toBeGreaterThan(0);
  });
}

test('the other pages do not fetch the overview ahead (its key results compute in the page)', async ({
  page,
}) => {
  test.setTimeout(90_000);
  // the module row and the wordmark fetch the overview on intent only (ModuleNav ON_INTENT)
  for (const path of [
    '/en/data/',
    '/en/explore/',
    '/en/charts/',
    '/en/analysis/',
    '/en/dashboard/',
    '/en/pipeline/',
  ]) {
    await page.goto(path);
    await waitForData(page);
    await page.waitForLoadState('networkidle');
    const urls = await page.evaluate(() =>
      performance
        .getEntriesByType('resource')
        .map((e) => e.name)
        .filter((u) => u.endsWith('.js')),
    );
    for (const u of urls) {
      const text = await (await page.request.get(u)).text();
      expect(/home-readout-title/.test(text), u).toBe(false);
      // nor the pipeline page's workbook writer (loaded on its own click only)
      expect(text.includes('xl/workbook.xml'), u).toBe(false);
    }
  }
});
