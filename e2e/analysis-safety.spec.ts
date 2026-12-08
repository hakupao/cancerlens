import type { Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { ARM_CTL, ARM_EXP } from '../src/ui/charts/tokens.ts';
import { preparedData } from './engine';
import { expect, test, waitForData } from './fixtures';

/**
 * The analysis page, safety section (Step 17c part A): the adverse event table and the butterfly
 * plot. What the page shows (the table's cells, the butterfly plot's table view, the drawn bars) is
 * compared with the independent reference (scripts/reference/safety_reference.py, plain Python and
 * statsmodels on the raw ADAE records) for six groups and both "every event" and "treatment-related
 * only"; the rest checks the address, the keyboard, the empty states and the dictionary's names.
 */
test.describe.configure({ mode: 'parallel' });

type ByArm = Record<string, number>;
interface Section {
  count: number;
  arms: ByArm;
  any: { all: ByArm; g3: ByArm };
  groups: { key: string; all: ByArm; g3: ByArm }[];
  terms: { key: string; group: string; all: ByArm; g3: ByArm }[];
  butterfly: {
    common: string[];
    all: string[];
    rows: Record<
      'all' | 'g3',
      {
        key: string;
        exp: number | null;
        ctl: number | null;
        diff: {
          status: string;
          estimate: number | null;
          lower: number | null;
          upper: number | null;
        };
      }[]
    >;
  };
}
const GROUPS = ['all', 'rasWildType', 'control', 'first', 'noTeae', 'none'] as const;
type GroupName = (typeof GROUPS)[number];
const EX = JSON.parse(readFileSync('scripts/reference/safety-expected.json', 'utf8')) as {
  groups: Record<GroupName, number | number[]>;
  sections: Record<GroupName, Record<'all' | 'related', Section>>;
};

const SECTION = 'section[aria-labelledby=analysis-safety]';
const tile = (page: Page, id: string) => page.getByTestId(`view-${id}`);
const setGroup = (page: Page, g: unknown) =>
  page.evaluate(
    (x) =>
      (
        window as unknown as { cancerlens: { group: { set: (y: unknown) => boolean } } }
      ).cancerlens.group.set(x),
    g,
  );

/** The safety population's ids in ADSL order: the reference's positions. */
function safIds(): string[] {
  const P = preparedData();
  const saf = P.populations.get('SAF')!;
  return P.ids.filter((_, i) => saf[i] === 1);
}
/** A page group (ITT, as a reader sets it) whose safety population is the reference group. */
function pageGroup(name: GroupName): unknown {
  const g = (where: unknown) => ({ v: 1, population: 'ITT', where });
  const one = (pos: number) => g({ field: 'ADSL.USUBJID', op: 'in', value: [safIds()[pos]] });
  switch (name) {
    case 'all':
      return g({ and: [] });
    case 'rasWildType':
      return g({ field: 'ADSL.RASSTAT', op: 'in', value: ['WILD-TYPE'] });
    case 'control':
      return g({ field: 'ADSL.TRT01P', op: 'in', value: [ARM_CTL] });
    case 'first':
      return one((EX.groups.first as number[])[0]!);
    case 'noTeae':
      return one((EX.groups.noTeae as number[])[0]!);
    case 'none':
      return g({ or: [] });
  }
}

/** The AE table as shown: the arms and their n, and every row (all groups expanded). */
async function tableShown(page: Page) {
  const t = tile(page, 'analysis-aetable');
  const all = t.getByTestId('ae-expand-all');
  if ((await all.count()) && (await all.getAttribute('aria-expanded')) === 'false')
    await all.click();
  return t.getByTestId('ae-table').evaluate((el) => {
    const arms = [...el.querySelectorAll('[data-testid=ae-arm]')].map((a) => [
      a.getAttribute('data-arm')!,
      Number(a.querySelector('.cl-t1__coln')!.getAttribute('data-value')),
    ]);
    const rows = [...el.querySelectorAll('tr[data-testid=ae-row]')].map((r) => ({
      kind: r.getAttribute('data-kind')!,
      key: r.getAttribute('data-key')!,
      group: r.getAttribute('data-group'),
      hidden: (r as HTMLElement).hidden,
      all: [...r.querySelectorAll('td[data-grade=all]:not([data-total])')].map((c) =>
        Number(c.getAttribute('data-value')),
      ),
      g3: [...r.querySelectorAll('td[data-grade=g3]:not([data-total])')].map((c) =>
        Number(c.getAttribute('data-value')),
      ),
      shares: [...r.querySelectorAll('td:not([data-total])')].map((c) =>
        c.getAttribute('data-share'),
      ),
      // both arms together (D58 ③): any grade, grade ≥ 3, and their shares
      total: [...r.querySelectorAll('td[data-total]')].map((c) => [
        Number(c.getAttribute('data-value')),
        Number(c.getAttribute('data-share')),
      ]),
      text: (r.querySelector('th') as HTMLElement).innerText.trim(),
    }));
    return { arms, rows };
  });
}
/** The butterfly plot's table view as shown: term name, both arms, difference and interval. */
async function bflyShown(page: Page) {
  return tile(page, 'analysis-aebutterfly')
    .getByTestId('tile-table')
    .evaluate((el) =>
      [...el.querySelectorAll('tbody tr')].map((r) => {
        const td = [...r.querySelectorAll('td')];
        const num = (c: Element | undefined, a: string) => {
          const v = c?.getAttribute(a);
          return v === undefined || v === null || v === 'null' ? null : Number(v);
        };
        return {
          head: (r.querySelector('th') as HTMLElement).innerText.trim(),
          cells: td.map((c) => num(c, 'data-value')),
          lo: num(td[td.length - 1], 'data-lo'),
          hi: num(td[td.length - 1], 'data-hi'),
        };
      }),
    );
}

const arr = (m: ByArm, arms: string[]) => arms.map((a) => m[a] ?? 0);

test('numbers: the AE table and the butterfly plot = the reference (six groups, every event and treatment-related; English in full)', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/en/analysis/');
  await waitForData(page);
  // the butterfly plot's table view: the numbers it draws, by term
  await tile(page, 'analysis-aebutterfly').getByTestId('as-table').click();
  let compared = 0;
  for (const related of [false, true]) {
    if (related) {
      await page.getByTestId('ae-related').check();
      await expect(page).toHaveURL(/aerel=1/);
    }
    for (const name of GROUPS) {
      const ex = EX.sections[name][related ? 'related' : 'all'];
      expect(await setGroup(page, pageGroup(name))).toBe(true);
      const arms = [ARM_EXP, ARM_CTL].filter((a) => a in ex.arms);
      const label = `${name} ${related ? 'related' : 'all'}`;
      if (arms.length === 0) {
        await expect(tile(page, 'analysis-aetable').getByTestId('tile-empty'), label).toBeVisible();
        await expect(tile(page, 'analysis-aebutterfly').getByTestId('tile-empty')).toBeVisible();
        compared += 2;
        continue;
      }
      if (ex.groups.length === 0) {
        // patients but no event of this kind: a sentence and the one-row data table (any event)
        const at = tile(page, 'analysis-aetable');
        await expect(at.getByTestId('tile-status'), label).toHaveText(
          'No patient of the group had an adverse event of this kind.',
        );
        const cells = await at
          .getByTestId('tile-table')
          .locator('tbody tr')
          .first()
          .locator('td')
          .evaluateAll((els) => els.map((e) => Number(e.getAttribute('data-value'))));
        expect(cells).toEqual(arms.flatMap((a) => [ex.any.all[a], ex.any.g3[a]]));
        compared += cells.length;
      } else {
        await expect(tile(page, 'analysis-aetable').getByTestId('ae-table')).toBeVisible();
        // the table follows the group: wait for its arms
        await expect
          .poll(async () => (await tableShown(page)).arms, { message: label })
          .toEqual(arms.map((a) => [a, ex.arms[a]]));
        const shown = await tableShown(page);
        compared += arms.length;
        // the rows: any, then each group followed by its terms, in the reference order
        const want: { kind: string; key: string; all: number[]; g3: number[] }[] = [
          { kind: 'any', key: '', all: arr(ex.any.all, arms), g3: arr(ex.any.g3, arms) },
          ...ex.groups.flatMap((g) => [
            { kind: 'group', key: g.key, all: arr(g.all, arms), g3: arr(g.g3, arms) },
            ...ex.terms
              .filter((x) => x.group === g.key)
              .map((x) => ({
                kind: 'term',
                key: x.key,
                all: arr(x.all, arms),
                g3: arr(x.g3, arms),
              })),
          ]),
        ];
        expect(
          shown.rows.map((r) => ({ kind: r.kind, key: r.key, all: r.all, g3: r.g3 })),
          label,
        ).toEqual(want);
        // each share is the count over the arm's n
        for (const r of shown.rows)
          r.all.forEach((x, i) =>
            expect(Number(r.shares[2 * i])).toBeCloseTo(x / ex.arms[arms[i]!]!, 12),
          );
        expect(shown.rows.every((r) => !r.hidden)).toBe(true);
        compared += want.length * arms.length * 2;
        // the Total columns: the arms' sum (each patient in one arm), over both arms' n; only
        // when both arms have patients, as in the butterfly table (one arm: no Total)
        const n = arms.reduce((a, x) => a + ex.arms[x]!, 0);
        const aeTotal = tile(page, 'analysis-aetable').getByTestId('ae-total');
        if (arms.length < 2) {
          await expect(aeTotal, label).toHaveCount(0);
          expect(
            shown.rows.every((r) => r.total.length === 0),
            `${label}: no total cells`,
          ).toBe(true);
          compared += 1;
        } else await expect(aeTotal, label).toHaveCount(1);
        for (const [i, r] of arms.length < 2 ? [] : shown.rows.entries()) {
          const sum = [want[i]!.all, want[i]!.g3].map((v) => v.reduce((a, x) => a + x, 0));
          expect(
            r.total.map((c) => c[0]),
            `${label} ${r.key} total`,
          ).toEqual(sum);
          r.total.forEach((c, k) => expect(c[1]).toBeCloseTo(sum[k]! / n, 12));
        }
        compared += want.length * 2;
      }
      // the butterfly plot, any grade and grade ≥ 3: the default rows (common terms)
      for (const g3 of [false, true]) {
        await tile(page, 'analysis-aebutterfly')
          .getByTestId('ae-grade')
          .getByRole('button')
          .nth(g3 ? 1 : 0)
          .click();
        const rows = ex.butterfly.rows[g3 ? 'g3' : 'all'].filter((x) =>
          ex.butterfly.common.includes(x.key),
        );
        if (rows.length === 0) {
          await expect(tile(page, 'analysis-aebutterfly').getByTestId('tile-status')).toHaveText(
            /No event term was reported in at least 10%/,
          );
          continue;
        }
        await expect
          .poll(async () => (await bflyShown(page)).map((r) => r.head), { message: label })
          .toEqual(rows.map((x) => x.key));
        const got = await bflyShown(page);
        rows.forEach((x, i) => {
          const r = got[i]!;
          const counts = r.cells.slice(0, arms.length);
          expect(counts, `${label} ${x.key}`).toEqual(
            arms.map((a) => (a === ARM_EXP ? x.exp : x.ctl)),
          );
          // both arms: a Total column after them, the arms' sum (each patient in one arm, U5)
          const both = arms.length === 2;
          if (both) expect(r.cells[2], `${label} ${x.key} total`).toBe(x.exp! + x.ctl!);
          const d = r.cells[arms.length + (both ? 1 : 0)];
          if (x.diff.status === 'ok') {
            expect(d).toBeCloseTo(x.diff.estimate!, 12);
            expect(r.lo).toBeCloseTo(x.diff.lower!, 12);
            expect(r.hi).toBeCloseTo(x.diff.upper!, 12);
          } else expect(d).toBeNull();
          compared += arms.length + 3 + (both ? 1 : 0);
        });
      }
      await tile(page, 'analysis-aebutterfly')
        .getByTestId('ae-grade')
        .getByRole('button')
        .nth(0)
        .click();
    }
  }
  console.log('SAFETY RECONCILED', compared);
  expect(compared).toBeGreaterThan(1500);
});

test("the Total columns of the AE table = the butterfly table's Total, term by term; a group row says it is a group (D58 ③)", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/en/analysis/');
  await waitForData(page);
  const t = tile(page, 'analysis-aetable');
  await expect(t.getByTestId('ae-total')).toHaveText('Totaln = 460');
  await t.getByTestId('ae-expand-all').click();
  // the butterfly table's first row: 339 of 460 (U5)
  const neutro = t.locator('tr[data-key="Low neutrophil count"] td[data-total]');
  await expect(neutro.first()).toHaveText('339 (73.7%)');
  await expect(t.locator('tr[data-kind=group]').first().locator('.cl-ae__mark')).toHaveText(
    'group',
  );
  // every term of the table, against the butterfly plot's table view with every term shown
  const totals = await t
    .locator('tr[data-kind=term]')
    .evaluateAll((rows) =>
      rows.map((r) => [
        (r.querySelector('th') as HTMLElement).innerText.trim(),
        Number(r.querySelector('td[data-total][data-grade=all]')!.getAttribute('data-value')),
      ]),
    );
  const b = tile(page, 'analysis-aebutterfly');
  await b.getByTestId('ae-all-terms').check();
  await b.getByTestId('as-table').click();
  await expect.poll(async () => (await bflyShown(page)).length).toBe(totals.length);
  const bfly = new Map((await bflyShown(page)).map((r) => [r.head, r.cells[2]]));
  for (const [term, n] of totals) expect(bfly.get(term as string), term as string).toBe(n);
  expect(totals.length).toBeGreaterThan(20);
  // Chinese and Japanese headings
  for (const [locale, head, mark] of [
    ['zh', '合计n = 460', '分组'],
    ['ja', '合計n = 460', 'グループ'],
  ] as const) {
    await page.goto(`/${locale}/analysis/`);
    await waitForData(page);
    await expect(t.getByTestId('ae-total')).toHaveText(head);
    await expect(t.locator('tr[data-kind=group] .cl-ae__mark').first()).toHaveText(mark);
  }
});

test('the anchors on the page, the population line, and the drawn bars: one length per share, both sides', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/en/analysis/');
  await waitForData(page);
  const t = tile(page, 'analysis-aetable');
  await t.getByTestId('ae-expand-all').click();
  const diarrhoea = t.locator('tr[data-key="Diarrhoea"]');
  await expect(diarrhoea.locator('td[data-grade=all]').first()).toHaveText('129 (55.6%)');
  await expect(diarrhoea.locator('td[data-grade=all]').nth(1)).toHaveText('82 (36.0%)');
  await expect(t.locator('tr[data-kind=any] td[data-grade=g3]').first()).toHaveText('204 (87.9%)');
  await expect(t.locator('[data-testid=ae-arm] .cl-t1__coln')).toHaveText(['n = 232', 'n = 228']);
  // the ⓘ: the safety population of the current group, n = the sum of the arms' n
  await t.getByTestId('tile-method').click();
  await expect(page.getByTestId('method-popover')).toContainText('Safety population: 460 patients');
  await page.keyboard.press('Escape');

  // the drawn bars: every nonzero share is a bar of its arm's colour, width / share the same
  // for every bar on both sides; a 0% share has no bar and its label says 0.0%
  const chart = tile(page, 'analysis-aebutterfly').locator('.cl-chart');
  await expect(chart).toHaveAttribute('data-rendered', /\d/, { timeout: 30_000 });
  const geo = await chart.evaluate((el) => {
    const css = getComputedStyle(document.documentElement);
    const norm = (c: string) => {
      const d = document.createElement('div');
      d.style.color = c;
      document.body.appendChild(d);
      const v = getComputedStyle(d).color;
      d.remove();
      return v;
    };
    const exp = norm(css.getPropertyValue('--cl-arm-exp').trim());
    const ctl = norm(css.getPropertyValue('--cl-arm-ctl').trim());
    const bars = [...el.querySelectorAll('path')]
      .map((p) => ({
        fill: norm(p.getAttribute('fill') ?? ''),
        box: (p as SVGGraphicsElement).getBBox(),
      }))
      .filter((b) => b.fill === exp || b.fill === ctl)
      .map((b) => ({
        side: b.fill === exp ? 'exp' : 'ctl',
        x: b.box.x,
        y: b.box.y,
        w: b.box.width,
        h: b.box.height,
      }));
    const labels = [...el.querySelectorAll('text')].map((x) => x.textContent ?? '');
    return { bars, labels };
  });
  const ex = EX.sections.all.all;
  const rows = ex.butterfly.rows.all.filter((x) => ex.butterfly.common.includes(x.key));
  const scale: Record<string, number> = {};
  for (const side of ['exp', 'ctl'] as const) {
    const n = ex.arms[side === 'exp' ? ARM_EXP : ARM_CTL]!;
    const want = rows.map((x) => x[side]! / n).filter((v) => v > 0);
    const bars = geo.bars.filter((b) => b.side === side).sort((a, b) => a.y - b.y);
    expect(bars.length, side).toBe(want.length);
    const k = bars[0]!.w / want[0]!;
    scale[side] = k;
    bars.forEach((b, i) => {
      expect(b.h).toBeGreaterThanOrEqual(10);
      expect(Math.abs(b.w - k * want[i]!), `${side} ${i}`).toBeLessThan(1);
    });
  }
  // one scale for both sides
  expect(Math.abs(scale['exp']! - scale['ctl']!) / scale['exp']!).toBeLessThan(0.01);
  // the left bars end at the centre line, the right ones start there
  const left = geo.bars.filter((b) => b.side === 'exp').map((b) => b.x + b.w);
  const right = geo.bars.filter((b) => b.side === 'ctl').map((b) => b.x);
  expect(Math.max(...left) - Math.min(...left)).toBeLessThan(1);
  expect(Math.abs(Math.min(...right) - Math.max(...left))).toBeLessThan(1.5);
  expect(geo.labels).toContain('55.6%');
});

test('the address: switches in, bad values ignored, other parameters kept, one history entry per click', async ({
  page,
}) => {
  await page.goto('/en/analysis/?aerel=1&aeg3=1&cbor=1');
  await waitForData(page);
  await expect(page.getByTestId('ae-related')).toBeChecked();
  await expect(tile(page, 'analysis-aetable').locator('h3')).toHaveText(
    /^Treatment-related AE summary by organ-system group and event term \(CancerLens demo dictionary — not MedDRA\)$/,
  );
  await expect(tile(page, 'analysis-aebutterfly').locator('h3')).toHaveText(
    'Treatment-related adverse events of grade 3 or higher by arm, with the difference',
  );
  await expect(page.getByTestId('resp-confirmed')).toBeChecked();

  await page.goto('/en/analysis/?aerel=yes&aeg3=2&aeall=true&t1=1');
  await waitForData(page);
  await expect(page.getByTestId('ae-related')).not.toBeChecked();
  await expect(page.getByTestId('ae-all-terms')).not.toBeChecked();
  await expect(
    tile(page, 'analysis-aebutterfly').getByTestId('ae-grade').getByRole('button').first(),
  ).toHaveAttribute('aria-pressed', 'true');
  await expect(page).toHaveURL(/\?aerel=yes&aeg3=2&aeall=true&t1=1$/);

  const before = await page.evaluate(() => history.length);
  await page.getByTestId('ae-all-terms').check();
  await expect(page).toHaveURL(/aeall=1/);
  await expect(page).toHaveURL(/t1=1/);
  expect(await page.evaluate(() => history.length)).toBe(before + 1);
  await expect(tile(page, 'analysis-aebutterfly').getByTestId('tile-notes')).toHaveText(
    'All 38 event terms reported in the group, most frequent first.',
  );
  await page.goBack();
  await expect(page.getByTestId('ae-all-terms')).not.toBeChecked();
});

test('keyboard: a group button opens its terms (aria-expanded); the switches are reachable', async ({
  page,
}) => {
  await page.goto('/en/analysis/');
  await waitForData(page);
  const t = tile(page, 'analysis-aetable');
  const btn = t.getByTestId('ae-toggle').first();
  await expect(btn).toHaveAttribute('aria-expanded', 'false');
  const ids = (await btn.getAttribute('aria-controls'))!.split(' ');
  expect(ids.length).toBeGreaterThan(0);
  await expect(page.locator(`[id="${ids[0]}"]`)).toBeHidden();
  await btn.focus();
  await page.keyboard.press('Enter');
  await expect(btn).toHaveAttribute('aria-expanded', 'true');
  for (const id of ids) await expect(page.locator(`[id="${id}"]`)).toBeVisible();
  await page.keyboard.press('Space');
  await expect(btn).toHaveAttribute('aria-expanded', 'false');
  await page.getByTestId('ae-related').focus();
  await page.keyboard.press('Space');
  await expect(page.getByTestId('ae-related')).toBeChecked();
  await expect(page.getByTestId('analysis-live')).toHaveText(
    /treatment-related adverse events only/,
  );
  // a semantic table: caption, column groups, row headers
  await expect(t.locator('caption')).toContainText('sorted by the number of patients');
  await expect(t.locator('th[scope=colgroup]')).toHaveCount(3);
  expect(await t.locator('tbody th[scope=row]').count()).toBeGreaterThan(10);
});

test('the dictionary: names in three languages, never "SOC / PT"; an untreated patient is not in the safety population', async ({
  page,
}) => {
  const names = {
    en: ['Diarrhoea', 'Digestive system', 'Safety', 'CancerLens demo dictionary — not MedDRA'],
    ja: ['下痢', '消化器', '安全性', 'CancerLens デモ辞書・MedDRA ではない'],
    zh: ['腹泻', '消化系统', '安全性', 'CancerLens 演示字典，非 MedDRA'],
  } as const;
  for (const l of ['en', 'ja', 'zh'] as const) {
    await page.goto(`/${l}/analysis/`);
    await waitForData(page);
    const s = page.locator(SECTION);
    await tile(page, 'analysis-aetable').getByTestId('ae-expand-all').click();
    const text = await s.innerText();
    for (const w of names[l]) expect(text, `${l} ${w}`).toContain(w);
    expect(text).not.toMatch(/\bSOC\b|\bPT\b|ORV-AE|AEDECOD|AEBODSYS/);
    if (l !== 'en') expect(text).not.toContain('Diarrhoea');
    // the same count in every language
    const row = tile(page, 'analysis-aetable')
      .locator('tr[data-key="Diarrhoea"] td[data-grade=all]')
      .first();
    await expect(row).toHaveAttribute('data-value', '129');
  }
  // a randomized patient who received no treatment: no patient in the safety population
  const P = preparedData();
  const itt = P.populations.get('ITT')!;
  const saf = P.populations.get('SAF')!;
  const untreated = P.ids.find((_, i) => itt[i] === 1 && saf[i] !== 1)!;
  expect(
    await setGroup(page, {
      v: 1,
      population: 'ITT',
      where: { field: 'ADSL.USUBJID', op: 'in', value: [untreated] },
    }),
  ).toBe(true);
  await expect(tile(page, 'analysis-aetable').getByTestId('tile-empty')).toHaveText(
    '当前组中没有安全性分析人群（接受过研究治疗的患者）中的患者，因此没有可显示的内容。',
  );
});

test('the difference column draws exactly the estimable rows, after every switch and group change (no point left over)', async ({
  page,
}) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/en/analysis/');
  await waitForData(page);
  const chart = tile(page, 'analysis-aebutterfly').locator('.cl-chart');
  /** The drawn difference points: 8 × 8 squares in ink-1. */
  const points = () =>
    chart.evaluate((el) => {
      const d = document.createElement('div');
      d.style.color = getComputedStyle(document.documentElement).getPropertyValue('--cl-ink-1');
      document.body.appendChild(d);
      const ink = getComputedStyle(d).color;
      const norm = (c: string) => {
        d.style.color = c;
        return getComputedStyle(d).color;
      };
      const n = [...el.querySelectorAll('path')].filter((p) => {
        const b = (p as SVGGraphicsElement).getBBox();
        return (
          norm(p.getAttribute('fill') ?? '') === ink &&
          Math.abs(b.width - 8) < 0.6 &&
          Math.abs(b.height - 8) < 0.6
        );
      }).length;
      d.remove();
      return n;
    });
  const want = (name: GroupName, rel: boolean, g3: boolean, all: boolean) => {
    const ex = EX.sections[name][rel ? 'related' : 'all'];
    const keys = all ? ex.butterfly.all : ex.butterfly.common;
    return ex.butterfly.rows[g3 ? 'g3' : 'all'].filter(
      (x) => keys.includes(x.key) && x.diff.status === 'ok',
    ).length;
  };
  const steps: [string, GroupName, boolean, boolean, boolean, () => Promise<unknown>][] = [
    ['start', 'all', false, false, false, async () => {}],
    ['related', 'all', true, false, false, () => page.getByTestId('ae-related').check()],
    [
      '≥ 3',
      'all',
      true,
      true,
      false,
      () =>
        tile(page, 'analysis-aebutterfly')
          .getByTestId('ae-grade')
          .getByRole('button')
          .nth(1)
          .click(),
    ],
    ['every term', 'all', true, true, true, () => page.getByTestId('ae-all-terms').check()],
    ['every event', 'all', false, true, true, () => page.getByTestId('ae-related').uncheck()],
    ['one patient (one arm)', 'first', false, true, true, () => setGroup(page, pageGroup('first'))],
    ['control arm only', 'control', false, true, true, () => setGroup(page, pageGroup('control'))],
    [
      'RAS wild-type',
      'rasWildType',
      false,
      true,
      true,
      () => setGroup(page, pageGroup('rasWildType')),
    ],
    [
      'any grade, common',
      'rasWildType',
      false,
      false,
      false,
      async () => {
        await tile(page, 'analysis-aebutterfly')
          .getByTestId('ae-grade')
          .getByRole('button')
          .nth(0)
          .click();
        await page.getByTestId('ae-all-terms').uncheck();
      },
    ],
  ];
  let checked = 0;
  for (const [label, name, rel, g3, all, act] of steps) {
    await act();
    const n = want(name, rel, g3, all);
    await expect.poll(points, { message: `${label}: ${n} points`, timeout: 10_000 }).toBe(n);
    checked += 1;
  }
  expect(checked).toBe(steps.length);
});
