import type { Page } from '@playwright/test';
import { aeChoice } from '../src/ui/charts/build/ae.ts';
import { aeBody, TABLE1 } from '../src/ui/pages/requests.ts';
import { engine, preparedData } from './engine';
import { expect, test, waitForData } from './fixtures';
import {
  aeGeometry,
  analysisAe,
  analysisNumbers,
  baselineCounts,
  GROUPS,
  homeAe,
  homeNumbers,
  homeReady,
  onePatient,
  setGroup,
  tile,
  TILES,
} from './home';

/**
 * The overview's combinations (Step 19a part A), `pnpm e2e:analysis`:
 * - the same numbers as the Analysis page for the default group, a subgroup, one patient, no
 *   patients, a group of the response-evaluable population, the randomized patients who received
 *   no study treatment (in ITT, not in the safety population the adverse events are counted in)
 *   and the screened population (screen failures have no arm): English in full, Japanese and
 *   Chinese spot-checked;
 * - the layout at 375 / 768 / 1024 / 1440 px × en / ja / zh × light / dark: no sideways scroll of
 *   the page, text at least 12 px, every element inside its tile (or inside a box of the tile that
 *   scrolls sideways), whole-pixel tile heights, and every drawn view within its reserved height
 *   (so nothing moves when it arrives); the boundary groups at 375 and 1440 px.
 */
test.describe.configure({ mode: 'parallel' });

const groupsOf = () => {
  const P = preparedData();
  const first = P.ids[P.populations.get('ITT')!.indexOf(1)]!;
  return {
    default: null,
    subgroup: GROUPS.subgroup,
    'one patient': onePatient(first),
    'no patients': GROUPS.none,
    'response-evaluable, ECOG 1': GROUPS.rseval,
    untreated: untreated(),
    screened: GROUPS.screened,
  } as Record<string, unknown>;
};
/** The randomized patients who received no study treatment (in ITT, not in SAF): the adverse
 * events have no patient while every other row has numbers. */
function untreated() {
  const P = preparedData();
  const itt = P.populations.get('ITT')!;
  const saf = P.populations.get('SAF')!;
  const ids = P.ids.filter((_, i) => itt[i] === 1 && saf[i] === 0);
  return { v: 1, population: 'ITT', where: { field: 'ADSL.USUBJID', op: 'in', value: ids } };
}

async function compare(page: Page, locale: string, name: string, g: unknown) {
  await page.goto(`/${locale}/`);
  await waitForData(page);
  if (g) await setGroup(page, g);
  await homeReady(page);
  const h = await homeNumbers(page);
  const base = await baselineCounts(page);
  const ae = await homeAe(page);
  const a = await analysisNumbers(page, locale);
  const m = `${locale} ${name}`;
  // the most common adverse events: the top 8 terms of the group's safety population (the
  // butterfly plot's order), each arm's share as in the Analysis page's AE table
  const safGroup = {
    ...((g ?? { v: 1, population: 'ITT', where: { and: [] } }) as Record<string, unknown>),
    population: 'SAF',
  };
  const terms = engine<Parameters<typeof aeChoice>[0]>(aeBody('term', false, false), safGroup);
  const top = terms.group.count ? aeChoice(terms).all.slice(0, 8) : [];
  expect(
    ae.rows.map((r) => r[0]),
    `${m} AE terms`,
  ).toEqual(top);
  if (top.length) {
    await page.goto(`/${locale}/analysis/`);
    await waitForData(page);
    await expect(tile(page, 'analysis-aetable').getByTestId('ae-table')).toBeVisible();
    const a2 = await analysisAe(page, top);
    expect(a2.rows, `${m} AE shares`).toEqual(
      ae.rows.map(([k, bars]) => [k, (bars as string[][]).map((b) => b[1])]),
    );
    expect(a2.g3, `${m} AE grade 3`).toEqual((ae.g3[0] as string[][]).map((b) => b[1]));
  } else expect(ae.g3, `${m} AE empty`).toEqual([]);
  if (a.pfs) {
    expect(h.hr, m).toBe(a.pfs.hr);
    expect(h.p, m).toBe(a.pfs.p);
    for (const [arm, v] of Object.entries(h.pfsByArm))
      expect(v, `${m} ${arm}`).toBe(a.pfs.pfs[arm] ?? null);
  } else {
    expect(h.hr, m).toBe('–');
    expect(h.pfs, m).toEqual([null, null]);
  }
  if (a.orr) {
    // the Analysis page's table has a column for patients without an arm (screen failures) after
    // the two arms; the overview shows the arms
    a.orr.n = a.orr.n.slice(0, 2);
    a.orr.orr = a.orr.orr.slice(0, 2);
    expect(h.n, m).toEqual(a.orr.n);
    // an arm without patients has no rate on either page
    expect(h.orr, m).toEqual(a.orr.orr.map((x, i) => (h.n[i] === '0' ? null : x)));
  } else expect(h.orr, m).toEqual([null, null]);
  for (const [arm, v] of Object.entries(h.osByArm))
    expect(v, `${m} OS ${arm}`).toBe(a.os?.[arm] ?? null);
  // the Analysis page's table has a column per arm with patients in the safety population; the
  // overview shows both arms, an arm without patients without a share
  expect(
    h.ae.filter((x) => x !== null),
    m,
  ).toEqual(a.ae ?? []);
  // the adverse events: always the safety population of the group's conditions
  const group = (g ?? { v: 1, population: 'ITT', where: { and: [] } }) as Record<string, unknown>;
  const saf = engine<{ group: { count: number } }>(aeBody('any', true, false), {
    ...group,
    population: 'SAF',
  });
  if (saf.group.count > 0) {
    await page.goto(`/${locale}/`);
    await waitForData(page);
    await expect(page.getByTestId('ro-ae-pop')).toHaveAttribute('data-population', 'SAF');
    await expect(page.getByTestId('ro-ae-pop')).toHaveAttribute('data-n', String(saf.group.count));
  }
  // the baseline counts: Table 1's total column for the group, counted by the engine
  const t1 = engine<{
    rows: {
      field: string;
      levels?: { key: unknown; total: number }[];
      missing?: { total: number };
    }[];
  }>(TABLE1, group);
  for (const [field, key, n] of base) {
    const row = t1.rows.find((r) => r.field === field)!;
    // key '' is the missing level (patients without a value)
    const want =
      key === '' ? row.missing!.total : row.levels!.find((l) => String(l.key) === key)?.total;
    expect(want ?? 0, `${m} ${field} ${key}`).toBe(n);
  }
  return h;
}

for (const [name, g] of Object.entries({
  default: null,
  subgroup: GROUPS.subgroup,
  'no patients': GROUPS.none,
  'response-evaluable, ECOG 1': GROUPS.rseval,
  'one patient': 'one',
  untreated: 'untreated',
  screened: GROUPS.screened,
}))
  test(`the same numbers as the Analysis page: ${name}, English`, async ({ page }) => {
    test.setTimeout(120_000);
    const h = await compare(
      page,
      'en',
      name,
      g === 'one' ? groupsOf()['one patient'] : g === 'untreated' ? untreated() : g,
    );
    if (name === 'untreated') {
      expect(Number(h.total)).toBe(7);
      expect(h.ae).toEqual([null, null]);
      expect(h.n.map(Number).reduce((a, b) => a + b, 0)).toBe(7);
      await page.goto('/en/');
      await waitForData(page);
      await setGroup(page, untreated());
      await expect(page.getByTestId('ro-ae-note')).toHaveText(
        'No patient of the current group is in the safety population (patients who received study treatment), so there is nothing to show.',
      );
    }
    if (name === 'screened') {
      // screen failures have no arm: the arms' patients do not add up to the group
      expect(Number(h.total)).toBe(591);
      expect(h.n.map(Number).reduce((a, b) => a + b, 0)).toBe(467);
      // the missing level of a baseline variable: a count, no share (shares are of the patients
      // with a value, as Table 1)
      await page.goto('/en/');
      await waitForData(page);
      await setGroup(page, GROUPS.screened);
      await homeReady(page);
      const missing = page.locator('[data-testid=base-level][data-key=""]');
      expect(await missing.count()).toBeGreaterThan(0);
      await expect(missing.locator('.cl-base__pct')).toHaveCount(0);
      await expect(
        page.locator('[data-testid=base-level]:not([data-key=""]) .cl-base__pct').first(),
      ).toBeVisible();
    }
    if (name === 'no patients') {
      await page.goto('/en/');
      await waitForData(page);
      await setGroup(page, GROUPS.none);
      await expect(page.getByTestId('ro-plain')).toHaveText(
        'The current group has no patients, so there are no results to show.',
      );
      expect(h.total).toBe('0');
    }
    if (name === 'one patient') {
      await page.goto('/en/');
      await waitForData(page);
      await setGroup(page, groupsOf()['one patient']);
      await expect(page.getByTestId('ro-plain')).toHaveText(/^No hazard ratio: .+\.$/);
      expect(h.total).toBe('1');
    }
  });

for (const l of ['ja', 'zh'] as const)
  test(`the same numbers as the Analysis page, spot-checked in ${l}`, async ({ page }) => {
    test.setTimeout(120_000);
    await compare(page, l, 'default', null);
    await compare(page, l, 'subgroup', GROUPS.subgroup);
  });

/** Everything that is not where it should be. */
/** `reserve`: also check that every drawn view is within its reserved height (the default
 * group: the reserved heights are measured for it). */
const problems = (page: Page, reserve = true) =>
  page.evaluate(
    ([ids, reserve]) => {
      const out: string[] = [];
      const outside = (r: DOMRect, b: DOMRect, d = 0.5) =>
        r.left < b.left - d ||
        r.right > b.right + d ||
        r.top < b.top - d ||
        r.bottom > b.bottom + d;
      for (const id of ids) {
        const t = document.querySelector<HTMLElement>(`[data-testid="${id}"]`)!;
        const tb = t.getBoundingClientRect();
        // whole pixels: the tile's height and top (each tile below a half-pixel one is off too)
        if (Math.abs(tb.height - Math.round(tb.height)) > 0.01) out.push(`${id} ${tb.height} px`);
        const top = tb.top + window.scrollY;
        if (Math.abs(top - Math.round(top)) > 0.01) out.push(`${id} top ${top}`);
        const main = t.querySelector<HTMLElement>('[data-testid=tile-main]');
        const mh = main?.getBoundingClientRect().height ?? 0;
        if (Math.abs(mh - Math.round(mh)) > 0.01) out.push(`${id} main ${mh} px`);
        if (
          (reserve as boolean) &&
          main &&
          main.dataset['reserve'] === 'true' &&
          main.classList.contains('cl-tile__main--reserve')
        ) {
          const mb = main.getBoundingClientRect();
          let bottom = mb.top;
          for (const c of main.children)
            bottom = Math.max(bottom, c.getBoundingClientRect().bottom);
          const min = parseFloat(getComputedStyle(main).minHeight);
          if (bottom - mb.top > min + 0.5)
            out.push(`${id} drawn ${bottom - mb.top} > reserve ${min}`);
        }
        for (const e of t.querySelectorAll<HTMLElement>(
          'h2, h3, p, button, a, th, td, li, figcaption, .cl-chart, .cl-base__count, .cl-ro__ticklabel, .cl-ro__favours span',
        )) {
          if (e.closest('.cl-sr-only') || e.closest('[hidden]')) continue;
          const r = e.getBoundingClientRect();
          if (r.width === 0 && r.height === 0) continue;
          if (e.textContent?.trim() && parseFloat(getComputedStyle(e).fontSize) < 12)
            out.push(`${id} ${e.tagName} ${e.textContent.slice(0, 16)} font`);
          let box: HTMLElement | null = e.parentElement;
          while (
            box &&
            box !== t &&
            !(
              box.scrollWidth > box.clientWidth + 1 && getComputedStyle(box).overflowX !== 'visible'
            )
          )
            box = box.parentElement;
          if (box && box !== t) {
            const bb = box.getBoundingClientRect();
            if (outside(bb, tb)) out.push(`${id} scroll box outside`);
            continue;
          }
          if (outside(r, tb))
            out.push(
              `${id} ${e.tagName}.${e.className} ${(e.textContent ?? '').slice(0, 24)} outside`,
            );
        }
        const chart = t.querySelector('.cl-chart');
        if (chart)
          for (const x of chart.querySelectorAll('text')) {
            const fs = parseFloat(x.getAttribute('font-size') ?? getComputedStyle(x).fontSize);
            if (x.getBoundingClientRect().width > 0 && fs < 12)
              out.push(`${id} text ${x.textContent} ${fs}px`);
          }
      }
      if (document.documentElement.scrollWidth > window.innerWidth)
        out.push('page scrolls sideways');
      return out;
    },
    [[...TILES], reserve] as const,
  );

for (const scheme of ['light', 'dark'] as const)
  for (const l of ['en', 'ja', 'zh'] as const)
    test(`layout ${l} ${scheme}: four widths, PFS and OS`, async ({ page }) => {
      test.setTimeout(120_000);
      await page.emulateMedia({ colorScheme: scheme });
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto(`/${l}/`);
      await homeReady(page);
      for (const ep of [0, 1]) {
        if (ep)
          await page
            .getByTestId('view-home-km')
            .getByTestId('endpoint')
            .locator('button')
            .nth(1)
            .click();
        for (const w of [1440, 1024, 768, 375]) {
          await page.setViewportSize({ width: w, height: 900 });
          await expect
            .poll(() => problems(page), { message: `${l} ${scheme} ${w} ${ep}`, timeout: 5000 })
            .toEqual([]);
          // the AE bars: each as long as its share of the track, the arm colours ≥ 3:1 on the tile
          const geo = await aeGeometry(page);
          expect(geo.problems, `${l} ${scheme} ${w} AE bars`).toEqual([]);
          expect(geo.bars).toBe(18);
        }
      }
    });

test('boundary groups at 375 and 1440 px: the layout holds', async ({ page }) => {
  test.setTimeout(120_000);
  const gs = groupsOf();
  for (const w of [375, 1440]) {
    await page.setViewportSize({ width: w, height: 900 });
    await page.goto('/en/');
    await homeReady(page);
    for (const name of ['one patient', 'no patients', 'untreated', 'screened']) {
      await setGroup(page, gs[name]);
      await homeReady(page);
      await expect
        .poll(() => problems(page, false), { message: `${name} ${w}`, timeout: 5000 })
        .toEqual([]);
    }
  }
});
