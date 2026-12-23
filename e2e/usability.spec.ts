import type { Locator, Page } from '@playwright/test';
import { expect, focusEarly, test, waitForData, tagTexts } from './fixtures';

/**
 * Step 21, the first reader test: the defects (B1 the dashboard's move buttons, B2 removing a
 * condition, B3 errors of a condition just added) and the texts and hints that followed (U2–U9),
 * through the visible page, the pointer and the keyboard.
 */

const setCurrent = (page: Page, g: unknown) =>
  page.evaluate(
    (x) =>
      (
        window as unknown as { cancerlens: { group: { set(g: unknown): boolean } } }
      ).cancerlens.group.set(x),
    g,
  );
const node = (page: Page, path: string) =>
  page.locator(`[data-testid="x-node"][data-path="${path}"]`);
const leaves = (page: Page) =>
  page
    .locator('[data-testid=x-node][data-kind=leaf]')
    .evaluateAll((es) => es.map((e) => (e as HTMLElement).dataset['field']));

async function openExplore(page: Page, group?: unknown) {
  if (group) {
    await page.goto('/en/');
    await waitForData(page);
    expect(await setCurrent(page, group)).toBe(true);
  }
  await page.goto('/en/explore/');
  await expect(page.getByTestId('x-builder')).toBeVisible({ timeout: 30_000 });
  // the counts are in (they change the rows' widths)
  await expect
    .poll(
      async () =>
        (await page.getByTestId('x-incomplete').count()) > 0 ||
        /\d/.test((await page.getByTestId('x-group-count').textContent()) ?? ''),
      { timeout: 30_000 },
    )
    .toBe(true);
}

/** The box is wholly inside the window and below the sticky header. */
async function inView(page: Page, el: Locator) {
  const b = (await el.boundingBox())!;
  const head = (await page.locator('.cl-shell').boundingBox())!;
  const vp = page.viewportSize()!;
  expect(b.y, 'below the header').toBeGreaterThanOrEqual(head.y + head.height);
  expect(b.y + b.height, 'above the bottom').toBeLessThanOrEqual(vp.height);
  expect(b.x).toBeGreaterThanOrEqual(0);
  expect(b.x + b.width).toBeLessThanOrEqual(vp.width);
}

/** A real click at the centre of an element. */
async function clickAt(page: Page, el: Locator) {
  const b = (await el.boundingBox())!;
  await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
}

test.describe('B1: the move buttons of a dashboard tile stay with it', () => {
  for (const width of [1440, 1024])
    test(`three "Move up" from the bottom tile, ${width} px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/en/dashboard/');
      await waitForData(page).catch(() => undefined);
      await expect(page.getByTestId('dash-grid')).toHaveAttribute('data-mode', 'grid', {
        timeout: 30_000,
      });
      const grips = page.getByTestId('dash-grip');
      const last = grips.nth((await grips.count()) - 1);
      await last.scrollIntoViewIfNeeded();
      await clickAt(page, last);
      const menu = page.getByTestId('dash-arrange');
      const up = menu.getByTestId('dash-step-up');
      // the first step has the focus as the buttons open, not the close button
      await expect(menu.getByTestId('dash-step-left')).toBeFocused();
      const said: string[] = [];
      for (let i = 0; i < 3; i++) {
        // the buttons are wholly in view, never under the header, before every click
        await expect(menu).toBeVisible();
        await inView(page, menu);
        await clickAt(page, up);
        await expect(page.getByTestId('dash-status')).not.toHaveText('');
        said.push((await page.getByTestId('dash-status').textContent())!);
        // still open, the focus still on the button pressed
        await expect(menu).toBeVisible();
        await expect(up).toBeFocused();
        // the buttons follow the tile once it has glided to its place
        await page.waitForTimeout(300);
        await inView(page, menu);
      }
      // above the full-width curves the tile leaves three columns empty: "Wider" fills them
      // (D53 ①; the move keeps its size)
      expect(said).toEqual([
        'Moved to row 2, column 4.',
        'Moved to row 1, column 1. 3 columns beside it are empty: “Wider” fills them.',
        'There is no chart above it to swap with.',
      ]);
      // the close button closes them, the focus back on the handle
      await clickAt(page, menu.getByTestId('dash-arrange-close'));
      await expect(menu).toHaveCount(0);
      const moved = page.getByRole('button', { name: (await last.getAttribute('aria-label'))! });
      await expect(moved).toBeFocused();
    });

  test('U8: the handle says what it does on hover and on focus', async ({ page }) => {
    await page.goto('/zh/dashboard/');
    await waitForData(page);
    const grip = page.getByTestId('dash-grip').first();
    // focus (keyboard), then, on a fresh page, hover
    await grip.focus();
    await expect(page.getByRole('tooltip')).toContainText('移动或调整大小');
    await page.reload();
    await waitForData(page);
    await page.getByTestId('dash-grip').first().hover();
    await expect(page.getByRole('tooltip')).toContainText('移动或调整大小');
    // no native title any more (one hint, not two)
    await expect(grip).not.toHaveAttribute('title');
    // the buttons opened and closed by keyboard: the focus back on the handle brings no hint
    const g = page.getByTestId('dash-grip').first();
    await page.mouse.move(0, 0);
    await g.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('dash-arrange')).toBeVisible();
    await expect(page.getByRole('tooltip')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(g).toBeFocused();
    await page.waitForTimeout(700);
    await expect(page.getByRole('tooltip')).toHaveCount(0);
  });

  test('U8: the hint comes in the first half second of the page too', async ({ page }) => {
    await page.goto('/zh/dashboard/');
    await waitForData(page);
    await focusEarly(page.getByTestId('dash-grip').first());
    await expect(page.getByRole('tooltip')).toContainText('移动或调整大小');
  });

  test('D53 ①: a wider tile is said for a gap a move leaves, in zh too', async ({ page }) => {
    await page.goto('/zh/dashboard/');
    await waitForData(page);
    // the default preset: the full-width curves on top, two charts a row under them
    const grips = page.getByTestId('dash-grip');
    await grips.nth(1).focus();
    await page.keyboard.press('Enter');
    await page.getByTestId('dash-step-up').focus();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('dash-status')).toHaveText(
      '已移到第 1 行第 1 列。旁边空着 3 列，按「加宽」可以填满。',
    );
    // a move with no gap says the place only
    await page.getByTestId('dash-step-down').focus();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('dash-status')).toHaveText('已移到第 2 行第 1 列。');
  });

  test('375 px: one column, no handle, nothing wider than the page', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 900 });
    await page.goto('/en/dashboard/');
    await waitForData(page).catch(() => undefined);
    await expect(page.getByTestId('dash-grid')).toHaveAttribute('data-mode', 'list', {
      timeout: 30_000,
    });
    await expect(page.getByTestId('dash-grip')).toHaveCount(0);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
  });
});

const FOUR = {
  v: 1,
  population: 'ITT',
  where: {
    and: [
      { field: 'ADSL.SEX', op: 'in', value: ['F'] },
      { field: 'ADSL.RASSTAT', op: 'in', value: ['WILD-TYPE'] },
      { field: 'ADSL.PRIMSIDE', op: 'in', value: ['LEFT'] },
      { field: 'ADSL.AGE', op: 'between', value: { min: 40 } },
    ],
  },
};

test.describe('B2: removing a condition never removes the next one by accident', () => {
  for (const width of [1440, 375])
    test(`three clicks where the first × was remove one condition, ${width} px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await openExplore(page, FOUR);
      expect(await leaves(page)).toEqual(['ADSL.SEX', 'ADSL.RASSTAT', 'ADSL.PRIMSIDE', 'ADSL.AGE']);
      const x = node(page, 'where.and[0]').getByTestId('x-remove');
      await x.evaluate((e) => e.scrollIntoView({ block: 'center' }));
      const b = (await x.boundingBox())!;
      const below = (await node(page, 'where.and[1]').boundingBox())!;
      const cx = b.x + b.width / 2;
      const cy = b.y + b.height / 2;
      await page.mouse.click(cx, cy);
      // a line where it was; the focus on its Undo, in the same row (the page does not scroll)
      const line = page.getByTestId('x-removed');
      await expect(line).toHaveText('Condition removed. Undo');
      await expect(page.getByTestId('x-removed-undo')).toBeFocused();
      // under the pointer now: the line, not the next row's ×
      expect(
        await page.evaluate(
          ([x, y]) => !!document.elementFromPoint(x!, y!)?.closest('[data-testid=x-removed]'),
          [cx, cy],
        ),
      ).toBe(true);
      // the next row did not move
      const next = (await node(page, 'where.and[0]').boundingBox())!;
      expect(Math.abs(next.y - below.y)).toBeLessThanOrEqual(1);
      for (let i = 0; i < 2; i++) {
        await page.mouse.click(cx, cy);
        await page.waitForTimeout(100);
      }
      expect(await leaves(page)).toEqual(['ADSL.RASSTAT', 'ADSL.PRIMSIDE', 'ADSL.AGE']);
      // a deliberate click on the next row's × still removes it
      await clickAt(page, node(page, 'where.and[0]').getByTestId('x-remove'));
      expect(await leaves(page)).toEqual(['ADSL.PRIMSIDE', 'ADSL.AGE']);
      // Undo puts it back where it was, and the line goes
      await clickAt(page, page.getByTestId('x-removed-undo'));
      expect(await leaves(page)).toEqual(['ADSL.RASSTAT', 'ADSL.PRIMSIDE', 'ADSL.AGE']);
      await expect(page.getByTestId('x-removed')).toHaveCount(0);
      await expect(node(page, 'where.and[0]').getByTestId('x-field')).toBeFocused();
    });

  test('the keyboard: Enter on × goes on to "Add condition"; the line stays until the next edit', async ({
    page,
  }) => {
    await openExplore(page, FOUR);
    await node(page, 'where.and[1]').getByTestId('x-remove').focus();
    await page.keyboard.press('Enter');
    expect(await leaves(page)).toEqual(['ADSL.SEX', 'ADSL.PRIMSIDE', 'ADSL.AGE']);
    await expect(
      node(page, 'where').locator(':scope > [data-testid=x-addbar]').getByTestId('x-add-leaf'),
    ).toBeFocused();
    await expect(page.getByTestId('x-removed')).toHaveCount(1);
    await node(page, 'where.and[0]').locator('input[data-value="M"]').check();
    await expect(page.getByTestId('x-removed')).toHaveCount(0);
  });
});

test.describe('B2: the line of a removed condition (fix round 1)', () => {
  test('said once to screen readers; its Undo names what it undoes; Apply ends it', async ({
    page,
  }) => {
    await openExplore(page, FOUR);
    await clickAt(page, node(page, 'where.and[0]').getByTestId('x-remove'));
    await expect(page.getByTestId('x-removed-live')).toHaveText('Condition removed.');
    await expect(page.getByTestId('x-removed-live')).toHaveAttribute('role', 'status');
    await expect(page.getByTestId('x-removed-undo')).toHaveAccessibleName(
      'Undo removing the condition',
    );
    await page.getByTestId('x-apply').click();
    await expect(page.getByTestId('x-removed')).toHaveCount(0);
    await expect(page.getByTestId('x-removed-undo')).toHaveCount(0);
    await expect(page.getByTestId('x-removed-live')).toHaveText('');
    expect(await leaves(page)).toEqual(['ADSL.RASSTAT', 'ADSL.PRIMSIDE', 'ADSL.AGE']);
  });

  test('a second removal in a row is said again (L1)', async ({ page }) => {
    await openExplore(page, FOUR);
    const live = page.getByTestId('x-removed-live');
    await clickAt(page, node(page, 'where.and[0]').getByTestId('x-remove'));
    await expect(live).toHaveText('Condition removed.');
    // mark the text that was said; a new removal puts new text in the region
    await live.locator('span').evaluate((e) => e.setAttribute('data-said', '1'));
    await clickAt(page, node(page, 'where.and[0]').getByTestId('x-remove'));
    await expect(live).toHaveText('Condition removed.');
    await expect(live.locator('span[data-said]')).toHaveCount(0);
  });

  test('leaving the page ends it; so does discarding', async ({ page }) => {
    await openExplore(page, FOUR);
    await clickAt(page, node(page, 'where.and[0]').getByTestId('x-remove'));
    await expect(page.getByTestId('x-removed')).toHaveCount(1);
    // to the data page and back by the module links (the page's code stays loaded)
    await page.getByRole('link', { name: 'Data', exact: true }).click();
    await expect(page).toHaveURL(/\/en\/data\//);
    await page.getByRole('link', { name: 'Explore', exact: true }).click();
    await expect(page.getByTestId('x-builder')).toBeVisible();
    await expect(page.getByTestId('x-removed')).toHaveCount(0);
    // the draft is kept (it is in memory), its line is not; discarding the draft too
    await clickAt(page, node(page, 'where.and[0]').getByTestId('x-remove'));
    await expect(page.getByTestId('x-removed')).toHaveCount(1);
    await page.getByTestId('x-discard').click();
    await expect(page.getByTestId('x-removed')).toHaveCount(0);
  });
});

test.describe('B3: a condition just added waits before it says what it lacks', () => {
  test('added: no error; a field chosen: none; left: shown; Apply pressed: shown', async ({
    page,
  }) => {
    await openExplore(page);
    await page.getByTestId('x-add-leaf').first().click();
    const row = node(page, 'where.and[0]');
    await expect(row.getByTestId('x-error')).toHaveCount(0);
    await expect(row.getByTestId('x-field')).not.toHaveAttribute('aria-invalid');
    // the count card says it is not finished, Apply stays off, as before
    await expect(page.getByTestId('x-incomplete')).toBeVisible();
    await expect(page.getByTestId('x-apply')).toBeDisabled();
    // leaving the row: the field's error
    await page.locator('h1').click();
    await expect(row.getByTestId('x-error')).toHaveText('⚠ Choose a field.');
    // a second condition: its field chosen, still quiet; pressing the Apply that is off takes
    // the focus out of the row, which shows it
    await page.getByTestId('x-add-leaf').first().click();
    const second = node(page, 'where.and[1]');
    await second.getByTestId('x-field').click();
    await page.getByTestId('x-field-search').fill('SEX');
    await page.getByTestId('x-picker').locator('[data-field="ADSL.SEX"]').first().click();
    await expect(second.getByTestId('x-error')).toHaveCount(0);
    await page.getByTestId('x-apply').click({ force: true });
    await expect(second.getByTestId('x-error')).toHaveText('⚠ Choose at least one value.');
  });

  test('a condition read from the current group is not new: its errors show at once', async ({
    page,
  }) => {
    await openExplore(page, {
      v: 1,
      population: 'ITT',
      where: { and: [{ field: 'ADSL.SEX', op: 'in', value: ['F'] }] },
    });
    const row = node(page, 'where.and[0]');
    // another field: its range starts empty, and the row says so without being left
    await row.getByTestId('x-field').click();
    await page.getByTestId('x-field-search').fill('AGE');
    await page.getByTestId('x-picker').locator('[data-field="ADSL.AGE"]').first().click();
    await expect(row.getByTestId('x-field')).toBeFocused();
    await expect(row.getByTestId('x-error')).toHaveText('⚠ Enter at least one end of the range.');
  });

  test('opening the field list and closing it with Escape is not leaving the row', async ({
    page,
  }) => {
    await openExplore(page);
    await page.getByTestId('x-add-leaf').first().click();
    const row = node(page, 'where.and[0]');
    await row.getByTestId('x-field').click();
    await expect(page.getByTestId('x-field-search')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('x-picker')).toHaveCount(0);
    await expect(row.getByTestId('x-field')).toBeFocused();
    await page.waitForTimeout(100);
    await expect(row.getByTestId('x-error')).toHaveCount(0);
  });
});

test.describe('U3, U4, U9: the builder', () => {
  test('U3: the ends of a range say they are included; so does the group sentence', async ({
    page,
  }) => {
    await openExplore(page, {
      v: 1,
      population: 'ITT',
      where: { field: 'ADSL.AGE', op: 'between', value: { min: 65, max: 80 } },
    });
    const row = node(page, 'where');
    await expect(row.locator('.cl-xpair__end > span')).toHaveText([
      'From (inclusive)',
      'To (inclusive)',
    ]);
    await page.goto('/zh/data/');
    await waitForData(page);
    await expect(page.getByTestId('group-bar')).toContainText('65 至 80（含两端）');
  });

  for (const width of [1440, 375])
    test(`U4: the tumour's side is in the field list's first screen, before its site, ${width} px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: width === 375 ? 667 : 900 });
      await openExplore(page);
      await page.getByTestId('x-add-leaf').first().click();
      await node(page, 'where.and[0]').getByTestId('x-field').click();
      const list = page.getByTestId('x-picker').locator('[role=listbox]');
      const lb = (await list.boundingBox())!;
      const side = list.locator('[data-field="ADSL.PRIMSIDE"]').first();
      const site = list.locator('[data-field="ADSL.PRIMSITE"]').first();
      const sb = (await side.boundingBox())!;
      expect(sb.y + sb.height).toBeLessThanOrEqual(lb.y + lb.height);
      expect(sb.y).toBeLessThan((await site.boundingBox())!.y);
      expect(await list.evaluate((e) => e.scrollTop)).toBe(0);
    });

  test('U9: "Exclude (not)" and "Has records (exists)" explain themselves on hover and focus', async ({
    page,
  }) => {
    await openExplore(page);
    await page.getByTestId('x-add-not').first().hover();
    await expect(page.getByRole('tooltip')).toHaveText(
      'Exclude: the patients who meet the condition inside are left out of the group.',
    );
    await page.mouse.move(0, 0);
    await page.getByTestId('x-add-exists').first().focus();
    await expect(page.getByRole('tooltip')).toContainText('Has records: the patients with');
    await expect(page.getByTestId('x-add-exists').first()).toHaveAttribute(
      'aria-describedby',
      /.+/,
    );
  });
});

test.describe('U2, U5: the analysis page', () => {
  test('U2: the subgroup plot says what its other rows are; U5: AE totals and group rows', async ({
    page,
  }) => {
    await page.goto('/en/analysis/');
    await waitForData(page);
    await expect(page.getByTestId('view-analysis-forest')).toContainText(
      // D58 ②: what every row is, and which number to quote
      'Every row here is unstratified, so the All patients row differs slightly from the stratified PFS comparison above; quote the stratified one for the overall result.',
    );
    // the organ-system table's first column names what its rows are
    await expect(page.getByTestId('view-analysis-aetable').locator('thead th').first()).toHaveText(
      'Organ-system group / event term',
    );
    // the butterfly's table: Total of both arms, each patient once
    const b = page.getByTestId('view-analysis-aebutterfly');
    await b.getByTestId('as-table').click();
    const t = b.getByTestId('tile-table');
    await expect(t.locator('thead th')).toHaveText([
      '',
      'KVR-3318 (n = 232)',
      'Control (n = 228)',
      'Total (n = 460)',
      'Difference, percentage points',
      '95% CI',
    ]);
    await expect(t.locator('tbody tr').first().locator('td').nth(2)).toHaveText('339 (73.7%)');
    // plain language: the same sentence in everyday words
    await page.goto('/zh/analysis/?plain=1');
    await waitForData(page);
    await expect(page.getByTestId('view-analysis-forest')).toContainText(
      '其他各行只在该类患者中计算；把某类患者设为当前组后，曲线旁的比较算法略有不同，所以两个数字可能不一样。',
    );
  });

  test('U2: the dashboard forest tile keeps its caption (no rows there pick a subgroup)', async ({
    page,
  }) => {
    await page.addInitScript(() =>
      localStorage.setItem(
        'cl-dashboard',
        JSON.stringify({
          version: 2,
          tiles: [{ id: 'fo', kind: 'view', view: 'forest', params: { ep: 'PFS' } }],
          layout: [{ id: 'fo', x: 0, y: 0, w: 6, h: 26 }],
        }),
      ),
    );
    await page.goto('/en/dashboard/');
    await waitForData(page);
    const tile = page.getByTestId('view-dash-fo');
    // its own wording (D53 ②): the comparison is on the Analysis page, not "above"
    await expect(tile).toContainText(
      'differs slightly from the stratified PFS comparison on the Analysis page; quote the stratified one for the overall result.',
    );
    await expect(tile).not.toContainText('If you make a subgroup');
    await page.goto('/zh/dashboard/');
    await waitForData(page);
    await expect(page.getByTestId('view-dash-fo')).toContainText(
      '与分析页上 PFS 的分层结果略有不同；说整体结果时请引用分层的那个。',
    );
    await expect(page.getByTestId('view-dash-fo')).not.toContainText('上方');
  });
});

test.describe('U6, U7: the inspector and the data page', () => {
  test('U6: the inspector button says what it shows; the drawer starts with a plain sentence', async ({
    page,
  }) => {
    await page.goto('/zh/');
    await waitForData(page);
    const toggle = page.getByTestId('inspector-toggle');
    await expect(toggle).toHaveAccessibleDescription(
      '显示本页每张图是怎么来的：向数据发出的请求、得到的结果，以及每个数字的来源。',
    );
    await toggle.hover();
    await expect(page.getByRole('tooltip')).toContainText('向数据发出的请求');
    // with the hint open its text joins the description (Radix): the sentence is in it once
    await expect(toggle).toHaveAccessibleDescription(/向数据发出的请求/);
    await expect(toggle).not.toHaveAccessibleDescription(/向数据发出的请求[\s\S]*向数据发出的请求/);
    await toggle.click();
    await expect(page.getByTestId('inspector-intro')).toHaveText(
      '给想核对数字的读者：这里显示本页每张图是怎么算出来的、数字从哪里来。只看图表不需要打开它。',
    );
  });

  test('the case report gives the best overall response, unconfirmed and confirmed (D58 ⑤)', async ({
    page,
  }) => {
    for (const [locale, subject, want] of [
      ['en', 'ORVANTA-301-101-0002', 'Partial response (PR) · confirmed: Stable disease (SD)'],
      ['ja', 'ORVANTA-301-101-0002', '部分奏効（PR） · 確定後：安定（SD）'],
      ['zh', 'ORVANTA-301-101-0003', '无法评估（NE） · 确认后：无法评估（NE）'],
    ] as const) {
      await page.goto(`/${locale}/data/?layer=adam&table=ADSL&subject=${subject}`);
      await waitForData(page);
      await expect(page.getByTestId('panel-bor')).toHaveText(want);
    }
    // a screen failure has no response to report: no line
    await page.goto('/en/data/?layer=adam&table=ADSL&subject=ORVANTA-301-101-0005');
    await waitForData(page);
    await expect(page.getByTestId('subject-panel')).toContainText('Screen-failure reason');
    await expect(page.getByTestId('panel-bor')).toHaveCount(0);
  });

  test('U7: the case report names its codes; the row count says whose rows they are', async ({
    page,
  }) => {
    for (const [locale, want] of [
      [
        'en',
        [
          '86 years · Male',
          'France · site 123',
          // the populations by name (D58 ⑧), then the best overall response (D58 ⑤)
          'Intention-to-treat population · Safety population · Response-evaluable population',
          'Progressive disease (PD) · confirmed: Progressive disease (PD)',
          'Treatment: Discontinued (Progressive disease) · Study: Ongoing',
        ],
      ],
      [
        'zh',
        [
          '86 岁 · 男',
          '法国 · 中心 123',
          '意向性治疗人群 · 安全性人群 · 可评估缓解人群',
          '疾病进展（PD） · 确认后：疾病进展（PD）',
          '治疗：已停止（疾病进展） · 研究：进行中',
        ],
      ],
    ] as const) {
      await page.goto(`/${locale}/data/?layer=adam&table=ADSL&subject=ORVANTA-301-123-0018`);
      await waitForData(page);
      const panel = page.getByTestId('subject-panel');
      await expect(panel.locator('.cl-crf__facts dd')).toHaveText([...want]);
      await expect(panel.locator('.cl-subject__arm')).toHaveText(
        locale === 'en' ? 'Control' : '对照组',
      );
      await expect(page.getByTestId('count-line')).toContainText(
        locale === 'en'
          ? 'ADSL has 591 rows from all screened patients, randomized or not'
          : 'ADSL 共 591 行（全部筛选患者，含未随机化者）',
      );
    }
    // a table of randomized patients only, under the default group (every randomized patient):
    // nobody is outside it, and the line does not say so
    await page.goto('/en/data/?layer=adam&table=ADTTE');
    await waitForData(page);
    const count = page.getByTestId('count-line');
    await expect(count).toHaveText(
      '1,203 rows of 467 subjects in the current group · ADTTE has 1,203 rows in all',
    );
    // RELREC's rows belong to no patient
    await page.goto('/en/data/?layer=sdtm&table=RELREC');
    await waitForData(page);
    await expect(count).toContainText("RELREC has 4 rows in all, none of them a patient's record");
    // a smaller group: now there are patients outside it
    expect(
      await setCurrent(page, {
        v: 1,
        population: 'ITT',
        where: { field: 'ADSL.SEX', op: 'in', value: ['F'] },
      }),
    ).toBe(true);
    await page.goto('/zh/data/?layer=adam&table=ADTTE');
    await waitForData(page);
    await expect(count).toContainText('ADTTE 共 1,203 行（全部记录，含当前组以外的患者）');
    // a selected subject outside the group says so (the man of the case report, women's group)
    await page.goto('/zh/data/?layer=adam&table=ADTTE&subject=ORVANTA-301-123-0018');
    await waitForData(page);
    await expect(count).toContainText('受试者 123-0018（不在当前组） 的');
  });
});

test.describe('U1: fields and values in the reader’s language', () => {
  test('Explore, zh: the field list, its search in three ways, the values, the tag', async ({
    page,
  }) => {
    await page.goto('/zh/explore/');
    await expect(page.getByTestId('x-builder')).toBeVisible({ timeout: 30_000 });
    await page.getByTestId('x-add-leaf').first().click();
    const row = node(page, 'where.and[0]');
    await row.getByTestId('x-field').click();
    const picker = page.getByTestId('x-picker');
    const sex = picker.locator('[data-field="ADSL.SEX"]').first();
    // the name first, the ADaM label and the variable as the second line
    await expect(sex).toContainText('性别');
    await expect(sex.locator('.cl-xpick__sub')).toHaveText('Sex SEX');
    // the search matches the name, the English label and the variable
    const search = page.getByTestId('x-field-search');
    for (const q of ['性别', 'sex', 'SEX']) {
      await search.fill(q);
      await expect(picker.locator('[data-field="ADSL.SEX"]').first()).toBeVisible();
    }
    await search.fill('左右');
    await expect(picker.locator('[data-field="ADSL.PRIMSIDE"]').first()).toBeVisible();
    await search.fill('SEX');
    await picker.locator('[data-field="ADSL.SEX"]').first().click();
    await expect(row.getByTestId('x-field')).toHaveText(/^性别/);
    await expect(row.getByTestId('x-field')).toHaveAttribute('aria-label', '字段: 性别');
    // the values by name; the stored value stays the box's data-value
    await expect(row.locator('.cl-xcheck__opt')).toHaveText(['女', '男']);
    await row.locator('input[data-value="F"]').check();
    await page.getByTestId('x-apply').click();
    // the Inspector keeps the codes
    await page.goto('/zh/data/');
    await waitForData(page);
    await expect.poll(() => tagTexts(page)).toEqual(['性别：女']);
    const stored = await page.evaluate(() => localStorage.getItem('cl-group'));
    expect(stored).toContain('"field":"ADSL.SEX"');
    expect(stored).toContain('"value":["F"]');
  });

  test('Explore, ja: an ordinal range lists its values by name', async ({ page }) => {
    await page.goto('/ja/explore/');
    await expect(page.getByTestId('x-builder')).toBeVisible({ timeout: 30_000 });
    await page.getByTestId('x-add-leaf').first().click();
    const row = node(page, 'where.and[0]');
    await row.getByTestId('x-field').click();
    await page.getByTestId('x-field-search').fill('STAGEDX');
    await page.getByTestId('x-picker').locator('[data-field="ADSL.STAGEDX"]').first().click();
    await row.getByTestId('x-op').selectOption('between');
    await expect(row.getByTestId('x-min').locator('option')).toHaveText([
      '（制限なし）',
      'I 期',
      'II 期',
      'III 期',
      'IV 期',
    ]);
  });

  test('Charts, zh: the builder names its fields; the summary list too', async ({ page }) => {
    await page.goto('/zh/charts/?d1=ADSL.TRT01P&m=summary&mf=ADSL.AGE');
    await waitForData(page);
    const b = page.getByTestId('builder');
    await expect(b.getByTestId('builder-d1').getByTestId('x-field')).toHaveText(/^治疗组/);
    await expect(b.getByTestId('builder-summary').locator('option:checked')).toHaveText(
      '年龄 (AGE)',
    );
    await b.getByTestId('builder-d1').getByTestId('x-field').click();
    await page.getByTestId('x-field-search').fill('Planned');
    await expect(page.getByTestId('x-picker').locator('[data-field="ADSL.TRT01P"]')).toHaveCount(2);
  });

  for (const locale of ['zh', 'ja', 'en'] as const)
    test(`Data, ${locale}: names in "Labels", codes in "Variable names", the CSV as stored`, async ({
      page,
    }) => {
      const want = {
        zh: { head: '治疗组', ctl: '对照组', exp: 'KVR-3318 组', labels: '标签', names: '变量名' },
        ja: {
          head: '治療群',
          ctl: '対照群',
          exp: 'KVR-3318 群',
          labels: 'ラベル',
          names: '変数名',
        },
        en: {
          head: 'Treatment arm',
          ctl: 'Control',
          exp: 'KVR-3318',
          labels: 'Labels',
          names: 'Variable names',
        },
      }[locale];
      await page.goto(`/${locale}/data/`);
      await waitForData(page);
      const head = page.locator('[role=columnheader][data-col=TRT01P] .cl-grid__hlabel');
      await expect(head).toHaveText(want.head);
      const cells = page.locator('[role=gridcell][data-col=TRT01P]');
      const first = cells.first();
      const stored = (await first.getAttribute('data-v'))!;
      expect(['KVR-3318 + Chemotherapy + Biologic', 'Chemotherapy + Biologic']).toContain(stored);
      await expect(first).toHaveText(stored.startsWith('KVR') ? want.exp : want.ctl);
      // an ADaM column outside the registry is named too (Step 22: `grid.adamColumns`)
      await expect(
        page.locator('[role=columnheader][data-col=STUDYID] .cl-grid__hlabel'),
      ).toHaveText({ zh: '研究编号', ja: '試験 ID', en: 'Study ID' }[locale]);
      await page.getByTestId('header-switch').getByRole('button', { name: want.names }).click();
      await expect(head).toHaveText('TRT01P');
      await expect(first).toHaveText(stored);
      // the CSV keeps its columns and the stored values, whatever the mode
      await page.getByTestId('header-switch').getByRole('button', { name: want.labels }).click();
      const [d] = await Promise.all([
        page.waitForEvent('download'),
        page.getByTestId('export-csv').click(),
      ]);
      const csv = (await import('node:fs')).readFileSync((await d.path())!, 'utf8');
      const [header, line] = csv.slice(1).split('\r\n');
      expect(header!.split(',')).toContain('TRT01P');
      expect(line).toContain(stored);
      expect(csv).not.toContain(want.ctl === 'Control' ? ',Control,' : want.ctl);
    });

  test('375 px, ja: the longer names wrap inside the builder and the table scrolls inside', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 800 });
    await page.goto('/ja/explore/');
    await expect(page.getByTestId('x-builder')).toBeVisible({ timeout: 30_000 });
    await page.getByTestId('x-add-leaf').first().click();
    const row = node(page, 'where.and[0]');
    await row.getByTestId('x-field').click();
    await page.getByTestId('x-field-search').fill('DCTREAS');
    await page.getByTestId('x-picker').locator('[data-field="ADSL.DCTREAS"]').first().click();
    await expect(row.locator('.cl-xcheck__opt').first()).toBeVisible();
    const overflow = () =>
      page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(await overflow()).toBeLessThanOrEqual(0);
    const box = (await page.getByTestId('x-builder').boundingBox())!;
    for (const o of await row.locator('.cl-xcheck__opt').all()) {
      const b = (await o.boundingBox())!;
      expect(b.x + b.width).toBeLessThanOrEqual(box.x + box.width + 1);
    }
    await page.goto('/ja/data/');
    await waitForData(page);
    expect(await overflow()).toBeLessThanOrEqual(0);
  });
});

test('U1, zh: a record table’s copy of the arm reads as in ADSL and in the case report', async ({
  page,
}) => {
  await page.goto('/zh/data/?layer=adam&table=ADTR&subject=ORVANTA-301-101-0001');
  await waitForData(page);
  await expect(page.locator('[role=columnheader][data-col=TRTP] .cl-grid__hlabel')).toHaveText(
    '治疗组',
  );
  const arm = page.locator('[role=gridcell][data-col=TRTP]').first();
  await expect(arm).toHaveAttribute('data-v', 'KVR-3318 + Chemotherapy + Biologic');
  await expect(arm).toHaveText('KVR-3318 组');
  await expect(page.getByTestId('subject-panel').locator('.cl-subject__arm')).toHaveText(
    'KVR-3318 组',
  );
});

test.describe('U1 fix round: arms, parameters, flags, ordinal spans, running-text names', () => {
  test('Data, zh: ARM by the arm name, the age heading with its unit, a flag in words', async ({
    page,
  }) => {
    await page.goto('/zh/data/');
    await waitForData(page);
    const cell = (c: string) => page.locator(`[role=gridcell][data-col=${c}]`).first();
    const stored = (await cell('ARM').getAttribute('data-v'))!;
    await expect(cell('ARM')).toHaveText(stored.startsWith('KVR') ? 'KVR-3318 组' : '对照组');
    await expect(cell('TRT01P')).toHaveText(await cell('ARM').innerText());
    await expect(cell('ITTFL')).toHaveText(/是（Y）/);
    await expect(cell('ITTFL')).toHaveAttribute('data-v', 'Y');
    // P13: a heading keeps its unit
    await expect(page.locator('[role=columnheader][data-col=AGE] .cl-grid__hlabel')).toHaveText(
      '年龄（岁）',
    );
  });

  test('Data, ja: ADTTE PARAM by its code’s name; AETERM as reported', async ({ page }) => {
    await page.goto('/ja/data/?layer=adam&table=ADTTE');
    await waitForData(page);
    const param = page.locator('[role=gridcell][data-col=PARAM]').first();
    const code = await page
      .locator('[role=gridcell][data-col=PARAMCD]')
      .first()
      .getAttribute('data-v');
    expect(['PFS', 'OS', 'DOR']).toContain(code);
    await expect(param).toHaveText(
      { PFS: '無増悪生存期間（PFS）', OS: '全生存期間（OS）', DOR: '奏効期間（DoR）' }[
        code as 'PFS'
      ],
    );
    await expect(param).not.toHaveAttribute('data-v', /期/);
    await page.goto('/ja/data/?layer=adam&table=ADAE');
    await waitForData(page);
    const term = page.locator('[role=gridcell][data-col=AETERM]').first();
    await expect(term).toHaveText((await term.getAttribute('data-v'))!);
  });

  test('tags, zh: a flag, an ECOG span (P12), the tumour side without stacked brackets', async ({
    page,
  }) => {
    await page.goto('/zh/');
    await waitForData(page);
    expect(
      await setCurrent(page, {
        v: 1,
        population: 'ITT',
        where: {
          and: [
            { field: 'ADSL.DTHFL', op: 'is', value: 'Y' },
            { field: 'ADSL.ECOGBL', op: 'in', value: [0, 1] },
            { field: 'ADSL.PRIMSIDE', op: 'in', value: ['LEFT'] },
          ],
        },
      }),
    ).toBe(true);
    await page.goto('/zh/data/');
    await waitForData(page);
    await expect
      .poll(() => tagTexts(page))
      .toEqual(['死亡：是（Y）', 'ECOG 体能状态：ECOG 0–ECOG 1', '原发肿瘤左右侧：左半']);
  });

  test('CONSORT, ja: a flag in a box’s condition reads in words', async ({ page }) => {
    await page.goto('/ja/analysis/');
    await waitForData(page);
    const box = page.getByTestId('view-analysis-consort').locator('[data-box^="saf|"]').first();
    await box.focus();
    await page.keyboard.press('Enter');
    const pop = page.locator('[data-testid=consort-pop][data-state=open]');
    await expect(pop.getByTestId('consort-pop-condition')).toContainText(
      '安全性解析対象集団：はい（Y）',
    );
    await expect(pop.getByTestId('consort-pop-condition')).not.toContainText('SAFFL');
  });

  test('en field list: the second line drops a label that repeats the name', async ({ page }) => {
    await page.goto('/en/explore/');
    await expect(page.getByTestId('x-builder')).toBeVisible({ timeout: 30_000 });
    await page.getByTestId('x-add-leaf').first().click();
    await node(page, 'where.and[0]').getByTestId('x-field').click();
    const picker = page.getByTestId('x-picker');
    await expect(picker.locator('[data-field="ADSL.SEX"] .cl-xpick__sub').first()).toHaveText(
      'SEX',
    );
    await expect(picker.locator('[data-field="ADSL.ECOGBL"] .cl-xpick__sub').first()).toHaveText(
      'Baseline ECOG Performance Status ECOGBL',
    );
  });
});

// Step 22 T-1: names that contain what the control shows (WCAG 2.5.3), and scroll areas a
// keyboard can reach when they scroll (WCAG 2.1.1)
test.describe('accessible names and scroll areas (Step 22 T-1)', () => {
  test('a column header that counts values: named by what it shows, the filter as its description', async ({
    page,
  }) => {
    await page.goto('/en/data/');
    await waitForData(page);
    const b = page.locator('[role=columnheader][data-col=SUBJID] .cl-grid__hvalues');
    await expect(b).toHaveText(/^\d+ values$/);
    await expect(b).toHaveAccessibleName((await b.textContent())!);
    await expect(b).toHaveAccessibleDescription('Distribution of SUBJID: open the filter');
  });

  for (const [locale, desc] of [
    ['en', '591 patients'],
    ['ja', '591 人'],
    ['zh', '591 名患者'],
  ] as const)
    test(`${locale}: a CONSORT box is named by its label and n, as shown; "${desc}" describes it`, async ({
      page,
    }) => {
      await page.goto(`/${locale}/analysis/`);
      await waitForData(page);
      const box = page.locator('button[data-box="screened"]');
      const label = (await box.locator('.cl-consort__label').textContent())!;
      await expect(box).toHaveAccessibleName(`${label} n = 591`);
      await expect(box).toHaveAccessibleDescription(desc);
    });

  test('the number of a lane is a mouse target only; a click on it still opens or selects the patient', async ({
    page,
  }) => {
    // the data page's timeline: the case report
    await page.goto('/en/data/?layer=adam&table=ADSL&view=timeline');
    await waitForData(page);
    const lane = page.locator('[data-testid=timeline-list] [role=option]').nth(2);
    const u = (await lane.getAttribute('data-subject'))!;
    const num = lane.getByTestId('lane-subject');
    expect(await num.evaluate((e) => [e.tagName, e.getAttribute('tabindex')])).toEqual([
      'SPAN',
      null,
    ]);
    await num.click();
    await expect(page.getByTestId('subject-panel')).toHaveAttribute('data-subject', u);
    // the analysis page's swimmer plot: the reading
    await page.goto('/en/analysis/');
    await waitForData(page);
    const swim = page.locator('[data-testid=view-analysis-swimmer] [role=option]').nth(2);
    const v = (await swim.getAttribute('data-subject'))!;
    await swim.getByTestId('lane-subject').click();
    await expect(page.getByTestId('reading-swimmer')).toHaveAttribute('data-subject', v);
  });

  test('ja: the swap button of the chart builder says what it shows (入れ替え)', async ({
    page,
  }) => {
    await page.goto('/ja/charts/');
    await waitForData(page);
    await expect(page.getByRole('button', { name: '軸 1 と軸 2 の入れ替え' })).toHaveText(
      '入れ替え',
    );
  });

  test('a tile that scrolls sideways is a named region with a tab stop; one that fits is not', async ({
    page,
  }) => {
    // the forest plot keeps 720 px and scrolls at 375; the KM chart fits there (D61 ⑤)
    const box = page.locator('[data-testid=view-analysis-forest] .cl-tile__scroll');
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto('/en/analysis/');
    await waitForData(page);
    await box.scrollIntoViewIfNeeded();
    await expect(
      page.locator('[data-testid=view-analysis-forest] .cl-chart[data-rendered]'),
    ).toBeAttached({ timeout: 30_000 });
    await expect(box).toHaveAttribute('tabindex', '0');
    await expect(box).toHaveAttribute('role', 'region');
    await expect(box).toHaveAccessibleName(
      (await page.locator('#analysis-forest-title').textContent())!,
    );
    // the arrow keys scroll it
    await box.focus();
    await page.keyboard.press('ArrowRight');
    await expect.poll(() => box.evaluate((e) => e.scrollLeft)).toBeGreaterThan(0);
    const fits = page.locator('[data-testid=view-analysis-km] .cl-tile__scroll');
    await fits.scrollIntoViewIfNeeded();
    await expect(
      page.locator('[data-testid=view-analysis-km] .cl-chart[data-rendered]'),
    ).toBeAttached();
    await expect(fits).not.toHaveAttribute('tabindex');
    await expect(fits).not.toHaveAttribute('role');
    // the same forest box when the window widens until it fits, then narrows again: the tab
    // stop and the region follow the width
    await page.setViewportSize({ width: 1440, height: 900 });
    await expect.poll(() => box.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
    await expect(box).not.toHaveAttribute('tabindex');
    await expect(box).not.toHaveAttribute('role');
    await page.setViewportSize({ width: 375, height: 812 });
    await expect.poll(() => box.evaluate((e) => e.scrollWidth > e.clientWidth)).toBe(true);
    await expect(box).toHaveAttribute('tabindex', '0');
    await expect(box).toHaveAttribute('role', 'region');
    await expect(box).toHaveAccessibleName(
      (await page.locator('#analysis-forest-title').textContent())!,
    );
  });

  test('a pipeline layer: the tab holds only its name (the card around it is clicked, not focused)', async ({
    page,
  }) => {
    await page.goto('/en/pipeline/');
    await waitForData(page);
    const tab = page.getByRole('tab', { name: 'SDTM', exact: true });
    await expect(tab).toHaveText('SDTM');
    await expect(tab).toHaveAccessibleDescription(/^Tabulation: one domain per kind of record/);
    // a click on the card's facts chooses the layer, one history entry
    await page.locator('.cl-flow__layer[data-layer=adam] .cl-flow__role').click();
    await expect(page.getByRole('tab', { name: 'ADaM', exact: true })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await expect(page.locator('.cl-flow__layer[data-layer=adam] :is(a, button)')).toHaveCount(1);
  });

  test('pipeline at 375 px: every table that scrolls sideways can take the focus and has a name', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto('/en/pipeline/');
    await waitForData(page);
    await expect(page.getByTestId('flow-adam-conformance')).toHaveText(/\d/, { timeout: 30_000 });
    const boxes = await page.locator('.cl-pipe__scroll').evaluateAll((els) =>
      els.map((e) => ({
        wider: e.scrollWidth > e.clientWidth,
        tab: e.getAttribute('tabindex'),
        named: !!(e.getAttribute('aria-label') || e.getAttribute('aria-labelledby')),
      })),
    );
    expect(boxes.filter((b) => b.wider).length).toBeGreaterThan(0);
    for (const b of boxes.filter((x) => x.wider))
      expect(b).toEqual({ wider: true, tab: '0', named: true });
  });
});
