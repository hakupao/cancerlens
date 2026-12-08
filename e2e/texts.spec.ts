import type { Page } from '@playwright/test';
import { expect, test, waitForData } from './fixtures';

/**
 * Chinese and Japanese screens in their own language (Step 22 Part A): the places that still
 * showed English or the wrong punctuation, and the copy fixes that change what a page shows.
 */
const AGE = {
  v: 1,
  population: 'ITT',
  where: { and: [{ field: 'ADSL.AGE', op: 'between', value: { min: 50, max: 75 } }] },
};

async function setGroup(page: Page, locale: string, g: unknown) {
  await page.goto(`/${locale}/`);
  await waitForData(page);
  const ok = await page.evaluate(
    (x) =>
      (
        window as unknown as { cancerlens: { group: { set(g: unknown): boolean } } }
      ).cancerlens.group.set(x),
    g,
  );
  expect(ok).toBe(true);
}

for (const [locale, unit] of [
  ['zh', '单位：岁'],
  ['ja', '単位：歳'],
  ['en', 'in years'],
] as const)
  test(`Explore, ${locale}: a range's unit in the reader's language`, async ({ page }) => {
    await setGroup(page, locale, AGE);
    await page.goto(`/${locale}/explore/`);
    await waitForData(page);
    const note = page.locator('.cl-xleaf .cl-xnote').filter({ hasText: unit });
    await expect(note).toHaveCount(1);
    if (locale !== 'en') await expect(page.locator('.cl-xleaf')).not.toContainText('years');
  });

test('Data, zh, "Labels": ADaM columns outside the registry are named; SDTM keeps its labels', async ({
  page,
}) => {
  const head = (col: string) =>
    page.locator(`[role=columnheader][data-col="${col}"] .cl-grid__hlabel`);
  await page.goto('/zh/data/?layer=adam&table=ADSL');
  await waitForData(page);
  await expect(head('STUDYID')).toHaveText('研究编号');
  await expect(head('AGEU')).toHaveText('年龄单位');
  // every column of the table in the columns list: none keeps its English CDISC label
  for (const table of ['ADSL', 'ADTTE', 'ADRS', 'ADTR', 'ADAE']) {
    await page.goto(`/zh/data/?layer=adam&table=${table}`);
    await waitForData(page);
    await page.getByTestId('columns-button').click();
    const labels = await page
      .getByTestId('columns-popover')
      .locator('.cl-colpop__label')
      .allTextContents();
    expect(labels.length, table).toBeGreaterThan(5);
    // an English word (abbreviations such as ECOG, RAS, ADSL are names, not words)
    for (const l of labels) expect(l, `${table}: ${l}`).not.toMatch(/[A-Za-z][a-z]{2,}/);
    await page.keyboard.press('Escape');
  }
  await page.goto('/zh/data/?layer=sdtm&table=DM');
  await waitForData(page);
  await expect(head('STUDYID')).toHaveText('Study Identifier');
});

test('Charts, 375 wide: "On the dashboard · Open the dashboard" never leaves "·" at a line end', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 740 });
  for (const locale of ['zh', 'ja', 'en']) {
    await page.goto(`/${locale}/charts/`);
    await page.evaluate(() => localStorage.removeItem('cl-dashboard'));
    await page.reload();
    await waitForData(page);
    const tile = page.getByTestId('view-charts-arm-bor');
    await tile.getByTestId('add-dashboard').click();
    const link = tile.getByTestId('open-dashboard');
    await expect(link).toBeVisible();
    const dot = tile.locator('.cl-add__then > [aria-hidden=true]');
    const [d, l] = [await dot.boundingBox(), await link.boundingBox()];
    // the separator is on the link's line, just before it
    expect(Math.abs(d!.y + d!.height / 2 - (l!.y + l!.height / 2)), locale).toBeLessThan(4);
    expect(d!.x, locale).toBeLessThan(l!.x);
  }
});

test('Analysis, zh: forest headings by the running-text name; plain words name the ratio by its arms', async ({
  page,
}) => {
  await page.goto('/zh/analysis/');
  await waitForData(page);
  const forest = page.locator('[data-view=analysis-forest]');
  await expect(forest.locator('svg text').filter({ hasText: '原发肿瘤左右侧' })).toHaveCount(1);
  await expect(forest.locator('svg text').filter({ hasText: '原发部位（左右）' })).toHaveCount(0);
  await page.goto('/zh/analysis/?plain=1');
  await waitForData(page);
  const ro = page.getByTestId('tte-readout');
  await expect(ro.locator('.cl-readout__k').first()).toHaveText(
    '发生事件的频率之比（KVR-3318 组 ÷ 对照组，1 = 相同），考虑了分配时使用的特征',
  );
});

test('Analysis, zh and ja: a swimmer lane read out in the language, values by name', async ({
  page,
}) => {
  for (const locale of ['zh', 'ja']) {
    await page.goto(`/${locale}/analysis/`);
    await waitForData(page);
    const lanes = page.getByTestId('timeline-list').locator('[role=option]');
    await expect(lanes.first()).toBeAttached({ timeout: 30_000 });
    const labels = await lanes.evaluateAll((xs) => xs.map((x) => x.getAttribute('aria-label')!));
    expect(labels.length).toBeGreaterThan(10);
    for (const s of labels) {
      expect(s, s).not.toMatch(/Chemotherapy|TUMOR ASSESSMENT|CLINICAL TRIAL|: OTHER|：OTHER/);
      // the subject id aside, no half-width colon, semicolon or bracket
      expect(s.replace(/^ORVANTA-301-\d{3}-\d{4}/, ''), s).not.toMatch(/[:;()]/);
    }
  }
});

test('Data timeline, zh and ja: the legend names the arms', async ({ page }) => {
  for (const [locale, arms] of [
    ['zh', ['研究治疗：KVR-3318 组', '研究治疗：对照组']],
    ['ja', ['試験治療：KVR-3318 群', '試験治療：対照群']],
  ] as const) {
    await page.goto(`/${locale}/data/?view=timeline`);
    await waitForData(page);
    const items = page.getByTestId('timeline-legend').locator('li[data-kind=trt]');
    await expect(items).toHaveText([...arms]);
  }
});

test('Data, subject panel: a visit row and the response at that visit use one name', async ({
  page,
}) => {
  for (const [locale, week8] of [
    ['zh', '第 8 周肿瘤评估'],
    ['ja', '第 8 週の腫瘍評価'],
    ['en', 'Week 8 scan'],
  ] as const) {
    await page.goto(`/${locale}/data/?layer=adam&table=ADSL&subject=ORVANTA-301-101-0001`);
    await waitForData(page);
    await expect(page.getByTestId('panel-timeline')).toBeVisible({ timeout: 30_000 });
    await page.getByTestId('panel-events-toggle').click();
    const table = page.getByTestId('panel-events');
    // the response at week 8 and the week 8 visit, side by side, by the same name
    await expect(table.locator('tr[data-kind=response] .cl-ptl__detail').first()).toContainText(
      week8,
    );
    await expect(
      table.getByTestId('panel-event-visit').filter({ hasText: new RegExp(`^${week8}$`) }),
    ).toHaveCount(1);
    // no visit keeps its stored name (fix round 1b: screening, cycles, end of treatment,
    // follow-ups too), in the table and in the case report's visit blocks
    const visits = await table.getByTestId('panel-event-visit').allTextContents();
    const blocks = await page.locator('.cl-crf__visitname').allTextContents();
    expect(visits.length, locale).toBeGreaterThan(3);
    expect(blocks.length, locale).toBeGreaterThan(3);
    for (const v of [...visits, ...blocks]) {
      expect(v, locale).not.toMatch(/TUMOR ASSESSMENT|SCREENING|CYCLE|TREATMENT|FOLLOW-UP/);
      if (locale !== 'en') expect(v, locale).not.toMatch(/[A-Za-z]/);
    }
    // the visit ticks above say the same names, read out and on hover (fix round 2, F5)
    const ticks = page.locator('[data-testid=panel-visits] g[role=button]');
    const labels = await ticks.evaluateAll((gs) => gs.map((g) => g.getAttribute('aria-label')!));
    const titles = await ticks.evaluateAll((gs) =>
      gs.map((g) => g.querySelector('title')?.textContent ?? ''),
    );
    expect(labels.length, locale).toBe(visits.length);
    expect(titles.length, locale).toBe(visits.length);
    expect(labels.filter((l) => l.startsWith(week8)).length, locale).toBe(1);
    expect(titles.filter((l) => l.startsWith(`${week8} · `)).length, locale).toBe(1);
    for (const v of [...labels, ...titles])
      expect(v, locale).not.toMatch(/TUMOR ASSESSMENT|SCREENING|CYCLE|TREATMENT|FOLLOW-UP/);
    // the visit block opened from the week 8 row carries the row's name
    await table
      .getByTestId('panel-event-visit')
      .filter({ hasText: new RegExp(`^${week8}$`) })
      .click();
    const block = page.locator('.cl-crf__visit[data-visit="WEEK 8 TUMOR ASSESSMENT"]');
    await expect(block.locator('.cl-crf__toggle')).toHaveAttribute('aria-expanded', 'true');
    await expect(block.locator('.cl-crf__visitname')).toHaveText(week8);
  }
});

test('Analysis: the comparison method names the study arms; an edited request is not described by it', async ({
  page,
}) => {
  const tte = page.locator('[data-view=analysis-tte]');
  const pop = page.locator('[data-testid=method-popover][data-state=open]');
  for (const [locale, hr, edited] of [
    [
      'en',
      'log-rank test; HR = KVR-3318 arm ÷ control arm.',
      'The request was edited in the Inspector',
    ],
    ['ja', 'ログランク検定。HR = KVR-3318 群 ÷ 対照群。', null],
    ['zh', 'log-rank 检验；HR = KVR-3318 组 ÷ 对照组。', '请求已在检查器中编辑'],
  ] as const) {
    await page.goto(`/${locale}/analysis/`);
    await waitForData(page);
    await tte.getByTestId('tile-method').click();
    await expect(pop).toContainText(hr);
    await page.keyboard.press('Escape');
    if (!edited) continue;
    // views.tte.*.method names the study arms; the analysis page's tte request always compares
    // them (by: ADSL.TRT01P), and an edit in the Inspector (another `by`) replaces the sentence
    // by chart.editedMethod (ViewTile), so it is never shown for another comparison
    await tte.hover();
    await tte.getByTestId('tile-inspect').click();
    const drawer = page
      .locator('[data-testid=request-editor]')
      .locator('xpath=ancestor::*[@role="region"][1]');
    const body = JSON.parse(await drawer.getByTestId('request-editor').inputValue());
    expect(body.by).toBe('ADSL.TRT01P');
    await drawer
      .getByTestId('request-editor')
      .fill(JSON.stringify({ ...body, by: 'ADSL.SEX', reference: 'F' }));
    await drawer.getByTestId('request-run').click();
    await expect(tte.getByTestId('modified')).toBeVisible();
    await tte.getByTestId('tile-method').click();
    await expect(pop).toContainText(edited);
    await expect(pop).not.toContainText('HR =');
    await page.keyboard.press('Escape');
    await drawer.getByTestId('request-restore').click();
  }
});

test('Data, subject panel: a visit name is never broken inside a word; at 320 px no sideways scroll', async ({
  page,
}) => {
  test.setTimeout(180_000);
  for (const locale of ['zh', 'ja', 'en'] as const)
    for (const width of [1024, 375, 320])
      for (const subject of ['ORVANTA-301-102-0002', 'ORVANTA-301-146-0013']) {
        await page.setViewportSize({ width, height: 900 });
        await page.goto(`/${locale}/data/?layer=adam&table=ADSL&subject=${subject}`);
        await waitForData(page);
        await expect(page.getByTestId('panel-timeline')).toBeVisible({ timeout: 30_000 });
        const toggle = page.getByTestId('panel-events-toggle');
        if (await toggle.count()) await toggle.click();
        const table = page.getByTestId('panel-events');
        const names = await table.locator('.cl-ptl__vname').evaluateAll((els) =>
          els.map((e) => {
            // the line boxes of the name: one, or (narrowest panels) a break at a space only
            const r = document.createRange();
            r.selectNodeContents(e);
            const lines = [...new Set([...r.getClientRects()].map((x) => Math.round(x.top)))];
            const text = e.textContent ?? '';
            // every character with the top of its box, across the name's text nodes
            const chars: { c: string; top: number }[] = [];
            const walk = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
            for (let n = walk.nextNode(); n; n = walk.nextNode())
              for (let i = 0; i < (n.textContent ?? '').length; i++) {
                const c = document.createRange();
                c.setStart(n, i);
                c.setEnd(n, i + 1);
                chars.push({ c: n.textContent![i]!, top: c.getBoundingClientRect().top });
              }
            // a break between two characters that are not spaces; the text of each line, to see
            // that a number is never left alone on one
            let breaks = 0;
            const lineTexts: string[] = [];
            let last = -Infinity;
            chars.forEach(({ c, top }, i) => {
              if (top > last + 8) {
                lineTexts.push('');
                const prev = chars[i - 1]?.c;
                if (i > 0 && prev !== ' ' && c !== ' ') breaks++;
              }
              last = Math.max(last, top);
              lineTexts[lineTexts.length - 1] += c;
            });
            return { text, lines: lines.length, breaks, lineTexts };
          }),
        );
        expect(names.length, `${locale} ${width}`).toBeGreaterThan(5);
        for (const n of names) {
          expect(n.breaks, `${locale} ${width} ${n.text}`).toBe(0);
          for (const l of n.lineTexts)
            expect(l.trim(), `${locale} ${width} ${n.text}: a number alone on a line`).not.toMatch(
              /^\d+$/,
            );
          if (width >= 375) expect(n.lines, `${locale} ${width} ${n.text}`).toBe(1);
        }
        const scroll = await table.evaluate(
          (t) => t.parentElement!.scrollWidth - t.parentElement!.clientWidth,
        );
        expect(scroll, `${locale} ${width}`).toBe(0);
      }
});

test('Data, subject panel: wide panels keep a day range on one line and a date range on two', async ({
  page,
}) => {
  for (const locale of ['zh', 'ja', 'en'] as const)
    for (const [width, dateLines, dayLines] of [
      [1440, 2, 1],
      [1024, 3, 1],
      [375, 3, 2],
    ] as const) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`/${locale}/data/?layer=adam&table=ADSL&subject=ORVANTA-301-102-0002`);
      await waitForData(page);
      await expect(page.getByTestId('panel-timeline')).toBeVisible({ timeout: 30_000 });
      // the study treatment: a range of dates and of days
      const row = page.getByTestId('panel-events').locator('tr[data-kind=trt]');
      const linesOf = (sel: string) =>
        row.locator(sel).evaluate((td) => {
          const r = document.createRange();
          r.selectNodeContents(td);
          return new Set([...r.getClientRects()].map((x) => Math.round(x.top))).size;
        });
      expect(await linesOf('td.cl-mono'), `${locale} ${width} date`).toBe(dateLines);
      expect(await linesOf('td.is-num'), `${locale} ${width} day`).toBe(dayLines);
    }
});
