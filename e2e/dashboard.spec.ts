import type { Page } from '@playwright/test';
import { DEFAULT_PRESET, PRESETS } from '../src/ui/builder/presets.ts';
import { expect, test, waitForData } from './fixtures';

/**
 * The dashboard's grid (Step 18): the default preset for a reader who never changed it, real
 * pointer drags and resizes kept across a reload, a language switch and a second tab, the moves
 * and sizes by keyboard, presets and reset with undo, versions 1 and 2 of the stored value, and
 * a narrow page that derives its one column and never writes.
 */

const KEY = 'cl-dashboard';
const DEFAULT_IDS = PRESETS[DEFAULT_PRESET].map((p) => p.id);
/** The default preset's tiles: the KM PFS curves across the top (D44 ②), and four charts under
 * them, two to a row (the tests that move tiles about use these four). */
const N = DEFAULT_IDS.length;
const AGG = PRESETS[DEFAULT_PRESET].filter((p) => p.kind === 'aggregate').map((p) => p.id);
type Entry = { id: string; x: number; y: number; w: number; h: number };

const stored = (page: Page) => page.evaluate((k) => localStorage.getItem(k), KEY);
const layoutOf = async (page: Page) => JSON.parse((await stored(page))!).layout as Entry[];
const cell = (page: Page, id: string) => page.getByTestId(`dash-cell-${id}`);

/** Every tile's box within the grid (the status line above it comes and goes), by id, in
 * reading order (top to bottom, left to right). */
async function rects(page: Page) {
  const all = await page.evaluate(() => {
    const g = document.querySelector('[data-testid=dash-grid]')!.getBoundingClientRect();
    return [
      ...document.querySelectorAll<HTMLElement>('[data-testid=dash-grid] [data-view^=dash-]'),
    ].map((s) => {
      const r = (s.closest('[data-testid^=dash-cell-]') ?? s).getBoundingClientRect();
      return {
        id: s.dataset['view']!.slice(5),
        x: r.x - g.x,
        y: r.y - g.y,
        w: r.width,
        h: r.height,
      };
    });
  });
  return all.sort((a, b) => Math.round(a.y) - Math.round(b.y) || Math.round(a.x) - Math.round(b.x));
}
/** The same boxes within 1 px and in the same order. */
function sameRects(a: Awaited<ReturnType<typeof rects>>, b: Awaited<ReturnType<typeof rects>>) {
  expect(b.map((r) => r.id)).toEqual(a.map((r) => r.id));
  a.forEach((r, i) => {
    const s = b[i]!;
    for (const k of ['x', 'y', 'w', 'h'] as const)
      expect(Math.abs(r[k] - s[k]), `${r.id} ${k}: ${r[k]} vs ${s[k]}`).toBeLessThanOrEqual(1);
  });
}
/** The boxes once the tiles have stopped moving (they move for 200 ms after a change). */
async function still(page: Page) {
  let last = '';
  await expect
    .poll(async () => {
      await page.waitForTimeout(120);
      const now = JSON.stringify(await rects(page));
      const same = now === last;
      last = now;
      return same;
    })
    .toBe(true);
  return rects(page);
}
/** All charts drawn (the reload test compares boxes after the charts are there). */
async function drawn(page: Page, n: number) {
  await expect
    .poll(() => page.locator('[data-testid=dash-grid] .cl-chart[data-rendered]').count(), {
      timeout: 30_000,
    })
    .toBeGreaterThanOrEqual(n);
}
async function open(page: Page, path = '/en/dashboard/') {
  await page.goto(path);
  await waitForData(page);
}

/** A real pointer drag from the centre of an element by (dx, dy), in steps. */
async function drag(page: Page, sel: ReturnType<Page['locator']>, dx: number, dy: number) {
  const b = (await sel.boundingBox())!;
  const x = b.x + b.width / 2;
  const y = b.y + b.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (let i = 1; i <= 12; i++) await page.mouse.move(x + (dx * i) / 12, y + (dy * i) / 12);
  await page.mouse.up();
}

test.describe.configure({ mode: 'parallel' });

test('first visit: the default preset at once, never the empty state, nothing written', async ({
  page,
}) => {
  const seen: string[] = [];
  await page.exposeFunction('seen', (s: string) => seen.push(s));
  await page.addInitScript(() => {
    new MutationObserver(() => {
      if (document.querySelector('[data-testid=dash-empty]'))
        (window as never as { seen: (s: string) => void }).seen('empty');
    }).observe(document, { childList: true, subtree: true });
  });
  await open(page);
  await drawn(page, DEFAULT_IDS.length);
  expect((await rects(page)).map((r) => r.id)).toEqual(DEFAULT_IDS);
  expect(seen).toEqual([]);
  expect(await stored(page)).toBeNull();
  // every tile's height is a whole number of pixels, and the cells are the grid's rows
  for (const r of await rects(page)) expect(r.h % 1).toBe(0);
});

test('a real drag and resize are kept: reload, another language, the same boxes', async ({
  page,
}) => {
  // tall enough that no corner is near the window's edge (the grid scrolls the page there)
  await page.setViewportSize({ width: 1440, height: 1700 });
  await open(page);
  await drawn(page, N);
  const [a, b] = AGG as [string, string];
  await still(page);
  const box = (await cell(page, a).boundingBox())!;
  // drag the first tile one tile to the right and down: it takes the place of the second row
  await drag(page, cell(page, a).getByTestId('dash-grip'), box.width + 12, box.height + 12);
  await expect.poll(() => stored(page)).not.toBeNull();
  const afterDrag = await layoutOf(page);
  // the click that ends the drag on the handle does not open its steps; the next click does
  await expect(page.getByTestId('dash-arrange')).toHaveCount(0);
  expect(afterDrag.find((e) => e.id === a)).not.toMatchObject({ x: 0, y: 0 });
  await expect(page.getByTestId('dash-status')).toContainText('Moved to row');
  // resize the second tile one column wider and two rows taller by its corner
  const corner = cell(page, b).locator('.cl-dash__resize');
  const was = afterDrag.find((e) => e.id === b)!;
  await still(page);
  await cell(page, b).hover();
  await drag(page, corner, 0, 2 * 52);
  await expect.poll(async () => (await layoutOf(page)).find((e) => e.id === b)!.h).toBe(was.h + 2);
  const final = await layoutOf(page);
  expect(final.find((e) => e.id === b)!.w).toBe(was.w);
  // what is drawn is what is stored: rows of 40 px and gaps of 12 px
  const before = await still(page);
  for (const e of final) {
    const r = before.find((x) => x.id === e.id)!;
    expect(r.h).toBe(e.h * 40 + (e.h - 1) * 12);
  }
  await page.reload();
  await waitForData(page);
  await drawn(page, N);
  sameRects(before, await still(page));
  expect(await layoutOf(page)).toEqual(final);
  // another language: the same places
  await open(page, '/ja/dashboard/');
  await drawn(page, N);
  sameRects(before, await still(page));
  expect(await layoutOf(page)).toEqual(final);
});

test('a narrow page derives one column in reading order and never writes; nor does a wide one on load', async ({
  page,
}) => {
  // a layout with the second preset tile first in reading order, and a gap the grid closes
  // (version 3: an earlier version is written back once, as version 3, when it is read)
  const ids = AGG;
  const value = JSON.stringify({
    version: 3,
    tiles: PRESETS[DEFAULT_PRESET].filter((p) => p.kind === 'aggregate').map((p) => ({
      id: p.id,
      dataset: 'trial',
      view: 'chart',
      body: p.body,
      draw: p.draw,
    })),
    layout: [
      { id: ids[0], x: 3, y: 12, w: 3, h: 11 },
      { id: ids[1], x: 0, y: 0, w: 6, h: 12 },
      { id: ids[2], x: 0, y: 30, w: 3, h: 11 },
      { id: ids[3], x: 3, y: 23, w: 3, h: 14 },
    ],
  });
  await page.addInitScript((v) => {
    if (!sessionStorage.getItem('seeded')) {
      localStorage.setItem('cl-dashboard', v);
      sessionStorage.setItem('seeded', '1');
    }
  }, value);
  for (const width of [800, 375, 1023, 1440, 1024]) {
    await page.setViewportSize({ width, height: 900 });
    await open(page);
    await drawn(page, AGG.length);
    const mode = width < 1024 ? 'list' : 'grid';
    await expect(page.getByTestId('dash-grid')).toHaveAttribute('data-mode', mode);
    // reading order: top to bottom, left to right (the gap above the third tile is closed)
    const order = (await rects(page)).map((r) => r.id);
    expect(order, `${width}`).toEqual([ids[1], ids[2], ids[0], ids[3]]);
    await expect(page.getByTestId('dash-grip')).toHaveCount(mode === 'list' ? 0 : 4);
    // a window made narrower and wider again: still nothing written
    await page.setViewportSize({ width: width < 1024 ? 1300 : 700, height: 900 });
    await page.setViewportSize({ width, height: 900 });
    await page.waitForTimeout(300);
    expect(await stored(page), `${width}`).toBe(value);
  }
  // no page overflows sideways, every control inside its tile (375 px)
  await page.setViewportSize({ width: 375, height: 900 });
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    .toBe(true);
});

test('keyboard: the handle opens the steps; a move and a size are said, kept, and survive a reload', async ({
  page,
}) => {
  await open(page);
  await drawn(page, N);
  const [a] = AGG as [string];
  const grip = cell(page, a).getByTestId('dash-grip');
  await grip.focus();
  await page.keyboard.press('Enter');
  const menu = page.getByTestId('dash-arrange');
  await expect(menu).toBeVisible();
  // left with no chart to its left: said, nothing written
  await menu.getByTestId('dash-step-left').focus();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('dash-status')).toHaveText(
    'There is no chart to its left to swap with.',
  );
  expect(await stored(page)).toBeNull();
  // right: it swaps with its neighbour, the focus stays on the button
  await menu.getByTestId('dash-step-right').focus();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('dash-status')).toHaveText('Moved to row 2, column 4.');
  await expect(menu.getByTestId('dash-step-right')).toBeFocused();
  const swapped = await layoutOf(page);
  expect(swapped.find((e) => e.id === AGG[0])).toEqual({ id: AGG[0], x: 3, y: 14, w: 3, h: 11 });
  expect(swapped.find((e) => e.id === AGG[1])).toEqual({ id: AGG[1], x: 0, y: 14, w: 3, h: 11 });
  // narrower is refused at the minimum; taller twice
  await menu.getByTestId('dash-step-narrower').focus();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('dash-status')).toHaveText('It is already as narrow as it can be.');
  await menu.getByTestId('dash-step-taller').focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('dash-status')).toHaveText(
    'Now 3 of 6 columns wide and 13 rows high.',
  );
  await expect(menu.getByTestId('dash-step-taller')).toBeFocused();
  // Escape closes the steps, the focus back on the handle
  await page.keyboard.press('Escape');
  await expect(grip).toBeFocused();
  const kept = await layoutOf(page);
  expect(kept.find((e) => e.id === a)).toMatchObject({ h: 13 });
  expect(kept.find((e) => e.id === a)!.x).toBeGreaterThan(0);
  const before = await still(page);
  await page.reload();
  await waitForData(page);
  await drawn(page, N);
  sameRects(before, await still(page));
});

test('presets and reset replace the dashboard, undo puts back the exact value, kept after reload', async ({
  page,
}) => {
  await open(page);
  await drawn(page, N);
  // a change of the reader's own first: a tile removed
  await cell(page, AGG[0]!).getByTestId('dash-remove').click();
  const own = await stored(page);
  // start from the "patients" preset
  await page.getByTestId('dash-presets').click();
  await page.getByTestId('dash-preset-patients').click();
  await expect(page.getByTestId('dash-status')).toContainText(
    'Replaced with “Patients at baseline”.',
  );
  await expect(page.getByTestId('dash-undo')).toBeFocused();
  const patients = PRESETS.patients.map((p) => p.id);
  await expect.poll(async () => (await rects(page)).map((r) => r.id)).toEqual(patients);
  // undo: exactly the value before, after a reload too
  await page.getByTestId('dash-undo').click();
  await expect(page.getByTestId('dash-presets')).toBeFocused();
  expect(await stored(page)).toBe(own);
  await page.reload();
  await waitForData(page);
  // the order of the stored places (the first tile removed, the third moved up beside the second)
  const order = (await layoutOf(page)).sort((p, q) => p.y - q.y || p.x - q.x).map((e) => e.id);
  // the KM curves on top; the first chart removed, the third moved up beside the second
  expect(order).toEqual([DEFAULT_IDS[0], AGG[2], AGG[1], AGG[3]]);
  expect((await still(page)).map((r) => r.id)).toEqual(order);
  // reset: the default preset, kept after a reload
  await page.getByTestId('dash-reset').click();
  await expect(page.getByTestId('dash-status')).toHaveText('The default dashboard is back.Undo');
  await page.reload();
  await waitForData(page);
  await drawn(page, N);
  expect((await rects(page)).map((r) => r.id)).toEqual(DEFAULT_IDS);
  expect(JSON.parse((await stored(page))!).tiles.map((t: Entry) => t.id)).toEqual(DEFAULT_IDS);
});

test('remove and undo: the tile back at its place and size, the focus on it', async ({ page }) => {
  await open(page);
  await drawn(page, N);
  const [a, b] = AGG as [string, string];
  // make the second tile full width first (a stored layout of the reader's own)
  await cell(page, b).getByTestId('dash-grip').click();
  for (let i = 0; i < 3; i++) await page.getByTestId('dash-step-wider').click();
  await page.keyboard.press('Escape');
  const before = await still(page);
  const value = await stored(page);
  await cell(page, b).getByTestId('dash-remove').click();
  await expect(cell(page, b)).toHaveCount(0);
  await page.getByTestId('dash-undo').click();
  await expect(cell(page, b).getByTestId('dash-open')).toBeFocused();
  expect(await stored(page)).toBe(value);
  await drawn(page, N);
  sameRects(before, await still(page));
  expect(before.find((r) => r.id === a)).toBeTruthy();
});

test('version 1 is migrated and written back as version 3; a corrupt version 2 is cleared with one sentence', async ({
  page,
}) => {
  const tile = (id: string, field: string) => ({
    id,
    kind: 'aggregate',
    body: {
      v: 1,
      type: 'aggregate',
      source: 'ADSL',
      by: [{ field }],
      metric: { count: 'subjects' },
    },
    draw: { form: 'grouped', orientation: 'v' },
  });
  const v1 = JSON.stringify({
    version: 1,
    tiles: [tile('a', 'ADSL.SEX'), tile('b', 'ADSL.RACE'), tile('c', 'ADSL.REGION1')],
  });
  await page.addInitScript((v) => {
    if (!sessionStorage.getItem('seeded')) {
      localStorage.setItem('cl-dashboard', v);
      sessionStorage.setItem('seeded', '1');
    }
  }, v1);
  await open(page);
  await drawn(page, 3);
  const r = await rects(page);
  expect(r.map((x) => x.id)).toEqual(['a', 'b', 'c']);
  // two to a row, in the stored order
  expect(Math.abs(r[0]!.y - r[1]!.y)).toBeLessThanOrEqual(1);
  expect(r[1]!.x).toBeGreaterThan(r[0]!.x);
  expect(r[2]!.y).toBeGreaterThan(r[0]!.y);
  expect(await page.getByTestId('dash-notice').count()).toBe(0);
  // written back on reading as version 3, with these places (Step 43)
  expect(JSON.parse((await stored(page))!)).toMatchObject({
    version: 3,
    tiles: [{ id: 'a', dataset: 'trial', view: 'chart' }, { id: 'b' }, { id: 'c' }],
    layout: [
      { id: 'a', x: 0, y: 0, w: 3, h: 11 },
      { id: 'b', x: 3, y: 0, w: 3, h: 11 },
      { id: 'c', x: 0, y: 11, w: 3, h: 11 },
    ],
  });
  await cell(page, 'c').getByTestId('dash-remove').click();
  expect(JSON.parse((await stored(page))!)).toMatchObject({
    version: 3,
    layout: [
      { id: 'a', x: 0, y: 0, w: 3, h: 11 },
      { id: 'b', x: 3, y: 0, w: 3, h: 11 },
    ],
  });
  // a version 2 with a key it does not have: cleared, the default preset, one sentence
  await page.evaluate(
    (k) => localStorage.setItem(k, JSON.stringify({ version: 2, tiles: [], layout: [], x: 1 })),
    KEY,
  );
  await open(page);
  await expect(page.getByTestId('dash-notice')).toHaveText(
    'The dashboard could not be read, so the default dashboard is shown.',
  );
  await drawn(page, N);
  expect((await rects(page)).map((x) => x.id)).toEqual(DEFAULT_IDS);
  expect(await stored(page)).toBeNull();
});

test('two tabs: each shows the other’s change, and neither overwrites the later one', async ({
  browser,
}) => {
  // tall enough that the charts under the KM curves are in the window (real pointer drags)
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1700 } });
  const a = await ctx.newPage();
  const b = await ctx.newPage();
  await open(a);
  await open(b);
  await drawn(a, N);
  await drawn(b, N);
  const [t0, t1] = AGG as [string, string];
  // a drags its first tile down a row
  const box = (await cell(a, t0).boundingBox())!;
  await drag(a, cell(a, t0).getByTestId('dash-grip'), 0, box.height + 12);
  await expect.poll(() => stored(a)).not.toBeNull();
  const afterA = await layoutOf(a);
  // b shows it
  const want = (await still(a)).map((r) => r.id);
  await expect.poll(async () => (await rects(b)).map((r) => r.id)).toEqual(want);
  // b then makes its second tile wider by keyboard: a shows it, and a's tile keeps a's place
  await cell(b, t1).getByTestId('dash-grip').click();
  await b.getByTestId('dash-step-wider').click();
  await expect.poll(async () => (await layoutOf(a)).find((e) => e.id === t1)!.w).toBe(4);
  const afterB = await layoutOf(b);
  expect(afterB.find((e) => e.id === t0)!.y).toBeGreaterThanOrEqual(
    afterA.find((e) => e.id === t0)!.y,
  );
  await expect
    .poll(async () => (await cell(a, t1).boundingBox())!.width)
    .toBeGreaterThan((await cell(b, t0).boundingBox())!.width);
  // a's preset undo after b's later change: refused, b's change kept
  await a.getByTestId('dash-reset').click();
  const resetValue = await stored(a);
  await cell(b, t1).getByTestId('dash-remove').click();
  await expect.poll(() => stored(a)).not.toBe(resetValue);
  const later = await stored(b);
  await a.getByTestId('dash-undo').click();
  await expect(a.getByTestId('dash-status')).toHaveText(
    'The dashboard was changed elsewhere, so this can’t be undone.',
  );
  expect(await stored(a)).toBe(later);
  await ctx.close();
});

test.describe('reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });
  test('tiles do not move with an animation', async ({ page }) => {
    await open(page);
    await drawn(page, N);
    const d = await page.evaluate(() =>
      [...document.querySelectorAll('.react-grid-item')].map(
        (e) => getComputedStyle(e).transitionDuration,
      ),
    );
    expect(d.length).toBe(N);
    for (const x of d) expect(x.split(',').every((s) => parseFloat(s) === 0)).toBe(true);
  });
});

test('never opened: the Charts page counts the default preset’s charts, and writes nothing', async ({
  page,
}) => {
  // the default preset's enrolment chart (by quarter, a line) is already on the dashboard
  await page.goto('/en/charts/?d1=ADSL.RANDDT&d1i=quarter&form=line');
  await waitForData(page);
  const tile = page.getByTestId('view-charts-arm-bor');
  await expect(tile.getByTestId('add-dashboard-done')).toContainText('On the dashboard');
  expect(await stored(page)).toBeNull();
  // another chart is added: the default preset is written with it
  await page.goto('/en/charts/?d1=ADSL.SEX');
  await waitForData(page);
  await tile.getByTestId('add-dashboard').click();
  await expect(tile.getByTestId('open-dashboard')).toBeFocused();
  const ids = JSON.parse((await stored(page))!).tiles.map((t: Entry) => t.id);
  expect(ids.slice(0, DEFAULT_IDS.length)).toEqual(DEFAULT_IDS);
  expect(ids).toHaveLength(DEFAULT_IDS.length + 1);
});

test('only the handle drags: a drag over the title selects text and moves nothing', async ({
  page,
}) => {
  await open(page);
  await drawn(page, N);
  const before = await still(page);
  const title = cell(page, AGG[0]!).locator('h2');
  await drag(page, title, 400, 300);
  await page.waitForTimeout(300);
  expect(await stored(page)).toBeNull();
  sameRects(before, await still(page));
});

test('the Charts page downloads neither the grid library nor the analysis views; the Dashboard page both', async ({
  page,
}) => {
  /** How many of the page's scripts hold a marker: the grid library (components and core), and
   * the analysis page's address key `aeg3` (the address module the fixed views use). Also
   * guarded at build time (`.dependency-cruiser.mjs`, grid-only-on-the-dashboard-page). */
  const count = async (re: RegExp) => {
    const urls = await page.evaluate(() =>
      performance
        .getEntriesByType('resource')
        .map((e) => e.name)
        .filter((u) => u.endsWith('.js')),
    );
    let n = 0;
    for (const u of urls) if (re.test(await (await page.request.get(u)).text())) n++;
    return n;
  };
  // the components' class names, and the core's compactor field (the core alone, as
  // `dashboard/arrange.ts` imports it, has no class names)
  const GRID = /react-grid-placeholder|react-resizable-handle|allowOverlap/;
  const VIEWS = /aeg3/;
  await page.goto('/en/charts/');
  await waitForData(page);
  await page.waitForLoadState('networkidle');
  expect(await count(GRID)).toBe(0);
  expect(await count(VIEWS)).toBe(0);
  await open(page);
  await page.waitForLoadState('networkidle');
  expect(await count(GRID)).toBeGreaterThan(0);
  expect(await count(VIEWS)).toBeGreaterThan(0);
});

test('a refused write (drag, step, removal): one sentence, the tiles back at the stored places, the focus where it was', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k: string, v: string) {
      if (k === 'cl-dashboard' && sessionStorage.getItem('full')) {
        const e = new Error('full');
        e.name = 'QuotaExceededError';
        throw e;
      }
      return set.call(this, k, v);
    };
  });
  await page.setViewportSize({ width: 1440, height: 1700 });
  await open(page);
  await drawn(page, N);
  const before = await still(page);
  await page.evaluate(() => sessionStorage.setItem('full', '1'));
  const [a] = AGG as [string];
  const box = (await cell(page, a).boundingBox())!;
  await drag(page, cell(page, a).getByTestId('dash-grip'), box.width + 12, 0);
  await expect(page.getByTestId('dash-status')).toHaveText(
    'The browser’s storage is full, so the change was not kept.',
  );
  expect(await stored(page)).toBeNull();
  sameRects(before, await still(page));
  // M1: the focus stays on the handle the reader dragged (the grid is not mounted again)
  await expect(cell(page, a).getByTestId('dash-grip')).toBeFocused();
  // the handle still opens its steps by keyboard (the drag's flag does not stick)
  await cell(page, a).getByTestId('dash-grip').focus();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('dash-arrange')).toBeVisible();
  // M1: a refused step: said, the steps stay open, the focus on the step
  // (first a step that writes nothing, so the status line says something else)
  await page.getByTestId('dash-arrange').getByTestId('dash-step-left').focus();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('dash-status')).toHaveText(
    'There is no chart to its left to swap with.',
  );
  const right = page.getByTestId('dash-arrange').getByTestId('dash-step-right');
  await right.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('dash-status')).toHaveText(
    'The browser’s storage is full, so the change was not kept.',
  );
  await expect(right).toBeFocused();
  await expect(page.getByTestId('dash-arrange')).toBeVisible();
  expect(await stored(page)).toBeNull();
  sameRects(before, await still(page));
  // M1: a refused removal: said, the tile stays, the focus on its button
  await page.keyboard.press('Escape');
  const remove = cell(page, a).getByTestId('dash-remove');
  await remove.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('dash-status')).toHaveText(
    'The browser’s storage is full, so the change was not kept.',
  );
  await expect(remove).toBeFocused();
  await expect(page.getByTestId('dash-undo')).toHaveCount(0);
  expect(await page.evaluate(() => document.activeElement?.tagName)).not.toBe('BODY');
  sameRects(before, await still(page));
});

test('a later change of the reader’s own ends the offer to undo a preset', async ({ page }) => {
  await open(page);
  await drawn(page, N);
  await page.getByTestId('dash-presets').click();
  await page.getByTestId('dash-preset-safety').click();
  await expect(page.getByTestId('dash-undo')).toBeVisible();
  const [first] = PRESETS.safety.map((p) => p.id) as [string];
  await cell(page, first).getByTestId('dash-grip').click();
  await page.getByTestId('dash-step-taller').click();
  await expect(page.getByTestId('dash-status')).toContainText('rows high');
  await expect(page.getByTestId('dash-undo')).toHaveCount(0);
});

test('a tall, narrow pie keeps its pies inside the chart', async ({ page }) => {
  const pie = {
    id: 'p',
    kind: 'aggregate',
    body: {
      v: 1,
      type: 'aggregate',
      source: 'ADSL',
      by: [{ field: 'ADSL.TRT01P', missing: false }, { field: 'ADSL.REGION1' }],
      metric: { count: 'subjects' },
    },
    draw: { form: 'pie', orientation: 'v' },
  };
  await page.addInitScript(
    (v) => localStorage.setItem('cl-dashboard', v),
    JSON.stringify({ version: 2, tiles: [pie], layout: [{ id: 'p', x: 0, y: 0, w: 3, h: 24 }] }),
  );
  await page.setViewportSize({ width: 1024, height: 1500 });
  await open(page);
  await drawn(page, 1);
  await still(page);
  const out = await page.evaluate(() => {
    const c = document.querySelector('.cl-chart')!;
    const r = c.getBoundingClientRect();
    const paths = [...c.querySelectorAll('path')].map((p) => p.getBoundingClientRect());
    return {
      h: r.height,
      w: r.width,
      outside: paths.filter(
        (b) => b.width && (b.left < r.left - 1 || b.right > r.right + 1 || b.top < r.top - 1),
      ).length,
      paths: paths.length,
    };
  });
  expect(out.paths).toBeGreaterThan(0);
  expect(out.outside).toBe(0);
  expect(out.h).toBeLessThanOrEqual(Math.floor(out.w * 0.8) + 1);
});

for (const width of [375, 768, 1440])
  test(`first visit at ${width}: the tiles keep the heights they first had when the charts come`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(() => {
      const w = window as never as { first: number[] | null };
      w.first = null;
      new MutationObserver(() => {
        const ts = [...document.querySelectorAll('[data-testid=dash-grid] section')];
        if (!w.first && ts.length) w.first = ts.map((t) => t.getBoundingClientRect().height);
      }).observe(document, { childList: true, subtree: true });
    });
    await open(page);
    await drawn(page, N);
    await still(page);
    const { first, now } = await page.evaluate(() => ({
      first: (window as never as { first: number[] }).first,
      now: [...document.querySelectorAll('[data-testid=dash-grid] section')].map(
        (t) => t.getBoundingClientRect().height,
      ),
    }));
    expect(now).toEqual(first);
  });

test.describe('refused writes of presets and undo (M1′): the focus stays on a control', () => {
  const FULL = 'The browser’s storage is full, so the change was not kept.';
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      const set = Storage.prototype.setItem;
      const remove = Storage.prototype.removeItem;
      const refuse = () => {
        const e = new Error('full');
        e.name = 'QuotaExceededError';
        throw e;
      };
      Storage.prototype.setItem = function (k: string, v: string) {
        if (k === 'cl-dashboard' && sessionStorage.getItem('full')) refuse();
        return set.call(this, k, v);
      };
      Storage.prototype.removeItem = function (k: string) {
        if (k === 'cl-dashboard' && sessionStorage.getItem('full')) refuse();
        return remove.call(this, k);
      };
    });
  });
  const full = (page: Page) => page.evaluate(() => sessionStorage.setItem('full', '1'));
  const notBody = async (page: Page) =>
    expect(await page.evaluate(() => document.activeElement?.tagName)).not.toBe('BODY');

  test('a preset chosen when the storage is full: said, the focus back on its button', async ({
    page,
  }) => {
    await open(page);
    await drawn(page, N);
    await full(page);
    await page.getByTestId('dash-presets').click();
    await page.getByTestId('dash-preset-patients').click();
    await expect(page.getByTestId('dash-status')).toHaveText(FULL);
    await expect(page.getByTestId('dash-presets')).toBeFocused();
    await expect(page.getByTestId('dash-undo')).toHaveCount(0);
    await notBody(page);
    expect(await stored(page)).toBeNull();
    expect((await rects(page)).map((r) => r.id)).toEqual(DEFAULT_IDS);
  });

  for (const what of ['removal', 'preset', 'reset'] as const)
    test(`undo of a ${what} refused: said, Undo gone, the focus on the status line, nothing written`, async ({
      page,
    }) => {
      await open(page);
      await drawn(page, N);
      if (what === 'removal') await cell(page, AGG[0]!).getByTestId('dash-remove').click();
      else if (what === 'preset') {
        await page.getByTestId('dash-presets').click();
        await page.getByTestId('dash-preset-patients').click();
      } else await page.getByTestId('dash-reset').click();
      await expect(page.getByTestId('dash-undo')).toBeFocused();
      const value = await stored(page);
      await full(page);
      await page.keyboard.press('Enter');
      await expect(page.getByTestId('dash-status')).toHaveText(FULL);
      await expect(page.getByTestId('dash-status')).toBeFocused();
      await expect(page.getByTestId('dash-undo')).toHaveCount(0);
      await notBody(page);
      expect(await stored(page)).toBe(value);
    });
});

test.describe('the introduction follows the layout (D71 C-1)', () => {
  for (const [width, list] of [
    [375, true],
    [1023, true],
    [1280, false],
  ] as const)
    test(`${width} px: ${list ? 'one column, no word of moving' : 'the grid, move and resize'}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 800 });
      await page.goto('/en/dashboard/');
      // the text shown (innerText: the other introduction is not displayed)
      const shown = () => page.locator('.cl-page-head .cl-lede').innerText();
      if (list) {
        expect(await shown()).toMatch(/stack in one column/);
        expect(await shown()).not.toMatch(/move|resize/);
        await expect(page.getByTestId('intro-list')).toBeVisible();
      } else {
        expect(await shown()).toMatch(/then move and resize them\.$/);
        await expect(page.getByTestId('intro-list')).toBeHidden();
      }
      await waitForData(page);
      await expect(page.getByTestId('dash-grid')).toHaveAttribute(
        'data-mode',
        list ? 'list' : 'grid',
      );
      await expect(page.getByTestId('dash-grip')).toHaveCount(list ? 0 : DEFAULT_IDS.length);
    });
});
