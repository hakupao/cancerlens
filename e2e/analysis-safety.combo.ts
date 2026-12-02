import type { Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { ARM_CTL } from '../src/ui/charts/tokens.ts';
import { preparedData } from './engine';
import { expect, test, waitForData } from './fixtures';

/**
 * The safety section's layout (Step 17c part A), `pnpm e2e:analysis`: at 375 / 599 / 600 / 768 /
 * 1023 / 1024 / 1440 px × en / ja / zh × light / dark, the AE table closed and opened and the
 * butterfly plot at both grades: every element inside its tile, and an element inside a sideways
 * scrolling box inside that box's scroll area; the chart's texts inside the chart; text at least
 * 12 px; whole-pixel heights for the switch row and the tiles; no sideways scroll of the page. The
 * boundary groups (no patient, one patient, one arm, a patient without any adverse event) the same
 * at 375 and 1440 px.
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
const IDS = ['analysis-aetable', 'analysis-aebutterfly'];

const problems = (page: Page) =>
  page.evaluate((ids) => {
    const out: string[] = [];
    const outside = (r: DOMRect, b: DOMRect, d = 0.5) =>
      r.left < b.left - d || r.right > b.right + d || r.top < b.top - d || r.bottom > b.bottom + d;
    const bar = document.querySelector('section[aria-labelledby=analysis-safety] .cl-section__bar');
    const bh = bar!.getBoundingClientRect().height;
    if (Math.abs(bh - Math.round(bh)) > 0.01) out.push(`switch row ${bh} px`);
    for (const id of ids) {
      const t = document.querySelector(`[data-view=${id}]`)!;
      const tb = t.getBoundingClientRect();
      const main = t.querySelector('[data-testid=tile-main]')!.getBoundingClientRect().height;
      if (Math.abs(main - Math.round(main)) > 0.01) out.push(`${id} main ${main} px`);
      for (const e of t.querySelectorAll<HTMLElement>(
        'h3, p, button, input, label, a, th, td, .cl-legend li, .cl-chart',
      )) {
        if (e.closest('.cl-sr-only') || e.closest('[hidden]')) continue;
        const r = e.getBoundingClientRect();
        if (r.width === 0 && r.height === 0) continue;
        if (parseFloat(getComputedStyle(e).fontSize) < 12) out.push(`${id} ${e.tagName} font`);
        // inside a box that scrolls sideways: within its scroll area (reachable), the box in the tile
        let box: HTMLElement | null = e.parentElement;
        while (
          box &&
          box !== t &&
          !(box.scrollWidth > box.clientWidth + 1 && getComputedStyle(box).overflowX !== 'visible')
        )
          box = box.parentElement;
        if (box === t) box = null;
        if (box && box.scrollWidth > box.clientWidth + 1) {
          const bb = box.getBoundingClientRect();
          const left = r.left - bb.left + box.scrollLeft;
          if (left < -0.5 || left + r.width > box.scrollWidth + 0.5)
            out.push(
              `${id} ${e.tagName} ${(e.textContent ?? '').slice(0, 20)} outside its scroll box`,
            );
          if (outside(bb, tb)) out.push(`${id} scroll box outside`);
          if (getComputedStyle(box).overflowX !== 'auto') out.push(`${id} box clips`);
          continue;
        }
        if (outside(r, tb))
          out.push(
            `${id} ${e.tagName}.${e.className} ${(e.textContent ?? '').slice(0, 24)} outside`,
          );
      }
      const chart = t.querySelector('.cl-chart');
      if (chart) {
        const cb = chart.getBoundingClientRect();
        for (const x of chart.querySelectorAll('text')) {
          const r = x.getBoundingClientRect();
          if (r.width === 0) continue;
          if (outside(r, cb, 1)) out.push(`${id} text ${x.textContent} outside its chart`);
          const fs = parseFloat(x.getAttribute('font-size') ?? getComputedStyle(x).fontSize);
          if (fs < 12) out.push(`${id} text ${x.textContent} ${fs}px`);
        }
      }
    }
    if (document.documentElement.scrollWidth > window.innerWidth) out.push('page scrolls sideways');
    return out;
  }, IDS);

for (const scheme of ['light', 'dark'] as const)
  for (const l of ['en', 'ja', 'zh'] as const)
    test(`layout ${l} ${scheme}: seven widths, the table closed and open, both grades`, async ({
      page,
    }) => {
      test.setTimeout(120_000);
      await page.emulateMedia({ colorScheme: scheme });
      for (const q of ['', '?aeg3=1&aerel=1']) {
        await page.setViewportSize({ width: 1440, height: 900 });
        await page.goto(`/${l}/analysis/${q}`);
        await waitForData(page);
        await expect(
          page.locator('[data-view=analysis-aebutterfly] .cl-chart[data-rendered]'),
        ).toBeVisible({ timeout: 30_000 });
        for (const open of [false, true]) {
          if (open) await page.getByTestId('ae-expand-all').click();
          for (const w of [1440, 1024, 1023, 768, 600, 599, 375]) {
            await page.setViewportSize({ width: w, height: 900 });
            await expect
              .poll(() => problems(page), {
                message: `${l} ${scheme} ${w} ${q} ${open}`,
                timeout: 5000,
              })
              .toEqual([]);
          }
        }
      }
    });

test('boundary groups at 375 and 1440 px: geometry, the empty and no-event states', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const P = preparedData();
  const saf = P.populations.get('SAF')!;
  const first = P.ids[saf.indexOf(1)]!;
  const groups: [string, unknown][] = [
    ['none', where({ or: [] })],
    ['one patient', where({ field: 'ADSL.USUBJID', op: 'in', value: [first] })],
    ['control', where({ field: 'ADSL.TRT01P', op: 'in', value: [ARM_CTL] })],
    // the safety patient without any treatment-emergent adverse event (seed 1016: one)
    ['no event', 'noTeae'],
  ];
  for (const w of [375, 1440]) {
    await page.setViewportSize({ width: w, height: 900 });
    await page.goto('/en/analysis/');
    await waitForData(page);
    for (const [name, g0] of groups) {
      let g = g0;
      if (g0 === 'noTeae') {
        const ex = JSON.parse(readFileSync('scripts/reference/safety-expected.json', 'utf8')) as {
          groups: { noTeae: number[] };
        };
        const ids = P.ids.filter((_, i) => saf[i] === 1);
        g = where({ field: 'ADSL.USUBJID', op: 'in', value: [ids[ex.groups.noTeae[0]!]] });
      }
      expect(await setGroup(page, g)).toBe(true);
      if (name === 'none')
        await expect(
          page.locator('[data-view=analysis-aetable] [data-testid=tile-empty]'),
        ).toBeVisible();
      if (name === 'no event')
        await expect(
          page.locator('[data-view=analysis-aetable] [data-testid=tile-status]'),
        ).toBeVisible();
      await expect
        .poll(() => problems(page), { message: `${name} ${w}`, timeout: 5000 })
        .toEqual([]);
    }
  }
});
