import type { Page } from '@playwright/test';
import { expect, test, waitForData } from './fixtures';

/**
 * Step 17c part B, `pnpm e2e:analysis`:
 * - the narrow butterfly plot and AE table (375 / 599 / 600 / 768 / 1023 px × three languages):
 *   both arms' bars, their shares and the difference markers inside the tile and the chart, no
 *   sideways scroll; the AE table one grade at a time below 600 px, no sideways scroll;
 * - share labels never meet the term names (narrow: the name above; wide, 1024 / 1440 px: the
 *   label column);
 * - term explanations at 375 / 599 / 600 / 1024 / 1440 px × three languages, for the terms at the left
 *   and the right edge of the page and at the top and the bottom of a tile: from 600 px a floating
 *   layer outside every tile's overflow, inside the window, not over its term; below 600 px inline
 *   (in the flow, inside the tile).
 */
test.describe.configure({ mode: 'parallel' });

type Box = { left: number; right: number; top: number; bottom: number };
const meets = (a: Box, b: Box) =>
  a.left < b.right - 0.5 &&
  b.left < a.right - 0.5 &&
  a.top < b.bottom - 0.5 &&
  b.top < a.bottom - 0.5;

/** The safety tiles' narrow-layout problems at the current size. */
const safetyProblems = (page: Page) =>
  page.evaluate(() => {
    const out: string[] = [];
    const box = (e: Element) => e.getBoundingClientRect();
    const inside = (r: DOMRect, b: DOMRect, d = 0.5) =>
      r.left >= b.left - d &&
      r.right <= b.right + d &&
      r.top >= b.top - d &&
      r.bottom <= b.bottom + d;
    const t = document.querySelector('[data-view=analysis-aebutterfly]')!;
    const scroll = t.querySelector<HTMLElement>('.cl-tile__scroll')!;
    if (scroll.scrollWidth > scroll.clientWidth + 1) out.push('butterfly scrolls sideways');
    const chart = t.querySelector('.cl-chart')!;
    const cb = box(chart);
    const tb = box(t);
    if (!inside(cb, tb)) out.push('chart outside its tile');
    const css = getComputedStyle(document.documentElement);
    const norm = (c: string) => {
      const d = document.createElement('div');
      d.style.color = c;
      document.body.appendChild(d);
      const v = getComputedStyle(d).color;
      d.remove();
      return v;
    };
    const arm = [
      norm(css.getPropertyValue('--cl-arm-exp')),
      norm(css.getPropertyValue('--cl-arm-ctl')),
    ];
    const bars = [...chart.querySelectorAll('path')].filter((p) =>
      arm.includes(norm(p.getAttribute('fill') ?? '')),
    );
    const sides = new Set(bars.map((p) => norm(p.getAttribute('fill')!)));
    if (sides.size !== 2) out.push(`bars of ${sides.size} arms`);
    for (const p of bars) if (!inside(box(p), cb)) out.push('a bar outside the chart');
    const ink = norm(css.getPropertyValue('--cl-ink-1'));
    const points = [...chart.querySelectorAll('path')].filter(
      (p) => norm(p.getAttribute('fill') ?? '') === ink && Math.abs(box(p).width - 8) < 1,
    );
    if (points.length < 5) out.push(`${points.length} difference points`);
    for (const p of points)
      if (!inside(box(p), cb)) out.push('a difference point outside the chart');
    const texts = [...chart.querySelectorAll('text')];
    const shares = texts.filter(
      (x) => /%$/.test(x.textContent ?? '') && /\d[.,]\d/.test(x.textContent ?? ''),
    );
    if (shares.length < 10) out.push(`${shares.length} share labels`);
    for (const s of shares) if (!inside(box(s), cb, 1)) out.push(`share ${s.textContent} outside`);
    // the term names (the narrow layout's line above the bars, or the wide layout's axis labels)
    const names = texts.filter(
      (x) => !/\d/.test(x.textContent ?? '') && box(x).left < cb.left + 0.6 * cb.width,
    );
    for (const s of shares)
      for (const n of names)
        if (
          (() => {
            const a = box(s);
            const b = box(n);
            return (
              a.left < b.right - 0.5 &&
              b.left < a.right - 0.5 &&
              a.top < b.bottom - 0.5 &&
              b.top < a.bottom - 0.5
            );
          })()
        )
          out.push(`share ${s.textContent} over ${n.textContent}`);
    // a share label sits beyond its bar's end: over no bar
    for (const sh of shares)
      for (const b of bars) {
        const a = box(sh);
        const c = box(b);
        if (
          a.left < c.right - 0.5 &&
          c.left < a.right - 0.5 &&
          a.top < c.bottom - 0.5 &&
          c.top < a.bottom - 0.5
        )
          out.push(`share ${sh.textContent} over a bar`);
      }
    // the AE table: no sideways scroll below 600 px
    const tab = document.querySelector<HTMLElement>('[data-view=analysis-aetable] .cl-t1__scroll');
    if (window.innerWidth < 600 && tab && tab.scrollWidth > tab.clientWidth + 1)
      out.push('AE table scrolls sideways');
    if (document.documentElement.scrollWidth > window.innerWidth) out.push('page scrolls sideways');
    return out;
  });

for (const l of ['en', 'ja', 'zh'] as const)
  test(`${l}: the butterfly plot and the AE table, narrow and wide`, async ({ page }) => {
    test.setTimeout(120_000);
    for (const q of ['', '?aeg3=1&aerel=1']) {
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto(`/${l}/analysis/${q}`);
      await waitForData(page);
      for (const w of [1440, 1024, 1023, 768, 600, 599, 375]) {
        await page.setViewportSize({ width: w, height: 900 });
        await expect(page.locator('[data-view=analysis-aebutterfly] .cl-chart')).toHaveAttribute(
          'data-rendered',
          /\d/,
        );
        await expect
          .poll(() => safetyProblems(page), { message: `${l} ${w} ${q}`, timeout: 5000 })
          .toEqual([]);
        // below 600 px the AE table shows one grade, the one of the grade switch
        // (polled: the table follows the width on the next render after the resize)
        await expect
          .poll(
            () =>
              page
                .locator('[data-view=analysis-aetable] tr[data-kind=any] td')
                .evaluateAll((els) => els.map((e) => e.getAttribute('data-grade'))),
            { message: `${l} ${w}`, timeout: 5000 },
          )
          // two arms, then their Total (D58 ③)
          .toEqual(
            w < 600
              ? q
                ? ['g3', 'g3', 'g3']
                : ['all', 'all', 'all']
              : ['all', 'g3', 'all', 'g3', 'all', 'g3'],
          );
      }
      // the table's own grade switch below 600 px changes both tiles (one address key)
      await page.setViewportSize({ width: 375, height: 900 });
      await page
        .getByTestId('ae-table-grade')
        .getByRole('button')
        .nth(q ? 0 : 1)
        .click();
      await expect(page).toHaveURL(q ? /aerel=1$/ : /aeg3=1/);
      await expect(
        page
          .getByTestId('ae-grade')
          .getByRole('button')
          .nth(q ? 0 : 1),
      ).toHaveAttribute('aria-pressed', 'true');
    }
  });

/** Open a term (hover from 600 px, a click below) and measure it and its explanation. */
async function openTerm(page: Page, sel: string, wide: boolean) {
  const t = page.locator(sel).first();
  await t.scrollIntoViewIfNeeded();
  if (wide) await t.hover();
  else await t.click();
  await expect(t).toHaveAttribute('aria-expanded', 'true');
  return t.evaluate((term) => {
    const r = term.getBoundingClientRect();
    const tile = term.closest('[data-view]')!.getBoundingClientRect();
    const pop = document.querySelector<HTMLElement>('[data-testid=term-pop]');
    const inline = document.querySelector<HTMLElement>('[data-testid=term-inline]');
    const el = pop ?? inline;
    const p = el ? el.getBoundingClientRect() : null;
    return {
      term: { left: r.left, right: r.right, top: r.top, bottom: r.bottom },
      tile: { left: tile.left, right: tile.right, top: tile.top, bottom: tile.bottom },
      pop: p && { left: p.left, right: p.right, top: p.top, bottom: p.bottom },
      kind: pop ? 'float' : inline ? 'inline' : 'none',
      position: el ? getComputedStyle(el).position : null,
      inBody: pop ? pop.parentElement === document.body : false,
      vw: document.documentElement.clientWidth,
      vh: window.innerHeight,
      open: document.querySelectorAll('[data-testid=term][aria-expanded=true]').length,
    };
  });
}

for (const l of ['en', 'ja', 'zh'] as const)
  test(`${l}: term explanations at 375 / 599 / 600 / 1024 / 1440 px: never clipped, never over the term, inside the window; inline below 600 px`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    for (const w of [1440, 1024, 600, 599, 375]) {
      await page.setViewportSize({ width: w, height: 800 });
      await page.goto(`/${l}/analysis/`);
      await waitForData(page);
      // the left and right edge of the page, the top (a title) and the bottom (the ORR table's
      // last row) of a tile
      const all = await page.getByTestId('term').evaluateAll((els) =>
        els.map((e, i) => {
          const r = e.getBoundingClientRect();
          return { i, left: r.left, right: r.right };
        }),
      );
      const leftmost = all.reduce((a, b) => (b.left < a.left ? b : a)).i;
      const rightmost = all.reduce((a, b) => (b.right > a.right ? b : a)).i;
      // a term at a tile's right edge: one title set flush right (a test layout)
      await page.addStyleTag({
        content:
          '[data-view=analysis-borbar] .cl-tile__title{justify-content:flex-end;flex:1}[data-view=analysis-borbar] .cl-tile__title>:not(h3){order:-1}[data-view=analysis-borbar] .cl-tile__tools{display:none}[data-view=analysis-borbar] .cl-panel__title{text-align:right}',
      });
      const picks = [
        `[data-testid=term] >> nth=${leftmost}`,
        `[data-testid=term] >> nth=${rightmost}`,
        '[data-view=analysis-borbar] h3 [data-testid=term]',
        '[data-view=analysis-km] h3 [data-testid=term]',
        '[data-view=analysis-orr] tbody [data-testid=term]',
      ];
      for (const sel of picks) {
        const g = await openTerm(page, sel, w >= 600);
        const msg = `${l} ${w} ${sel}`;
        expect(g.open, msg).toBe(1);
        expect(g.pop, msg).not.toBeNull();
        const p = g.pop!;
        if (w >= 600) {
          expect(g.kind, msg).toBe('float');
          // not clipped by any tile: a fixed layer at the end of the body
          expect(g.inBody && g.position === 'fixed', msg).toBe(true);
          // inside the window with its 8 px margin (a layer pushed against the edge would be
          // squeezed narrower by the browser, not visibly cut: so the margin is the check)
          expect(p.left, msg).toBeGreaterThanOrEqual(7.5);
          expect(p.right, msg).toBeLessThanOrEqual(g.vw - 7.5);
          expect(p.top, msg).toBeGreaterThanOrEqual(7.5);
          expect(p.bottom, msg).toBeLessThanOrEqual(g.vh - 7.5);
          expect(meets(p, g.term), msg).toBe(false);
        } else {
          expect(g.kind, msg).toBe('inline');
          expect(g.position, msg).toBe('static');
          expect(p.left, msg).toBeGreaterThanOrEqual(g.tile.left - 0.5);
          expect(p.right, msg).toBeLessThanOrEqual(g.tile.right + 0.5);
          expect(meets(p, g.term), msg).toBe(false);
        }
        // close it again (Esc), the focus not on the body
        await page.keyboard.press('Escape');
        await expect(page.getByTestId(w >= 600 ? 'term-pop' : 'term-inline')).toHaveCount(0);
        await page.mouse.move(0, 0);
      }
    }
  });
