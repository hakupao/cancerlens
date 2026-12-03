import { execFileSync } from 'node:child_process';
import { createTranslator, NextIntlClientProvider } from 'next-intl';
import { createElement, type ComponentType, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { judgeSeed, SEED_TARGETS } from '../../../engine/targets/index.ts';
import en from '../../../i18n/en.json';
import ja from '../../../i18n/ja.json';
import zh from '../../../i18n/zh.json';
import {
  ADAM_SPEC,
  hashOf,
  runConformance,
  runPipeline,
  SDTM_SPEC,
} from '../../../pipeline/index.ts';
import type { SpecHashes } from '../../../ui/data/protocol';
import { pageSpecHashes, SpecCheckView } from '../../../ui/pipeline/PipelinePage';
import { repoFacts } from './facts';
import { RealPanel, StackPanel } from '../../../ui/pipeline/AboutPanels';
import { chain } from '../../../ui/pipeline/demoRun';
import { ScanPanel } from '../../../ui/pipeline/ScanPanel';
import { SeedResultView } from '../../../ui/pipeline/SeedPanel';

const Provider = NextIntlClientProvider as ComponentType<{
  locale: string;
  messages: typeof en;
  children?: ReactNode;
}>;
const DICTS = { en, ja, zh } as const;
const render = (locale: keyof typeof DICTS, el: ReactNode) =>
  renderToStaticMarkup(createElement(Provider, { locale, messages: DICTS[locale] }, el));
const facts = repoFacts();

const published = chain(facts.pipeline.seed);
const other = chain(1001);
const noLeft = /pipeline\.|\{|\}/;
const esc = (x: string) =>
  x
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/'/g, '&#x27;')
    .replace(/"/g, '&quot;');

describe('the seed demonstration result', () => {
  it('the published seed: the committed fingerprints, every target met', () => {
    expect(published.hashes).toEqual(facts.golden);
    expect(published.judgement.decision).toBe('pass');
  });
  it('seed 1001 fails the checks the scan record says', () => {
    const rec = facts.scan.seeds.find((s) => s.seed === 1001)!;
    expect(other.judgement.checks.filter((c) => c.include && !c.pass).map((c) => c.id)).toEqual(
      rec.failed,
    );
  });
  for (const locale of ['en', 'ja', 'zh'] as const)
    it(`reads in ${locale}`, () => {
      const a = render(
        locale,
        createElement(SeedResultView, {
          result: published,
          golden: facts.golden,
          published: facts.pipeline.seed,
        }),
      );
      expect(a).not.toMatch(noLeft);
      expect(a.match(/data-same="true"/g)).toHaveLength(3);
      expect(a).toContain('data-decision="pass"');
      expect(a).not.toContain('data-testid="seed-other"');
      expect(a.match(/<tr data-check=/g)).toHaveLength(SEED_TARGETS.checks.length);
      const b = render(
        locale,
        createElement(SeedResultView, {
          result: other,
          golden: facts.golden,
          published: facts.pipeline.seed,
        }),
      );
      expect(b).not.toMatch(noLeft);
      expect(b.match(/data-same="false"/g)).toHaveLength(3);
      expect(b).toMatch(new RegExp(`data-testid="seed-other">[^<]*${facts.pipeline.seed}`));
      if (locale === 'en')
        expect(b).toContain(
          `This is not the published dataset: every other page still shows seed ${facts.pipeline.seed}.`,
        );
      expect(b.match(/data-pass="false"/g)!.length).toBeGreaterThan(0);
      if (locale === 'en') expect(b).toContain('Seed 1001: 4 of 18 targets are missed.');
      // a judgement that only fails the conformance condition says so
      const c = render(
        locale,
        createElement(SeedResultView, {
          result: {
            ...published,
            seed: 7,
            judgement: {
              ...published.judgement,
              decision: 'fail',
              conformance: { pass: false, rules: ['CL-S014'] },
            },
          },
          golden: facts.golden,
          published: facts.pipeline.seed,
        }),
      );
      expect(c).not.toMatch(noLeft);
      expect(c).toContain('CL-S014');
      if (locale === 'en')
        expect(c).toContain('all targets are met, but the conformance report is not clean');
    });
});

describe('the scan record, the targets, the stack, a real process', () => {
  for (const locale of ['en', 'ja', 'zh'] as const)
    it(`read in ${locale}, numbers from the files`, () => {
      const s = render(locale, createElement(ScanPanel, { scan: facts.scan }));
      expect(s).not.toMatch(noLeft);
      expect(s.match(/<tr data-seed=/g)).toHaveLength(facts.scan.tried);
      expect(s.match(/<tr data-check=/g)).toHaveLength(SEED_TARGETS.checks.length);
      for (const c of SEED_TARGETS.checks) expect(s).toContain(esc(c.description));
      if (locale === 'en')
        expect(s).toContain(
          `The scan tried ${facts.scan.tried} seeds in order, from ${facts.scan.from} to ${facts.scan.seeds.at(-1)!.seed}. It stopped at seed ${facts.scan.seed}`,
        );
      const k = render(locale, createElement(StackPanel, { facts }));
      expect(k).not.toMatch(noLeft);
      for (const [name, v] of [
        ...facts.packages.runtime,
        ...facts.packages.tools,
        ...facts.packages.engines,
      ]) {
        expect(k).toContain(`data-name="${name}"`);
        expect(k).toContain(esc(v));
      }
      expect(k.match(/data-step=/g)).toHaveLength(facts.verify.length);
      const r = render(locale, createElement(RealPanel, { facts }));
      expect(r).not.toMatch(noLeft);
      expect(r).toContain(String(facts.pipeline.rules));
      expect(r).toContain(facts.pipeline.dcut);
      expect(r).not.toMatch(/anonymi[sz]|de-?identif|脱敏|匿名/i);
    });
});

describe('the worker’s own functions, checked against the engine called here', () => {
  it('chain: fingerprints, totals and every check as judgeSeed and hashOf give them', () => {
    for (const seed of [facts.pipeline.seed, 1001]) {
      const data = runPipeline(seed);
      const j = judgeSeed(data);
      const r = seed === 1001 ? other : published;
      expect(r.hashes).toEqual({
        cdash: hashOf(data.cdash),
        sdtm: hashOf(data.sdtm),
        adam: hashOf(data.adam),
      });
      expect(r.totals).toEqual(runConformance(data).totals);
      expect(r.judgement.decision).toBe(j.decision);
      expect(r.judgement.checks.map((c) => [c.id, c.pass, c.include])).toEqual(
        j.checks.map((c) => [c.id, c.pass[j.comparison], c.include]),
      );
      expect(r.judgement.targets.map((x) => [x.id, x.pass])).toEqual(
        j.targets.map((x) => [x.id, x.pass[j.comparison]]),
      );
    }
  });
});

describe('numbers in sentences come from the facts', () => {
  const git = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], {
    encoding: 'utf8',
  })
    .split('\n')
    .filter(Boolean);
  it('the test-file sentence (en)', () => {
    const src = git.filter((f) => /^src\/.*\.test\.ts$/.test(f)).length;
    const tests = git.filter((f) => /^scripts\/tests\/[^/]+\.test\.ts$/.test(f)).length;
    const scripts = git.filter((f) => /^scripts\/.*\.test\.ts$/.test(f)).length;
    const k = render('en', createElement(StackPanel, { facts }));
    expect(k).toContain(
      `${src} files beside the code under src/, ${tests} files under scripts/tests/ and ${scripts - tests} files elsewhere under scripts/.`,
    );
    expect(k).toContain(`golden fingerprints in ${facts.tests.goldenZones} time zones`);
    expect(k).toContain(`the ${facts.pipeline.locales} dictionaries have the same keys`);
    expect(k).not.toMatch(/\bthree\b|\btwelve\b/);
  });
  it('the seed announcement: failed only on conformance says so, in every language', () => {
    for (const locale of ['en', 'ja', 'zh'] as const) {
      const t = createTranslator({ locale, messages: DICTS[locale], namespace: 'pipeline.seed' });
      const s = t('done', { seed: 7, decision: 'fail', missed: 0 });
      expect(s).not.toMatch(/\b0\b/);
      expect(s).toMatch(/conformance|適合性|合规/);
      expect(t('done', { seed: 7, decision: 'fail', missed: 2 })).toMatch(/2/);
    }
  });
});

describe('the page’s and the worker’s specifications are compared by fingerprint', () => {
  const html = (ran: SpecHashes | null) => render('en', createElement(SpecCheckView, { ran }));
  it('equal: nothing; different (SDTM or ADaM): the alert; no data yet: nothing', () => {
    expect(html(null)).toBe('');
    expect(html(pageSpecHashes())).toBe('');
    expect(html({ ...pageSpecHashes(), sdtm: 'x'.repeat(64) })).toContain(
      'data-testid="spec-mismatch"',
    );
    expect(html({ ...pageSpecHashes(), adam: 'x'.repeat(64) })).toContain(
      'data-testid="spec-mismatch"',
    );
  });
  it('the worker fingerprints what the page shows (same file, two module instances)', () => {
    expect(pageSpecHashes()).toEqual({ sdtm: hashOf(SDTM_SPEC), adam: hashOf(ADAM_SPEC) });
  });
});
