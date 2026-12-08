import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import type { ResponseResult } from '../src/engine/analysis/index.ts';
import { evaluate } from '../src/engine/query/index.ts';
import type { Row } from '../src/pipeline/adam/types.ts';
import { PUBLISHED_SEED, runPipeline } from '../src/pipeline/index.ts';
import { responseRows, type ResponseRows } from '../src/ui/analysis/responseRows.ts';
import { ARM_CTL } from '../src/ui/charts/tokens.ts';
import { responseBody } from '../src/ui/pages/requests.ts';
import { engine, ITT, preparedData, RAS_WILD_LEFT } from './engine';
import { expect, RAS_WILD, test, waitForData } from './fixtures';

/**
 * The analysis page, response section (Step 17b part B): the waterfall, spider and swimmer plots
 * drawn from the data in the browser, linked by one selected patient (in the address as `subj`).
 *
 * - One to one: the waterfall's bars are exactly the subjects with a best change (both ways, in
 *   order), each with its value (exact: the data table carries the ADTR value) and its colour
 *   (the resolved fill of each drawn bar, by response); the stacked bar's count of each response
 *   is the bars of that colour plus the patients without a bar. Against the page's model (Node,
 *   the same rows) and the independent Python reference (scripts/reference/response-expected.json,
 *   by position and the SHA-256 of the ids).
 * - Six groups: all, RAS wild-type, RAS wild-type left-sided, no patient, one patient, the
 *   not-evaluable patients (16: the patients without a bar; 14 of them have no measurement after
 *   baseline, 2 have measurements only after progression or a new treatment, so a spider line).
 * - Linking, the readings, the address, the keyboard and the "not in this chart" reasons.
 * Layout at every width and language: `analysis-linked.combo.ts` (`pnpm e2e:analysis`).
 */
test.describe.configure({ mode: 'parallel' });

const tile = (page: Page, id: string) => page.getByTestId(`view-${id}`);
const setGroup = (page: Page, g: unknown) =>
  page.evaluate(
    (x) =>
      (
        window as unknown as { cancerlens: { group: { set: (y: unknown) => boolean } } }
      ).cancerlens.group.set(x),
    g,
  );

let DATA: { adsl: Row[]; adrs: Row[]; adtr: Row[]; adtte: Row[] } | null = null;
function model(group: unknown, param: 'BOR' | 'CBOR'): ResponseRows {
  if (!DATA) {
    const d = runPipeline(PUBLISHED_SEED).adam.datasets as Record<string, Row[]>;
    DATA = { adsl: d['ADSL']!, adrs: d['ADRS']!, adtr: d['ADTR']!, adtte: d['ADTTE']! };
  }
  const e = evaluate(preparedData(), group);
  if (!e.ok) throw new Error('group');
  return responseRows(DATA, e.subjects, param);
}
const where = (w: unknown) => ({ v: 1, population: 'ITT', where: w });
const NE_ONLY = where({ field: 'DERIVED.BOR', op: 'in', value: ['NE'] });
const NOBODY = where({ or: [] });
const firstItt = () => {
  const P = preparedData();
  return P.ids[P.populations.get('ITT')!.indexOf(1)]!;
};
const ONE = () => where({ field: 'ADSL.USUBJID', op: 'in', value: [firstItt()] });

/** The waterfall's data table: subject, response name and value of each bar, in order. */
async function waterfallTable(page: Page) {
  const t = tile(page, 'analysis-waterfall');
  await t.getByTestId('as-table').click();
  // the table replaces the chart on the next render: read its rows once they are there
  await expect(t.getByTestId('tile-table').locator('tbody tr').first()).toBeVisible();
  const rows = await t
    .getByTestId('tile-table')
    .locator('tbody tr')
    .evaluateAll((trs) =>
      trs.map((tr) => [
        tr.querySelector('th')!.textContent,
        tr.querySelectorAll('td')[1]!.textContent,
        Number(tr.querySelectorAll('td')[2]!.getAttribute('data-value')),
      ]),
    );
  await t.getByRole('button', { name: /^(Chart|グラフ|图)$/ }).click();
  return rows as [string, string, number][];
}

/** The drawn bars: per panel, the resolved fill and outline of each bar, left to right. */
async function drawnBars(page: Page) {
  const t = tile(page, 'analysis-waterfall');
  await expect(t.locator('.cl-chart[data-rendered]')).toBeAttached();
  return t.evaluate((el) => {
    const cs = getComputedStyle(document.documentElement);
    const v = (n: string) => cs.getPropertyValue(`--cl-${n}`).trim().toLowerCase();
    const marks = Object.fromEntries(
      ['cr', 'pr', 'sd', 'pd', 'ne'].map((k) => [v(`bor-${k}-mark`), k.toUpperCase()]),
    );
    // bars: the paths of the chart with a mark colour as fill or (NE, hollow) as stroke
    return [...el.querySelectorAll('.cl-chart svg path')]
      .map((p) => {
        const fill = (p.getAttribute('fill') ?? '').toLowerCase();
        const stroke = (p.getAttribute('stroke') ?? '').toLowerCase();
        const r = p.getBoundingClientRect();
        const kind = marks[fill] ?? (marks[stroke] === 'NE' ? 'NE' : null);
        return kind ? { kind, x: r.left + r.width / 2, y: r.top, h: r.height } : null;
      })
      .filter((x) => x !== null);
  });
}

test('one to one: every bar is a subject with a best change, its value and its colour (BOR and CBOR), the Python reference', async ({
  page,
}) => {
  test.setTimeout(90_000);
  const ref = JSON.parse(
    readFileSync(new URL('../scripts/reference/response-expected.json', import.meta.url), 'utf8'),
  ) as { waterfall: { bars: { pos: number; pchg: number; bor: string; cbor: string }[] } };
  const ids = preparedData().ids.filter((_, i) => preparedData().populations.get('ITT')![i]);
  let items = 0;
  for (const [param, q] of [
    ['BOR', ''],
    ['CBOR', '?cbor=1'],
  ] as const) {
    await page.goto(`/en/analysis/${q}`);
    await waitForData(page);
    const m = model(ITT, param);
    const table = await waterfallTable(page);
    // both ways: the same subjects, in the same order
    expect(table.map((r) => r[0])).toEqual(m.waterfall.map((s) => s.usubjid));
    expect(table.map((r) => r[0])).toEqual(ref.waterfall.bars.map((b) => ids[b.pos]));
    table.forEach(([, name, value], i) => {
      const b = ref.waterfall.bars[i]!;
      // the ADTR value itself, and the reference's own computation within 1e-9
      expect(value).toBe(m.waterfall[i]!.best);
      expect(Math.abs(value - b.pchg)).toBeLessThan(1e-9);
      const bor = param === 'BOR' ? b.bor : b.cbor;
      expect(name).toBe(
        {
          CR: 'Complete response',
          PR: 'Partial response',
          SD: 'Stable disease',
          PD: 'Progressive disease',
          NE: 'Not evaluable',
        }[bor],
      );
    });
    items += table.length * 3;
    // the drawn bars: as many as subjects, each panel's colours in the bars' order
    const drawn = await drawnBars(page);
    expect(drawn).toHaveLength(451);
    // every bar visible: at least 1 px tall (the 21 bars at 0% too)
    expect(drawn.filter((d) => d.h < 1)).toEqual([]);
    expect(m.waterfall.filter((s) => s.best === 0)).toHaveLength(21);
    // the two panels: the largest vertical gap between bar tops separates them
    const byY = [...drawn].sort((a, b) => a.y - b.y);
    let cut = 1;
    for (let i = 1; i < byY.length; i++)
      if (byY[i]!.y - byY[i - 1]!.y > byY[cut]!.y - byY[cut - 1]!.y) cut = i;
    const parts = [byY.slice(0, cut), byY.slice(cut)];
    for (const [k, arm] of ['KVR-3318 + Chemotherapy + Biologic', ARM_CTL].entries()) {
      const want = m.waterfall.filter((s) => s.arm === arm).map((s) => s.bor);
      const inPanel = parts[k]!.sort((a, b) => a.x - b.x).map((d) => d.kind);
      expect(inPanel, `${param} ${arm}`).toEqual(want);
      items += want.length;
    }
    // the identity with the stacked bar: per response, bars of that colour + those without a bar
    const r = engine<ResponseResult>(responseBody(param));
    for (const c of ['CR', 'PR', 'SD', 'PD', 'NE'] as const) {
      const total = r.rows.reduce((a, x) => a + x.counts[c], 0);
      expect(total).toBe(
        drawn.filter((d) => d.kind === c).length + m.noBar.filter((s) => s.bor === c).length,
      );
      items += 1;
    }
    // the patients without a bar, by reason: 14 without a measurement after baseline, 2 with
    // measurements only after progression or a new treatment
    const nobar = tile(page, 'analysis-waterfall').getByTestId('waterfall-nobar');
    await expect(nobar).toHaveAttribute('data-n', '16');
    await expect(nobar).toHaveAttribute('data-none', '14');
    await expect(nobar).toHaveAttribute('data-after', '2');
    await expect(nobar).toHaveText(
      '14 patients have no measurement after the baseline scan. 2 patients have measurements only after progression or a new treatment (in the spider plot). They are not in the chart.',
    );
  }
  console.log(`ONE-TO-ONE ${items} items`);
});

test('six groups: bars, lines, lanes and the empty states follow the current group', async ({
  page,
}) => {
  test.setTimeout(90_000);
  await page.goto('/en/analysis/');
  await waitForData(page);
  const groups: [string, unknown][] = [
    ['ras', RAS_WILD],
    ['ras-left', RAS_WILD_LEFT],
    ['one', ONE()],
    ['ne-only', NE_ONLY],
    ['nobody', NOBODY],
    ['all', ITT],
  ];
  for (const [label, g] of groups) {
    expect(await setGroup(page, g), label).toBe(true);
    const m = model(g, 'BOR');
    const n = m.info.size;
    await expect(page.getByTestId('group-current')).toHaveText(n.toLocaleString('en-US'));
    const wf = tile(page, 'analysis-waterfall');
    if (n === 0) {
      for (const id of ['analysis-waterfall', 'analysis-spider', 'analysis-swimmer'])
        await expect(tile(page, id).getByTestId('tile-empty'), label).toHaveText(
          'The current group has no patients, so there is nothing to draw.',
        );
      continue;
    }
    if (m.waterfall.length === 0)
      await expect(wf.getByTestId('tile-empty'), label).toContainText('no bar to draw');
    else {
      await expect(wf.getByTestId('waterfall-layer'), label).toHaveAttribute(
        'data-bars',
        String(m.waterfall.length),
      );
      expect(
        (await waterfallTable(page)).map((r) => r[0]),
        label,
      ).toEqual(m.waterfall.map((s) => s.usubjid));
    }
    if (m.noBar.length && m.waterfall.length)
      await expect(wf.getByTestId('waterfall-nobar')).toHaveAttribute(
        'data-n',
        String(m.noBar.length),
      );
    const sp = tile(page, 'analysis-spider');
    if (m.spider.length)
      await expect(sp.getByTestId('spider-layer'), label).toHaveAttribute(
        'data-lines',
        String(m.spider.length),
      );
    else await expect(sp.getByTestId('tile-empty'), label).toBeVisible();
    const responders = m.lanes.filter((l) => l.subject.bor === 'CR' || l.subject.bor === 'PR');
    const sw = tile(page, 'analysis-swimmer');
    if (responders.length)
      await expect(sw.getByTestId('timeline-count'), label).toHaveAttribute(
        'data-lanes',
        String(responders.length),
      );
    else await expect(sw.getByTestId('tile-empty'), label).toContainText('No responder');
  }
  // NE only: the difference of the rates is not estimable, with its reason
  await setGroup(page, NE_ONLY);
  const diff = tile(page, 'analysis-orr').getByTestId('orr-diff');
  await expect(diff).toContainText('Not estimable');
  await diff.getByTestId('orr-diff-why').click();
  await expect(page.getByTestId('orr-diff-why-text')).toContainText('no width');
  await page.keyboard.press('Escape');
});

test('linking: a keyboard step selects; the three charts read the same patient; Esc clears; Back is one step', async ({
  page,
}) => {
  await page.goto('/en/analysis/');
  await waitForData(page);
  const m = model(ITT, 'BOR');
  const layer = tile(page, 'analysis-waterfall').getByTestId('waterfall-layer');
  await expect(layer).toHaveAttribute('data-bars', '451');
  const before = await page.evaluate(() => history.length);
  await layer.focus();
  await page.keyboard.press('ArrowRight');
  const first = m.waterfall[0]!.usubjid;
  await expect(page).toHaveURL(new RegExp(`subj=${first}`));
  for (const c of ['waterfall', 'spider', 'swimmer'])
    await expect(page.getByTestId(`reading-${c}`)).toHaveAttribute('data-subject', first);
  await expect(tile(page, 'analysis-waterfall').getByTestId('waterfall-selected')).toHaveAttribute(
    'data-subject',
    first,
  );
  await expect(tile(page, 'analysis-spider').getByTestId('spider-selected')).toHaveAttribute(
    'data-subject',
    first,
  );
  // steps replace the entry: one new history entry for the first selection and the steps after
  for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowRight');
  await expect(page).toHaveURL(new RegExp(`subj=${m.waterfall[5]!.usubjid}`));
  await page.keyboard.press('End');
  const last = m.waterfall.at(-1)!.usubjid;
  await expect(page.getByTestId('reading-spider')).toHaveAttribute('data-subject', last);
  expect(await page.evaluate(() => history.length)).toBeLessThanOrEqual(before + 1);
  // the reading: arm, response, best change, duration of response, and the record link
  const r = page.getByTestId('reading-waterfall');
  await expect(r.getByTestId('reading-best')).toHaveAttribute(
    'data-value',
    String(m.waterfall.at(-1)!.best),
  );
  await expect(r.getByTestId('reading-record')).toHaveAttribute(
    'href',
    new RegExp(`subject=${last}`),
  );
  // the focus stays on the chart; Esc clears the selection and the address
  expect(await page.evaluate(() => document.activeElement?.getAttribute('data-testid'))).toBe(
    'waterfall-layer',
  );
  await page.keyboard.press('Escape');
  await expect(page).not.toHaveURL(/subj=/);
  await expect(page.getByTestId('reading-swimmer')).toHaveAttribute('data-state', 'prompt');
  expect(await page.evaluate(() => document.activeElement?.tagName)).not.toBe('BODY');
  await expect(page.getByTestId('analysis-live')).toHaveText('No patient selected.');
  // a click on a bar selects it (the ring of a selected bar is where the bar is)
  await page.keyboard.press('Home');
  const ring = (await tile(page, 'analysis-waterfall')
    .getByTestId('waterfall-selected')
    .boundingBox())!;
  await page.keyboard.press('Escape');
  await page.mouse.click(ring.x + ring.width / 2, ring.y + ring.height / 2);
  await expect(page.getByTestId('reading-waterfall')).toHaveAttribute('data-subject', first);
  // the swimmer: a click on a lane, and the arrows there
  const lane = tile(page, 'analysis-swimmer').locator('[data-subject]').nth(2);
  const id = await lane.getAttribute('data-subject');
  await lane.click();
  await expect(page.getByTestId('reading-waterfall')).toHaveAttribute('data-subject', id!);
  await page.keyboard.press('ArrowDown');
  await expect(page.getByTestId('reading-spider')).not.toHaveAttribute('data-subject', id!);
});

test('not in this chart: the reason, never a silent missing highlight; the address and the group', async ({
  page,
}) => {
  const m = model(ITT, 'BOR');
  // a patient with measurements only after the window: in the spider, not in the waterfall
  const after = m.spider.find((l) => l.subject.best === null)!.subject.usubjid;
  // a non-responder: not in the swimmer until "All patients"
  const ras = model(RAS_WILD_LEFT, 'BOR').info;
  const sd = m.waterfall.find((s) => s.bor === 'SD' && !ras.has(s.usubjid))!.usubjid;
  // a patient without any measurement after baseline
  const none = m.noBar.find((s) => !m.spider.some((l) => l.subject.usubjid === s.usubjid))!.usubjid;
  await page.goto(`/en/analysis/?subj=${after}`);
  await waitForData(page);
  await expect(page.getByTestId('reading-waterfall')).toHaveAttribute('data-absent', 'afterWindow');
  await expect(page.getByTestId('reading-spider')).toHaveAttribute('data-state', 'selected');
  await page.goto(`/en/analysis/?subj=${sd}`);
  await waitForData(page);
  const sw = page.getByTestId('reading-swimmer');
  await expect(sw).toHaveAttribute('data-absent', 'notResponder');
  await expect(sw.getByTestId('reading-absent')).toContainText('All patients');
  await page.getByTestId('swimmer-all').check();
  await expect(sw).toHaveAttribute('data-state', 'selected');
  await expect(tile(page, 'analysis-swimmer').locator('[aria-current=true]')).toHaveAttribute(
    'data-subject',
    sd,
  );
  await page.goto(`/en/analysis/?subj=${none}`);
  await waitForData(page);
  await expect(page.getByTestId('reading-waterfall')).toHaveAttribute('data-absent', 'noBaseline');
  await expect(page.getByTestId('reading-spider')).toHaveAttribute('data-absent', 'noBaseline');
  // an id that is no patient, or not one of the group: no selection, the address as written
  for (const q of ['subj=NOBODY-1', `subj=${sd}&x=1`]) {
    await page.goto(`/en/analysis/?${q}`);
    await waitForData(page);
    if (q.startsWith('subj=NOBODY'))
      await expect(page.getByTestId('reading-waterfall')).toHaveAttribute('data-state', 'prompt');
    expect(new URL(page.url()).search).toBe(`?${q}`);
  }
  // the group changes and the selected patient leaves it: no selection, said once
  await page.goto(`/en/analysis/?subj=${sd}`);
  await waitForData(page);
  await expect(page.getByTestId('reading-waterfall')).toHaveAttribute('data-subject', sd);
  expect(await setGroup(page, RAS_WILD_LEFT)).toBe(true);
  await expect(page.getByTestId('reading-waterfall')).toHaveAttribute('data-state', 'prompt');
  await expect(page.getByTestId('analysis-live')).toContainText(`${sd} is not in the new group`);
  // and out of the address, without a new history entry; back to all patients: still none
  await expect(page).not.toHaveURL(/subj=/);
  expect(await setGroup(page, ITT)).toBe(true);
  await expect(page.getByTestId('group-current')).toHaveText('467');
  await expect(page.getByTestId('reading-waterfall')).toHaveAttribute('data-state', 'prompt');
});

test('opened with an address: the selection and the confirmed colours from the first drawing', async ({
  page,
}) => {
  const m = model(ITT, 'CBOR');
  const u = m.waterfall[10]!.usubjid;
  await page.addInitScript(() => {
    const seen = ((window as unknown as { __seen: string[] }).__seen = [] as string[]);
    const look = () => {
      const r = document.querySelector('[data-testid=reading-waterfall]');
      const t = document.querySelector('[data-testid=view-analysis-waterfall] .cl-panel__title');
      if (r) seen.push(`${r.getAttribute('data-state')} ${t?.textContent}`);
      requestAnimationFrame(look);
    };
    new MutationObserver(look).observe(document, { subtree: true, childList: true });
    requestAnimationFrame(look);
  });
  await page.goto(`/en/analysis/?cbor=1&subj=${u}`);
  await waitForData(page);
  await expect(page.getByTestId('reading-waterfall')).toHaveAttribute('data-subject', u);
  const seen = await page.evaluate(() => (window as unknown as { __seen: string[] }).__seen);
  expect(seen.length).toBeGreaterThan(2);
  expect(new Set(seen)).toEqual(
    new Set(['selected Best change in tumour size (confirmed responses)']),
  );
});

test('the Inspector says the three charts are drawn from the data, with nothing to run', async ({
  page,
}) => {
  await page.goto('/en/analysis/');
  await waitForData(page);
  const t = tile(page, 'analysis-waterfall');
  await t.hover();
  await t.getByTestId('tile-inspect').click();
  const drawer = page.getByRole('region', { name: 'Inspector' });
  await expect(drawer.getByTestId('inspector-data')).toContainText('no engine request');
  await expect(drawer.getByTestId('inspector-data-rows')).toHaveText('451 patients drawn');
  await expect(drawer.getByTestId('request-editor')).toHaveCount(0);
  await expect(drawer.getByTestId('request-run')).toHaveCount(0);
  await t.getByTestId('tile-method').click();
  await expect(page.locator('[data-testid=method-popover][data-state=open]')).toContainText(
    '467 patients in the current group',
  );
});

test('three languages: titles, the panels and the reading in words (ja, zh)', async ({ page }) => {
  const m = model(ITT, 'BOR');
  const u = m.waterfall[0]!.usubjid;
  const want = {
    ja: ['腫瘍径の最大変化', 'KVR-3318 群 · 228 名', '最良効果：'],
    zh: ['肿瘤大小的最大变化', 'KVR-3318 组 · 228 例', '最佳疗效：'],
  } as const;
  for (const l of ['ja', 'zh'] as const) {
    await page.goto(`/${l}/analysis/?subj=${u}`);
    await waitForData(page);
    const t = tile(page, 'analysis-waterfall');
    await expect(t.locator('h3')).toHaveText(want[l][0]);
    await expect(t.locator('.cl-chart text').filter({ hasText: want[l][1] })).toHaveCount(1);
    await expect(page.getByTestId('reading-waterfall')).toContainText(want[l][2]);
    await expect(page.getByTestId('reading-waterfall').getByTestId('reading-best')).toContainText(
      `${m.waterfall[0]!.best! > 0 ? '+' : '−'}${Math.abs(m.waterfall[0]!.best!).toFixed(1)}%`,
    );
  }
});

test('spider and swimmer tables against the Python reference (BOR and CBOR)', async ({ page }) => {
  test.setTimeout(90_000);
  const ref = JSON.parse(
    readFileSync(new URL('../scripts/reference/response-expected.json', import.meta.url), 'utf8'),
  ) as {
    spider: { pos: number; points: number; last: [number, number]; min: number }[];
    swimmer: Record<
      'BOR' | 'CBOR',
      { pos: number; end: number; pd: number | null; response: number | null }[]
    >;
  };
  const P = preparedData();
  const ids = P.ids.filter((_, i) => P.populations.get('ITT')![i]);
  const rowsOf = async (id: string) => {
    const t = tile(page, id);
    await t.getByTestId('as-table').click();
    await expect(t.getByTestId('tile-table').locator('tbody tr').first()).toBeVisible();
    const rows = await t
      .getByTestId('tile-table')
      .locator('tbody tr')
      .evaluateAll((trs) =>
        trs.map((tr) => [
          tr.querySelector('th')!.textContent ?? '',
          ...[...tr.querySelectorAll('td')].map((td) =>
            td.hasAttribute('data-value') ? Number(td.getAttribute('data-value')) : null,
          ),
        ]),
      );
    await t.getByRole('button', { name: /^(Chart|グラフ|图)$/ }).click();
    return rows as [string, ...(number | null)[]][];
  };
  let items = 0;
  for (const [param, q] of [
    ['BOR', ''],
    ['CBOR', '?cbor=1'],
  ] as const) {
    await page.goto(`/en/analysis/${q}`);
    await waitForData(page);
    // spider: every line's number of scans, last and lowest change
    const sp = await rowsOf('analysis-spider');
    expect(sp).toHaveLength(ref.spider.length);
    for (const [u, , , n, last, low] of sp) {
      const e = ref.spider.find((x) => ids[x.pos] === u)!;
      expect(n, u).toBe(e.points - 1);
      expect(Math.abs(last! - e.last[1])).toBeLessThan(1e-9);
      expect(Math.abs(low! - e.min)).toBeLessThan(1e-9);
      items += 3;
    }
    // swimmer: the responders by default, then every patient
    for (const all of [false, true]) {
      if (all) await page.getByTestId('swimmer-all').check();
      const sw = await rowsOf('analysis-swimmer');
      const want = ref.swimmer[param].filter(
        (x) => all || x.response !== null || sw.some((r) => r[0] === ids[x.pos]),
      );
      expect(sw.length, `${param} all=${all}`).toBe(
        all ? 467 : want.filter((x) => x.response !== null).length,
      );
      for (const [u, , , resp, pd, end] of sw) {
        const e = ref.swimmer[param].find((x) => ids[x.pos] === u)!;
        expect([resp, pd, end], u).toEqual([e.response, e.pd, e.end]);
        items += 3;
      }
    }
  }
  console.log(`SPIDER-SWIMMER ${items} items`);
});

test('the reading opens the patient record on the data page; the swimmer floats no hover text', async ({
  page,
}) => {
  const m = model(ITT, 'BOR');
  const u = m.waterfall.find((s) => s.bor === 'PR')!.usubjid;
  await page.goto(`/en/analysis/?subj=${u}`);
  await waitForData(page);
  // the swimmer: a hover and an arrow step show no floating text (the reading is under the list)
  const list = tile(page, 'analysis-swimmer').getByTestId('timeline-list');
  await list.locator('[data-subject]').first().hover();
  await expect(page.getByTestId('timeline-tip')).toHaveCount(0);
  await list.focus();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByTestId('timeline-tip')).toHaveCount(0);
  await expect(page.getByTestId('reading-swimmer')).toHaveAttribute('data-state', 'selected');
  const sel = await page.getByTestId('reading-swimmer').getAttribute('data-subject');
  await page.getByTestId('reading-waterfall').getByTestId('reading-record').click();
  await page.waitForURL(/\/en\/data\//);
  await expect(page.getByTestId('subject-panel')).toHaveAttribute('data-subject', sel!);
});

test('the duration of response: responders only (BOR / CBOR), days under a month, censoring said', async ({
  page,
}) => {
  const bor = model(ITT, 'BOR');
  const cbor = model(ITT, 'CBOR');
  // a responder under BOR, not under CBOR, with a censored duration under a month
  const short = bor.waterfall.find(
    (s) =>
      s.dor?.censored &&
      s.dor.days < 30 &&
      (s.bor === 'PR' || s.bor === 'CR') &&
      !['CR', 'PR'].includes(cbor.info.get(s.usubjid)!.bor!),
  )!;
  // a responder with a duration ended by progression or death, over a month
  const long = bor.waterfall.find((s) => s.dor && !s.dor.censored && s.dor.days > 61)!;
  await page.goto(`/en/analysis/?subj=${short.usubjid}`);
  await waitForData(page);
  const dor = page.getByTestId('reading-waterfall').getByTestId('reading-dor');
  await expect(dor).toHaveText(
    `Response lasted: at least ${short.dor!.days} ${short.dor!.days === 1 ? 'day' : 'days'} (censored)`,
  );
  await expect(dor).toHaveAttribute('data-censored', 'true');
  await page.goto(`/en/analysis/?cbor=1&subj=${short.usubjid}`);
  await waitForData(page);
  await expect(dor).toHaveText('Response lasted: – (not a confirmed response)');
  await page.goto(`/en/analysis/?subj=${long.usubjid}`);
  await waitForData(page);
  await expect(dor).toHaveText(`Response lasted: ${(long.dor!.days / 30.4375).toFixed(1)} months`);
  await expect(dor).toHaveAttribute('data-censored', 'false');
});

test('the swimmer legend names the arms in the language (ja, zh), never the stored value', async ({
  page,
}) => {
  for (const [l, arms] of [
    ['ja', ['KVR-3318 群', '対照群']],
    ['zh', ['KVR-3318 组', '对照组']],
  ] as const) {
    await page.goto(`/${l}/analysis/`);
    await waitForData(page);
    const legend = tile(page, 'analysis-swimmer').getByTestId('timeline-legend');
    await expect(legend.locator('li[data-kind=trt]')).toHaveCount(2);
    const text = await legend.textContent();
    for (const a of arms) expect(text, l).toContain(a);
    expect(text, l).not.toMatch(/Chemotherapy|Biologic|\+ /);
  }
});

test.describe('the swimmer code fails to load', () => {
  test.use({ allowConsoleErrors: true });
  test('a sentence and Try again in the tile; the other charts work; the retry loads', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    // the chunk that holds the timeline list fails (found by its content), until undone
    let fail = true;
    let failed = 0;
    await page.route('**/_next/static/chunks/**', async (route) => {
      const res = await route.fetch();
      const body = await res.text();
      if (fail && body.includes('timeline-list')) {
        failed++;
        return route.abort('connectionreset');
      }
      return route.fulfill({ response: res, body });
    });
    await page.goto('/en/analysis/');
    await waitForData(page);
    const t = tile(page, 'analysis-swimmer');
    await expect(t.getByTestId('swimmer-failed')).toBeVisible({ timeout: 30_000 });
    await expect(t.getByTestId('swimmer-failed')).toHaveAttribute('role', 'alert');
    expect(failed).toBeGreaterThan(0);
    // the waterfall and the spider are drawn and select as before
    await expect(tile(page, 'analysis-waterfall').getByTestId('waterfall-layer')).toHaveAttribute(
      'data-bars',
      '451',
    );
    fail = false;
    await t.getByTestId('swimmer-failed-retry').click();
    await expect(t.getByTestId('timeline-list')).toBeVisible();
    await expect(t.getByTestId('swimmer-failed')).toHaveCount(0);
    expect(errors).toEqual([]);
  });
});

test('under confirmed responses the three charts say so in their titles (D40), three languages', async ({
  page,
}) => {
  const want = {
    en: [
      'Best change in tumour size (confirmed responses)',
      'Tumour size over time (confirmed responses)',
      'Course of the responders (confirmed responses)',
    ],
    ja: ['腫瘍径の最大変化（確定奏効）', '腫瘍径の推移（確定奏効）', '奏効例の経過（確定奏効）'],
    zh: [
      '肿瘤大小的最大变化（已确认缓解）',
      '肿瘤大小随时间的变化（已确认缓解）',
      '缓解者的病程（已确认缓解）',
    ],
  } as const;
  for (const l of ['en', 'ja', 'zh'] as const) {
    await page.goto(`/${l}/analysis/?cbor=1`);
    await waitForData(page);
    for (const [i, id] of ['analysis-waterfall', 'analysis-spider', 'analysis-swimmer'].entries())
      await expect(tile(page, id).locator('h3'), `${l} ${id}`).toHaveText(want[l][i]!);
  }
  // unconfirmed: no such words
  await page.goto('/en/analysis/');
  await waitForData(page);
  await expect(tile(page, 'analysis-spider').locator('h3')).toHaveText('Tumour size over time');
});
