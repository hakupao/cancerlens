import type { Page } from '@playwright/test';
import { expect, LOCALES, test, waitForData } from './fixtures';

/**
 * Step 22 part C2: the layouts decided in D60 (② many KM curves, ③ the overview's adverse-event
 * tile, ④ charts on a phone) and T-8 (the butterfly plot's table, the stacked Sankey, the fade at
 * the edge of a box that scrolls sideways).
 */

const MEDIANS_IN_TABLE = {
  en: 'Medians in the Table view',
  ja: '中央値は「表」で確認できます',
  zh: '中位数见「表」',
} as const;

const km = (page: Page) => page.locator('[data-testid=view-analysis-km]');
async function openKm(page: Page, path: string) {
  await page.goto(path);
  await waitForData(page);
  await km(page).scrollIntoViewIfNeeded();
  await expect(km(page).locator('.cl-chart[data-rendered]')).toBeAttached({ timeout: 30_000 });
}
/** The texts of the KM chart's svg. */
const chartTexts = (page: Page) => km(page).locator('.cl-chart svg text').allTextContents();

test.describe('KM with many curves (D60 ②)', () => {
  for (const l of LOCALES)
    test(`${l}: by country, no median numbers on the plot, a note points to the table`, async ({
      page,
    }) => {
      await openKm(page, `/${l}/analysis/?km=ADSL.COUNTRY`);
      const texts = await chartTexts(page);
      // no "9.3"-like numbers on the plot (the axes have whole numbers and percentages only)
      expect(texts.filter((s) => /^\d+[.,]\d$/.test(s))).toEqual([]);
      await expect(km(page).getByTestId('tile-notes')).toContainText(MEDIANS_IN_TABLE[l]);
      // the numbers are in the table view
      await km(page).getByTestId('as-table').click();
      await expect(km(page).getByTestId('tile-table').locator('tbody tr')).toHaveCount(10);
    });

  test('the two arms keep their median numbers, without the note', async ({ page }) => {
    await openKm(page, '/en/analysis/');
    const texts = await chartTexts(page);
    expect(texts.filter((s) => /^\d+\.\d$/.test(s)).length).toBe(2);
    await expect(km(page).getByTestId('tile-notes')).toHaveCount(0);
  });
});

test.describe('KM on a phone (D60 ④)', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
  });
  // D61 ① (replaces D60 ④'s "plot at least 280 px, names held at the left while scrolling"):
  // below 600 px each risk-table name is on a line of its own above its numbers and the plot
  // starts after the y axis' labels, so the chart fits the tile for every field but the arms
  for (const l of LOCALES)
    test(`${l} 375: by every field of the picker, the chart fits its tile; the risk numbers sit under the x ticks, the names on lines above them`, async ({
      page,
    }) => {
      test.setTimeout(240_000);
      await openKm(page, `/${l}/analysis/`);
      const button = page.locator('[data-testid=km-by] [data-testid=x-field]');
      await button.click();
      const fields = [
        ...new Set(
          await page
            .locator('[data-testid=x-field-option]')
            .evaluateAll((es) => es.map((e) => (e as HTMLElement).dataset['field']!)),
        ),
      ];
      await page.keyboard.press('Escape');
      expect(fields.length).toBeGreaterThan(30);
      let stacked = 0;
      for (const f of fields) {
        await button.click();
        await page.locator(`[data-testid=x-field-option][data-field="${f}"]`).first().click();
        await expect(button).toHaveAttribute('data-field', f);
        const measure = () =>
          km(page).evaluate((t) => {
            const svg = t.querySelector('.cl-chart[data-rendered] svg');
            const risk = t.querySelector('[data-testid=risk-table]');
            if (!svg || !risk) return { wait: 'chart' };
            const legend = [...t.querySelectorAll('.cl-legend li')].map((x) =>
              x.textContent!.trim(),
            );
            const names = [...risk.querySelectorAll('.cl-risk__label')].map((x) =>
              x.textContent!.trim(),
            );
            // a single curve has no legend
            if (!names.length || (legend.length && names.join('|') !== legend.join('|')))
              return { wait: 'names' };
            if (!risk.classList.contains('cl-risk--stacked')) return { stacked: false };
            const sc = t.querySelector('.cl-tile__scroll')!;
            const sb = svg.getBoundingClientRect();
            const ticks = new Map(
              [...svg.querySelectorAll('text')]
                .map((x) => ({ v: x.textContent ?? '', r: x.getBoundingClientRect() }))
                .filter((x) => /^\d+$/.test(x.v) && x.r.top > sb.top + sb.height * 0.75)
                .map((x) => [Number(x.v), (x.r.left + x.r.right) / 2]),
            );
            const problems: string[] = [];
            if (sc.scrollWidth > sc.clientWidth) problems.push(`scrolls ${sc.scrollWidth}`);
            const left = ticks.get(0)! - sb.left;
            if (!(left <= 60)) problems.push(`plot starts at ${left}`);
            for (const row of risk.querySelectorAll('.cl-risk__row')) {
              const lab = row.querySelector('.cl-risk__label')!.getBoundingClientRect();
              const ns = [...row.querySelectorAll<HTMLElement>('.cl-risk__n')];
              if (!ns.length) problems.push('no numbers');
              let prev = -Infinity;
              for (const n of ns) {
                const r = n.getBoundingClientRect();
                if (r.top < lab.bottom - 0.5)
                  problems.push(`number over its name ${n.textContent}`);
                if (r.left < prev) problems.push(`numbers overlap ${n.textContent}`);
                prev = r.right;
                // risk times are whole multiples of three months, each with a tick
                const m = Math.round(Number(n.dataset['t']) / 30.4375);
                const tx = ticks.get(m);
                if (tx !== undefined && Math.abs(tx - (r.left + r.right) / 2) > 1.5)
                  problems.push(`month ${m}: number ${(r.left + r.right) / 2} tick ${tx}`);
              }
            }
            return { stacked: true, problems };
          });
        await expect
          .poll(async () => ((await measure()) as { wait?: string }).wait, { timeout: 20_000 })
          .toBeUndefined();
        const r = (await measure()) as { stacked: boolean; problems?: string[] };
        expect(r.stacked, `${l} ${f}`).toBe(true);
        stacked++;
        expect(r.problems, `${l} ${f}`).toEqual([]);
      }
      expect(stacked).toBe(fields.length);
    });

  test("1440: by race, the risk table keeps its name column at the chart's left margin (unchanged)", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openKm(page, '/ja/analysis/?km=ADSL.RACE');
    await expect(km(page).locator('.cl-risk--stacked')).toHaveCount(0);
    const label = await km(page).locator('.cl-risk__label').first().boundingBox();
    const n = await km(page).locator('.cl-risk__n').first().boundingBox();
    // the names and the numbers on one line, the numbers right of the names
    expect(Math.abs(label!.y - n!.y)).toBeLessThan(2);
    expect(n!.x).toBeGreaterThan(label!.x + label!.width - 20);
  });

  // D61 ⑤: the default chart (the two arms) below 600 px has the same layout: no names at the
  // curves' ends (the legend names the arms), the risk table's names above their numbers, the
  // medians' numbers still written; from 600 px it is unchanged
  for (const l of LOCALES)
    for (const width of [375, 599, 600])
      test(`${l} ${width}: the arms' chart ${width < 600 ? 'fits its tile, named by the legend; the medians written apart from the ticks' : 'keeps its names at the curves’ ends'}`, async ({
        page,
      }) => {
        await page.setViewportSize({ width, height: 812 });
        await openKm(page, `/${l}/analysis/`);
        const legend = (await km(page).locator('.cl-legend li').allTextContents()).map((s) =>
          s.trim(),
        );
        expect(legend.length).toBe(2);
        const texts = await chartTexts(page);
        if (width >= 600) {
          expect(texts).toEqual(expect.arrayContaining(legend));
          await expect(km(page).locator('.cl-risk--stacked')).toHaveCount(0);
          return;
        }
        for (const name of legend) expect(texts).not.toContain(name);
        await expect(km(page).locator('.cl-risk--stacked')).toHaveCount(1);
        const r = await km(page).evaluate((t) => {
          const sc = t.querySelector('.cl-tile__scroll')!;
          const svg = t.querySelector('.cl-chart svg')!;
          const sb = svg.getBoundingClientRect();
          const all = [...svg.querySelectorAll('text')].map((x) => ({
            s: x.textContent ?? '',
            r: x.getBoundingClientRect(),
          }));
          const ticks = all.filter((x) => /^\d+$/.test(x.s) && x.r.top > sb.top + sb.height * 0.75);
          const meds = all.filter((x) => /^\d+[.,]\d$/.test(x.s));
          const hit = (a: DOMRect, b: DOMRect) =>
            a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
          const others = all.filter((x) => !meds.includes(x));
          const lg = t.querySelector('.cl-legend')!.getBoundingClientRect();
          return {
            scroll: sc.scrollWidth - sc.clientWidth,
            left: Math.round(
              ticks.find((x) => x.s === '0')!.r.left +
                ticks.find((x) => x.s === '0')!.r.width / 2 -
                sb.left,
            ),
            meds: meds.length,
            medsOverlap:
              meds.filter((m, i) => meds.some((o, j) => j > i && hit(m.r, o.r))).length +
              meds.filter((m) => others.some((o) => hit(m.r, o.r))).length,
            medsInside: meds.every((m) => m.r.left >= sb.left - 0.5 && m.r.right <= sb.right + 0.5),
            belowLegend: sb.top >= lg.bottom - 0.5,
          };
        });
        expect(r).toEqual({
          scroll: 0,
          left: 48,
          meds: 2,
          medsOverlap: 0,
          medsInside: true,
          belowLegend: true,
        });
      });
});

test.describe('horizontal bars on a phone (D60 ④)', () => {
  for (const l of LOCALES)
    test(`${l} 375: the value axis' ticks do not overlap; its name is on a line under them`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 375, height: 812 });
      await page.goto(`/${l}/charts/?d1=ADSL.RACE&o=h`);
      await waitForData(page);
      const chart = page.locator('.cl-chart[data-rendered]').first();
      await expect(chart).toBeAttached({ timeout: 30_000 });
      const r = await chart.locator('svg').evaluate((svg) => {
        const box = svg.getBoundingClientRect();
        const texts = [...svg.querySelectorAll('text')].map((t) => ({
          s: t.textContent ?? '',
          r: t.getBoundingClientRect(),
        }));
        const ticks = texts
          .filter((t) => /^[\d,]+$/.test(t.s) && t.r.top > box.top + box.height * 0.7)
          .sort((a, b) => a.r.left - b.r.left);
        const name = texts.find(
          (t) => t.r.top > box.top + box.height * 0.7 && !/^[\d,]+$/.test(t.s),
        );
        return {
          ticks: ticks.length,
          overlaps: ticks.filter((t, i) => i > 0 && t.r.left < ticks[i - 1]!.r.right).length,
          nameBelow: !!name && ticks.every((t) => name.r.top >= t.r.bottom - 1),
          nameInside: !!name && name.r.left >= box.left - 1 && name.r.right <= box.right + 1,
        };
      });
      expect(r.ticks).toBeGreaterThanOrEqual(2);
      expect(r.overlaps).toBe(0);
      expect(r.nameBelow).toBe(true);
      expect(r.nameInside).toBe(true);
    });
});

test.describe('the overview at 1440 px (D60 ③)', () => {
  for (const l of LOCALES)
    test(`${l}: adverse events in one column with a 0–100% scale; the two columns end within 60 px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto(`/${l}/`);
      await waitForData(page);
      const ae = page.getByTestId('view-home-ae');
      await ae.scrollIntoViewIfNeeded();
      await expect(ae.getByTestId('aec-scale')).toBeVisible({ timeout: 30_000 });
      // the eight terms one under another
      const lefts = await ae
        .getByTestId('aec-row')
        .evaluateAll((rows) => rows.map((r) => Math.round(r.getBoundingClientRect().left)));
      expect(lefts).toHaveLength(8);
      expect(new Set(lefts).size).toBe(1);
      // five marks, 0% at the start of a bar's track and 100% at its end
      const scale = await ae.getByTestId('aec-scale').evaluate((s) => {
        const track = document
          .querySelector('[data-testid=view-home-ae] [data-testid=aec-g3] .cl-aec__track')!
          .getBoundingClientRect();
        return {
          track: [track.left, track.right],
          marks: [...s.querySelectorAll('.cl-aec__scale > span')].map((m) => {
            const r = m.getBoundingClientRect();
            return { t: m.textContent, c: r.left + r.width / 2 };
          }),
        };
      });
      expect(scale.marks.map((m) => m.t)).toEqual(['0%', '25%', '50%', '75%', '100%']);
      const [a, b] = scale.track as [number, number];
      scale.marks.forEach((m, i) =>
        expect(Math.abs(m.c - (a + ((b - a) * i) / 4))).toBeLessThan(1.5),
      );
      // the page's two columns end at about the same height (the tiles all drawn)
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await expect(
        page.getByTestId('view-home-response').locator('[data-rendered]').first(),
      ).toBeAttached({
        timeout: 30_000,
      });
      const diff = await page.evaluate(() => {
        const bottom = (sel: string) =>
          [...document.querySelector(sel)!.children].at(-1)!.getBoundingClientRect().bottom;
        return Math.abs(bottom('.cl-home__side') - bottom('.cl-home__main'));
      });
      expect(diff).toBeLessThan(60);
    });

  for (const width of [375, 768])
    test(`${width} px: the scale is shown there too, 0% and 100% at the ends of a track`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/en/');
      await waitForData(page);
      const ae = page.getByTestId('view-home-ae');
      await ae.scrollIntoViewIfNeeded();
      await expect(ae.getByTestId('aec-scale')).toBeVisible({ timeout: 30_000 });
      const ends = await ae.getByTestId('aec-scale').evaluate((s) => {
        const t = document
          .querySelector('[data-testid=view-home-ae] [data-testid=aec-g3] .cl-aec__track')!
          .getBoundingClientRect();
        const m = [...s.querySelectorAll('.cl-aec__scale > span')].map((x) => {
          const r = x.getBoundingClientRect();
          return r.left + r.width / 2;
        });
        // the marks shown, left to right: none over the next
        const shown = [...s.querySelectorAll<HTMLElement>('.cl-aec__scale > span')]
          .filter((x) => x.offsetParent !== null)
          .map((x) => x.getBoundingClientRect());
        return {
          ends: [m[0]! - t.left, m.at(-1)! - t.right],
          shown: shown.length,
          overlaps: shown.filter((r, i) => i > 0 && r.left < shown[i - 1]!.right + 2).length,
        };
      });
      for (const d of ends.ends) expect(Math.abs(d)).toBeLessThan(1.5);
      expect(ends.shown).toBe(width < 600 ? 3 : 5);
      expect(ends.overlaps).toBe(0);
    });
});

test.describe('T-8', () => {
  for (const width of [600, 640, 720, 767])
    test(`the Sankey at ${width} px is stacked and does not scroll sideways`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/en/analysis/');
      await waitForData(page);
      const flow = page.locator('[data-testid=view-analysis-flow]');
      await flow.scrollIntoViewIfNeeded();
      await expect(flow.locator('.cl-chart[data-rendered]')).toBeAttached({ timeout: 30_000 });
      const r = await flow.locator('.cl-tile__scroll').evaluate((e) => ({
        sw: e.scrollWidth,
        cw: e.clientWidth,
      }));
      expect(r.sw).toBeLessThanOrEqual(r.cw);
      // two pairs of steps, one under the other: "Line 2" heads both
      const titles = await flow.locator('.cl-chart svg text').allTextContents();
      expect(titles.filter((t) => t === 'Line 2')).toHaveLength(2);
    });

  test('768 px keeps the three-column Sankey', async ({ page }) => {
    await page.setViewportSize({ width: 768, height: 900 });
    await page.goto('/en/analysis/');
    await waitForData(page);
    const flow = page.locator('[data-testid=view-analysis-flow]');
    await flow.scrollIntoViewIfNeeded();
    await expect(flow.locator('.cl-chart[data-rendered]')).toBeAttached({ timeout: 30_000 });
    const titles = await flow.locator('.cl-chart svg text').allTextContents();
    expect(titles.filter((t) => t === 'Line 2')).toHaveLength(1);
  });

  for (const l of LOCALES)
    test(`${l} 375: the butterfly table's term column is at least 80 px and stays at the left when scrolled`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 375, height: 812 });
      await page.goto(`/${l}/analysis/`);
      await waitForData(page);
      const tile = page.locator('[data-testid=view-analysis-aebutterfly]');
      await tile.scrollIntoViewIfNeeded();
      await tile.getByTestId('as-table').click();
      const wrap = tile.locator('.cl-table-wrap');
      await expect(wrap.locator('tbody th').first()).toBeVisible();
      const widths = await wrap
        .locator('tbody th')
        .evaluateAll((ths) => ths.map((t) => t.getBoundingClientRect().width));
      expect(Math.min(...widths)).toBeGreaterThanOrEqual(80);
      await wrap.evaluate((e) => (e.scrollLeft = 200));
      await expect
        .poll(() =>
          wrap.evaluate(
            (e) =>
              e.querySelector('tbody th')!.getBoundingClientRect().left -
              e.getBoundingClientRect().left,
          ),
        )
        .toBeCloseTo(0, 0);
    });

  test('a box that scrolls sideways fades at its right edge until scrolled to the end; one that fits does not', async ({
    page,
  }) => {
    // the forest plot keeps 720 px and scrolls at 375 (the KM chart fits there since D61 ⑤)
    const box = page.locator('[data-testid=view-analysis-forest] .cl-tile__scroll');
    // the mask's gradient while more is hidden at the right; none at the end or when it fits
    const edge = () => box.evaluate((e) => getComputedStyle(e).maskImage);
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto('/en/analysis/');
    await waitForData(page);
    await box.scrollIntoViewIfNeeded();
    await expect(
      page.locator('[data-testid=view-analysis-forest] .cl-chart[data-rendered]'),
    ).toBeAttached({ timeout: 30_000 });
    await expect.poll(edge).toMatch(/^linear-gradient\(.* 32px\)$/);
    await box.evaluate((e) => (e.scrollLeft = e.scrollWidth));
    await expect.poll(edge).toBe('none');
    // a box that fits: the KM chart at 375
    const fits = page.locator('[data-testid=view-analysis-km] .cl-tile__scroll');
    await fits.scrollIntoViewIfNeeded();
    await expect.poll(() => fits.evaluate((e) => getComputedStyle(e).maskImage)).toBe('none');
    // the forest box back at its start fades again; widened until it fits it does not; narrowed
    // again it does
    await box.evaluate((e) => (e.scrollLeft = 0));
    await expect.poll(edge).toMatch(/^linear-gradient\(.* 32px\)$/);
    await page.setViewportSize({ width: 1440, height: 900 });
    await expect.poll(() => box.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
    await expect.poll(edge).toBe('none');
    await page.setViewportSize({ width: 375, height: 812 });
    await expect.poll(() => box.evaluate((e) => e.scrollWidth > e.clientWidth)).toBe(true);
    await expect.poll(edge).toMatch(/^linear-gradient\(.* 32px\)$/);
  });
});

test.describe('375 px, D61 ③', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
  });
  for (const l of LOCALES) {
    test(`${l}: the key results leave no large empty space under them (their own reserved height per language)`, async ({
      page,
    }) => {
      await page.goto(`/${l}/`);
      await waitForData(page);
      const ro = page.getByTestId('home-readout');
      await expect(ro.getByTestId('ro-hr')).toHaveAttribute('data-value', /\d/);
      const gap = await ro.getByTestId('tile-main').evaluate((m) => {
        const bottom = Math.max(...[...m.children].map((c) => c.getBoundingClientRect().bottom));
        return m.getBoundingClientRect().bottom - bottom;
      });
      // the steps below 600 px keep 16 px over the drawn block (C4), for fonts that wrap earlier
      expect(gap).toBeGreaterThanOrEqual(0);
      expect(gap).toBeLessThanOrEqual(36);
    });

    test(`${l}: the seed scan's decisions are on one line`, async ({ page }) => {
      await page.goto(`/${l}/pipeline/`);
      const cells = page.getByTestId('scan-seeds').locator('td.cl-pipe__decision');
      await expect(cells.first()).toBeAttached();
      const lines = await cells.evaluateAll((tds) =>
        tds.map((td) => {
          const range = document.createRange();
          range.selectNodeContents(td);
          return new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size;
        }),
      );
      expect(lines.length).toBeGreaterThan(10);
      expect(lines.filter((n) => n !== 1)).toEqual([]);
    });

    test(`${l}: a tile whose title bar has only the Inspector icon has no empty line under a long title`, async ({
      page,
    }) => {
      await page.goto(`/${l}/analysis/`);
      await waitForData(page);
      const heads = await page.locator('section.cl-tile > .cl-panel__head').evaluateAll((hs) =>
        hs
          .filter((h) => !h.querySelector('.cl-dest, .cl-add, .cl-dash__actions'))
          .map((h) => {
            const title = h.querySelector('.cl-tile__title')!.getBoundingClientRect();
            const tools = h.querySelector('.cl-tile__tools')!.getBoundingClientRect();
            return {
              id: h.closest('[data-view]')?.getAttribute('data-view'),
              extra: h.getBoundingClientRect().height - Math.max(title.height, 32),
              toolsBelow: tools.top >= title.bottom - 1,
            };
          }),
      );
      // (the butterfly plot has "Add to dashboard" since Step 43; the rate table has only the icon)
      for (const id of ['analysis-aetable', 'analysis-orr'])
        expect(heads.map((h) => h.id)).toContain(id);
      for (const h of heads) {
        expect(h.extra, `${h.id}`).toBeLessThanOrEqual(1);
        expect(h.toolsBelow, `${h.id}`).toBe(false);
      }
      // the Inspector icon is still reachable and shown when focused, on the title's line
      const tile = page.locator('[data-view=analysis-aetable]');
      await tile.getByTestId('tile-inspect').focus();
      await expect(tile.getByTestId('tile-inspect')).toHaveCSS('opacity', '1');
      const [title, icon] = await Promise.all([
        tile.locator('.cl-tile__title').boundingBox(),
        tile.getByTestId('tile-inspect').boundingBox(),
      ]);
      expect(icon!.y).toBeLessThan(title!.y + title!.height);
      expect(icon!.x).toBeGreaterThanOrEqual(title!.x + title!.width);
    });
  }
});

test.describe('the key results from 320 to 599 px (C4)', () => {
  for (const l of LOCALES)
    test(`${l}: at every width the reserved height is at least the drawn block and at most 60 px more`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 320, height: 900 });
      await page.goto(`/${l}/`);
      await waitForData(page);
      const ro = page.getByTestId('home-readout');
      await expect(ro.getByTestId('ro-hr')).toHaveAttribute('data-value', /\d/);
      const main = ro.getByTestId('tile-main');
      const off: string[] = [];
      for (let w = 320; w <= 600; w += 1) {
        await page.setViewportSize({ width: w, height: 900 });
        const [reserved, drawn] = await main.evaluate(async (m: HTMLElement) => {
          await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
          const r = parseFloat(getComputedStyle(m).minHeight);
          m.style.minHeight = '0px';
          const d = m.getBoundingClientRect().height;
          m.style.minHeight = '';
          return [r, d];
        });
        // 600 px is the tablet step (748 px), the same as before the steps below it
        // below it, steps of the tallest drawn height + 16 px, few enough to keep up to 60 px
        const ok = w === 600 ? reserved === 748 : reserved >= drawn && reserved - drawn <= 60;
        if (!ok) off.push(`${w} px: reserved ${reserved}, drawn ${drawn}`);
      }
      expect(off).toEqual([]);
    });
});

test.describe('the risk table on a phone: every 6 months (C4)', () => {
  for (const l of LOCALES)
    for (const width of [320, 375, 599, 600])
      test(`${l} ${width}: ${width < 600 ? 'the numbers at 0, 6, 12, 18 and 24 months, under their ticks, apart' : 'every 3 months, as before'}`, async ({
        page,
      }) => {
        await page.setViewportSize({ width, height: 900 });
        await openKm(page, `/${l}/analysis/`);
        const rows = km(page).locator('[data-testid=risk-table] .cl-risk__row');
        await expect(rows.filter({ hasNot: page.locator('.cl-risk__n') })).toHaveCount(0);
        const r = await km(page).evaluate((t) => {
          const svg = t.querySelector('.cl-chart[data-rendered] svg')!;
          const sb = svg.getBoundingClientRect();
          const ticks = new Map(
            [...svg.querySelectorAll('text')]
              .map((x) => ({ v: x.textContent ?? '', r: x.getBoundingClientRect() }))
              .filter((x) => /^\d+$/.test(x.v) && x.r.top > sb.top + sb.height * 0.75)
              .map((x) => [Number(x.v), (x.r.left + x.r.right) / 2]),
          );
          return [...t.querySelectorAll('[data-testid=risk-table] .cl-risk__row')].map((row) => {
            const ns = [...row.querySelectorAll<HTMLElement>('.cl-risk__n')].map((n) => ({
              m: Math.round(Number(n.dataset['t']) / 30.4375),
              r: n.getBoundingClientRect(),
            }));
            return {
              months: ns.map((n) => n.m),
              offTick: ns
                .filter((n) => !(Math.abs(ticks.get(n.m)! - (n.r.left + n.r.right) / 2) <= 1.5))
                .map((n) => n.m),
              gap: Math.min(...ns.slice(1).map((n, i) => n.r.left - ns[i]!.r.right)),
            };
          });
        });
        expect(r).toHaveLength(2);
        for (const row of r) {
          expect(row.months).toEqual(
            width < 600 ? [0, 6, 12, 18, 24] : [0, 3, 6, 9, 12, 15, 18, 21, 24],
          );
          expect(row.offTick).toEqual([]);
          if (width < 600) expect(row.gap).toBeGreaterThanOrEqual(20);
        }
      });

  for (const width of [375, 600])
    test(`en ${width}: the crosshair at 9 months marks the column ${width < 600 ? 'of 6 months, the last shown before it' : 'of 9 months'}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await openKm(page, '/en/analysis/');
      const at = await km(page).evaluate((t) => {
        const svg = t.querySelector('.cl-chart[data-rendered] svg')!;
        const sb = svg.getBoundingClientRect();
        const nine = [...svg.querySelectorAll('text')].find(
          (x) => x.textContent === '9' && x.getBoundingClientRect().top > sb.top + sb.height * 0.75,
        )!;
        const r = nine.getBoundingClientRect();
        // just right of the tick, in the plot
        return { x: (r.left + r.right) / 2 + 3, y: r.top - 60 };
      });
      await page.mouse.click(at.x, at.y);
      const want = width < 600 ? 6 : 9;
      const marked = km(page).locator('.cl-risk__n[data-mark=true]');
      await expect(marked).toHaveCount(2);
      for (const t of await marked.evaluateAll((ns) =>
        ns.map((n) => Number((n as HTMLElement).dataset['t'])),
      ))
        expect(Math.round(t / 30.4375)).toBe(want);
      await expect(km(page).getByTestId('risk-mark-note')).toContainText(`month ${want}`);
    });
});
