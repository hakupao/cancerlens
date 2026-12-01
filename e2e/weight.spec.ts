import { expect, LOCALES, test, waitForData } from './fixtures';

/**
 * What the home page downloads, per language (compressed bytes as served by the static server).
 * Printed for the record. Only the Latin IBM Plex faces are shipped; Japanese and Chinese text
 * uses the system's fonts, so every language loads the same few font files.
 */
/** The overview's JavaScript before the data page had its grid (232,721 bytes), plus 4 KiB. */
const HOME_JS_MAX = 232_721 + 4_096;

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
        return { name: r.name, bytes: r.encodedBodySize, type: r.initiatorType };
      }),
    );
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
    };
    console.log(`WEIGHT ${JSON.stringify(report)}`);
    // JavaScript of the overview, prefetched pages included (compressed), at most 4 KiB above
    // what it was before the data page had its grid. A page's code that leaks into the others (a prefetched route, a module shared
    // with the chart pages) shows here first.
    expect(report.js).toBeLessThanOrEqual(HOME_JS_MAX);
    // the pages whose code is large and only needed there are not fetched ahead (ModuleNav)
    expect(
      entries
        .map((e) => new URL(e.name).pathname)
        .filter((p) => /^\/(en|ja|zh)\/(data|explore|charts|analysis|dashboard)\//.test(p)),
    ).toEqual([]);
    expect(report.fontFiles).toBeLessThanOrEqual(8);
    expect(entries.every((e) => !/plex-sans-jp|IBMPlexSansJP/.test(e.name))).toBe(true);
    expect(report.fontFiles).toBeGreaterThan(0);
  });
}
