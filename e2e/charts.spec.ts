import type { Locator, Page } from '@playwright/test';
import type { AggregateResult, FlowResult } from '../src/engine/aggregate/index.ts';
import type {
  ForestResult,
  KmResult,
  ResponseResult,
  TteResult,
} from '../src/engine/analysis/index.ts';
import {
  AGE_BINS,
  ARM_BY_BOR,
  ENROLMENT,
  FOREST,
  kmRequest,
  RESPONSE,
  SUBSEQUENT,
  tteRequest,
} from '../src/ui/pages/requests.ts';
import { engine, ITT, RAS_WILD_LEFT } from './engine';
import {
  chartOf,
  expect,
  int,
  openPick,
  switchLanguage,
  test,
  tile,
  waitForData,
} from './fixtures';

/** Charts, tiles and the Inspector on the Charts and Analysis pages. */

const renders = async (page: Page, id: string) =>
  Number((await chartOf(page, id).getAttribute('data-rendered')) ?? 0);
async function drawn(page: Page, id: string, after = 0) {
  await expect.poll(() => renders(page, id), { timeout: 30_000 }).toBeGreaterThan(after);
}
/** Every number of a tile's table view, in reading order. */
async function tableNumbers(page: Page, id: string): Promise<number[]> {
  const t = tile(page, id);
  await t.getByTestId('as-table').click();
  const cells = t.getByTestId('tile-table').locator('td[data-value]');
  await expect(cells.first()).toBeVisible();
  const values = await cells.evaluateAll((tds) =>
    tds.map((td) => Number(td.getAttribute('data-value'))),
  );
  await t.getByRole('button', { name: /^(Chart|グラフ|图)$/ }).click();
  return values;
}
/** Every share written next to a count in a tile's table view. */
async function tableShares(page: Page, id: string): Promise<(number | null)[]> {
  const t = tile(page, id);
  await t.getByTestId('as-table').click();
  const shares = await t
    .getByTestId('tile-table')
    .locator('td[data-share]')
    .evaluateAll((tds) =>
      tds.map((td) => {
        const v = td.getAttribute('data-share');
        return v === 'null' ? null : Number(v);
      }),
    );
  await t.getByRole('button', { name: /^(Chart|グラフ|图)$/ }).click();
  return shares;
}
/** Every interval of a tile's table view: its two ends as the engine gave them. */
async function tableRanges(page: Page, id: string): Promise<(number | null)[][]> {
  const t = tile(page, id);
  await t.getByTestId('as-table').click();
  const ranges = await t
    .getByTestId('tile-table')
    .locator('td[data-lo]')
    .evaluateAll((tds) =>
      tds.map((td) =>
        ['data-lo', 'data-hi'].map((a) => {
          const v = td.getAttribute(a);
          return v === 'null' || v === null ? null : Number(v);
        }),
      ),
    );
  await t.getByRole('button', { name: /^(Chart|グラフ|图)$/ }).click();
  return ranges;
}
const legend = (t: Locator) => t.locator('.cl-legend li');

/** The numbers each default view's table must show, read from the engine's result. */
function expected(group: unknown) {
  const agg = (body: Record<string, unknown>) => {
    const r = engine<AggregateResult>(body, group);
    const two = r.dims.length === 2;
    return r.dims[0]!.buckets.flatMap((b) => [
      ...(two
        ? r.dims[1]!.buckets.map(
            (c) => r.cells.find((x) => x.key[0] === b.key && x.key[1] === c.key)!.value as number,
          )
        : []),
      b.value as number,
    ]);
  };
  const km = engine<KmResult>(kmRequest('PFS'), group);
  const tte = engine<TteResult>(tteRequest('PFS'), group);
  const forest = engine<ForestResult>(FOREST, group);
  const resp = engine<ResponseResult>(RESPONSE, group);
  const flow = engine<FlowResult>(SUBSEQUENT, group);
  const anyMissing = resp.rows.some((r) => r.counts.missing > 0);
  return {
    count: km.group.count,
    'charts-arm-bor': agg(ARM_BY_BOR),
    'charts-age': agg(AGE_BINS),
    'charts-enrolment': agg(ENROLMENT),
    'analysis-km': km.curves.flatMap((c) => [
      c.n,
      c.events,
      ...(c.median.t === null ? [] : [c.median.t]),
      ...c.atRisk.map((a) => a.n),
    ]),
    'analysis-tte': [
      ...tte.arms.flatMap((a) => [a.n, a.events, ...(a.median.t === null ? [] : [a.median.t])]),
      ...(tte.hr?.estimate == null ? [] : [tte.hr.estimate]),
      ...(tte.logRank?.p == null ? [] : [tte.logRank.p]),
    ],
    'analysis-forest': [forest.overall!, ...forest.rows.filter((r) => r.n > 0)].flatMap((r) => [
      r.n,
      ...r.arms.map((a) => a.events),
      ...(r.status === 'ok' ? [r.hr!] : []),
    ]),
    // the counts table: a column per arm; rows CR..NE (and no response), n, ORR
    'analysis-response': [
      ...(
        [
          'CR',
          'PR',
          'SD',
          'PD',
          'NE',
          ...(anyMissing ? ['missing'] : []),
        ] as (keyof ResponseResult['rows'][number]['counts'])[]
      ).flatMap((c) => resp.rows.map((r) => r.counts[c])),
      ...resp.rows.map((r) => r.n),
      ...resp.rows.flatMap((r) => (r.orr.estimate === null ? [] : [r.orr.estimate])),
    ],
    'analysis-flow': [...flow.nodes.map((n) => n.subjects), ...flow.links.map((l) => l.subjects)],
    // each count's share of its arm: count / the arm's n
    shares: (
      [
        'CR',
        'PR',
        'SD',
        'PD',
        'NE',
        ...(anyMissing ? ['missing'] : []),
      ] as (keyof ResponseResult['rows'][number]['counts'])[]
    ).flatMap((c) => resp.rows.map((r) => (r.n > 0 ? r.counts[c] / r.n : null))),
    ranges: {
      'analysis-km': km.curves.map((c) => [c.median.lower, c.median.upper]),
      'analysis-tte': [
        ...tte.arms.map((a) => [a.median.lower, a.median.upper]),
        ...(tte.hr?.estimate == null ? [] : [[tte.hr.lower, tte.hr.upper]]),
      ],
      'analysis-forest': [forest.overall!, ...forest.rows.filter((r) => r.n > 0)]
        .filter((r) => r.status === 'ok')
        .map((r) => [r.lower, r.upper]),
      'analysis-response': resp.rows.map((r) => [r.orr.lower, r.orr.upper]),
    } as Record<string, (number | null)[][]>,
  } as const;
}
const CHART_VIEWS = ['charts-arm-bor', 'charts-age', 'charts-enrolment'] as const;
const ANALYSIS_VIEWS = [
  'analysis-km',
  'analysis-tte',
  'analysis-forest',
  'analysis-response',
  'analysis-flow',
] as const;

test.describe('numbers: every table view equals the engine', () => {
  test('all patients, then a smaller group (RAS wild-type, left-sided) @smoke', async ({
    page,
  }) => {
    let compared = 0;
    for (const [group, label] of [
      [ITT, 'all'],
      [RAS_WILD_LEFT, 'ras-left'],
    ] as const) {
      const want = expected(group);
      await page.goto('/en/charts/');
      await waitForData(page);
      if (label !== 'all') {
        expect(
          await page.evaluate(
            (g) =>
              (
                window as unknown as { cancerlens: { group: { set: (x: unknown) => boolean } } }
              ).cancerlens.group.set(g),
            group,
          ),
        ).toBe(true);
        await expect(page.getByTestId('group-current')).toHaveText(String(want.count));
      }
      for (const id of CHART_VIEWS) {
        const got = await tableNumbers(page, id);
        expect(got, `${label} ${id}`).toEqual(want[id]);
        compared += got.length;
      }
      await page
        .getByRole('navigation', { name: 'Modules' })
        .getByRole('link', { name: 'Analysis' })
        .click();
      await page.waitForURL('**/en/analysis/');
      for (const id of ANALYSIS_VIEWS) {
        const got = await tableNumbers(page, id);
        expect(got.length, `${label} ${id}`).toBe(want[id].length);
        for (const [i, v] of got.entries())
          expect(v, `${label} ${id} [${i}]`).toBeCloseTo(want[id][i]!, 12);
        compared += got.length;
        if (id === 'analysis-response') {
          const shares = await tableShares(page, id);
          expect(shares.length, `${label} shares`).toBe(want.shares.length);
          shares.forEach((v, i) =>
            want.shares[i] === null
              ? expect(v).toBeNull()
              : expect(v, `${label} share [${i}]`).toBeCloseTo(want.shares[i]!, 12),
          );
          compared += shares.length;
        }
        if (want.ranges[id]) {
          const ranges = await tableRanges(page, id);
          expect(ranges.length, `${label} ${id} intervals`).toBe(want.ranges[id].length);
          // the same ends (exp() may differ in the last bit between the browser and Node)
          ranges.forEach((r, i) =>
            r.forEach((v, k) => {
              const w = want.ranges[id]![i]![k]!;
              if (w === null || v === null) expect(v, `${label} ${id} [${i}]`).toBe(w);
              else expect(v, `${label} ${id} [${i}]`).toBeCloseTo(w, 12);
            }),
          );
          compared += ranges.length * 2;
        }
      }
      // every view counts the same patients: the badge, and the n in each method popover
      const n = int(await page.getByTestId('group-current').textContent());
      expect(n).toBe(want.count);
      for (const id of ANALYSIS_VIEWS) {
        await tile(page, id).getByTestId('tile-method').click();
        await expect(page.locator('[data-testid=method-popover][data-state=open]')).toContainText(
          `${n.toLocaleString('en-US')} patients in the current group`,
        );
        await page.keyboard.press('Escape');
      }
      if (label === 'all') expect(want.count).toBe(467);
      else expect(want.count).toBe(222);
    }
    console.log(`RECONCILED ${compared} numbers`);
    expect(compared).toBeGreaterThan(400);
  });
});

test('a tile does not link to the page it is on', async ({ page }) => {
  for (const p of ['charts', 'analysis']) {
    await page.goto(`/en/${p}/`);
    await waitForData(page);
    await expect(page.locator('[data-testid^="view-"]').first()).toBeVisible();
    await expect(page.locator('[data-testid^="view-"] .cl-dest')).toHaveCount(0);
  }
});

test('the charts draw once and stay still (no render loop)', async ({ page }) => {
  await page.goto('/en/analysis/');
  await waitForData(page);
  for (const id of ['analysis-km', 'analysis-forest', 'analysis-flow', 'analysis-response'])
    await drawn(page, id);
  const before = await Promise.all(
    ANALYSIS_VIEWS.filter((v) => v !== 'analysis-tte').map((id) => renders(page, id)),
  );
  await page.waitForTimeout(1000);
  const after = await Promise.all(
    ANALYSIS_VIEWS.filter((v) => v !== 'analysis-tte').map((id) => renders(page, id)),
  );
  expect(after).toEqual(before);
});

test.describe('languages', () => {
  test('axis titles, legends and category names follow the language; no new data', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      const W = window.Worker;
      const w = window as unknown as { __workers: number };
      w.__workers = 0;
      window.Worker = class extends W {
        constructor(...a: ConstructorParameters<typeof Worker>) {
          super(...a);
          w.__workers += 1;
        }
      };
    });
    await page.goto('/en/charts/');
    await waitForData(page);
    const want = {
      en: {
        link: 'EN',
        axis: 'Treatment arm',
        arms: ['KVR-3318', 'Control'],
        cr: 'Complete response',
      },
      ja: { link: '日本語', axis: '治療群', arms: ['KVR-3318 群', '対照群'], cr: '完全奏効' },
      zh: { link: '中文', axis: '治疗组', arms: ['KVR-3318 组', '对照组'], cr: '完全缓解' },
    } as const;
    for (const l of ['en', 'ja', 'zh', 'en'] as const) {
      if (l !== 'en' || page.url().includes('/ja/') || page.url().includes('/zh/')) {
        await switchLanguage(page, want[l].link);
        await page.waitForURL(`**/${l}/charts/`);
      }
      const t = tile(page, 'charts-arm-bor');
      await drawn(page, 'charts-arm-bor');
      await expect(
        chartOf(page, 'charts-arm-bor').locator('text', { hasText: want[l].axis }),
      ).toHaveCount(1);
      await expect(legend(t).first()).toHaveText(want[l].cr);
      await t.getByTestId('as-table').click();
      await expect(t.getByTestId('tile-table').locator('tbody th')).toHaveText([...want[l].arms]);
      await expect(t.getByTestId('tile-table').locator('thead th').nth(1)).toHaveText(want[l].cr);
    }
    expect(await page.evaluate(() => (window as unknown as { __workers: number }).__workers)).toBe(
      1,
    );
  });
});

async function openRequest(page: Page, id: string) {
  await tile(page, id).hover();
  await tile(page, id).getByTestId('tile-inspect').click();
  const drawer = page.getByRole('region', { name: 'Inspector' });
  await expect(drawer.getByTestId('request-editor')).toBeVisible();
  await expect(drawer.getByTestId('tab-request')).toBeFocused();
  return drawer;
}
async function runText(drawer: Locator, text: string) {
  await drawer.getByTestId('request-editor').fill(text);
  await drawer.getByTestId('request-run').click();
}

test.describe('Inspector: edit the request and run it again', () => {
  test('second dimension BOR -> SEX: legend, totals and the Modified mark; restore @smoke', async ({
    page,
  }) => {
    await page.goto('/en/charts/');
    await waitForData(page);
    const id = 'charts-arm-bor';
    const t = tile(page, id);
    await drawn(page, id);
    await expect(legend(t)).toHaveText([
      'Complete response',
      'Partial response',
      'Stable disease',
      'Progressive disease',
      'Not evaluable',
    ]);
    const drawer = await openRequest(page, id);
    const n0 = await renders(page, id);
    await runText(
      drawer,
      JSON.stringify({
        ...ARM_BY_BOR,
        by: [{ field: 'ADSL.TRT01P', missing: false }, { field: 'ADSL.SEX' }],
      }),
    );
    await drawn(page, id, n0);
    await expect(legend(t)).toHaveText(['Female', 'Male']);
    await expect(t.getByTestId('modified')).toBeVisible();
    const got = await tableNumbers(page, id);
    const sex = engine<AggregateResult>({
      ...ARM_BY_BOR,
      by: [{ field: 'ADSL.TRT01P', missing: false }, { field: 'ADSL.SEX' }],
    });
    // rows: F, M, missing, arm total -> the arm totals add up to the group
    const totals = got.filter(
      (_, i) => i % (sex.dims[1]!.buckets.length + 1) === sex.dims[1]!.buckets.length,
    );
    expect(totals.reduce((a, b) => a + b, 0)).toBe(467);
    await drawer.getByTestId('request-restore').click();
    await expect(t.getByTestId('modified')).toHaveCount(0);
    await expect(legend(t).first()).toHaveText('Complete response');
    expect(JSON.parse(await drawer.getByTestId('request-editor').inputValue())).toEqual(ARM_BY_BOR);
  });

  test('an invalid request: the engine code and path, the chart unchanged @smoke', async ({
    page,
  }) => {
    await page.goto('/en/charts/');
    await waitForData(page);
    const id = 'charts-arm-bor';
    await drawn(page, id);
    const drawer = await openRequest(page, id);
    const n0 = await renders(page, id);
    await runText(
      drawer,
      JSON.stringify({ ...ARM_BY_BOR, by: [{ field: 'ADSL.TRT01P' }, { field: 'ADSL.NOPE' }] }),
    );
    await expect(drawer.getByTestId('request-error').first()).toContainText('UNKNOWN_FIELD');
    await expect(drawer.getByTestId('request-error').first()).toContainText('by[1].field');
    await expect(tile(page, id).getByTestId('modified')).toHaveCount(0);
    await page.waitForTimeout(300);
    expect(await renders(page, id)).toBe(n0);
    await expect(legend(tile(page, id)).first()).toHaveText('Complete response');
  });

  test('the group cannot be edited: a pasted group is ignored, the current group counts', async ({
    page,
  }) => {
    await page.goto('/en/charts/');
    await waitForData(page);
    const id = 'charts-arm-bor';
    const drawer = await openRequest(page, id);
    await expect(drawer.getByTestId('request-group')).toContainText('"population": "ITT"');
    await runText(drawer, JSON.stringify({ ...ARM_BY_BOR, group: RAS_WILD_LEFT }));
    await expect(drawer.getByText('The group written in the request was ignored')).toBeVisible();
    const got = await tableNumbers(page, id);
    expect(got).toEqual(expected(ITT)['charts-arm-bor']);
    // and when the site's group changes, the edited view follows it
    await page.evaluate(
      (g) =>
        (
          window as unknown as { cancerlens: { group: { set: (x: unknown) => boolean } } }
        ).cancerlens.group.set(g),
      RAS_WILD_LEFT,
    );
    await expect(drawer.getByTestId('request-group')).toContainText('RASSTAT');
    expect(await tableNumbers(page, id)).toEqual(expected(RAS_WILD_LEFT)['charts-arm-bor']);
  });

  test('a request of another type: the tile says so and shows the table', async ({ page }) => {
    await page.goto('/en/charts/');
    await waitForData(page);
    const drawer = await openRequest(page, 'charts-age');
    await runText(drawer, JSON.stringify(kmRequest('PFS')));
    const t = tile(page, 'charts-age');
    await expect(t.getByTestId('tile-wrong')).toBeVisible();
    await expect(t.getByTestId('tile-table').locator('tbody tr')).toHaveCount(2);
  });

  test('anything can be pasted: each answer comes within 50 ms, nothing hangs', async ({
    page,
  }) => {
    await page.goto('/en/charts/');
    await waitForData(page);
    const drawer = await openRequest(page, 'charts-arm-bor');
    const cases = [
      'x'.repeat(2_000_000),
      '{not json',
      `${'['.repeat(50_000)}${']'.repeat(50_000)}`,
      JSON.stringify({ v: 1, type: 'pie-chart' }),
      `{"v":1,"type":"aggregate","source":"ADSL","by":[],"metric":{"count":"subjects"},"where":${'{"not":'.repeat(3000)}{}${'}'.repeat(3000)}}`,
      '[]',
    ];
    for (const text of cases) {
      const ms = await page.evaluate(async (value) => {
        const errors = () =>
          document.querySelector('[data-testid=request-errors]')?.textContent ?? '';
        const before = errors();
        const ta = document.querySelector<HTMLTextAreaElement>('[data-testid=request-editor]')!;
        const t0 = performance.now();
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(
          ta,
          value,
        );
        ta.dispatchEvent(new Event('input', { bubbles: true }));
        document.querySelector<HTMLButtonElement>('[data-testid=request-run]')!.click();
        return new Promise<number>((resolve) => {
          const check = () => {
            const now = errors();
            if (now && now !== before) resolve(performance.now() - t0);
            else requestAnimationFrame(check);
          };
          check();
        });
      }, text);
      expect(ms, text.slice(0, 30)).toBeLessThan(50);
    }
    // many buckets: valid, but the engine's limit stops it at run time
    await runText(
      drawer,
      JSON.stringify({ ...ARM_BY_BOR, by: [{ field: 'ADSL.AGE', bins: { width: 0.01 } }] }),
    );
    // the tile says it in words (a limit of the data, not an error of the request)
    await expect(tile(page, 'charts-arm-bor').getByTestId('tile-limit')).toContainText(
      'too many bins or categories',
    );
    // and under the editor, where the request was written, with the engine's code
    await expect(drawer.getByTestId('run-errors')).toContainText('TOO_MANY_BUCKETS');
    await drawer.getByTestId('request-restore').click();
    await expect(tile(page, 'charts-arm-bor').getByTestId('modified')).toHaveCount(0);
  });

  test('four tabs: result, performance and lineage of the selected view', async ({ page }) => {
    await page.goto('/en/analysis/');
    await waitForData(page);
    await drawn(page, 'analysis-km');
    const drawer = await openRequest(page, 'analysis-km');
    await page.keyboard.press('ArrowRight');
    await expect(drawer.getByTestId('tab-result')).toHaveAttribute('data-state', 'active');
    // one sentence by the type of the result (D58 ④): population, N, events, dataset
    await expect(drawer.getByTestId('result-key')).toHaveText(
      'Randomized patients (intention-to-treat, ITT): 467 subjects · 289 events (131 | 158) · dataset ADTTE (PFS)',
    );
    await expect(drawer.getByTestId('result-json')).toContainText('curves');
    await drawer.getByTestId('tab-performance').click();
    const perf = drawer.getByTestId('perf-table');
    for (const s of ['validate', 'compute', 'convert', 'draw'])
      await expect(perf.locator(`tr[data-stage=${s}] td`)).toHaveText(/^\d+\.\d$/);
    await drawer.getByTestId('tab-lineage').click();
    const lin = drawer.getByTestId('lineage');
    await expect(lin).toContainText('ADSL.TRT01P');
    await expect(lin).toContainText('DM.ARM');
    await expect(lin).toContainText('Progression-Free Survival');
    await expect(lin.locator('[data-note=noSource]').first()).toBeVisible();
    await expect(lin.getByRole('link', { name: 'Data' }).first()).toHaveAttribute(
      'href',
      /\/en\/data\/\?var=/,
    );
    // the view picker switches to another view of the page
    await drawer.getByTestId('inspector-view').selectOption('analysis-forest');
    await expect(lin).toContainText('ADSL.PRADJFL');
    // the drawer does not move the page
    const y = await page.evaluate(() => window.scrollY);
    await page.keyboard.press('Escape');
    expect(await page.evaluate(() => window.scrollY)).toBe(y);
  });
});

test('the method popover: population and n from the result, then into the Inspector', async ({
  page,
}) => {
  await page.goto('/en/analysis/');
  await waitForData(page);
  const t = tile(page, 'analysis-km');
  const info = t.getByTestId('tile-method');
  await expect(info).toHaveAccessibleName(
    'How this is calculated: Progression-free survival (PFS)',
  );
  await info.focus();
  await page.keyboard.press('Enter');
  const pop = page.getByTestId('method-popover');
  await expect(pop).toContainText('Randomized patients (intention-to-treat, ITT): 467 patients');
  await expect(pop).toContainText('ADTTE.AVAL');
  await page.keyboard.press('Escape');
  await expect(pop).toHaveCount(0);
  await expect(info).toBeFocused();
  await info.click();
  await pop.getByRole('button', { name: 'Open in the inspector' }).click();
  const drawer = page.getByRole('region', { name: 'Inspector' });
  await expect(drawer.getByTestId('tab-request')).toHaveAttribute('data-state', 'active');
  await expect(drawer.getByTestId('tab-request')).toBeFocused();
});

test('PFS / OS: OS medians not reached are NR, its p value descriptive', async ({ page }) => {
  await page.goto('/en/analysis/');
  await waitForData(page);
  await tile(page, 'analysis-km').getByRole('button', { name: 'OS', exact: true }).click();
  await expect(tile(page, 'analysis-km').getByRole('heading')).toHaveText('Overall survival (OS)');
  await expect(chartOf(page, 'analysis-km')).toContainText('Median not reached (NR)');
  const ro = tile(page, 'analysis-tte').getByTestId('tte-readout');
  await expect(ro).toContainText('(descriptive)');
  await expect(ro.locator('td').filter({ hasText: 'NR' })).toHaveCount(2);
  await expect(ro.getByTestId('tte-plain')).toContainText(
    'At this data cut-off overall survival is an early (interim) look, so this comparison is descriptive (not a formal test).',
  );
  await expect(ro.getByTestId('tte-plain')).not.toContainText('Few patients have died');
  await expect(ro.getByTestId('tte-plain')).not.toContainText('secondary endpoint');
});

test('the readout says what was computed: stratified test, the estimate in words', async ({
  page,
}) => {
  await page.goto('/en/analysis/');
  await waitForData(page);
  const ro = tile(page, 'analysis-tte').getByTestId('tte-readout');
  await expect(ro.getByTestId('tte-p')).toHaveText('p, stratified log-rank test 0.008');
  await expect(ro.getByTestId('tte-plain')).toHaveText(
    'Estimated: about 27% lower risk of progression or death with KVR-3318 than with Control (95% CI: 8% to 43% lower).',
  );
  const drawer = await openRequest(page, 'analysis-tte');
  await runText(drawer, JSON.stringify({ ...tteRequest('PFS'), stratified: false }));
  await expect(ro.getByTestId('tte-p')).toHaveText(/^p, log-rank test /);
});

test('keyboard: Ctrl / Cmd + Enter runs; after Restore the focus stays in the editor', async ({
  page,
}) => {
  await page.goto('/en/charts/');
  await waitForData(page);
  const drawer = await openRequest(page, 'charts-arm-bor');
  const editor = drawer.getByTestId('request-editor');
  await editor.fill(
    JSON.stringify({
      ...ARM_BY_BOR,
      by: [{ field: 'ADSL.TRT01P', missing: false }, { field: 'ADSL.SEX' }],
    }),
  );
  await editor.press('ControlOrMeta+Enter');
  await expect(tile(page, 'charts-arm-bor').getByTestId('modified')).toBeVisible();
  await drawer.getByTestId('request-restore').focus();
  await page.keyboard.press('Enter');
  await expect(tile(page, 'charts-arm-bor').getByTestId('modified')).toHaveCount(0);
  await expect(editor).toBeFocused();
});

test('the best-response counts table fits its tile (three languages, three widths)', async ({
  page,
}) => {
  for (const width of [1440, 1280, 375]) {
    await page.setViewportSize({ width, height: 900 });
    for (const locale of ['en', 'ja', 'zh']) {
      await page.goto(`/${locale}/analysis/`);
      await waitForData(page);
      const table = tile(page, 'analysis-response').getByTestId('tile-counts');
      await expect(table).toBeVisible();
      const wrap = table.locator('xpath=..');
      const [sw, cw] = await wrap.evaluate((el) => [el.scrollWidth, el.clientWidth]);
      expect(sw, `${locale} ${width}`).toBeLessThanOrEqual(cw);
    }
  }
});

test.describe('theme', () => {
  test('switching the theme recolours the charts in place', async ({ page }) => {
    await page.goto('/en/charts/');
    await waitForData(page);
    const id = 'charts-arm-bor';
    await drawn(page, id);
    await tile(page, id).getByRole('button', { name: 'Stacked', exact: true }).click();
    await page.evaluate(() => ((window as unknown as { __mark: number }).__mark = 1));
    const fill = () =>
      page.evaluate(() => {
        const norm = (c: string) => {
          const x = document.createElement('canvas').getContext('2d')!;
          x.fillStyle = c;
          return x.fillStyle;
        };
        const css = getComputedStyle(document.documentElement)
          .getPropertyValue('--cl-bor-pr')
          .trim();
        const paths = [
          ...document.querySelectorAll('[data-testid=view-charts-arm-bor] .cl-chart path'),
        ];
        const fills = paths
          .map((p) => p.getAttribute('fill') ?? '')
          .filter(Boolean)
          .map(norm);
        return { want: norm(css), has: fills.includes(norm(css)) };
      });
    const light = await fill();
    expect(light.has).toBe(true);
    const n = await renders(page, id);
    const themes = await openPick(page, 'theme');
    await themes.getByRole('button', { name: 'Dark', exact: true }).click();
    await drawn(page, id, n);
    const dark = await fill();
    expect(dark.want).not.toBe(light.want);
    expect(dark.want).toBe('#247e56');
    expect(dark.has).toBe(true);
    // the axes take the new theme too (the chart is created again with it)
    const axis = await page.evaluate(() => {
      const norm = (c: string) => {
        const x = document.createElement('canvas').getContext('2d')!;
        x.fillStyle = c;
        return x.fillStyle;
      };
      const ink = getComputedStyle(document.documentElement).getPropertyValue('--cl-ink-2').trim();
      const label = [
        ...document.querySelectorAll('[data-testid=view-charts-arm-bor] .cl-chart text'),
      ].find((n) => n.textContent === 'KVR-3318');
      return { want: norm(ink), got: norm(label?.getAttribute('fill') ?? '') };
    });
    expect(axis.got).toBe(axis.want);
    // no reload, and the tile keeps its form
    expect(await page.evaluate(() => (window as unknown as { __mark?: number }).__mark)).toBe(1);
    await expect(
      tile(page, id).getByRole('button', { name: 'Stacked', exact: true }),
    ).toHaveAttribute('aria-pressed', 'true');
  });

  test('reduced motion: nothing moves', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/en/charts/');
    await waitForData(page);
    const t = tile(page, 'charts-arm-bor');
    expect(await t.evaluate((el) => getComputedStyle(el).transitionDuration)).toMatch(/^0s/);
    await t.getByTestId('tile-method').click();
    expect(
      await page
        .getByTestId('method-popover')
        .evaluate((el) => getComputedStyle(el).animationDuration),
    ).toBe('0s');
  });
});

test('375 wide: no horizontal page scroll; wide charts scroll inside their tile', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 740 });
  for (const path of ['/en/charts/', '/en/analysis/']) {
    await page.goto(path);
    await waitForData(page);
    await page.waitForTimeout(500);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      375,
    );
  }
});

test('the risk table lines up with the time axis, and its labels never touch the numbers', async ({
  page,
}) => {
  for (const locale of ['en', 'ja'] as const) {
    await page.goto(`/${locale}/analysis/`);
    await waitForData(page);
    await drawn(page, 'analysis-km');
    const t = tile(page, 'analysis-km');
    await expect(t.locator('.cl-risk__n').first()).toBeVisible();
    const rows = await t.evaluate((el) => {
      const ticks = [...el.querySelectorAll('.cl-chart text')].map((n) => {
        const r = n.getBoundingClientRect();
        return { text: n.textContent ?? '', x: r.left + r.width / 2 };
      });
      return [...el.querySelectorAll('.cl-risk__row')].map((row) => {
        // the label's text itself (the label box spans the whole column)
        const range = document.createRange();
        range.selectNodeContents(row.querySelector('.cl-risk__label')!);
        const label = range.getBoundingClientRect();
        const ns = [...row.querySelectorAll<HTMLElement>('.cl-risk__n')].map((n) => {
          const r = n.getBoundingClientRect();
          const months = Number(n.dataset['t']) / 30.4375;
          return {
            months,
            x: r.left + r.width / 2,
            left: r.left,
            tick: ticks.find((tk) => tk.text === String(Math.round(months)))?.x ?? null,
          };
        });
        return { labelRight: label.right, ns };
      });
    });
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(row.ns.length).toBeGreaterThan(5);
      for (const n of row.ns) {
        expect(n.tick, `${locale} month ${n.months}`).not.toBeNull();
        expect(Math.abs(n.x - n.tick!), `${locale} month ${n.months}`).toBeLessThan(1.5);
      }
      expect(row.ns[0]!.left - row.labelRight, locale).toBeGreaterThanOrEqual(4);
    }
  }
});

test('the loading placeholders have the size of the drawn tiles (no jump)', async ({ browser }) => {
  test.setTimeout(240_000);
  const tileHeights = async (path: string, width: number, loading: boolean) => {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    if (loading)
      await page.addInitScript(() => {
        (window as unknown as { Worker: unknown }).Worker = class {
          terminate() {}
        };
      });
    await page.goto(path);
    if (loading) await expect(page.locator('.cl-tile__skeleton').first()).toBeVisible();
    else {
      await waitForData(page);
      for (const c of await page.locator('.cl-chart').all())
        await expect(c).toHaveAttribute('data-rendered', /\d/);
    }
    const h = await page
      .locator('[data-testid^="view-"]')
      .evaluateAll((els) =>
        els.map((e) => [e.getAttribute('data-view'), e.getBoundingClientRect().height] as const),
      );
    await page.close();
    return h;
  };
  for (const width of [1440, 1024, 375])
    for (const locale of ['en', 'ja', 'zh'])
      for (const page of ['charts', 'analysis']) {
        const path = `/${locale}/${page}/`;
        const before = await tileHeights(path, width, true);
        const after = await tileHeights(path, width, false);
        expect(after.map((x) => x[0])).toEqual(before.map((x) => x[0]));
        after.forEach(([id, h], i) =>
          expect(Math.abs(h - before[i]![1]), `${width} ${locale} ${id}`).toBeLessThanOrEqual(8),
        );
      }
});

test('the reserved heights fit the drawn content (no large empty space)', async ({ browser }) => {
  for (const width of [1440, 1024, 375])
    for (const locale of ['en', 'ja', 'zh'])
      for (const p of ['charts', 'analysis']) {
        const page = await browser.newPage({ viewport: { width, height: 900 } });
        await page.goto(`/${locale}/${p}/`);
        await waitForData(page);
        for (const c of await page.locator('.cl-chart').all())
          await expect(c).toHaveAttribute('data-rendered', /\d/);
        const gaps = await page.locator('.cl-tile__main--reserve').evaluateAll((els) =>
          els.map((el) => {
            const top = el.getBoundingClientRect().top;
            const bottom = Math.max(
              ...[...el.children].map((c) => c.getBoundingClientRect().bottom),
            );
            return [
              el.closest('[data-view]')!.getAttribute('data-view'),
              el.getBoundingClientRect().height - (bottom - top),
            ] as const;
          }),
        );
        for (const [id, gap] of gaps)
          expect(gap, `${width} ${locale} ${id}`).toBeLessThanOrEqual(75);
        await page.close();
      }
});

test('no patients or one arm only: no tile keeps a reserved empty space', async ({ page }) => {
  const groups = [
    { v: 1, population: 'ITT', where: { or: [] } },
    {
      v: 1,
      population: 'ITT',
      where: { field: 'ADSL.TRT01P', op: 'in', value: ['Chemotherapy + Biologic'] },
    },
  ];
  for (const g of groups)
    for (const p of ['charts', 'analysis']) {
      await page.goto(`/en/${p}/`);
      await waitForData(page);
      await page.evaluate(
        (x) =>
          (
            window as unknown as { cancerlens: { group: { set: (y: unknown) => boolean } } }
          ).cancerlens.group.set(x),
        g,
      );
      await page.waitForTimeout(400);
      // the main part of each tile ends at most 48 px below its own content: a status or empty
      // state takes no reserve at all (0 px); a drawn chart keeps the reserve of the default view,
      // which may exceed a smaller drawing a little (one arm: the response card, about 42 px)
      const gaps = await page.getByTestId('tile-main').evaluateAll((els) =>
        els.map((el) => {
          const top = el.getBoundingClientRect().top;
          const bottom = Math.max(
            top,
            ...[...el.children].map((c) => c.getBoundingClientRect().bottom),
          );
          return [
            el.closest('[data-view]')!.getAttribute('data-view'),
            Math.round(el.getBoundingClientRect().height - (bottom - top)),
          ] as const;
        }),
      );
      console.log(`GAPS ${p} ${JSON.stringify(g.where)} ${JSON.stringify(gaps)}`);
      for (const [id, gap] of gaps) expect(gap, `${p} ${id}`).toBeLessThanOrEqual(48);
      await page.evaluate(() =>
        (
          window as unknown as { cancerlens: { group: { reset: () => void } } }
        ).cancerlens.group.reset(),
      );
    }
});

test.describe('odd groups and requests', () => {
  test('a group with no patients: every tile says so, nothing breaks', async ({ page }) => {
    await page.goto('/en/charts/');
    await waitForData(page);
    await page.evaluate(() =>
      (
        window as unknown as { cancerlens: { group: { set: (x: unknown) => boolean } } }
      ).cancerlens.group.set({ v: 1, population: 'ITT', where: { or: [] } }),
    );
    await expect(page.getByTestId('group-current')).toHaveText('0');
    for (const id of CHART_VIEWS)
      await expect(tile(page, id).getByTestId('tile-empty')).toBeVisible();
    await page
      .getByRole('navigation', { name: 'Modules' })
      .getByRole('link', { name: 'Analysis' })
      .click();
    await page.waitForURL('**/en/analysis/');
    for (const id of ['analysis-km', 'analysis-response', 'analysis-flow'])
      await expect(tile(page, id).getByTestId('tile-empty')).toBeVisible();
    for (const id of ['analysis-tte', 'analysis-forest'])
      await expect(tile(page, id)).toContainText('A comparison needs exactly two arms');
    await page.evaluate(() =>
      (
        window as unknown as { cancerlens: { group: { reset: () => void } } }
      ).cancerlens.group.reset(),
    );
  });

  test('extreme analysis requests: too many risk times, a forest by site', async ({ page }) => {
    await page.goto('/en/analysis/');
    await waitForData(page);
    const drawer = await openRequest(page, 'analysis-km');
    await runText(
      drawer,
      JSON.stringify({ ...kmRequest('PFS'), riskTimes: Array.from({ length: 101 }, (_, i) => i) }),
    );
    await expect(drawer.getByTestId('request-error').first()).toContainText('OPTION');
    await page.keyboard.press('Escape');
    await page.locator('h1').click();
    const forest = await openRequest(page, 'analysis-forest');
    const n0 = await renders(page, 'analysis-forest');
    await runText(forest, JSON.stringify({ ...FOREST, subgroups: ['ADSL.SITEID'] }));
    await drawn(page, 'analysis-forest', n0);
    await expect(tile(page, 'analysis-forest').getByTestId('modified')).toBeVisible();
    expect(await tile(page, 'analysis-forest').locator('.cl-chart text').count()).toBeGreaterThan(
      40,
    );
  });
});

test('forest plot after a group change and with every level: one text row per table row', async ({
  page,
}) => {
  await page.goto('/en/analysis/');
  await waitForData(page);
  await drawn(page, 'analysis-forest');
  const t = tile(page, 'analysis-forest');
  let n = await renders(page, 'analysis-forest');
  await page.evaluate(
    (g) =>
      (
        window as unknown as { cancerlens: { group: { set: (x: unknown) => boolean } } }
      ).cancerlens.group.set(g),
    RAS_WILD_LEFT,
  );
  await drawn(page, 'analysis-forest', n);
  n = await renders(page, 'analysis-forest');
  await t.getByRole('checkbox').check();
  await drawn(page, 'analysis-forest', n);
  // the n column: every number drawn right of the plot, in order, equals the table's n column
  const drawnN = await t.evaluate((el) => {
    const svg = el.querySelector('.cl-chart svg')!.getBoundingClientRect();
    const head = [...el.querySelectorAll('.cl-chart text')].find((x) => x.textContent === 'n')!;
    const hx = head.getBoundingClientRect().right;
    return [...el.querySelectorAll('.cl-chart text')]
      .filter((x) => Math.abs(x.getBoundingClientRect().right - hx) < 2 && x !== head)
      .sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top)
      .map((x) => Number(x.textContent))
      .filter(() => svg.width > 0);
  });
  const want = engine<ForestResult>(FOREST, RAS_WILD_LEFT);
  expect(drawnN).toEqual([want.overall!.n, ...want.rows.map((r) => r.n)]);
});

// D74: on the Charts page the chart / table switch sits in the title bar, after "Add to
// dashboard"; the keyboard reaches the title's ⓘ, the action, the switch, then the Inspector icon
test('a Charts tile: the switch in the title bar, in a logical focus order', async ({ page }) => {
  await page.goto('/en/charts/');
  await waitForData(page);
  for (const id of ['charts-arm-bor', 'charts-age', 'charts-enrolment']) {
    const t = tile(page, id);
    await expect(t.getByTestId('add-dashboard')).toBeVisible();
    await expect(t.locator('.cl-tile__tools').getByTestId('as-table')).toBeVisible();
    await expect(t.locator('.cl-tile__caprow')).toHaveCount(0);
    await t.getByTestId('tile-method').focus();
    const order: string[] = [];
    for (let i = 0; i < 4; i++) {
      await page.keyboard.press('Tab');
      order.push(
        await page.evaluate(
          () =>
            document.activeElement?.getAttribute('data-testid') ??
            document.activeElement?.textContent?.trim() ??
            '',
        ),
      );
    }
    expect(order, id).toEqual(['add-dashboard', 'Chart', 'as-table', 'tile-inspect']);
  }
});

/** In each Charts tile: every visible part of "Add to dashboard" and the chart / table switch in
 * the title bar apart from each other and inside the tile. */
const titleBarProblems = (page: Page) =>
  page.evaluate(() => {
    const bad: string[] = [];
    for (const t of document.querySelectorAll<HTMLElement>('[data-testid^=view-charts-]')) {
      const id = t.dataset['testid'];
      const seg = t.querySelector('.cl-tile__tools > .cl-seg');
      const add = t.querySelector('.cl-tile__tools > .cl-add');
      if (!seg || !add) {
        bad.push(`${id}: no switch or no Add`);
        continue;
      }
      const tile = t.getBoundingClientRect();
      const s = seg.getBoundingClientRect();
      const parts = [...add.querySelectorAll<HTMLElement>('*')].filter(
        (e) => !e.closest('.cl-sr-only') && e.getBoundingClientRect().width > 0,
      );
      const tools = [...t.querySelectorAll<HTMLElement>('.cl-tile__tools > *')];
      for (const e of [...tools, ...parts]) {
        const r = e.getBoundingClientRect();
        if (r.left < tile.left - 0.5 || r.right > tile.right + 0.5)
          bad.push(`${id}: ${e.className || e.tagName} outside the tile`);
      }
      for (const e of parts) {
        const r = e.getBoundingClientRect();
        const apart =
          r.right <= s.left + 0.5 ||
          r.left >= s.right - 0.5 ||
          r.bottom <= s.top + 0.5 ||
          r.top >= s.bottom - 0.5;
        if (!apart) bad.push(`${id}: ${e.className || e.tagName} overlaps the switch`);
      }
    }
    // a tile pushed wider than the screen would hide the overlap: the page must not scroll sideways
    if (document.documentElement.scrollWidth > window.innerWidth)
      bad.push(`page ${document.documentElement.scrollWidth} px wide`);
    return bad;
  });

for (const width of [320, 375])
  test(`${width} px: "Add to dashboard" and the switch in a Charts title bar do not overlap`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    for (const locale of ['en', 'ja', 'zh'] as const) {
      await page.goto(`/${locale}/charts/`);
      await waitForData(page);
      await expect(tile(page, 'charts-age').locator('.cl-tile__tools > .cl-add')).toBeVisible();
      expect(await titleBarProblems(page), `${locale} ${width}`).toEqual([]);
      if (width === 375) {
        // the longer state after adding: "Added · Open the dashboard"
        // (added in the first language, the tiles show this state in the next ones at once)
        for (const id of ['charts-age', 'charts-enrolment']) {
          const add = tile(page, id).getByTestId('add-dashboard');
          if (await add.isVisible()) await add.click();
          await expect(tile(page, id).getByTestId('add-dashboard-done')).toBeVisible();
        }
        expect(await titleBarProblems(page), `${locale} ${width} added`).toEqual([]);
      }
    }
  });
