import type { Page } from '@playwright/test';
import { evaluate } from '../src/engine/query/index.ts';
import type { Row } from '../src/pipeline/adam/types.ts';
import { PUBLISHED_SEED, runPipeline } from '../src/pipeline/index.ts';
import { responseRows } from '../src/ui/analysis/responseRows.ts';
import { ARM_CTL } from '../src/ui/charts/tokens.ts';
import { ITT, preparedData } from './engine';
import { expect, test, waitForData } from './fixtures';

/**
 * The response section's layout (Step 17b part B), `pnpm e2e:analysis`: at 375 / 599 / 600 /
 * 1023 / 1024 / 1440 px × en / ja / zh × light / dark, with the first and the last bar of the
 * waterfall selected: every element of the three tiles inside its tile, the selection ring inside
 * the plot, the readings in the page's flow, text at least 12 px, no sideways scroll of the page;
 * the boundary groups (no patient, one patient, one arm, not evaluable only) the same at 375 and
 * 1440 px, with no large reserved space; the Sankey at 375 px: every label inside the chart, none
 * over another.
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
const where = (w: unknown) => ({ v: 1, population: 'ITT', where: w });

function bars() {
  const d = runPipeline(PUBLISHED_SEED).adam.datasets as Record<string, Row[]>;
  const e = evaluate(preparedData(), ITT);
  if (!e.ok) throw new Error();
  return responseRows(
    { adsl: d['ADSL']!, adrs: d['ADRS']!, adtr: d['ADTR']!, adtte: d['ADTTE']! },
    e.subjects,
    'BOR',
  ).waterfall;
}

/** Every geometry problem of the three tiles at the current size. */
const problems = (page: Page) =>
  page.evaluate(() => {
    const out: string[] = [];
    for (const id of ['analysis-waterfall', 'analysis-spider', 'analysis-swimmer']) {
      const t = document.querySelector(`[data-view=${id}]`)!;
      const tb = t.getBoundingClientRect();
      for (const e of t.querySelectorAll<HTMLElement>(
        'h3, p, button, input, label, a, code, .cl-legend li, .cl-chart, .cl-resp__layer, [data-testid^=reading]',
      )) {
        if (e.closest('.cl-sr-only, .cl-tl__list')) continue;
        const r = e.getBoundingClientRect();
        if (r.width === 0 && r.height === 0) continue;
        if (parseFloat(getComputedStyle(e).fontSize) < 12) out.push(`${id} ${e.tagName} font`);
        if (
          r.left < tb.left - 0.5 ||
          r.right > tb.right + 0.5 ||
          r.top < tb.top - 0.5 ||
          r.bottom > tb.bottom + 0.5
        )
          out.push(
            `${id} ${e.tagName}.${e.className} ${(e.textContent ?? '').slice(0, 24)} outside`,
          );
      }
      // the chart's own texts (axis, panel titles): inside the chart, at least 12 px
      const chart = t.querySelector('.cl-chart');
      if (chart) {
        const cb = chart.getBoundingClientRect();
        for (const x of chart.querySelectorAll('text')) {
          const r = x.getBoundingClientRect();
          if (r.width === 0) continue;
          if (
            r.left < cb.left - 1 ||
            r.right > cb.right + 1 ||
            r.top < cb.top - 1 ||
            r.bottom > cb.bottom + 1
          )
            out.push(`${id} text ${x.textContent} outside its chart`);
          const fs = parseFloat(x.getAttribute('font-size') ?? getComputedStyle(x).fontSize);
          if (fs < 12) out.push(`${id} text ${x.textContent} ${fs}px`);
        }
        // the selection ring and line: inside the chart
        for (const s of t.querySelectorAll(
          '[data-testid=waterfall-selected], [data-testid=spider-selected]',
        )) {
          const r = s.getBoundingClientRect();
          if (
            r.left < cb.left - 4 ||
            r.right > cb.right + 4 ||
            r.top < cb.top - 4 ||
            r.bottom > cb.bottom + 4
          )
            out.push(`${id} selection outside its chart`);
        }
      }
    }
    if (document.documentElement.scrollWidth > window.innerWidth) out.push('page scrolls sideways');
    return out;
  });

for (const scheme of ['light', 'dark'] as const)
  for (const l of ['en', 'ja', 'zh'] as const)
    test(`layout ${l} ${scheme}: six widths, the first and the last bar selected`, async ({
      page,
    }) => {
      test.setTimeout(120_000);
      const b = bars();
      await page.emulateMedia({ colorScheme: scheme });
      for (const u of [b[0]!.usubjid, b.at(-1)!.usubjid]) {
        await page.setViewportSize({ width: 1440, height: 900 });
        await page.goto(`/${l}/analysis/?subj=${u}`);
        await waitForData(page);
        await expect(page.getByTestId('waterfall-layer')).toHaveAttribute('data-bars', '451');
        for (const w of [1440, 1024, 1023, 600, 599, 375]) {
          await page.setViewportSize({ width: w, height: 900 });
          await expect
            .poll(() => problems(page), { message: `${l} ${scheme} ${w} ${u}`, timeout: 5000 })
            .toEqual([]);
          // the selection ring sits on its bar (the same place as the bar's own column)
          await expect(page.getByTestId('waterfall-selected')).toHaveAttribute('data-subject', u);
        }
      }
    });

test('boundary groups at 375 and 1440 px: geometry, no large reserved space', async ({ page }) => {
  test.setTimeout(120_000);
  const P = preparedData();
  const one = P.ids[P.populations.get('ITT')!.indexOf(1)]!;
  const groups = [
    where({ or: [] }),
    where({ field: 'ADSL.USUBJID', op: 'in', value: [one] }),
    where({ field: 'ADSL.TRT01P', op: 'in', value: [ARM_CTL] }),
    where({ field: 'DERIVED.BOR', op: 'in', value: ['NE'] }),
  ];
  for (const w of [375, 1440]) {
    await page.setViewportSize({ width: w, height: 900 });
    await page.goto('/en/analysis/');
    await waitForData(page);
    for (const g of groups) {
      expect(await setGroup(page, g)).toBe(true);
      await expect
        .poll(() => problems(page), { message: `${w} ${JSON.stringify(g.where)}` })
        .toEqual([]);
      const gaps = await page
        .locator(
          '[data-view^=analysis-waterfall], [data-view^=analysis-spider], [data-view^=analysis-swimmer]',
        )
        .evaluateAll((els) =>
          els.map((t) => {
            const m = t.querySelector('[data-testid=tile-main]')!;
            const top = m.getBoundingClientRect().top;
            const bottom = Math.max(
              top,
              ...[...m.children].map((c) => c.getBoundingClientRect().bottom),
            );
            return Math.round(m.getBoundingClientRect().height - (bottom - top));
          }),
        );
      for (const gap of gaps)
        expect(gap, `${w} ${JSON.stringify(g.where)}`).toBeLessThanOrEqual(48);
    }
  }
});

test('the Sankey at 375 px: two stacked pairs, every label inside the chart, none over another', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 900 });
  for (const l of ['en', 'ja', 'zh'] as const) {
    await page.goto(`/${l}/analysis/`);
    await waitForData(page);
    const chart = page.locator('[data-view=analysis-flow] .cl-chart');
    await expect(chart).toHaveAttribute('data-rendered', /\d/);
    const bad = await chart.evaluate((el) => {
      const cb = el.getBoundingClientRect();
      const out: string[] = [];
      const boxes = [...el.querySelectorAll('text')]
        .map((x) => ({ t: x.textContent ?? '', r: x.getBoundingClientRect() }))
        .filter((x) => x.r.width > 0);
      for (const b of boxes)
        if (
          b.r.left < cb.left - 1 ||
          b.r.right > cb.right + 1 ||
          b.r.top < cb.top - 1 ||
          b.r.bottom > cb.bottom + 1
        )
          out.push(`${b.t} outside`);
      for (let i = 0; i < boxes.length; i++)
        for (let j = i + 1; j < boxes.length; j++) {
          const a = boxes[i]!.r;
          const c = boxes[j]!.r;
          const ox = Math.min(a.right, c.right) - Math.max(a.left, c.left);
          const oy = Math.min(a.bottom, c.bottom) - Math.max(a.top, c.top);
          if (ox > 1 && oy > 1) out.push(`${boxes[i]!.t} over ${boxes[j]!.t}`);
        }
      if (el.getBoundingClientRect().right > window.innerWidth) out.push('wider than the page');
      return out;
    });
    expect(bad, l).toEqual([]);
    // the line-3 column is drawn and in view
    const titles = await chart.locator('text').allTextContents();
    expect(titles, l).toContain({ en: 'Line 3', ja: '三次治療', zh: '三线' }[l]);
  }
});
