/**
 * Every page, one population. For groups whose populations count differently (Japan: SCREENED 83,
 * ITT 63, SAF 61; scripts/lib/consistency-groups.ts), a small group (10) and an empty one, the
 * number of patients is read from what the reader is given, as text, on the top strip, the
 * overview (key results and every tile), the Analysis page, the Dashboard (default preset) and the
 * Charts page, and compared with the engine's count for the same group. A tile that counted
 * another population, or counted before the group applied, shows another number here.
 *
 * Three denominators, as the pages define them: the group itself (n); the group by planned arm
 * (patients without an arm, screen failures, are in a column of their own where a page shows
 * one: "armsNoArm"; Table 1 adds the total); and the safety tiles,
 * which run the group's conditions in the safety population by actual arm (safArms). The
 * CONSORT diagram always shows the whole study (591 screened).
 *
 * Where the text comes from: the strip badge, the key results ("61 in total", the Patients row,
 * the safety note), the baseline total, the risk tables, the Table 1 header and the TTE readout
 * are visible text; the chart tiles' numbers are read from their text summary (`tile-summary`,
 * the sentence a screen reader is given, written from the same model as the chart). Never from
 * `data-*` attributes. Every tile on a page must be classified below (read, or skipped with its
 * reason), so a new tile cannot slip past unread.
 *
 * The key results and the baseline tile also name the population they count ("61 in total:
 * Safety population"); that name is compared with the group's population, so a swap between
 * ITT and RSEVAL (which count the same on the published seed) shows there.
 *
 * The per-page comparisons that already exist compare more numbers, mostly for the default group,
 * and stay where they are: home.spec.ts and home.combo.ts (the overview against the Analysis
 * page and the engine), analysis*.spec.ts / analysis-*.combo.ts (each section against the
 * engine), charts.spec.ts, builder.spec.ts and dashboard-views.spec.ts (tiles against the
 * engine), filter.spec.ts (the badge against a count written from the ADaM rows) and
 * explore.spec.ts (the badge after the group changes). This file is the one place that checks
 * that one group is one population on every page.
 */
import type { Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { ARM_ORDER, expected, GROUPS, type Expected } from '../scripts/lib/consistency-groups.ts';
import { preparedData } from './engine';
import { expect, int, test, waitForData } from './fixtures';
import { setGroup } from './home';

type Kind = 'n' | 'arms' | 'armsNoArm' | 'table1Head' | 'safArms' | 'study' | 'population';
interface Reading {
  surface: string;
  kind: Kind;
  /** the numbers read, or 'empty' when the surface says it has nothing to show; for
   * 'population', the population's name */
  value: number[] | 'empty' | string;
}

/** The populations' names as the pages write them (en, `chart.populations`). */
const POPULATION_NAMES = (
  JSON.parse(readFileSync(new URL('../src/i18n/en.json', import.meta.url), 'utf8')) as {
    chart: { populations: Record<string, string> };
  }
).chart.populations;
/** "61 in total: Safety population" -> "Safety population" (the sentence on patients without
 * an arm that may follow is cut at its full stop) */
const afterColon = (s: string | null) =>
  s === null
    ? 'empty'
    : s
        .slice(s.indexOf(':') + 1)
        .split('.')[0]!
        .trim();

const nums = (s: string, re: RegExp) => [...s.matchAll(re)].map((m) => int(m[1]!));

/** What each tile's summary says, by tile id; null = the tile shows no count of the group. */
const TILES: [RegExp, Kind | null, (s: string) => number[], string?][] = [
  [/^view-dash-overview-km-pfs$/, 'arms', (s) => nums(s, /, ([\d,]+) patients, /g)],
  [/^view-(dash-overview|charts)-/, 'n', (s) => nums(s, /among ([\d,]+) patients/g)],
  [/-km(-pfs)?$/, 'arms', (s) => nums(s, /, ([\d,]+) patients, /g)],
  [/-(response|orr|borbar)$/, 'armsNoArm', (s) => nums(s, /([\d,]+) patients/g)],
  [/-flow$/, 'n', (s) => nums(s, /Flow of ([\d,]+) patients/g)],
  [
    /-(ae|aetable)$/,
    'safArms',
    (s) => nums(s.slice(s.indexOf('any adverse event')), /of ([\d,]+)/g),
  ],
  [/-(baseline|table1)$/, 'armsNoArm', (s) => nums(s, /\(n = ([\d,]+)\)/g)],
  // "of 59 patients; 2 without a measurement after baseline": together the group
  [/-waterfall$/, 'n', (s) => [nums(s, /([\d,]+)/g).reduce((a, b) => a + b, 0)]],
  [/-consort$/, 'study', (s) => nums(s, /([\d,]+) patients screened/g)],
  [/-tte$/, null, () => [], 'its summary has no count; its Patients row is read below'],
  [
    /-forest$/,
    null,
    () => [],
    'its summary has no count; its overall row repeats the PFS patients read from the risk table',
  ],
  [/-spider$/, null, () => [], 'counts patients with a measurement after baseline, not the group'],
  [/-swimmer$/, null, () => [], 'shows the responders (CR / PR) by default, not the group'],
  [/-aebutterfly$/, null, () => [], 'shows shares per term only'],
  // "1 patient" for an arm of one
  [/-cif$/, 'arms', (s) => nums(s, /, ([\d,]+) patients?, /g)],
  [
    /-cutpoint$/,
    null,
    () => [],
    'counts the ITT patients of the group with an ORV-BM1 value, not the group',
  ],
  // the group's patients with panel results by planned arm: the randomized ones, as the arms
  [/-oncoprint$/, 'arms', (s) => nums(s, /, ([\d,]+) patients?, /g)],
  [/-lollipop$/, null, () => [], 'counts the patients with a change in one gene, not the group'],
  // the replay at the published cut-off (its default): the group's patients by planned arm in the
  // last frame, which holds the randomized patients, as the curves above
  [/-replay$/, 'arms', (s) => nums(s, /, ([\d,]+) patients?, /g)],
];

/** Scroll the page through so every lazily drawn section renders, then wait until no tile is busy. */
async function settle(page: Page) {
  await waitForData(page);
  for (let y = 0; y < 30; y += 1) {
    const done = await page.evaluate(() => {
      window.scrollBy(0, 1200);
      return window.innerHeight + window.scrollY >= document.body.scrollHeight - 2;
    });
    if (done) break;
    await page.waitForTimeout(100);
  }
  await expect(page.locator('section[data-testid^=view-][aria-busy=true]')).toHaveCount(0, {
    timeout: 30_000,
  });
  await expect(page.locator('section[data-testid^=view-][data-frame=true]')).toHaveCount(0, {
    timeout: 30_000,
  });
}

async function tiles(
  page: Page,
  where: string,
): Promise<{ readings: Reading[]; skipped: string[] }> {
  const all = await page.locator('section[data-testid^=view-]').evaluateAll((els) =>
    els.map((e) => ({
      id: e.getAttribute('data-testid')!,
      empty: !!e.querySelector('[data-testid=tile-empty]'),
      note: (e.querySelector('.cl-tile__note')?.textContent ?? '').trim(),
      summary: e.querySelector('[data-testid=tile-summary]')?.textContent ?? null,
    })),
  );
  expect(all.length, `${where}: tiles`).toBeGreaterThan(0);
  const readings: Reading[] = [];
  const skipped: string[] = [];
  for (const t of all) {
    const rule = TILES.find(([re]) => re.test(t.id));
    expect(rule, `${where} ${t.id}: a tile this check does not classify`).toBeDefined();
    const [, kind, parse, why] = rule!;
    if (kind === null) {
      skipped.push(`${t.id} (${why})`);
      continue;
    }
    const surface = `${where} ${t.id}`;
    if (t.empty || (t.summary === null && /two arms/.test(t.note))) {
      readings.push({ surface, kind, value: 'empty' });
      continue;
    }
    expect(t.summary, `${surface}: no summary`).not.toBeNull();
    const value = parse(t.summary!);
    expect(value.length, `${surface}: no count in "${t.summary}"`).toBeGreaterThan(0);
    readings.push({ surface, kind, value });
  }
  return { readings, skipped };
}

/** The visible numbers outside the tile summaries. */
async function strip(page: Page, where: string): Promise<Reading> {
  return {
    surface: `${where} strip`,
    kind: 'n',
    value: [int(await page.getByTestId('group-current').textContent())],
  };
}

async function riskTable(page: Page, tileId: string, where: string): Promise<Reading> {
  const t = page.getByTestId(tileId);
  if ((await t.getByTestId('tile-empty').count()) > 0)
    return { surface: `${where} ${tileId} risk table`, kind: 'arms', value: 'empty' };
  // the numbers are placed under the chart's x axis once the chart is drawn (RiskTable): until
  // then the rows hold only their names, and a read would give 0 for the current group
  const rows = t.getByTestId('risk-table').locator('.cl-risk__row');
  await expect(t.locator('.cl-chart[data-rendered]')).toBeAttached({ timeout: 30_000 });
  await expect(rows.first()).toBeAttached();
  await expect(rows.filter({ hasNot: page.locator('.cl-risk__n') })).toHaveCount(0, {
    timeout: 30_000,
  });
  const first = await rows.evaluateAll((rs) =>
    rs.map((r) => r.querySelector('.cl-risk__n')?.textContent ?? ''),
  );
  return { surface: `${where} ${tileId} risk table`, kind: 'arms', value: first.map(int) };
}

async function homeVisible(page: Page): Promise<Reading[]> {
  const ro = page.getByTestId('home-readout');
  const total = (await ro.getByTestId('ro-total').textContent()) ?? '';
  const aePop = (await ro.getByTestId('ro-ae-pop').count())
    ? await ro.getByTestId('ro-ae-pop').textContent()
    : null;
  const base = page.getByTestId('view-home-baseline');
  const baseTotal = (await base.getByTestId('base-total').count())
    ? await base.getByTestId('base-total').textContent()
    : null;
  return [
    { surface: 'home key results: total', kind: 'n', value: nums(total, /^([\d,]+)/g) },
    { surface: 'home key results: population', kind: 'population', value: afterColon(total) },
    { surface: 'home baseline: population', kind: 'population', value: afterColon(baseTotal) },
    {
      surface: 'home key results: Patients row',
      kind: 'arms',
      value: [
        int(await ro.getByTestId('ro-n-0').textContent()),
        int(await ro.getByTestId('ro-n-1').textContent()),
      ],
    },
    {
      surface: 'home key results: safety note',
      kind: 'safArms',
      value:
        aePop === null ? 'empty' : (/\(([\d,]+) \| ([\d,]+)/.exec(aePop) ?? []).slice(1).map(int),
    },
    {
      surface: 'home baseline: total',
      kind: 'n',
      value: baseTotal === null ? 'empty' : nums(baseTotal, /^([\d,]+)/g),
    },
    await riskTable(page, 'view-home-km', 'home'),
  ];
}

async function analysisVisible(page: Page): Promise<Reading[]> {
  const t1 = page.getByTestId('view-analysis-table1');
  const head = (await t1.getByTestId('tile-empty').count())
    ? null
    : ((await t1.locator('thead').first().textContent()) ?? '');
  const tte = page.getByTestId('view-analysis-tte').getByTestId('tte-readout');
  const patients = (await tte.count())
    ? await tte
        .locator('tr', { has: page.locator('th', { hasText: /^Patients$/ }) })
        .locator('td')
        .allTextContents()
    : null;
  return [
    {
      surface: 'analysis Table 1 header',
      kind: 'table1Head',
      value: head === null ? 'empty' : nums(head, /n = ([\d,]+)/g),
    },
    {
      surface: 'analysis PFS readout: Patients row',
      kind: 'arms',
      value: patients === null ? 'empty' : patients.map(int),
    },
    await riskTable(page, 'view-analysis-km', 'analysis'),
  ];
}

function want(e: Expected, kind: Exclude<Kind, 'population'>): number[] {
  /** patients of the group without a planned arm (screen failures), a column of their own */
  const noArm = e.n - e.arms[0] - e.arms[1];
  switch (kind) {
    case 'n':
      return [e.n];
    case 'arms':
      return e.arms.filter((x) => x > 0);
    case 'armsNoArm':
      return [...want(e, 'arms'), ...(noArm > 0 ? [noArm] : [])];
    case 'table1Head':
      return [...want(e, 'armsNoArm'), e.n];
    case 'safArms':
      return e.safArms.filter((x) => x > 0);
    case 'study':
      return [591];
  }
}

/** The reading's expected value, as JSON; 'empty' is accepted only where the expected count is
 * zero (the CONSORT diagram is never empty). */
function mismatch(r: Reading, e: Expected, population: string): string | null {
  if (r.kind === 'population') {
    const w = POPULATION_NAMES[population]!;
    if (r.value === 'empty' && e.n === 0) return null;
    return r.value === w ? null : JSON.stringify(w);
  }
  const w = want(e, r.kind);
  const zero = w.length === 0 || w.every((x) => x === 0);
  if (r.value === 'empty') return zero && r.kind !== 'study' ? null : JSON.stringify(w);
  const v = r.value as number[];
  const shown = zero ? [0, 0].slice(0, v.length) : w;
  return JSON.stringify(v) === JSON.stringify(shown) ? null : JSON.stringify(w);
}

for (const { name, group } of GROUPS) {
  test(`one population on every page: ${name}`, async ({ page }) => {
    const e = expected(preparedData(), group);
    await page.goto('/en/');
    await waitForData(page);
    await setGroup(page, group);
    const readings: Reading[] = [];
    const skipped: string[] = [];
    const pages: [string, string, ((p: Page) => Promise<Reading[]>) | null][] = [
      ['home', '/en/', homeVisible],
      ['analysis', '/en/analysis/', analysisVisible],
      [
        'dashboard',
        '/en/dashboard/',
        (p) => riskTable(p, 'view-dash-overview-km-pfs', 'dashboard').then((r) => [r]),
      ],
      ['charts', '/en/charts/', null],
    ];
    for (const [where, url, visible] of pages) {
      await page.goto(url);
      await settle(page);
      readings.push(await strip(page, where));
      if (visible) readings.push(...(await visible(page)));
      const t = await tiles(page, where);
      readings.push(...t.readings);
      skipped.push(...t.skipped.map((s) => `${where} ${s}`));
    }
    // every reading equals the engine's count for its denominator (or names the group's
    // population); an empty surface only when that count is zero
    const wrong = readings.flatMap((r) => {
      const w = mismatch(r, e, group.population);
      return w === null
        ? []
        : [`${r.surface} [${r.kind}]: ${JSON.stringify(r.value)} (engine ${w})`];
    });
    expect(wrong, `${name}: ${ARM_ORDER.join(' | ')}`).toEqual([]);
    // and the check read something everywhere: the strip and at least one count per page
    for (const [where] of pages)
      expect(readings.filter((r) => r.surface.startsWith(where)).length, where).toBeGreaterThan(1);
    expect(readings.length).toBeGreaterThanOrEqual(30);
    const empty = readings.filter((r) => r.value === 'empty').length;
    // printed, so a run shows what it inspected
    console.log(
      `consistency ${name}: inspected ${readings.length} readings on ${pages.length} pages ` +
        `(${empty} empty states), ${skipped.length} tiles without a group count`,
    );
  });
}
