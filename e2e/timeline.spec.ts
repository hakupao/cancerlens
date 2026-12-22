import { readFileSync } from 'node:fs';
import type { Locator, Page, Request } from '@playwright/test';
import { expect, test, waitForData } from './fixtures';
import { iso, rowsOf } from './grid-oracle';

/**
 * The data table's timeline view (a swimmer plot) against the data. The expected lanes are
 * written here from the rules of src/ui/README.md ("Timeline") on runPipeline's ADaM rows; no
 * code of the page is imported.
 */
type R = Record<string, string | number | null>;
const ADSL = rowsOf('adam', 'ADSL') as R[];
const OVR = (rowsOf('adam', 'ADRS') as R[]).filter((r) => r['PARAMCD'] === 'OVR');
const byId = new Map(ADSL.map((r) => [r['USUBJID'] as string, r]));
const RAND = ADSL.filter((r) => typeof r['RANDDT'] === 'number');
const NON_RAND = ADSL.length - RAND.length;

interface Part {
  kind: string;
  start: string;
  end: string;
  open: string;
  value: string;
  /** Days from RANDDT (day 1). */
  d0: number;
  d1: number;
}
/** A lane's parts by the rules: day 1 = RANDDT; treatment TRTSDT–TRTEDT (open if ONGOING);
 * lines SUBLnSDT–SUBLnEDT, an open one to max(start, end of lane); first PD = earliest OVR PD;
 * end = death, else last known alive. */
function expected(u: string): Part[] {
  const r = byId.get(u)!;
  const rd = r['RANDDT'] as number;
  const day = (d: number) => d - rd + 1;
  const end = (r['DTHDT'] ?? r['LSTALVDT']) as number;
  const parts: Part[] = [];
  const bar = (kind: string, s: number, e: number, open: boolean, value: unknown) =>
    parts.push({
      kind,
      start: iso(s),
      end: iso(e),
      open: String(open),
      value: (value as string | null) ?? '',
      d0: day(s),
      d1: day(e),
    });
  if (typeof r['TRTSDT'] === 'number')
    bar('trt', r['TRTSDT'], r['TRTEDT'] as number, r['EOTSTT'] === 'ONGOING', r['TRT01P']);
  for (const n of [2, 3]) {
    const s = r[`SUBL${n}SDT`];
    if (typeof s !== 'number') continue;
    const e = r[`SUBL${n}EDT`];
    bar(
      `line${n}`,
      s,
      typeof e === 'number' ? e : Math.max(s, end),
      typeof e !== 'number',
      r[`SUBL${n}C`],
    );
  }
  const pds = OVR.filter((o) => o['USUBJID'] === u && o['AVALC'] === 'PD').sort(
    (a, b) => (a['ADT'] as number) - (b['ADT'] as number),
  );
  const mark = (kind: string, d: number, value: unknown) =>
    parts.push({
      kind,
      start: iso(d),
      end: iso(d),
      open: 'false',
      value: (value as string | null) ?? '',
      d0: day(d),
      d1: day(d),
    });
  if (pds[0]) mark('pd', pds[0]['ADT'] as number, pds[0]['AVISIT']);
  if (typeof r['DTHDT'] === 'number') mark('death', r['DTHDT'], r['DTHCAUS']);
  else mark('alive', r['LSTALVDT'] as number, null);
  return parts;
}

const first = (f: (r: R) => boolean) => RAND.find(f)!['USUBJID'] as string;
/** Six subjects of the kinds the brief names, and one whose lines go past the last known alive
 * day (LSTALVDT does not use the therapy dates). */
const CASES = {
  notTreated: first((r) => r['TRTSDT'] === null),
  onTreatment: first((r) => r['EOTSTT'] === 'ONGOING'),
  line2Open: first((r) => typeof r['SUBL2SDT'] === 'number' && r['SUBL2EDT'] === null),
  line3: first((r) => typeof r['SUBL3SDT'] === 'number'),
  pdOnLastAlive: first((r) => {
    const pd = OVR.filter((o) => o['USUBJID'] === r['USUBJID'] && o['AVALC'] === 'PD').sort(
      (a, b) => (a['ADT'] as number) - (b['ADT'] as number),
    )[0];
    return r['DTHDT'] === null && !!pd && pd['ADT'] === r['LSTALVDT'];
  }),
  death: first((r) => typeof r['DTHDT'] === 'number'),
  pastAlive: first(
    (r) =>
      r['DTHDT'] === null &&
      typeof r['SUBL3SDT'] === 'number' &&
      (r['SUBL3SDT'] as number) > (r['LSTALVDT'] as number),
  ),
};

async function open(page: Page, query = '', locale = 'en') {
  await page.goto(`/${locale}/data/${query ? `?${query}` : ''}`);
  await waitForData(page);
}
async function openTimeline(page: Page, query = '', locale = 'en') {
  await open(page, `layer=adam&table=ADSL&view=timeline${query ? `&${query}` : ''}`, locale);
  await expect(page.locator('[data-testid=timeline-list] [role=option]').first()).toBeVisible({
    timeout: 30_000,
  });
}
async function setGroup(page: Page, g: unknown) {
  const ok = await page.evaluate(
    (x) =>
      (
        window as unknown as { cancerlens: { group: { set(g: unknown): boolean } } }
      ).cancerlens.group.set(x),
    g,
  );
  expect(ok, JSON.stringify(g)).toBe(true);
}
const laneIds = (page: Page) =>
  page
    .locator('[data-testid=timeline-list] [role=option]')
    .evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset['subject']!));

/** The drawing constants of src/ui/README.md ("Timeline"): the plot runs from PAD_LEFT to the
 * width less PAD_RIGHT. */
const PAD = { list: { l: 8, r: 23 }, panel: { l: 15, r: 23 } };
/** The list's domain: day 1 to the last day any lane of ADSL reaches (computed here). */
const LIST_D1 = Math.max(
  ...RAND.map((r) => {
    const end = (r['DTHDT'] ?? r['LSTALVDT']) as number;
    const ends = [
      end,
      r['TRTEDT'],
      r['SUBL2SDT'],
      r['SUBL2EDT'],
      r['SUBL3SDT'],
      r['SUBL3EDT'],
    ].filter((x): x is number => typeof x === 'number');
    return Math.max(...ends) - (r['RANDDT'] as number) + 1;
  }),
);
interface Scale {
  d0: number;
  d1: number;
  l: number;
  r: number;
}

/** A lane of the list: its drawn parts. */
async function drawn(page: Page, u: string) {
  const row = page.locator(`[data-testid=timeline-list] [role=option][data-subject="${u}"]`);
  await expect(row).toHaveCount(1);
  return drawnIn(row.locator('svg[data-d0]'));
}
/** The parts drawn in one SVG: their facts, their geometry, and the SVG's width and attributes
 * (the attributes are checked, never used to compute a position). */
function drawnIn(svgs: Locator) {
  return svgs.evaluate((svg) => {
    const n = (k: string) => Number(svg.getAttribute(k));
    return {
      width: (svg as SVGSVGElement).getBoundingClientRect().width,
      attrs: { d0: n('data-d0'), d1: n('data-d1'), x0: n('data-x0'), x1: n('data-x1') },
      parts: [...svg.querySelectorAll<SVGGraphicsElement>('[data-kind]')].map((el) => {
        const b = el.getBBox();
        const ds = el.dataset;
        return {
          kind: ds['kind']!,
          start: ds['start']!,
          end: ds['end']!,
          open: ds['open']!,
          value: ds['value']!,
          anchor: ds['anchor']!,
          left: b.x,
          right: b.x + b.width,
          centre: b.x + b.width / 2,
          dayStart: Number(ds['dayStart']),
          dayEnd: Number(ds['dayEnd']),
        };
      }),
    };
  });
}

async function checkLane(page: Page, u: string) {
  checkParts(await drawn(page, u), expected(u), u, { d0: 1, d1: LIST_D1, ...PAD.list });
}
/** The drawn parts equal the expected ones (no more, no fewer); each sits where this test's own
 * scale puts its day (within 1 px) and inside its SVG. */
function checkParts(got: Awaited<ReturnType<typeof drawnIn>>, want: Part[], u: string, sc: Scale) {
  const w = got.width;
  const x = (d: number) => sc.l + ((d - sc.d0) / (sc.d1 - sc.d0)) * (w - sc.l - sc.r);
  expect(got.attrs, `${u} scale`).toEqual({ d0: sc.d0, d1: sc.d1, x0: sc.l, x1: w - sc.r });
  expect(
    got.parts.map(({ kind, start, end, open, value, dayStart, dayEnd }) => ({
      kind,
      start,
      end,
      open,
      value,
      d0: dayStart,
      d1: dayEnd,
    })),
    u,
  ).toEqual(want);
  got.parts.forEach((g, i) => {
    const p = want[i]!;
    const at = x(p.d0);
    if (g.anchor === 'center')
      expect(Math.abs(g.centre - at), `${u} ${g.kind}`).toBeLessThanOrEqual(1);
    else expect(Math.abs(g.left - at), `${u} ${g.kind}`).toBeLessThanOrEqual(1);
    if (['trt', 'line2', 'line3'].includes(g.kind)) {
      // the last day's x, or the smallest width: 2 px, 21 px for an open bar (body and arrow)
      const min = at + (g.open === 'true' ? 21 : 2);
      expect(Math.abs(g.right - Math.max(x(p.d1), min)), `${u} ${g.kind} end`).toBeLessThanOrEqual(
        1,
      );
    }
    // inside its own SVG
    expect(g.left, `${u} ${g.kind} left`).toBeGreaterThanOrEqual(0);
    expect(g.right, `${u} ${g.kind} right`).toBeLessThanOrEqual(w);
  });
}

test.describe('the switch and the address', () => {
  test('only on the ADaM ADSL tab; the address round-trips; another tab goes back to the table', async ({
    page,
  }) => {
    await open(page, 'layer=adam&table=ADSL');
    const sw = page.getByTestId('view-switch');
    await expect(sw).toBeVisible();
    // first in the tool bar
    await expect(page.locator('[data-testid=toolbar] > *').first()).toHaveAttribute(
      'data-testid',
      'view-switch',
    );
    await expect(sw.getByRole('button', { name: 'Table' })).toHaveAttribute('aria-pressed', 'true');
    expect(new URL(page.url()).searchParams.has('view')).toBe(false);
    for (const q of [
      'layer=adam&table=ADRS',
      'layer=adam&table=ADTTE',
      'layer=sdtm&table=DM',
      'layer=cdash&table=F01',
    ]) {
      await page.goto(`/en/data/?${q}&view=timeline`);
      await expect(page.getByTestId('grid')).toBeVisible({ timeout: 30_000 });
      await expect(page.getByTestId('view-switch')).toHaveCount(0);
      await expect(page.getByTestId('timeline-view')).toHaveCount(0);
    }
    await open(page, 'layer=adam&table=ADSL');
    await page.getByTestId('view-switch').getByRole('button', { name: 'Timeline' }).click();
    await expect(page.getByTestId('timeline-view')).toBeVisible();
    await expect(page).toHaveURL(/view=timeline/);
    // only the table's tools go: labels / names, group by, columns, CSV
    for (const id of ['header-switch', 'group-by', 'columns-button', 'export-csv'])
      await expect(page.getByTestId(id)).toHaveCount(0);
    await expect(page.getByTestId('scope-switch')).toBeVisible();
    await expect(page.getByTestId('group-row')).toBeVisible();
    await expect(page.getByTestId('lane-sort')).toBeVisible();
    await expect(page.getByTestId('grid')).toHaveCount(0);
    await page.reload();
    await waitForData(page);
    await expect(page.getByTestId('timeline-view')).toBeVisible({ timeout: 30_000 });
    await page.getByRole('tab', { name: /ADRS/ }).click();
    await expect(page).not.toHaveURL(/view=/);
    await expect(page.getByTestId('grid')).toBeVisible();
    await page.getByRole('tab', { name: /ADSL/ }).click();
    await expect(page.getByTestId('grid')).toBeVisible();
    await expect(
      page.getByTestId('view-switch').getByRole('button', { name: 'Table' }),
    ).toHaveAttribute('aria-pressed', 'true');
    // another layer too
    await page.getByTestId('view-switch').getByRole('button', { name: 'Timeline' }).click();
    await expect(page).toHaveURL(/view=timeline/);
    await page.getByTestId('layer-switch').getByRole('button', { name: 'SDTM' }).click();
    await expect(page).not.toHaveURL(/view=/);
  });

  test('the table view does not load the timeline code', async ({ page }) => {
    const scripts: string[] = [];
    page.on('request', (r) => r.resourceType() === 'script' && scripts.push(r.url()));
    await open(page, 'layer=adam&table=ADSL');
    await expect(page.getByTestId('grid')).toBeVisible({ timeout: 30_000 });
    await page.waitForLoadState('networkidle');
    const before = scripts.length;
    await page.getByTestId('view-switch').getByRole('button', { name: 'Timeline' }).click();
    await expect(page.locator('[data-testid=timeline-list] [role=option]').first()).toBeVisible();
    // the switch fetched code that the table view had not loaded
    expect(scripts.length).toBeGreaterThan(before);
  });
});

test.describe('count line', () => {
  test('ITT, all records, a group with screen failures, and no lane at all', async ({ page }) => {
    await openTimeline(page);
    const count = page.getByTestId('timeline-count');
    await expect(count).toHaveText('467 lanes: the randomized subjects of the current group');
    await expect(count).toHaveAttribute('data-unrandomized', '0');
    await page.getByTestId('scope-switch').getByRole('button', { name: 'All records' }).click();
    await expect(count).toHaveText(
      `467 lanes: every randomized subject · ${NON_RAND} more subjects are not randomized and have no lane`,
    );
    expect(NON_RAND).toBe(124);
    await page.getByTestId('scope-switch').getByRole('button', { name: 'Current group' }).click();
    // every screened woman: randomized ones have lanes, the others are counted apart
    await setGroup(page, {
      v: 1,
      population: 'SCREENED',
      where: { field: 'ADSL.SEX', op: 'in', value: ['F'] },
    });
    const women = ADSL.filter((r) => r['SEX'] === 'F');
    const wRand = women.filter((r) => typeof r['RANDDT'] === 'number').length;
    await expect(count).toHaveText(
      `${wRand} lanes: the randomized subjects of the current group · ${women.length - wRand} more subjects are not randomized and have no lane`,
    );
    await expect(page.locator('[data-testid=timeline-list] [role=option]').first()).toHaveAttribute(
      'data-subject',
      women
        .filter((r) => typeof r['RANDDT'] === 'number')
        .map((r) => r['USUBJID'] as string)
        .sort()[0]!,
    );
    // screen failures only: no lane
    await setGroup(page, {
      v: 1,
      population: 'SCREENED',
      where: { field: 'ADSL.ITTFL', op: 'is', value: 'N' },
    });
    await expect(count).toHaveText(
      `0 lanes: the randomized subjects of the current group · ${NON_RAND} more subjects are not randomized and have no lane`,
    );
    await expect(page.getByTestId('timeline-empty')).toHaveText(
      'The current group has no randomized subject, so there is no lane to draw.',
    );
    await expect(page.locator('[data-testid=timeline-list] [role=option]')).toHaveCount(0);
    // nobody at all
    await setGroup(page, {
      v: 1,
      population: 'ITT',
      where: { field: 'ADSL.AGE', op: 'lt', value: 0 },
    });
    await expect(count).toHaveText('0 lanes: the randomized subjects of the current group');
    await expect(page.getByTestId('timeline-empty')).toBeVisible();
  });
});

test.describe('lanes against the data', () => {
  test('seven subjects: every bar and mark, no more and no fewer, at the x of its day', async ({
    page,
  }) => {
    await openTimeline(page, 'scope=all');
    for (const [name, u] of Object.entries(CASES)) {
      await page.goto(`/en/data/?layer=adam&table=ADSL&view=timeline&subject=${u}`);
      await waitForData(page);
      await expect(page.locator(`[role=option][data-subject="${u}"]`)).toBeVisible({
        timeout: 30_000,
      });
      await test.step(name, () => checkLane(page, u));
    }
    // the cases are what they say
    expect(expected(CASES.notTreated).some((p) => p.kind === 'trt')).toBe(false);
    expect(expected(CASES.onTreatment).find((p) => p.kind === 'trt')!.open).toBe('true');
    expect(expected(CASES.line2Open).find((p) => p.kind === 'line2')!.open).toBe('true');
    expect(expected(CASES.line3).some((p) => p.kind === 'line3')).toBe(true);
    const pa = expected(CASES.pdOnLastAlive);
    expect(pa.find((p) => p.kind === 'pd')!.start).toBe(pa.find((p) => p.kind === 'alive')!.start);
    expect(expected(CASES.death).some((p) => p.kind === 'death')).toBe(true);
    const past = expected(CASES.pastAlive);
    expect(past.find((p) => p.kind === 'line3')!.d0).toBeGreaterThan(
      past.find((p) => p.kind === 'alive')!.d0,
    );
  });

  test('the axis: the domain is day 1 to the longest lane of ADSL, whatever the group', async ({
    page,
  }) => {
    const last = Math.max(
      ...RAND.map((r) => {
        const end = (r['DTHDT'] ?? r['LSTALVDT']) as number;
        const ends = [
          end,
          r['TRTEDT'],
          r['SUBL2SDT'],
          r['SUBL2EDT'],
          r['SUBL3SDT'],
          r['SUBL3EDT'],
        ].filter((x): x is number => typeof x === 'number');
        return Math.max(...ends) - (r['RANDDT'] as number) + 1;
      }),
    );
    expect(last).toBe(797);
    await openTimeline(page);
    const axis = page.getByTestId('time-axis');
    await expect(axis).toHaveAttribute('data-d0', '1');
    await expect(axis).toHaveAttribute('data-d1', '797');
    await expect(page.locator('[data-testid=time-axis] text').last()).toHaveText(
      'Months since randomization',
    );
    const x0 = await axis.getAttribute('data-x1');
    await setGroup(page, {
      v: 1,
      population: 'ITT',
      where: { field: 'ADSL.SEX', op: 'in', value: ['M'] },
    });
    await expect(page.getByTestId('timeline-count')).not.toHaveText(/^467/);
    await expect(axis).toHaveAttribute('data-d1', '797');
    expect(await axis.getAttribute('data-x1')).toBe(x0);
    // month ticks at day 1 + 30.4375 m
    const ticks = await axis
      .locator('g[data-month]')
      .evaluateAll((gs) =>
        gs.map((g) => [
          Number((g as SVGGElement).dataset['month']),
          Number((g as SVGGElement).dataset['x']),
        ]),
      );
    const [d0, d1, a, b] = await axis.evaluate((s) =>
      ['data-d0', 'data-d1', 'data-x0', 'data-x1'].map((k) => Number(s.getAttribute(k))),
    );
    expect(ticks[0]![0]).toBe(0);
    for (const [m, x] of ticks)
      expect(
        Math.abs(x! - (a! + ((1 + m! * 30.4375 - d0!) / (d1! - d0!)) * (b! - a!))),
      ).toBeLessThan(0.02);
    const step = ticks[1]![0]! - ticks[0]![0]!;
    expect([1, 3, 6, 12]).toContain(step);
    expect(((step * 30.4375) / (d1! - d0!)) * (b! - a!)).toBeGreaterThanOrEqual(56);
  });

  test('three orders, top ten each: id, longest treatment, longest follow-up; ties by id', async ({
    page,
  }) => {
    await openTimeline(page);
    const ids = RAND.map((r) => r['USUBJID'] as string);
    const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
    const trt = (u: string) => {
      const r = byId.get(u)!;
      return typeof r['TRTSDT'] === 'number' ? (r['TRTEDT'] as number) - r['TRTSDT'] + 1 : 0;
    };
    const fu = (u: string) => {
      const r = byId.get(u)!;
      return ((r['DTHDT'] ?? r['LSTALVDT']) as number) - (r['RANDDT'] as number) + 1;
    };
    const want = {
      id: [...ids].sort(cmp),
      treatment: [...ids].sort((a, b) => trt(b) - trt(a) || cmp(a, b)),
      followup: [...ids].sort((a, b) => fu(b) - fu(a) || cmp(a, b)),
    };
    for (const k of ['id', 'treatment', 'followup'] as const) {
      await page.getByTestId('lane-sort').selectOption(k);
      await page.getByTestId('timeline-list').evaluate((l) => (l.scrollTop = 0));
      await expect
        .poll(async () => (await laneIds(page)).slice(0, 10))
        .toEqual(want[k].slice(0, 10));
    }
    // the order is not in the address
    expect(new URL(page.url()).searchParams.has('sort')).toBe(false);
  });
});

test.describe('a selected subject', () => {
  test('is marked and scrolled into view; other lanes stay; a click on an id opens the panel', async ({
    page,
  }) => {
    const ids = RAND.map((r) => r['USUBJID'] as string).sort();
    const u = ids[300]!;
    await openTimeline(page, `subject=${u}`);
    const row = page.locator(`[role=option][data-subject="${u}"]`);
    await expect(row).toHaveAttribute('aria-current', 'true');
    await expect(page.locator('[role=option][aria-current]')).toHaveCount(1);
    await expect(page.getByTestId('timeline-count')).toHaveAttribute('data-lanes', '467');
    const list = await page.getByTestId('timeline-list').boundingBox();
    const box = await row.boundingBox();
    expect(box!.y).toBeGreaterThanOrEqual(list!.y);
    expect(box!.y + box!.height).toBeLessThanOrEqual(list!.y + list!.height + 1);
    await expect(page.getByTestId('subject-panel')).toHaveAttribute('data-subject', u);
    // the rows switch stays on: a subject does not filter the lanes
    await expect(
      page.getByTestId('scope-switch').getByRole('button', { name: 'All records' }),
    ).toBeEnabled();
    const other = page.locator('[role=option]').first();
    const v = (await other.getAttribute('data-subject'))!;
    await other.getByTestId('lane-subject').click();
    await expect(page).toHaveURL(new RegExp(`subject=${v}`));
    await expect(page.getByTestId('subject-panel')).toHaveAttribute('data-subject', v);
    await expect(page.locator(`[role=option][data-subject="${v}"]`)).toHaveAttribute(
      'aria-current',
      'true',
    );
    await expect(page).toHaveURL(/view=timeline/);
  });

  test('a subject who was not randomized: no lane is marked, the panel opens', async ({ page }) => {
    const u = ADSL.find((r) => r['RANDDT'] === null)!['USUBJID'] as string;
    await openTimeline(page, `subject=${u}`);
    await expect(page.getByTestId('subject-panel')).toHaveAttribute('data-subject', u);
    await expect(page.locator('[role=option][aria-current]')).toHaveCount(0);
    await expect(page.getByTestId('timeline-count')).toHaveAttribute('data-lanes', '467');
  });
});

test.describe('keyboard and hover', () => {
  test('one tab stop; arrows, pages, home and end; Enter opens the panel; Escape closes it', async ({
    page,
  }) => {
    await openTimeline(page);
    const list = page.getByTestId('timeline-list');
    await page.getByTestId('lane-sort').focus();
    await page.keyboard.press('Tab');
    await expect(list).toBeFocused();
    const ids = RAND.map((r) => r['USUBJID'] as string).sort();
    const current = async () => {
      const id = await list.getAttribute('aria-activedescendant');
      return page.locator(`[id="${id}"]`).getAttribute('data-subject');
    };
    await page.keyboard.press('ArrowDown');
    expect(await current()).toBe(ids[0]);
    // the current lane's text is visible (the hover text), and read out from its label
    const tip = page.getByTestId('timeline-tip');
    await expect(tip).toBeVisible();
    await expect(tip).toHaveAttribute('data-subject', ids[0]!);
    const label = await page
      .locator(`[role=option][data-subject="${ids[0]}"]`)
      .getAttribute('aria-label');
    expect(label).toContain(ids[0]!);
    expect(label).toContain('Study treatment: ');
    await page.keyboard.press('ArrowDown');
    expect(await current()).toBe(ids[1]);
    await page.keyboard.press('End');
    expect(await current()).toBe(ids[466]);
    await expect(page.locator(`[role=option][data-subject="${ids[466]}"]`)).toBeInViewport();
    await page.keyboard.press('Home');
    expect(await current()).toBe(ids[0]);
    await page.keyboard.press('PageDown');
    const after = ids.indexOf((await current())!);
    expect(after).toBeGreaterThan(3);
    await page.keyboard.press('PageUp');
    expect(await current()).toBe(ids[0]);
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('subject-panel')).toHaveAttribute('data-subject', ids[1]!);
    await expect(page.getByTestId('subject-panel')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('subject-panel')).toHaveCount(0);
    await expect(list).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('subject-panel')).toBeVisible();
    await list.focus();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('subject-panel')).toHaveCount(0);
  });

  test('hovering a lane lists its parts', async ({ page }) => {
    await openTimeline(page, `subject=${CASES.death}`);
    await page.getByTestId('panel-close').click();
    const row = page.locator(`[role=option][data-subject="${CASES.death}"]`);
    const svg = row.getByTestId('lane-svg');
    const b = (await svg.boundingBox())!;
    await page.mouse.move(b.x + b.width / 3, b.y + 16);
    const tip = page.getByTestId('timeline-tip');
    await expect(tip).toHaveAttribute('data-subject', CASES.death);
    const kinds = await tip
      .locator('li')
      .evaluateAll((l) => l.map((x) => (x as HTMLElement).dataset['kind']));
    expect(kinds).toEqual(expected(CASES.death).map((p) => p.kind));
    const death = expected(CASES.death).find((p) => p.kind === 'death')!;
    await expect(tip.locator('li[data-kind=death]')).toContainText(death.start);
    await expect(tip.locator('li[data-kind=death]')).toContainText(`day ${death.d0}`);
  });
});

test.describe('widths', () => {
  for (const width of [375, 768, 1440]) {
    test(`${width} px: the page does not scroll sideways; the row head stays`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await openTimeline(page);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        width,
      );
      const list = page.getByTestId('timeline-list');
      const lane = Number(await list.getAttribute('data-lane-w'));
      expect(lane).toBeGreaterThanOrEqual(480);
      const head = page.locator('[role=option] .cl-tl__head').first();
      const before = (await head.boundingBox())!.x;
      await list.evaluate((l) => (l.scrollLeft = l.scrollWidth));
      expect(Math.abs((await head.boundingBox())!.x - before)).toBeLessThanOrEqual(1);
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        width,
      );
    });
  }
});

for (const ctx of [
  { timezoneId: 'Asia/Tokyo', locale: 'ja-JP' },
  { timezoneId: 'America/Los_Angeles', locale: 'tr-TR' },
]) {
  test.describe(`${ctx.timezoneId} + ${ctx.locale}`, () => {
    test.use({ timezoneId: ctx.timezoneId, locale: ctx.locale });
    test('the same dates and days', async ({ page }) => {
      expect(await page.evaluate(() => new Date(0).getTimezoneOffset())).not.toBe(0);
      for (const u of [CASES.death, CASES.line3]) {
        await openTimeline(page, `subject=${u}`);
        await checkLane(page, u);
      }
    });
  });
}

/* ---------- the subject panel's timeline ---------- */

const SV = rowsOf('sdtm', 'SV') as R[];
const isoDays = (s: string) => Date.parse(`${s}T00:00:00Z`) / 86_400_000;
/** Responses and visits of the panel, by the rules: every OVR record at ADT; every SV visit
 * with SVOCCUR = Y and a date, at SVSTDTC; days from RANDDT. */
function panelExpected(u: string) {
  const rd = byId.get(u)!['RANDDT'] as number;
  const responses: Part[] = OVR.filter((o) => o['USUBJID'] === u)
    .map((o) => ({ o, d: o['ADT'] as number }))
    .sort((a, b) => a.d - b.d)
    .map(({ o, d }) => ({
      kind: 'response',
      start: iso(d),
      end: iso(d),
      open: 'false',
      value: o['AVALC'] as string,
      d0: d - rd + 1,
      d1: d - rd + 1,
    }));
  const visits: Part[] = SV.filter(
    (v) => v['USUBJID'] === u && v['SVOCCUR'] === 'Y' && typeof v['SVSTDTC'] === 'string',
  )
    .map((v) => ({ v, d: isoDays(v['SVSTDTC'] as string) }))
    .sort((a, b) => a.d - b.d || (a.v['VISITNUM'] as number) - (b.v['VISITNUM'] as number))
    .map(({ v, d }) => ({
      kind: 'visit',
      start: v['SVSTDTC'] as string,
      end: v['SVSTDTC'] as string,
      open: 'false',
      value: String(v['VISITNUM']),
      d0: d - rd + 1,
      d1: d - rd + 1,
    }));
  return {
    responses,
    visits,
    names: visits.map(
      (p) =>
        SV.find((v) => v['USUBJID'] === u && String(v['VISITNUM']) === p.value)!['VISIT'] as string,
    ),
  };
}

const NAME: Record<string, string> = {
  trt: 'Study treatment',
  line2: 'Line 2 therapy',
  line3: 'Line 3 therapy',
  pd: 'First progression',
  death: 'Death',
  alive: 'Last known alive',
  response: 'Response assessment',
  visit: 'Visit',
};
const RANK: Record<string, number> = {
  trt: 0,
  line2: 1,
  line3: 2,
  pd: 3,
  response: 4,
  visit: 5,
  death: 6,
  alive: 6,
};
/** A stored value by its English name in the dictionary (Step 22: the timeline names values). */
const EN_VALUES = (
  JSON.parse(readFileSync(new URL('../src/i18n/en.json', import.meta.url), 'utf8')) as {
    values: Record<string, Record<string, string>>;
  }
).values;
const nm = (field: string, v: unknown) => EN_VALUES[field]?.[String(v)] ?? String(v);

/** The panel's event table in English, written here: every item by date; the details. */
function tableRows(u: string) {
  const { responses, visits, names } = panelExpected(u);
  const visitOf = new Map(
    OVR.filter((o) => o['USUBJID'] === u).map((o) => [iso(o['ADT'] as number), o['AVISIT']]),
  );
  const detail = (p: Part, i: number): string => {
    if (p.kind === 'trt') return p.open === 'true' ? 'still on treatment at the data cut-off' : '';
    if (p.kind === 'line2' || p.kind === 'line3')
      return [
        p.value ? nm(p.kind === 'line2' ? 'ADSL_SUBL2C' : 'ADSL_SUBL3C', p.value) : '',
        ...(p.open === 'true' ? ['still going on at the data cut-off'] : []),
      ]
        .filter(Boolean)
        .join(' · ');
    if (p.kind === 'pd') return p.value ? `at ${nm('ADRS_AVISIT', p.value)}` : '';
    if (p.kind === 'death') return p.value ? `cause: ${nm('ADSL_DTHCAUS', p.value)}` : '';
    if (p.kind === 'response') return `at ${nm('ADRS_AVISIT', visitOf.get(p.start))}`;
    // a visit by its name: a scan's, else the schedule's (Step 22 fix rounds 1 and 1b)
    if (p.kind === 'visit')
      return EN_VALUES['ADRS_AVISIT']?.[names[i]!] ?? nm('SV_VISIT', names[i]);
    return '';
  };
  const items = [
    ...expected(u).map((p) => ({ p, d: detail(p, 0) })),
    ...responses.map((p) => ({ p, d: detail(p, 0) })),
    ...visits.map((p, i) => ({ p, d: detail(p, i) })),
  ].map((x, i) => ({ ...x, i }));
  items.sort(
    (a, b) =>
      (a.p.start < b.p.start ? -1 : a.p.start > b.p.start ? 1 : 0) ||
      RANK[a.p.kind]! - RANK[b.p.kind]! ||
      a.i - b.i,
  );
  return items.map(({ p, d }) => ({
    sample: p.kind === 'response' ? p.value : '',
    name: NAME[p.kind]!,
    detail: d,
    date: p.start === p.end ? p.start : `${p.start} to ${p.end}`,
    day: p.d0 === p.d1 ? String(p.d0) : `${p.d0}–${p.d1}`,
  }));
}

async function openPanel(page: Page, u: string, width = 1440) {
  await page.setViewportSize({ width, height: 900 });
  await open(page, `layer=adam&table=ADSL&subject=${u}`);
  await expect(page.getByTestId('panel-timeline')).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('[data-testid=panel-timeline] [data-testid=lane-svg]')).toBeVisible();
}

test.describe('subject panel timeline', () => {
  test('seven subjects: three lanes and the event table against the data, no more and no fewer', async ({
    page,
  }) => {
    for (const [name, u] of Object.entries(CASES))
      await test.step(name, async () => {
        await openPanel(page, u);
        const tl = page.getByTestId('panel-timeline');
        const { responses, visits } = panelExpected(u);
        const all = [...expected(u), ...responses, ...visits];
        // this test's own domain: from day 1, or the first visit when earlier, to the last day
        // anything reaches, and at least day 92
        const sc = {
          d0: Math.min(1, ...all.map((p) => p.d0)),
          d1: Math.max(92, ...all.map((p) => p.d1)),
          ...PAD.panel,
        };
        const lane = await drawnIn(tl.getByTestId('lane-svg'));
        checkParts(lane, expected(u), u, sc);
        const resp = responses.length
          ? await drawnIn(tl.getByTestId('panel-responses'))
          : { width: 0, attrs: { d0: 0, d1: 0, x0: 0, x1: 0 }, parts: [] };
        if (responses.length) checkParts(resp, responses, u, sc);
        const vis = await drawnIn(tl.getByTestId('panel-visits'));
        checkParts(vis, visits, u, sc);
        // nothing else is drawn
        await expect(tl.locator('svg [data-kind]')).toHaveCount(
          lane.parts.length + resp.parts.length + vis.parts.length,
        );
        // the event table, row by row in words
        const toggle0 = page.getByTestId('panel-events-toggle');
        if (await toggle0.count()) await toggle0.click();
        const texts = await page.locator('[data-testid=panel-events] tbody tr').evaluateAll((trs) =>
          trs.map((r) => {
            const td = r.querySelectorAll('td');
            const sample = r.querySelector('svg[data-sample]');
            return {
              sample: sample?.getAttribute('aria-label') ?? '',
              name: r.querySelector('.cl-ptl__name')?.textContent ?? '',
              detail: r.querySelector('.cl-ptl__detail')?.textContent ?? '',
              date: td[1]?.textContent ?? '',
              day: td[2]?.textContent ?? '',
            };
          }),
        );
        expect(texts, u).toEqual(tableRows(u));
        if (await toggle0.count()) await toggle0.click();
        // every row starts with the item's sample, as drawn
        await expect(page.locator('[data-testid=panel-events] tbody tr')).toHaveCount(
          await page
            .locator('[data-testid=panel-events] tbody tr td:first-child svg[data-sample]')
            .count(),
        );
        const samples = await page
          .locator('[data-testid=panel-events] tbody tr')
          .evaluateAll((trs) =>
            trs.map((r) => [
              (r as HTMLElement).dataset['kind'],
              r.querySelector('svg[data-sample]')?.getAttribute('data-sample'),
            ]),
          );
        for (const [k, sm] of samples) expect(sm, u).toBe(k);
        // the table: one row per drawn item
        const toggle = page.getByTestId('panel-events-toggle');
        if (await toggle.count()) await toggle.click();
        const rows = await page.locator('[data-testid=panel-events] tbody tr').evaluateAll((trs) =>
          trs.map((r) => {
            const d = (r as HTMLElement).dataset;
            return `${d['kind']}|${d['start']}|${d['end']}|${d['open']}|${d['value']}`;
          }),
        );
        const key = (p: {
          kind: string;
          start: string;
          end: string;
          open: string;
          value: string;
        }) => `${p.kind}|${p.start}|${p.end}|${p.open}|${p.value}`;
        expect([...rows].sort(), u).toEqual(
          [...lane.parts, ...resp.parts, ...vis.parts].map(key).sort(),
        );
        // by date
        const dates = rows.map((r) => r.split('|')[1]!);
        expect(dates).toEqual([...dates].sort());
      });
  });

  test('the densest responses (11) at the narrowest panel: no two labels touch', async ({
    page,
  }) => {
    const u = [...new Set(OVR.map((o) => o['USUBJID'] as string))].find(
      (x) => OVR.filter((o) => o['USUBJID'] === x).length === 11,
    )!;
    for (const width of [375, 1024]) {
      await openPanel(page, u, width);
      const boxes = await page
        .locator('[data-testid=panel-responses] g[data-kind=response] rect')
        .evaluateAll((rs) =>
          rs.map((r) => {
            const b = (r as SVGGraphicsElement).getBoundingClientRect();
            return { l: b.left, r: b.right, t: b.top, b: b.bottom };
          }),
        );
      expect(boxes).toHaveLength(11);
      for (let i = 0; i < boxes.length; i++)
        for (let j = i + 1; j < boxes.length; j++) {
          const [a, b] = [boxes[i]!, boxes[j]!];
          const apart = a.r <= b.l || b.r <= a.l || a.b <= b.t || b.b <= a.t;
          expect(apart, `${width}: labels ${i} and ${j}`).toBe(true);
        }
      const svg = (await page.getByTestId('panel-responses').boundingBox())!;
      for (const b of boxes) {
        expect(b.l).toBeGreaterThanOrEqual(svg.x - 0.5);
        expect(b.r).toBeLessThanOrEqual(svg.x + svg.width + 0.5);
      }
    }
  });

  test('a visit tick opens its visit below and brings it into view; the keys reach every tick', async ({
    page,
  }) => {
    const u = CASES.line3;
    await openPanel(page, u);
    const { names } = panelExpected(u);
    const ticks = page.locator('[data-testid=panel-visits] g[role=button]');
    await expect(ticks).toHaveCount(names.length);
    const i = Math.floor(names.length / 2);
    await ticks.nth(i).click();
    const block = page.locator(`.cl-crf__visit[data-visit="${names[i]}"]`);
    await expect(block.locator('.cl-crf__toggle')).toHaveAttribute('aria-expanded', 'true');
    await expect(block).toBeInViewport();
    const body = (await page.locator('.cl-subject__body').boundingBox())!;
    const head = (await block.boundingBox())!;
    expect(head.y).toBeGreaterThanOrEqual(body.y - 1);
    expect(head.y).toBeLessThan(body.y + body.height);
    // keys: one tab stop, arrows from the first tick to the last
    await ticks.first().focus();
    const seen: string[] = [];
    for (let k = 0; k < names.length; k++) {
      seen.push(
        (await page.evaluate(() => (document.activeElement as HTMLElement).dataset['tickVisit']))!,
      );
      await page.keyboard.press('ArrowRight');
    }
    expect(seen).toEqual(names);
    await expect(page.locator('[data-testid=panel-visits] g[tabindex="0"]')).toHaveCount(1);
    await page.keyboard.press('Home');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Enter');
    await expect(
      page.locator(`.cl-crf__visit[data-visit="${names[1]}"] .cl-crf__toggle`),
    ).toHaveAttribute('aria-expanded', 'true');
    await expect(
      page.locator(`.cl-crf__visit[data-visit="${names[1]}"] .cl-crf__toggle`),
    ).toBeFocused();
  });

  test('not randomized: one sentence, no timeline', async ({ page }) => {
    const u = ADSL.find((r) => r['RANDDT'] === null)!['USUBJID'] as string;
    await open(page, `layer=adam&table=ADSL&subject=${u}`);
    await expect(page.getByTestId('panel-timeline-none')).toHaveText(
      'Not randomized: no timeline.',
    );
    await expect(page.getByTestId('panel-timeline')).toHaveCount(0);
  });

  for (const width of [375, 1440]) {
    test(`${width} px: the panel does not overflow the page`, async ({ page }) => {
      await openPanel(page, CASES.line3, width);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        width,
      );
      const panel = (await page.getByTestId('subject-panel').boundingBox())!;
      const tl = (await page.getByTestId('panel-timeline').boundingBox())!;
      expect(tl.x).toBeGreaterThanOrEqual(panel.x);
      expect(tl.x + tl.width).toBeLessThanOrEqual(panel.x + panel.width + 0.5);
      for (const id of ['lane-svg', 'panel-responses', 'panel-visits']) {
        const b = (await page
          .locator(`[data-testid=panel-timeline] [data-testid=${id}]`)
          .boundingBox())!;
        expect(b.x + b.width, id).toBeLessThanOrEqual(tl.x + tl.width + 0.5);
      }
    });
  }
});

test('a follow-up of 2 days looks short in the panel: the axis reaches day 92', async ({
  page,
}) => {
  const u = RAND.find(
    (r) => ((r['DTHDT'] ?? r['LSTALVDT']) as number) - (r['RANDDT'] as number) + 1 === 2,
  )!['USUBJID'] as string;
  await openPanel(page, u);
  const svg = page.locator('[data-testid=panel-timeline] [data-testid=lane-svg]');
  await expect(svg).toHaveAttribute('data-d1', '92');
  const ticks = await page
    .locator('[data-testid=panel-timeline] [data-testid=time-axis] g[data-month]')
    .evaluateAll((g) => g.map((x) => Number((x as SVGGElement).dataset['month'])));
  expect(ticks.length).toBeGreaterThan(1);
  const follow = (await svg.locator('.cl-tl__follow').boundingBox())!;
  const lane = (await svg.boundingBox())!;
  expect(follow.x + follow.width - lane.x).toBeLessThan(lane.width / 10);
});

test('the legend: one study-treatment item per arm, marker, bar and name; the experimental arm first', async ({
  page,
}) => {
  await openTimeline(page);
  const arms = await page
    .locator('[data-testid=timeline-legend] li[data-kind=trt]')
    .evaluateAll((li) => li.map((x) => (x as HTMLElement).dataset['arm']));
  const trt01p = [...new Set(RAND.map((r) => r['TRT01P'] as string))];
  expect([...arms].sort()).toEqual([...trt01p].sort());
  expect(arms[0]).toBe('KVR-3318 + Chemotherapy + Biologic');
  for (const a of arms) {
    const li = page.locator(`[data-testid=timeline-legend] li[data-arm="${a}"]`);
    // the arm by its name in the dictionary (Step 22), as the Analysis page's legend
    await expect(li).toHaveText(`Study treatment: ${nm('ADSL_TRT01P', a)}`);
    await expect(li.locator('svg.cl-cell__mark')).toHaveCount(1);
    await expect(li.locator('svg[data-sample=trt] path')).toHaveCount(1);
  }
});

test('all records, in the three languages: the lanes and the 124 subjects without one', async ({
  page,
}) => {
  const want = {
    en: '467 lanes: every randomized subject · 124 more subjects are not randomized and have no lane',
    zh: '467 条泳道：全部随机化的受试者 · 另有 124 名受试者未随机化，没有泳道',
    ja: '467 レーン：ランダム化されたすべての被験者 · ほかにランダム化されていない被験者が 124 人いて、レーンはありません',
  };
  for (const [locale, text] of Object.entries(want)) {
    await openTimeline(page, 'scope=all', locale);
    await expect(page.getByTestId('timeline-count')).toHaveText(text);
  }
});

/* ---------- fix round 1 ---------- */

test('S8: changing the group moves no part of a lane', async ({ page }) => {
  const u = CASES.line3;
  await openTimeline(page, `subject=${u}`);
  const before = (await drawn(page, u)).parts.map((p) => [p.kind, p.left, p.right]);
  // a group of this subject alone: their lane is the longest of the group, and still nothing
  // moves (the domain is the whole of ADSL)
  await setGroup(page, {
    v: 1,
    population: 'ITT',
    where: { field: 'ADSL.USUBJID', op: 'in', value: [u] },
  });
  await expect(page.getByTestId('timeline-count')).not.toHaveText(/^467/);
  expect((await drawn(page, u)).parts.map((p) => [p.kind, p.left, p.right])).toEqual(before);
});

test('S9: the follow-up line ends at the end mark, not at a bar past it', async ({ page }) => {
  const u = CASES.pastAlive;
  await openTimeline(page, `subject=${u}`);
  const row = page.locator(`[role=option][data-subject="${u}"]`);
  const svg = row.getByTestId('lane-svg');
  const w = (await svg.boundingBox())!.width;
  const r = byId.get(u)!;
  const endDay = (r['LSTALVDT'] as number) - (r['RANDDT'] as number) + 1;
  const x = (d: number) => PAD.list.l + ((d - 1) / (LIST_D1 - 1)) * (w - PAD.list.l - PAD.list.r);
  const line = svg.locator('.cl-tl__follow');
  expect(Math.abs(Number(await line.getAttribute('x1')) - x(1))).toBeLessThanOrEqual(1);
  expect(Math.abs(Number(await line.getAttribute('x2')) - x(endDay))).toBeLessThanOrEqual(1);
  const last = Math.max(...expected(u).map((p) => p.d1));
  expect(last).toBeGreaterThan(endDay);
});

test('L12: below 640 px the row head shows the short id, the title the full one', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 900 });
  await openTimeline(page);
  const b = page.getByTestId('lane-subject').first();
  const full = (await b.locator('xpath=ancestor::*[@role="option"]').getAttribute('data-subject'))!;
  await expect(b).toHaveText(full.split('-').slice(-2).join('-'));
  await expect(b).toHaveAttribute('title', full);
  // a mouse target, not a control of its own inside the option (Step 22 T-1): the option names
  // the patient and Enter opens the case report
  expect(await b.evaluate((e) => e.tagName)).toBe('SPAN');
  await expect(b).not.toHaveAttribute('tabindex');
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(b).toHaveText(full);
});

test('P13: an open bar says so, in the hover text and in the event table', async ({ page }) => {
  const u = CASES.onTreatment;
  await openTimeline(page, `subject=${u}`);
  await page.getByTestId('panel-close').click();
  const svg = page.locator(`[role=option][data-subject="${u}"]`).getByTestId('lane-svg');
  const b = (await svg.boundingBox())!;
  await page.mouse.move(b.x + b.width / 4, b.y + 18);
  await expect(page.locator('[data-testid=timeline-tip] li[data-kind=trt]')).toContainText(
    'still on treatment at the data cut-off',
  );
  const v = CASES.line2Open;
  await openPanel(page, v);
  const toggle = page.getByTestId('panel-events-toggle');
  if (await toggle.count()) await toggle.click();
  await expect(
    page.locator('[data-testid=panel-events] tr[data-kind=line2] .cl-ptl__detail'),
  ).toContainText('still going on at the data cut-off');
  await openPanel(page, u);
  await expect(
    page.locator('[data-testid=panel-events] tr[data-kind=trt] .cl-ptl__detail'),
  ).toHaveText('still on treatment at the data cut-off');
});

/** Lanes whose open line starts on the last day of the panel's domain: the bar is drawn from
 * the right edge of the plot, the widest case. */
function openAtEnd(): string[] {
  return RAND.filter((r) => {
    for (const n of [2, 3]) {
      const s = r[`SUBL${n}SDT`];
      if (typeof s === 'number' && r[`SUBL${n}EDT`] === null && s > (r['LSTALVDT'] as number))
        return true;
    }
    return false;
  }).map((r) => r['USUBJID'] as string);
}

for (const width of [1440, 375])
  test(`R-M2, ${width} px: short open bars stay whole inside the panel`, async ({ page }) => {
    const cases = [
      'ORVANTA-301-104-0011',
      ...openAtEnd()
        .filter((x) => x !== 'ORVANTA-301-104-0011')
        .slice(0, 3),
    ];
    expect(cases).toHaveLength(4);
    for (const u of cases) {
      await openPanel(page, u, width);
      const svg = page.locator('[data-testid=panel-timeline] [data-testid=lane-svg]');
      const w = (await svg.boundingBox())!.width;
      const bars = await svg
        .locator('[data-open=true]')
        .evaluateAll((els) =>
          els.map((e) => (e as SVGGraphicsElement).getBBox()).map((b) => [b.x, b.x + b.width]),
        );
      expect(bars.length, u).toBeGreaterThan(0);
      for (const [l, r] of bars) {
        expect(r! - l!, u).toBeGreaterThanOrEqual(21);
        expect(r!, u).toBeLessThanOrEqual(w);
        expect(l!, u).toBeGreaterThanOrEqual(0);
      }
    }
  });

for (const width of [1440, 375])
  test(`R-M1, ${width} px: every tick is hit at its centre; a click opens its own visit`, async ({
    page,
  }) => {
    const u = 'ORVANTA-301-102-0002';
    await openPanel(page, u, width);
    const { names } = panelExpected(u);
    expect(names).toHaveLength(67);
    const ticks = page.locator('[data-testid=panel-visits] g[role=button]');
    await expect(ticks).toHaveCount(67);
    // the ticks in view (the panel's head names the populations in words since Step 21, so at
    // 375 px it takes more lines)
    await page.locator('[data-testid=panel-visits]').scrollIntoViewIfNeeded();
    const res = await page.locator('[data-testid=panel-visits]').evaluate((svg) => {
      const marks = [...svg.querySelectorAll<SVGGraphicsElement>('rect.cl-ptl__mark')];
      const xs = marks.map((m) => {
        const r = m.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      });
      return xs.map((c, i) => {
        const gap = Math.min(
          i > 0 ? c.x - xs[i - 1]!.x : Infinity,
          i < xs.length - 1 ? xs[i + 1]!.x - c.x : Infinity,
        );
        const at = (x: number) =>
          document.elementFromPoint(x, c.y)?.closest<SVGGElement>('g[role=button]')?.dataset[
            'tickVisit'
          ] ?? null;
        // the centre, and points a little to each side: still nearer this tick than any other
        const off = Math.min(gap / 2 - 0.5, 4);
        return {
          own: marks[i]!.closest<SVGGElement>('g')!.dataset['tickVisit'],
          hit: at(c.x),
          left: at(c.x - off),
          right: at(c.x + off),
          gap,
        };
      });
    });
    let checked = 0;
    for (const r of res)
      if (r.gap >= 2) {
        expect(r.hit, `${r.own} (gap ${r.gap.toFixed(2)})`).toBe(r.own);
        expect(r.left, `${r.own} left of centre`).toBe(r.own);
        expect(r.right, `${r.own} right of centre`).toBe(r.own);
        checked++;
      }
    expect(checked).toBeGreaterThan(20);
    // three real clicks on ticks that stand apart
    const apart = res.map((r, i) => ({ ...r, i })).filter((r) => r.gap >= 2);
    for (const r of [apart[0]!, apart[Math.floor(apart.length / 2)]!, apart[apart.length - 1]!]) {
      await page.locator('[data-testid=panel-visits]').scrollIntoViewIfNeeded();
      const box = (await page.locator('rect.cl-ptl__mark').nth(r.i).boundingBox())!;
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      const block = page.locator(`.cl-crf__visit[data-visit="${r.own}"]`);
      await expect(block.locator('.cl-crf__toggle')).toHaveAttribute('aria-expanded', 'true');
      await expect(block.locator('.cl-crf__toggle')).toBeFocused();
      await expect(block).toBeInViewport();
    }
  });

test('R-M1: the visit rows of the event table open their visit', async ({ page }) => {
  const u = 'ORVANTA-301-102-0002';
  await openPanel(page, u);
  await page.getByTestId('panel-events-toggle').click();
  const buttons = page.getByTestId('panel-event-visit');
  const n = await buttons.count();
  expect(n).toBe(67);
  for (const i of [0, Math.floor(n / 2), n - 1]) {
    const b = buttons.nth(i);
    const name = (await b.getAttribute('data-for-visit'))!;
    await b.click();
    const block = page.locator(`.cl-crf__visit[data-visit="${name}"]`);
    await expect(block.locator('.cl-crf__toggle')).toHaveAttribute('aria-expanded', 'true');
    await expect(block.locator('.cl-crf__toggle')).toBeFocused();
    await expect(block).toBeInViewport();
  }
});

/* ---------- fix round 2: loading the timeline's code ---------- */

/** The scripts a page has loaded so far (to tell the timeline's chunks, loaded later, apart). */
const scriptsNow = (page: Page) =>
  page.evaluate(() =>
    performance
      .getEntriesByType('resource')
      .map((e) => new URL(e.name).pathname)
      .filter((p) => p.endsWith('.js')),
  );
/** Make every script the page has not loaded yet fail (HTTP 500 or a broken connection), until
 * `undo` is called. Returns the paths it failed. */
async function failNewScripts(page: Page, how: '500' | 'abort') {
  const known = new Set(await scriptsNow(page));
  const failed: string[] = [];
  const handler = async (route: import('@playwright/test').Route) => {
    const p = new URL(route.request().url()).pathname;
    if (known.has(p)) return route.continue();
    failed.push(p);
    return how === '500'
      ? route.fulfill({ status: 500, body: 'no' })
      : route.abort('connectionreset');
  };
  await page.route('**/_next/static/chunks/**', handler);
  return { failed, undo: () => page.unroute('**/_next/static/chunks/**', handler) };
}
async function openTable(page: Page) {
  await open(page, 'layer=adam&table=ADSL');
  await expect(page.getByTestId('grid')).toBeVisible({ timeout: 30_000 });
  await page.waitForLoadState('networkidle');
}
const LOAD_FAILED = 'The timeline could not be loaded. Check the connection and try again.';

test.describe('the timeline code fails to load', () => {
  // the failed requests are logged by the browser; uncaught errors are checked separately
  test.use({ allowConsoleErrors: true });
  for (const how of ['500', 'abort'] as const) {
    test(`list, ${how}: a sentence and Try again; the table still works; the retry loads`, async ({
      page,
    }) => {
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));
      await openTable(page);
      const net = await failNewScripts(page, how);
      await page.getByTestId('view-switch').getByRole('button', { name: 'Timeline' }).click();
      const failed = page.getByTestId('timeline-failed');
      await expect(failed).toBeVisible();
      await expect(failed).toHaveAttribute('role', 'alert');
      await expect(failed.locator('p')).toHaveText(LOAD_FAILED);
      await expect(page.getByTestId('timeline-loading')).toHaveCount(0);
      expect(net.failed.length).toBeGreaterThan(0);
      // the table switch and the rows switch still work
      await page.getByTestId('view-switch').getByRole('button', { name: 'Table' }).click();
      await expect(page.getByTestId('grid')).toBeVisible();
      await page.getByTestId('view-switch').getByRole('button', { name: 'Timeline' }).click();
      // asked again (not kept), failed again
      await expect(failed).toBeVisible();
      await page.getByTestId('scope-switch').getByRole('button', { name: 'All records' }).click();
      await expect(failed).toBeVisible();
      await net.undo();
      await page.getByTestId('timeline-failed-retry').click();
      await expect(page.locator('[data-testid=timeline-list] [role=option]').first()).toBeVisible();
      await expect(page.getByTestId('timeline-failed')).toHaveCount(0);
      await expect(page.getByTestId('timeline-list')).toBeFocused();
      expect(errors).toEqual([]);
    });

    test(`panel, ${how}: the rest of the panel stays; Try again loads the section`, async ({
      page,
    }) => {
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));
      await openTable(page);
      const net = await failNewScripts(page, how);
      await page.locator('.cl-grid__subject').first().click();
      const panel = page.getByTestId('subject-panel');
      await expect(panel).toBeVisible();
      const failed = page.getByTestId('panel-timeline-failed');
      await expect(failed).toBeVisible();
      await expect(failed.locator('p')).toHaveText(LOAD_FAILED);
      // the head and the case report are there
      await expect(page.locator('#cl-subject-title')).toBeVisible();
      await expect(panel.locator('.cl-crf__visit').first()).toBeVisible();
      await net.undo();
      await page.getByTestId('panel-timeline-failed-retry').click();
      await expect(
        page.locator('[data-testid=panel-timeline] [data-testid=lane-svg]'),
      ).toBeVisible();
      await expect(page.locator('[data-testid=panel-timeline-section] h3')).toBeFocused();
      expect(errors).toEqual([]);
    });

    test(`prefetch, ${how}: a failed prefetch says nothing; a later click loads`, async ({
      page,
    }) => {
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));
      await openTable(page);
      const net = await failNewScripts(page, how);
      await page.getByTestId('view-switch').getByRole('button', { name: 'Timeline' }).hover();
      await expect.poll(() => net.failed.length).toBeGreaterThan(0);
      await page.waitForTimeout(300);
      await expect(page.locator('.cl-datapage [role=alert]')).toHaveCount(0);
      await expect(page.getByTestId('timeline-failed')).toHaveCount(0);
      await expect(page.getByTestId('grid')).toBeVisible();
      await net.undo();
      await page.getByTestId('view-switch').getByRole('button', { name: 'Timeline' }).click();
      await expect(page.locator('[data-testid=timeline-list] [role=option]').first()).toBeVisible();
      expect(errors).toEqual([]);
    });
  }

  test('an address with view=timeline whose code fails: the same sentence', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    // learn which scripts the timeline needs
    await openTable(page);
    const before = new Set(await scriptsNow(page));
    await page.getByTestId('view-switch').getByRole('button', { name: 'Timeline' }).click();
    await expect(page.locator('[data-testid=timeline-list] [role=option]').first()).toBeVisible();
    const chunks = (await scriptsNow(page)).filter((p) => !before.has(p));
    expect(chunks.length).toBeGreaterThan(0);
    await page.route('**/_next/static/chunks/**', (route) =>
      chunks.includes(new URL(route.request().url()).pathname)
        ? route.fulfill({ status: 500, body: 'no' })
        : route.continue(),
    );
    await page.goto('/en/data/?layer=adam&table=ADSL&view=timeline');
    await waitForData(page);
    await expect(page.getByTestId('timeline-failed')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId('timeline-failed').locator('p')).toHaveText(LOAD_FAILED);
    expect(errors).toEqual([]);
  });
});

test('the code is asked for once, on hover or focus, before the click', async ({ page }) => {
  await openTable(page);
  const known = new Set(await scriptsNow(page));
  const asked: string[] = [];
  page.on('request', (r) => {
    const p = new URL(r.url()).pathname;
    if (r.resourceType() === 'script' && !known.has(p)) asked.push(p);
  });
  const button = page.getByTestId('view-switch').getByRole('button', { name: 'Timeline' });
  await button.hover();
  await expect.poll(() => asked.length).toBeGreaterThan(0);
  await page.waitForLoadState('networkidle');
  const afterHover = [...asked];
  await button.focus();
  await page.mouse.move(0, 0);
  await button.hover();
  await button.click();
  await expect(page.locator('[data-testid=timeline-list] [role=option]').first()).toBeVisible();
  await page.waitForLoadState('networkidle');
  // nothing more after the hover: the focus, a second hover and the click asked for nothing
  expect(asked).toEqual(afterHover);
  expect(new Set(asked).size).toBe(asked.length);
});

test('focus alone asks for the code too', async ({ page }) => {
  await openTable(page);
  const known = new Set(await scriptsNow(page));
  const asked: string[] = [];
  page.on('request', (r) => {
    const p = new URL(r.url()).pathname;
    if (r.resourceType() === 'script' && !known.has(p)) asked.push(p);
  });
  await page.getByTestId('view-switch').getByRole('button', { name: 'Timeline' }).focus();
  await expect.poll(() => asked.length).toBeGreaterThan(0);
});

test('a slow chunk: a busy block of the list height, its sentence after 400 ms, no shift', async ({
  page,
}) => {
  await openTable(page);
  const known = new Set(await scriptsNow(page));
  await page.route('**/_next/static/chunks/**', async (route) => {
    if (!known.has(new URL(route.request().url()).pathname))
      await new Promise((r) => setTimeout(r, 1500));
    return route.continue();
  });
  await page.evaluate(() => {
    const w = window as unknown as { __shift: number };
    w.__shift = 0;
    new PerformanceObserver((l) => {
      for (const e of l.getEntries()) w.__shift += (e as unknown as { value: number }).value;
    }).observe({ type: 'layout-shift' });
  });
  await page.evaluate(() =>
    (
      [...document.querySelectorAll('[data-testid=view-switch] button')].find(
        (b) => b.textContent === 'Timeline',
      ) as HTMLElement
    ).click(),
  );
  const wait = page.getByTestId('timeline-loading');
  await expect(wait).toBeVisible();
  await expect(wait).toHaveAttribute('aria-busy', 'true');
  const h = (await wait.boundingBox())!.height;
  const top = (await wait.boundingBox())!.y;
  await expect(page.locator('[data-testid=timeline-list] [role=option]').first()).toBeVisible({
    timeout: 10_000,
  });
  await expect(wait).toHaveCount(0);
  const list = (await page.getByTestId('timeline-list').boundingBox())!;
  expect(Math.abs(list.height - h)).toBeLessThanOrEqual(1);
  // what is above the block does not move
  expect((await page.getByTestId('view-switch').boundingBox())!.y).toBeLessThan(top);
  expect(await page.evaluate(() => (window as unknown as { __shift: number }).__shift)).toBe(0);
});

test('a hovered tick shows its frame, on the tick that is hit', async ({ page }) => {
  const u = 'ORVANTA-301-102-0001';
  await openPanel(page, u);
  const v = page.getByTestId('panel-visits');
  await v.scrollIntoViewIfNeeded();
  const mark = page.locator('rect.cl-ptl__mark').nth(20);
  const b = (await mark.boundingBox())!;
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  const own = await mark.evaluate((m) => m.closest<SVGGElement>('g')!.dataset['tickVisit']);
  const strokes = await v
    .locator('g[role=button]')
    .evaluateAll((gs) =>
      gs.map((g) => [
        (g as SVGGElement).dataset['tickVisit'],
        getComputedStyle(g.querySelector('.cl-ptl__ring')!).stroke,
      ]),
    );
  const framed = strokes.filter(([, s]) => s !== 'transparent' && s !== 'rgba(0, 0, 0, 0)');
  expect(framed.map(([n]) => n)).toEqual([own]);
});

test('the ticks are named as the dictionary says, in the three languages', async ({ page }) => {
  const names = {
    en: 'Visits on the timeline',
    zh: '时间线上的访视',
    ja: 'タイムライン上の来院',
  };
  for (const [locale, name] of Object.entries(names)) {
    await page.goto(`/${locale}/data/?layer=adam&table=ADSL&subject=ORVANTA-301-102-0001`);
    await waitForData(page);
    await expect(page.getByTestId('panel-visits')).toHaveAttribute('aria-label', name, {
      timeout: 30_000,
    });
    await expect(page.getByTestId('panel-visits')).toHaveAttribute('role', 'group');
  }
});

test.describe('the timeline code fails, then the network is back', () => {
  test.use({ allowConsoleErrors: true });
  test('coming back to the view asks again, without Try again', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await openTable(page);
    const net = await failNewScripts(page, '500');
    const sw = page.getByTestId('view-switch');
    await sw.getByRole('button', { name: 'Timeline' }).click();
    await expect(page.getByTestId('timeline-failed')).toBeVisible();
    await net.undo();
    await sw.getByRole('button', { name: 'Table' }).click();
    await sw.getByRole('button', { name: 'Timeline' }).click();
    await expect(page.locator('[data-testid=timeline-list] [role=option]').first()).toBeVisible();
    expect(errors).toEqual([]);
  });
});

/* ---------- fix round 3 ---------- */

/** Click "Timeline" from inside the page and read the loading sentence's opacity 300 and 600 ms
 * later. */
async function opacityAfterClick(page: Page) {
  return page.evaluate(
    () =>
      new Promise<{ at300: string; at600: string }>((resolve) => {
        (
          [...document.querySelectorAll('[data-testid=view-switch] button')].find(
            (b) => (b as HTMLElement).dataset['view'] === 'timeline',
          ) as HTMLElement
        ).click();
        const read = () => {
          const p = document.querySelector('[data-testid=timeline-loading-status]');
          return p ? getComputedStyle(p).opacity : 'none';
        };
        let at300 = '';
        setTimeout(() => (at300 = read()), 300);
        setTimeout(() => resolve({ at300, at600: read() }), 600);
      }),
  );
}
async function delayNewScripts(page: Page, ms: number) {
  const known = new Set(await scriptsNow(page));
  await page.route('**/_next/static/chunks/**', async (route) => {
    if (!known.has(new URL(route.request().url()).pathname))
      await new Promise((r) => setTimeout(r, ms));
    return route.continue();
  });
}

test('the loading sentence: a status outside the busy block, shown at 600 ms, not at 300 ms', async ({
  page,
}) => {
  const said = {
    en: 'Loading the timeline…',
    zh: '正在加载时间线…',
    ja: 'タイムラインを読み込んでいます…',
  };
  for (const [locale, text] of Object.entries(said)) {
    await page.goto(`/${locale}/data/?layer=adam&table=ADSL`);
    await waitForData(page);
    await expect(page.getByTestId('grid')).toBeVisible({ timeout: 30_000 });
    await page.waitForLoadState('networkidle');
    await delayNewScripts(page, 2000);
    const o = await opacityAfterClick(page);
    expect(o.at300, locale).toBe('0');
    expect(o.at600, locale).toBe('1');
    const status = page.getByTestId('timeline-loading-status');
    await expect(status).toHaveAttribute('role', 'status');
    await expect(status).toHaveText(text);
    expect(await status.evaluate((e) => e.closest('[aria-busy]') === null)).toBe(true);
    await expect(page.getByTestId('timeline-loading')).toHaveAttribute('aria-busy', 'true');
    await expect(page.locator('[data-testid=timeline-list] [role=option]').first()).toBeVisible({
      timeout: 10_000,
    });
    await expect(status).toHaveCount(0);
    await page.unrouteAll();
  }
});

test('an address with view=timeline does not take the focus', async ({ page }) => {
  await openTimeline(page);
  await page.waitForTimeout(300);
  expect(
    await page.evaluate(() => document.activeElement?.getAttribute('data-testid') ?? 'body'),
  ).not.toBe('timeline-list');
});

/** The four subjects of the brief: the densest, two days of follow-up, never treated, dead. */
const FOUR = [
  'ORVANTA-301-102-0002',
  'ORVANTA-301-101-0004',
  RAND.filter((r) => r['TRTSDT'] === null).map((r) => r['USUBJID'] as string)[1]!,
  RAND.find((r) => typeof r['DTHDT'] === 'number')!['USUBJID'] as string,
];
/** Subjects whose table holds long words for a narrow panel (Step 22 re-review 2): survival
 * follow-ups, long causes of death, later lines. */
const WORDY = [
  'ORVANTA-301-146-0013',
  'ORVANTA-301-148-0008',
  'ORVANTA-301-148-0009',
  'ORVANTA-301-147-0015',
  'ORVANTA-301-148-0001',
  'ORVANTA-301-142-0009',
  'ORVANTA-301-146-0004',
  'ORVANTA-301-138-0027',
];
// in every language (Step 22 fix round 2: the Chinese and Japanese visit names and row heights)
for (const locale of ['en', 'zh', 'ja'] as const)
  for (const width of [1440, 1024, 375, 320])
    test(`${locale}, ${width} px: the panel's block is about as tall as its timeline (visits move ≤ 40 px)`, async ({
      page,
    }) => {
      test.setTimeout(240_000);
      await page.setViewportSize({ width, height: 900 });
      // every script of the page without a panel, the data worker's included (the page's resource
      // timing does not list those); what comes on top of them is the timeline's code
      const known = new Set<string>();
      const note = (r: Request) => known.add(new URL(r.url()).pathname);
      page.on('request', note);
      await page.goto(`/${locale}/data/?layer=adam&table=ADSL`);
      await expect(page.getByTestId('grid')).toBeVisible({ timeout: 30_000 });
      await page.waitForLoadState('networkidle');
      page.off('request', note);
      // the timeline's code waits until the block is measured, not for a time: a time also runs
      // while the data is on its way, and the block may be gone before the test sees it
      let release = () => {};
      let held = Promise.resolve();
      await page.route('**/_next/static/chunks/**', async (route) => {
        if (!known.has(new URL(route.request().url()).pathname)) await held;
        return route.continue();
      });
      for (const u of [...FOUR, ...WORDY]) {
        held = new Promise<void>((r) => (release = r));
        // not "load": the code held back may be asked for before it
        await page.goto(`/${locale}/data/?layer=adam&table=ADSL&subject=${u}`, {
          waitUntil: 'commit',
        });
        const wait = page.getByTestId('panel-timeline-loading');
        await expect(wait).toBeVisible({ timeout: 30_000 });
        await expect(wait).toHaveAttribute('aria-busy', 'true');
        // the fonts in place and the block measured with them (the tests below: fonts that are late)
        await page.evaluate(async () => {
          await document.fonts.ready;
          await new Promise((r) => setTimeout(r, 300));
        });
        await expect(wait).toBeVisible();
        const visit = page.locator('.cl-crf__visit').first();
        const before = (await visit.boundingBox())!.y;
        release();
        await expect(
          page.locator('[data-testid=panel-timeline] [data-testid=lane-svg]'),
        ).toBeVisible({
          timeout: 10_000,
        });
        const after = (await visit.boundingBox())!.y;
        expect(Math.abs(after - before), `${u}: ${before} → ${after}`).toBeLessThanOrEqual(40);
      }
    });

// the block's height is measured with the page's fonts: when they arrive after the panel opened,
// it is measured again (Step 22 T-4; before, en 320 px: the visits moved 21–42 px when the
// timeline came)
for (const u of ['ORVANTA-301-146-0013', 'ORVANTA-301-102-0002'])
  test(`fonts that arrive after the panel opened: measured again, ${u}'s visits do not move`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 320, height: 900 });
    await page.goto('/en/data/?layer=adam&table=ADSL');
    await expect(page.getByTestId('grid')).toBeVisible({ timeout: 30_000 });
    await page.waitForLoadState('networkidle');
    await delayNewScripts(page, 4000);
    // routing turns the browser's cache off: the next load asks for the fonts again, and they
    // come only once the panel's block is there
    let release = () => {};
    const held = new Promise<void>((r) => (release = r));
    await page.route('**/fonts/**', async (route) => {
      await held;
      return route.continue();
    });
    await page.goto(`/en/data/?layer=adam&table=ADSL&subject=${u}`, { waitUntil: 'commit' });
    const wait = page.getByTestId('panel-timeline-loading');
    await expect(wait).toBeVisible({ timeout: 30_000 });
    expect(await page.evaluate(() => document.fonts.status)).toBe('loading');
    release();
    await page.evaluate(async () => {
      await document.fonts.ready;
      await new Promise((r) => setTimeout(r, 300));
    });
    await expect(wait).toBeVisible();
    const visit = page.locator('.cl-crf__visit').first();
    const before = (await visit.boundingBox())!.y;
    await expect(page.locator('[data-testid=panel-timeline] [data-testid=lane-svg]')).toBeVisible({
      timeout: 10_000,
    });
    expect((await visit.boundingBox())!.y).toBe(before);
  });

test.describe('a chunk served empty never settles: after the time-out, reload', () => {
  test.use({ allowConsoleErrors: true });
  for (const where of ['list', 'panel'] as const)
    test(`${where}: the sentence and Reload the page; after the reload the timeline is there`, async ({
      page,
    }) => {
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));
      // the tests' own shorter wait (the page reads it; nothing in the page sets it)
      await page.addInitScript(() => {
        (window as unknown as { __cancerlensLoadTimeout: number }).__cancerlensLoadTimeout = 1500;
      });
      await openTable(page);
      const known = new Set(await scriptsNow(page));
      const empty = async (route: import('@playwright/test').Route) =>
        known.has(new URL(route.request().url()).pathname)
          ? route.continue()
          : route.fulfill({ status: 200, contentType: 'application/javascript', body: '' });
      await page.route('**/_next/static/chunks/**', empty);
      if (where === 'list')
        await page.getByTestId('view-switch').getByRole('button', { name: 'Timeline' }).click();
      else await page.locator('.cl-grid__subject').first().click();
      const id = where === 'list' ? 'timeline-failed' : 'panel-timeline-failed';
      const failed = page.getByTestId(id);
      await expect(failed).toBeVisible({ timeout: 10_000 });
      await expect(failed).toHaveAttribute('data-timed-out', 'true');
      await expect(failed.locator('p')).toHaveText(
        'The timeline did not arrive. Reload the page to try again.',
      );
      await expect(page.getByTestId(`${id}-retry`)).toHaveCount(0);
      await page.unroute('**/_next/static/chunks/**', empty);
      await page.getByTestId(`${id}-reload`).click();
      await waitForData(page);
      await expect(
        page
          .locator(
            where === 'list'
              ? '[data-testid=timeline-list] [role=option]'
              : '[data-testid=panel-timeline] [data-testid=lane-svg]',
          )
          .first(),
      ).toBeVisible({ timeout: 30_000 });
      expect(errors).toEqual([]);
    });
});
