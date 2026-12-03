import { NextIntlClientProvider } from 'next-intl';
import { createElement, type ComponentType, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  DEFECT_KINDS,
  DEFECTS,
  detection,
  injectDefects,
  PUBLISHED_SEED,
  RULES,
  runConformance,
  runPipeline,
} from '../../pipeline/index.ts';
import type { RuleResult } from '../../pipeline/conformance/index.ts';
import en from '../../i18n/en.json';
import ja from '../../i18n/ja.json';
import zh from '../../i18n/zh.json';
import { capIssues, ISSUE_CAP } from '../data/protocol';
import { bySeverity, findingsOf, layerGroups, ruleState, summarize } from './conformance';
import { INJECT_SEED } from './demo';
import { DemoResultView, RuleGroup } from './PipelinePage';

const Provider = NextIntlClientProvider as ComponentType<{
  locale: string;
  messages: typeof en;
  children?: ReactNode;
}>;
const DICTS = { en, ja, zh } as const;
const render = (locale: keyof typeof DICTS, el: ReactNode) =>
  renderToStaticMarkup(createElement(Provider, { locale, messages: DICTS[locale] }, el));

const data = runPipeline(PUBLISHED_SEED);
const live = runConformance(data);

describe('grouping the live result by layer', () => {
  it('every rule shows once: CDASH, SDTM, ADaM, and the cross-layer rules with ADaM', () => {
    const shown = (['cdash', 'sdtm', 'adam'] as const).flatMap((l) =>
      layerGroups(live.rules, l).flatMap((g) => g.rules.map((r) => r.id)),
    );
    expect(shown).toEqual(RULES.map((r) => r.id));
    expect(layerGroups(live.rules, 'cdash').map((g) => g.rules.length)).toEqual([29]);
    expect(layerGroups(live.rules, 'sdtm').map((g) => g.rules.length)).toEqual([28]);
    expect(layerGroups(live.rules, 'adam').map((g) => [g.layer, g.rules.length])).toEqual([
      ['ADaM', 30],
      ['CROSS', 4],
    ]);
  });
  it('the counts are the runner totals: 0 errors, 0 warnings, 6 for information', () => {
    const all = summarize(live.rules);
    expect(all.findings).toEqual(live.totals);
    expect(all.findings).toEqual({ ERROR: 0, WARNING: 0, INFO: 6 });
    expect(summarize(layerGroups(live.rules, 'sdtm')[0]!.rules).findings.INFO).toBe(6);
    expect(all.notRun).toBe(0);
    expect(all.crashed).toBe(0);
  });
  it('by severity: error, warning, information; empty groups left out', () => {
    const g = bySeverity(layerGroups(live.rules, 'sdtm')[0]!.rules);
    expect(g.map((x) => [x.severity, x.rules.length])).toEqual([
      ['ERROR', 25],
      ['WARNING', 1],
      ['INFO', 2],
    ]);
    expect(bySeverity([])).toEqual([]);
  });
});

/** Results no real run of the published data gives: a rule not run, one that threw, one with
 * more findings than the list shows, one passed. */
const rr = (id: string, over: Partial<RuleResult>): RuleResult => ({
  id,
  layer: 'SDTM',
  severity: 'ERROR',
  description: `Rule ${id}.`,
  ran: true,
  issues: 0,
  crashed: false,
  ...over,
});
const SYNTH = [
  rr('CL-S900', {}),
  rr('CL-S901', { ran: false }),
  rr('CL-S902', { crashed: true, issues: 1 }),
  rr('CL-S903', { issues: 120 }),
  rr('CL-S904', { severity: 'WARNING', issues: 1 }),
];
const MANY = [
  ...Array.from({ length: 120 }, (_, i) => ({
    rule: 'CL-S903',
    dataset: 'AE',
    usubjid: `S-${i}`,
    key: `AESEQ=${i + 1}`,
    variable: 'AEOUT',
    value: null,
    message: `finding ${i}`,
  })),
  {
    rule: 'CL-S902',
    dataset: null,
    usubjid: null,
    key: null,
    variable: null,
    value: null,
    message: 'rule failed: boom',
  },
];

describe('branches the published data never reaches', () => {
  it('states, summary and the cap', () => {
    expect(SYNTH.map(ruleState)).toEqual(['passed', 'notRun', 'crashed', 'found', 'found']);
    const s = summarize(SYNTH);
    expect(s.findings).toEqual({ ERROR: 121, WARNING: 1, INFO: 0 });
    expect(s.notRun).toBe(1);
    expect(s.crashed).toBe(1);
    const capped = capIssues(MANY);
    expect(capped.filter((i) => i.rule === 'CL-S903')).toHaveLength(ISSUE_CAP);
    expect(capped.filter((i) => i.rule === 'CL-S902')).toHaveLength(1);
    const f = findingsOf(capped, SYNTH[3]!, ISSUE_CAP);
    expect(f.shown).toHaveLength(50);
    expect(f.more).toBe(70);
    expect(findingsOf(capped, SYNTH[2]!, ISSUE_CAP).more).toBe(0);
    expect(findingsOf([], SYNTH[0]!, ISSUE_CAP)).toEqual({ shown: [], more: 0 });
  });
  for (const locale of ['en', 'ja', 'zh'] as const)
    it(`the rule list reads in ${locale}: no key or placeholder left, every state named`, () => {
      const html = render(
        locale,
        createElement(RuleGroup, { title: 'T', rules: SYNTH, issues: MANY, testid: 'x' }),
      );
      expect(html).not.toMatch(/pipeline\.|\{|\}/);
      const p = DICTS[locale].pipeline.conf;
      expect(html).toContain(p.state.passed);
      expect(html).toContain(p.state.notRun);
      expect(html).toContain(p.state.crashed);
      expect(html.match(/data-testid="rule-toggle"/g)).toHaveLength(3);
      expect(html).toContain('data-rule="CL-S903" data-state="found" data-issues="120"');
      // the group heading counts findings by severity
      expect(html).toMatch(locale === 'en' ? /121 errors · 1 warning · 0 notes/ : /121/);
      // an empty result: the summary says 0 rules
      const empty = render(
        locale,
        createElement(RuleGroup, { title: 'T', rules: [], issues: [], testid: 'x' }),
      );
      expect(empty).not.toMatch(/\{|\}/);
    });
});

describe('the dirty-data demonstration result', () => {
  const { data: dirty, injected } = injectDefects(data, { seed: INJECT_SEED });
  const after = runConformance(dirty);
  const result = {
    seed: INJECT_SEED,
    injected,
    detection: detection(injected, after),
    totals: after.totals,
  };
  it('every kind is reported where it was put, by the rule expected', () => {
    expect(result.detection.map((d) => d.kind)).toEqual(DEFECT_KINDS);
    for (const d of result.detection) {
      expect(d.found, d.kind).toBe(d.places);
      expect(d.places).toBe(2);
      expect(d.rules).toEqual([d.expectedRule]);
    }
    expect(after.totals).toEqual({ ERROR: 24, WARNING: 0, INFO: 6 });
    // the data the page started from is untouched
    expect(runConformance(data).totals).toEqual(live.totals);
  });
  it('the English kind texts are the catalog texts (the other languages translate them)', () => {
    for (const k of DEFECT_KINDS)
      expect(en.pipeline.demo.kinds[k as keyof typeof en.pipeline.demo.kinds]).toBe(
        DEFECTS[k].description,
      );
  });
  for (const locale of ['en', 'ja', 'zh'] as const)
    it(`reads in ${locale}`, () => {
      const html = render(
        locale,
        createElement(DemoResultView, { result, live: { errors: 0, warnings: 0 } }),
      );
      expect(html).not.toMatch(/pipeline\.|\{|\}/);
      expect(html.match(/<tr data-kind=/g)).toHaveLength(12);
      expect(html.match(/data-found="2" data-places="2"/g)).toHaveLength(12);
      for (const k of DEFECT_KINDS)
        expect(html).toContain(
          DICTS[locale].pipeline.demo.kinds[k as keyof typeof en.pipeline.demo.kinds],
        );
      if (locale === 'en') {
        expect(html).toContain('24 of 24 defects in 12 kinds');
        expect(html).toContain('24 errors · 0 warnings · 6 notes');
        expect(html).toContain('unchanged: 0 errors · 0 warnings');
      }
    });
});
