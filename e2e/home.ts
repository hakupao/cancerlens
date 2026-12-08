/**
 * Helpers of the overview's end-to-end tests (`home.spec.ts`, `home.combo.ts`): the numbers the
 * overview shows, the same numbers read on the Analysis page, and the groups the tests use.
 */
import type { Locator, Page } from '@playwright/test';
import { expect, waitForData } from './fixtures';

export const tile = (page: Page, id: string) => page.getByTestId(`view-${id}`);

/** The chart tiles of the overview that draw with ECharts. */
export const CHART_TILES = ['home-km', 'home-response', 'home-flow'] as const;
/** Every tile of the overview, in the page's order. */
export const TILES = [
  'home-readout',
  'view-home-km',
  'view-home-response',
  'view-home-flow',
  'view-home-ae',
  'view-home-baseline',
] as const;

/** Markers of the chart code that the first paint must not carry: the ECharts core's inner
 * key, ViewTile's limit sentence, and the overview's own chart module (its baseline tile id). */
export const CHART_CODE = /__ec_inner|tile-limit|home-baseline/;

/** Set the site's current group through the console API (the shell's `window.cancerlens`). */
export async function setGroup(page: Page, g: unknown) {
  const ok = await page.evaluate(
    (x) =>
      (
        window as unknown as { cancerlens: { group: { set(g: unknown): boolean } } }
      ).cancerlens.group.set(x),
    g,
  );
  expect(ok).toBe(true);
}

/** Wait until the key results are there and the chart tiles are drawn (or say why not). */
export async function homeReady(page: Page) {
  await waitForData(page);
  await expect(page.getByTestId('home-readout')).not.toHaveAttribute('aria-busy', 'true', {
    timeout: 30_000,
  });
  for (const id of ['home-km', 'home-response', 'home-flow', 'home-ae', 'home-baseline']) {
    await expect(tile(page, id)).not.toHaveAttribute('data-frame', 'true', { timeout: 30_000 });
    await expect(tile(page, id)).not.toHaveAttribute('aria-busy', 'true', { timeout: 30_000 });
  }
  for (const id of CHART_TILES) {
    const chart = tile(page, id).locator('.cl-chart');
    if ((await chart.count()) > 0)
      await expect(chart).toHaveAttribute('data-rendered', /\d/, { timeout: 30_000 });
  }
}

const attr = (l: Locator, name = 'data-value') =>
  l.evaluateAll((els, n) => els.map((e) => e.getAttribute(n)), name);

/** The key results as the overview shows them (texts and engine values). */
export async function homeNumbers(page: Page) {
  const ro = page.getByTestId('home-readout');
  const two = (id: string) =>
    attr(ro.locator(`[data-testid=ro-${id}-0], [data-testid=ro-${id}-1]`));
  const arms = await ro
    .locator('thead th')
    .evaluateAll((els) => els.map((e) => (e.textContent ?? '').trim()));
  /** Per arm by name, as the Analysis page's readout table (an arm with no value: null). */
  const byArm = async (id: string) => {
    const v = await two(id);
    return Object.fromEntries(arms.map((a, i) => [a, v[i] ?? null]));
  };
  return {
    pfsByArm: await byArm('pfs'),
    osByArm: await byArm('os'),
    hr: await ro.getByTestId('ro-hr').textContent(),
    ci: await ro.getByTestId('ro-ci').textContent(),
    p: await ro.getByTestId('ro-p').textContent(),
    total: await ro.getByTestId('ro-total').getAttribute('data-value'),
    n: await two('n'),
    pfs: await two('pfs'),
    orr: await two('orr'),
    os: await two('os'),
    ae: await two('ae'),
    fu: await ro.getByTestId('ro-fu-value').getAttribute('data-value'),
  };
}

/** The risk table's numbers of a KM tile, row by row. */
export const riskNumbers = (t: Locator) =>
  t
    .getByTestId('risk-table')
    .locator('.cl-risk__row')
    .evaluateAll((rows) =>
      rows.map((r) => [...r.querySelectorAll('.cl-risk__n')].map((n) => n.textContent)),
    );

/** The baseline tile's counts by field and level. */
export const baselineCounts = (page: Page) =>
  tile(page, 'home-baseline')
    .locator('[data-testid=base-level]')
    .evaluateAll((els) =>
      els.map((e) => [
        (e as HTMLElement).dataset['field'],
        (e as HTMLElement).dataset['key'],
        Number(e.querySelector('[data-testid=base-n]')!.getAttribute('data-value')),
      ]),
    );

/** The same numbers on the Analysis page (its default view, then OS), for the current group. */
export async function analysisNumbers(page: Page, locale = 'en') {
  await page.goto(`/${locale}/analysis/`);
  await waitForData(page);
  const tte = tile(page, 'analysis-tte');
  await expect(tte.getByTestId('tte-readout').or(tte.getByTestId('tile-empty'))).toBeVisible({
    timeout: 30_000,
  });
  const readout = tte.getByTestId('tte-readout');
  const has = (await readout.count()) > 0;
  /** The medians of the arms present, by arm name (an arm without patients is not a column). */
  const medians = async (l: Locator): Promise<Record<string, string | null>> => {
    const names = await l
      .locator('.cl-readout__table thead th')
      .evaluateAll((els) => els.slice(1).map((e) => (e.textContent ?? '').trim()));
    const values = await attr(l.locator('.cl-readout__table tbody tr:nth-child(3) td'));
    return Object.fromEntries(names.map((n, i) => [n, values[i] ?? null]));
  };
  const pfs = has
    ? {
        hr: (await tte.getByTestId('tte-hr').count())
          ? await tte.getByTestId('tte-hr').textContent()
          : '–',
        p: (await tte.getByTestId('tte-p').count())
          ? await tte.getByTestId('tte-p').locator('b').textContent()
          : '–',
        pfs: await medians(readout),
      }
    : null;
  const orrTable = tile(page, 'analysis-orr').getByTestId('orr-table');
  const orr = (await orrTable.count())
    ? {
        n: await attr(orrTable.locator('[data-testid=orr-col] .cl-t1__coln')),
        orr: await attr(orrTable.locator('[data-testid=orr-rate] td'), 'data-estimate'),
      }
    : null;
  const aeTable = tile(page, 'analysis-aetable').getByTestId('ae-table');
  await expect(aeTable.or(tile(page, 'analysis-aetable').locator('.cl-tile__note'))).toBeVisible();
  const ae = (await aeTable.count())
    ? await attr(
        aeTable.locator('[data-testid=ae-row][data-kind=any] td[data-grade=g3]:not([data-total])'),
        'data-share',
      )
    : null;
  const risk = (await tile(page, 'analysis-km').locator('.cl-chart').count())
    ? await riskNumbers(tile(page, 'analysis-km'))
    : null;
  await page.goto(`/${locale}/analysis/?ep=OS`);
  await waitForData(page);
  const tteOs = tile(page, 'analysis-tte');
  await expect(tteOs.getByTestId('tte-readout').or(tteOs.getByTestId('tile-empty'))).toBeVisible();
  await expect(tteOs.locator('h3')).toContainText('OS');
  const os = (await tteOs.getByTestId('tte-readout').count())
    ? await medians(tteOs.getByTestId('tte-readout'))
    : null;
  return { pfs, orr, ae, os, risk };
}

/** Groups of the combination tests: a subgroup, one patient, no patients, and a group in the
 * response-evaluable population (its own population differs from the safety population the
 * adverse events are counted in). */
export const GROUPS = {
  subgroup: {
    v: 1,
    population: 'ITT',
    where: { field: 'ADSL.RASSTAT', op: 'in', value: ['WILD-TYPE'] },
  },
  none: {
    v: 1,
    population: 'ITT',
    where: { field: 'ADSL.AGE', op: 'between', value: { min: 150 } },
  },
  screened: { v: 1, population: 'SCREENED', where: { and: [] } },
  rseval: {
    v: 1,
    population: 'RSEVAL',
    where: { field: 'ADSL.ECOGBL', op: 'in', value: [1] },
  },
} as const;

/** The group of one patient: the first randomized patient of the published seed. */
export const onePatient = (usubjid: string) => ({
  v: 1,
  population: 'ITT',
  where: { field: 'ADSL.USUBJID', op: 'in', value: [usubjid] },
});

/** Every tile's box (top and height, exact), for "nothing moves". */
export const rects = (page: Page) =>
  page.evaluate(
    (ids) =>
      ids.map((id) => {
        const r = document.querySelector(`[data-testid="${id}"]`)!.getBoundingClientRect();
        // the fingerprints are the page's last block: their own height may change when the
        // 64-character values replace their skeletons on a narrow screen (nothing below moves)
        // exact values (not rounded): a half pixel is a difference, and `wholePixels` checks them
        return id === 'hashes'
          ? [id, r.top + window.scrollY]
          : [id, r.top + window.scrollY, r.height];
      }),
    [...TILES, 'hashes'],
  );

/** The most common adverse events as the overview shows them: the terms in order, each arm's
 * share (engine values), and the grade ≥ 3 row. */
export const homeAe = (page: Page) =>
  tile(page, 'home-ae').evaluate((t) => {
    const shares = (el: Element) =>
      [...el.querySelectorAll('[data-testid=aec-bar]')].map((b) => [
        b.getAttribute('data-arm'),
        b.getAttribute('data-share'),
      ]);
    return {
      rows: [...t.querySelectorAll('[data-testid=aec-row]')].map((r) => [
        r.getAttribute('data-key'),
        shares(r),
      ]),
      g3: [...t.querySelectorAll('[data-testid=aec-g3]')].map((r) => shares(r)),
    };
  });

/** The same shares in the Analysis page's AE table (the term rows, open or not, any grade; the
 * "any event" row, grade 3 or higher), by arm key in the order of its columns. */
export const analysisAe = (page: Page, keys: string[]) =>
  tile(page, 'analysis-aetable').evaluate((t, keys) => {
    const arms = [...t.querySelectorAll('[data-testid=ae-arm]')].map((a) => a.textContent ?? '');
    const cells = (row: Element | null, grade: string) =>
      row
        ? [...row.querySelectorAll(`td[data-grade=${grade}]:not([data-total])`)].map((c) =>
            c.getAttribute('data-share'),
          )
        : null;
    return {
      arms,
      rows: keys.map((k) => [
        k,
        cells(t.querySelector(`[data-testid=ae-row][data-kind=term][data-key="${k}"]`), 'all'),
      ]),
      g3: cells(t.querySelector('[data-testid=ae-row][data-kind=any]'), 'g3'),
    };
  }, keys);

/** Each bar's drawn length against its share (px), and the arm colours' contrast on the tile. */
export const aeGeometry = (page: Page) =>
  tile(page, 'home-ae').evaluate((t) => {
    const out: string[] = [];
    const lum = (c: string) => {
      const [r, g, b] = (c.match(/[\d.]+/g) ?? [])
        .slice(0, 3)
        .map(Number)
        .map((v) => {
          const x = v / 255;
          return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
        });
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
    };
    const ratio = (a: string, b: string) => {
      const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
      return (x! + 0.05) / (y! + 0.05);
    };
    const panel = getComputedStyle(t).backgroundColor;
    let n = 0;
    for (const bar of t.querySelectorAll<HTMLElement>('[data-testid=aec-bar]')) {
      const track = bar.querySelector('.cl-aec__track')!.getBoundingClientRect();
      const fill = bar.querySelector<HTMLElement>('.cl-aec__fill')!;
      const share = Number(bar.dataset['share'] ?? 0);
      const w = fill.getBoundingClientRect().width;
      if (Math.abs(w - share * track.width) > 1)
        out.push(`${bar.dataset['arm']} ${w} vs ${share * track.width}`);
      if (track.width < 40) out.push(`track ${track.width}px`);
      const c = ratio(getComputedStyle(fill).backgroundColor, panel);
      if (c < 3) out.push(`contrast ${c.toFixed(2)}`);
      n++;
    }
    return { problems: out, bars: n };
  });

/** The tiles' tops and heights that are not whole pixels. */
export const notWhole = (r: (string | number)[][]) =>
  r.flatMap(([id, ...v]) =>
    v.some((x) => Math.abs((x as number) - Math.round(x as number)) > 0.01)
      ? [`${id} ${v.join(' ')}`]
      : [],
  );

/** The bars and legend of the AE tile carry the arm's shape, not only its colour. */
export const aeShapes = (page: Page) =>
  tile(page, 'home-ae').evaluate((t) => ({
    bars: t.querySelectorAll('[data-testid=aec-bar]').length,
    marks: t.querySelectorAll('[data-testid=aec-bar] [data-testid=aec-mark] svg').length,
    legend: t.querySelectorAll('[data-testid=aec-legend] li svg').length,
  }));
