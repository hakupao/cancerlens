import { createTranslator } from 'next-intl';
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { run, type AggregateResult } from '../../engine/aggregate/index.ts';
import type { KmResult, ResponseResult, TteResult } from '../../engine/analysis/index.ts';
import { prepare, type Prepared } from '../../engine/query/index.ts';
import { PUBLISHED_SEED, runPipeline } from '../../pipeline/index.ts';
import en from '../../i18n/en.json';
import ja from '../../i18n/ja.json';
import zh from '../../i18n/zh.json';
import { DEFAULT_STATE, readState, writeState } from '../analysis/address.ts';
import { orrModel } from '../charts/build/orr.ts';
import type { TteModel } from '../charts/build/tte.ts';
import type { Ctx } from '../charts/build/types.ts';
import { makeFormat, type Locale } from '../charts/format.ts';
import { makeLabels, type Labels, type T } from '../charts/labels.ts';
import { aeBody, ARM, FOLLOW_UP, RESPONSE, tteBody } from '../pages/requests.ts';
import { compose } from '../views/registry.ts';
import { AE_TOP, topTerms } from './aeTop.ts';
import { ANCHOR, DEST, homeHref, type HomeTile } from './links.ts';
import {
  aeShares,
  ARMS,
  comparison,
  differenceText,
  followUp,
  heroSentence,
  orrNote,
  orrPerArm,
  osNote,
  READOUT_REQUESTS,
  readoutLabels,
  scalePos,
} from './results.ts';

const MESSAGES = { en, ja, zh } as unknown as Record<Locale, Record<string, unknown>>;
const tr = (locale: Locale, namespace: string): T => {
  const t = createTranslator({
    locale,
    messages: MESSAGES[locale] as never,
    namespace: namespace as never,
  });
  return (k, v) => (t as (a: string, b?: unknown) => string)(k, v);
};
const labelsFor = (locale: Locale): Labels => {
  const t = tr(locale, 'chart');
  return makeLabels(MESSAGES[locale], t, makeFormat(locale, t('nr')));
};
const EN = labelsFor('en');
const HOME = tr('en', 'home.readout');

const ITT = { v: 1, population: 'ITT', where: { and: [] } };
const SAF = { ...ITT, population: 'SAF' };
const NONE = {
  v: 1,
  population: 'ITT',
  where: { field: 'ADSL.AGE', op: 'between', value: { min: 150 } },
};
let P: Prepared;
/** A group of one patient (the first randomized one). */
let ONE: unknown;
beforeAll(() => {
  const adam = runPipeline(PUBLISHED_SEED).adam;
  P = prepare(adam);
  const adsl = (adam.datasets as unknown as Record<string, Record<string, unknown>[]>)['ADSL']!;
  const u = adsl.find((r) => r['ITTFL'] === 'Y')!['USUBJID'];
  ONE = { v: 1, population: 'ITT', where: { field: 'ADSL.USUBJID', op: 'in', value: [u] } };
});
const go = <R>(body: Record<string, unknown>, group: unknown = ITT): R => {
  const r = run(P, compose(body, group as never));
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return r as unknown as R;
};
/** A group by condition: patients of one region, ECOG, ... */
const where = (w: unknown, population = 'ITT') => ({ v: 1, population, where: w });

/** A comparison model by hand (the sentence builder reads only these fields). */
const model = (over: Partial<TteModel>): TteModel => ({
  param: 'PFS',
  stratified: true,
  arms: [],
  hr: { estimate: 0.73, lower: 0.57, upper: 0.92 },
  p: 0.008,
  status: null,
  strata: 8,
  groupCount: 467,
  other: 'KVR-3318',
  compared: 'KVR-3318',
  reference: 'Control',
  descriptive: false,
  ...over,
});

describe('the sentence under the hazard ratio is right for any group', () => {
  it('HR < 1 with an interval below 1: lower risk, its interval, no caution', () => {
    expect(heroSentence(model({}), EN, HOME)).toBe(
      'Estimated: about 27% lower risk of progression or death with KVR-3318 than with Control (95% CI: 8% to 43% lower).',
    );
  });
  it('HR > 1 with an interval above 1: higher risk', () => {
    expect(heroSentence(model({ hr: { estimate: 1.4, lower: 1.1, upper: 1.8 } }), EN, HOME)).toBe(
      'Estimated: about 40% higher risk of progression or death with KVR-3318 than with Control (95% CI: 10% to 80% higher).',
    );
  });
  it('HR = 1: about the same risk, and the interval across 1 said in words', () => {
    const s = heroSentence(model({ hr: { estimate: 1, lower: 0.8, upper: 1.25 } }), EN, HOME);
    expect(s).toMatch(/^Estimated: about the same risk of progression or death/);
    expect(s).toContain(EN.t('tte.crossNote'));
  });
  it('an interval across 1: the estimate and that the arms are not shown to differ', () => {
    const s = heroSentence(model({ hr: { estimate: 0.9, lower: 0.7, upper: 1.2 } }), EN, HOME);
    expect(s).toContain('about 10% lower risk');
    expect(s).toContain('from 30% lower to 20% higher');
    expect(s).toContain(EN.t('tte.crossNote'));
  });
  it('not estimable: no number, the reason', () => {
    for (const status of ['monotone-likelihood', 'no-events', 'constant-covariate']) {
      const s = heroSentence(model({ hr: null, status }), EN, HOME);
      expect(s).toBe(`No hazard ratio: ${EN.t(`status.${status}`)}.`);
      expect(s).not.toMatch(/%|\d\.\d/);
    }
  });
  it('one arm empty (levels) and no patients', () => {
    expect(heroSentence(model({ hr: null, status: 'levels', other: null }), EN, HOME)).toBe(
      `No hazard ratio: ${EN.t('status.levels')}.`,
    );
    expect(heroSentence(model({ hr: null, status: 'levels', groupCount: 0 }), EN, HOME)).toBe(
      HOME('noPatients'),
    );
  });
  it('OS: the 17c caution follows an estimate, never a missing one', () => {
    const os = comparison(go<TteResult>(tteBody('OS')), EN);
    expect(os.descriptive).toBe(true);
    expect(heroSentence(os, EN, HOME)).toContain(EN.t('tte.osCaution'));
  });
});

describe('the key results on the published seed', () => {
  it('the default group: the literal anchors of the brief', () => {
    const pfs = comparison(go<TteResult>(tteBody('PFS')), EN);
    expect(EN.fmt.hr(pfs.hr!.estimate)).toBe('0.73');
    expect(EN.fmt.range(pfs.hr!.lower, pfs.hr!.upper, EN.fmt.hr)).toBe('0.57–0.92');
    expect(EN.fmt.p(pfs.p)).toBe('0.008');
    const resp = go<ResponseResult>(RESPONSE);
    expect(orrPerArm(resp).map((x) => EN.fmt.pct(x))).toEqual(['64.0%', '51.1%']);
    expect(resp.rows.filter((r) => !r.missing).map((r) => r.n)).toEqual([236, 231]);
    expect(orrNote(resp, EN, HOME)).toBe(
      'The share of patients whose tumour shrank partly or completely. Difference: +12.9 percentage points (95% CI +4.0 to +21.8).',
    );
    const os = go<TteResult>(tteBody('OS'));
    expect(osNote(os, EN, HOME)).toBe(
      `Deaths: 46 | 59. HR 0.72 (95% CI 0.49–1.06), p 0.095. ${EN.t('tte.osCaution')}`,
    );
    const ae = aeShares(go<AggregateResult>(aeBody('any', true, false), SAF));
    expect(ae.map((a) => a.n)).toEqual([232, 228]);
    expect(ae.map((a) => EN.fmt.pct(a.share))).toEqual(['87.9%', '77.2%']);
    expect(EN.fmt.months(followUp(go<KmResult>(FOLLOW_UP)))).toBe('15.0');
  });
  it('grade ≥ 3 shares are counted in the safety population (460 treated of 467 randomized)', () => {
    // on this seed every treated patient received the arm they were randomized to, so the arm
    // counts agree; the run's own population says which group was counted
    const saf = go<AggregateResult>(aeBody('any', true, false), SAF);
    expect(saf.group).toMatchObject({ population: 'SAF', count: 460 });
    expect(aeShares(saf).map((a) => a.n)).toEqual([232, 228]);
  });
  it('one patient, no patients, one arm only: every sentence is neutral and nothing throws', () => {
    expect(go<ResponseResult>(RESPONSE, ONE).group.count).toBe(1);
    const groups = [
      ONE,
      where({ field: 'ADSL.TRT01P', op: 'in', value: [ARMS[1]] }),
      where({ field: 'ADSL.REGION1', op: 'in', value: ['NORTH AMERICA'] }),
    ];
    for (const g of groups) {
      const pfs = comparison(go<TteResult>(tteBody('PFS'), g), EN);
      const s = heroSentence(pfs, EN, HOME);
      expect(s.length).toBeGreaterThan(10);
      if (!pfs.hr) expect(s).not.toMatch(/lower risk|higher risk|same risk/);
      const os = go<TteResult>(tteBody('OS'), g);
      expect(osNote(os, EN, HOME)).toMatch(/^Deaths: /);
      const resp = go<ResponseResult>(RESPONSE, g);
      const note = orrNote(resp, EN, HOME);
      expect(note).toMatch(/^The share of patients/);
      expect(note).not.toMatch(/\.\.$/);
    }
    // one arm only: no difference, the reason in words
    const ctlOnly = go<ResponseResult>(RESPONSE, groups[1]);
    expect(orrNote(ctlOnly, EN, HOME)).toBe(
      `The share of patients whose tumour shrank partly or completely. ${EN.t('status.levels')}.`,
    );
    expect(orrPerArm(ctlOnly)[0]).toBeNull();
    // no patients
    const none = go<TteResult>(tteBody('PFS'), NONE);
    expect(none.group.count).toBe(0);
    expect(heroSentence(comparison(none, EN), EN, HOME)).toBe(HOME('noPatients'));
    expect(orrNote(go<ResponseResult>(RESPONSE, NONE), EN, HOME)).toBe(HOME('orrWhat'));
    expect(osNote(go<TteResult>(tteBody('OS'), NONE), EN, HOME)).toBe('Deaths: – | –.');
    expect(
      aeShares(go<AggregateResult>(aeBody('any', true, false), { ...NONE, population: 'SAF' })).map(
        (a) => a.share,
      ),
    ).toEqual([null, null]);
    expect(followUp(go<KmResult>(FOLLOW_UP, NONE))).toBeNull();
  });
  it('the difference text equals the Analysis page’s (orrModel) in every case, three languages', () => {
    const groups = [
      ITT,
      ONE,
      NONE,
      where({ field: 'ADSL.TRT01P', op: 'in', value: [ARMS[0]] }),
      where({ field: 'ADSL.ECOGBL', op: 'in', value: [1] }),
      // no responder in either arm: both rates 0%, the difference not estimable (out-of-range)
      where({ field: 'DERIVED.BOR', op: 'in', value: ['PD'] }),
      where({ field: 'ADSL.AGE', op: 'between', value: { min: 150 } }, 'RSEVAL'),
    ];
    for (const l of ['en', 'ja', 'zh'] as Locale[]) {
      const L = labelsFor(l);
      const statuses = new Set<string>();
      for (const g of groups) {
        const r = go<ResponseResult>(RESPONSE, g);
        statuses.add(r.difference?.status ?? 'none');
        expect(differenceText(r, L)).toBe(orrModel(r, { labels: L } as Ctx).differenceText);
      }
      expect([...statuses].sort()).toEqual(['levels', 'ok', 'out-of-range']);
    }
  });
  it('the first paint’s labels name the arms as the chart labels do', () => {
    for (const l of ['en', 'ja', 'zh'] as Locale[]) {
      const t = tr(l, 'chart');
      const light = readoutLabels(MESSAGES[l], t, makeFormat(l, t('nr')));
      const full = labelsFor(l);
      for (const k of [...ARMS, null]) expect(light.value(ARM, k)).toBe(full.value(ARM, k));
      expect(light.value('ADSL.TRT01A', ARMS[0])).toBe(full.value('ADSL.TRT01A', ARMS[0]));
    }
  });
  it('the first paint’s labels report a missing `values` namespace instead of showing stored values', () => {
    const errors: unknown[] = [];
    const original = console.error;
    console.error = (...a: unknown[]) => void errors.push(a.join(' '));
    try {
      const { values: _dropped, ...rest } = MESSAGES.ja;
      void _dropped;
      const t = tr('ja', 'chart');
      readoutLabels(rest, t, makeFormat('ja', t('nr')));
    } finally {
      console.error = original;
    }
    expect(errors).toEqual(['MISSING_NAMESPACE: values (see src/i18n/scopes.ts)']);
  });
});

describe('edge sentences in three languages: whole, with their punctuation', () => {
  it('no responder in either arm: the ORR note says why there is no difference', () => {
    const r = go<ResponseResult>(
      RESPONSE,
      where({ field: 'DERIVED.BOR', op: 'in', value: ['PD'] }),
    );
    expect(r.difference?.status).toBe('out-of-range');
    expect(orrNote(r, EN, HOME)).toBe(
      `The share of patients whose tumour shrank partly or completely. ${EN.t('orr.notEstimableWhy')}`,
    );
  });
  it('no doubled or missing full stops in en, ja and zh (no patients, one patient, one arm)', () => {
    const groups = [
      NONE,
      ONE,
      where({ field: 'ADSL.TRT01P', op: 'in', value: [ARMS[1]] }),
      where({ field: 'DERIVED.BOR', op: 'in', value: ['PD'] }),
    ];
    for (const l of ['en', 'ja', 'zh'] as Locale[]) {
      const L = labelsFor(l);
      const H = tr(l, 'home.readout');
      for (const g of groups) {
        const texts = [
          heroSentence(comparison(go<TteResult>(tteBody('PFS'), g), L), L, H),
          osNote(go<TteResult>(tteBody('OS'), g), L, H),
          orrNote(go<ResponseResult>(RESPONSE, g), L, H),
        ];
        for (const x of texts) {
          expect(x, `${l} ${x}`).not.toMatch(/[.。]{2}|[.。] ?[.。]|。\.|\.。/);
          expect(x, `${l} ${x}`).toMatch(l === 'en' ? /\.$/ : /。$/);
          expect(x).not.toMatch(/\{|\}|undefined|null|NaN/);
        }
      }
    }
  });
});

describe('the most common adverse events: the top 8 terms (D46)', () => {
  const terms = (g: unknown) =>
    go<AggregateResult>(aeBody('term', false, false), { ...(g as object), population: 'SAF' });
  /** Patients of both arms with the term (the sort key). */
  const total = (r: AggregateResult, k: string) =>
    r.cells.filter((c) => String(c.key[0]) === k).reduce((a, c) => a + c.subjects, 0);
  it('the default group: 8 terms, most patients first, the 8th above the 9th', () => {
    const r = terms(ITT);
    const top = topTerms(r);
    expect(AE_TOP).toBe(8);
    expect(top).toHaveLength(8);
    const n = top.map((k) => total(r, k));
    expect(n).toEqual([...n].sort((a, b) => b - a));
    expect(top.slice(0, 3)).toEqual(['Low neutrophil count', 'Tiredness', 'Diarrhoea']);
    expect(n.slice(0, 3)).toEqual([339, 214, 211]);
  });
  it('fewer than 8 terms: all of them; a tie keeps the dictionary order', () => {
    const r = terms(ONE);
    const top = topTerms(r);
    expect(top.length).toBeLessThan(8);
    expect(top.length).toBeGreaterThan(0);
    // one patient: every term has 1 patient, so the order is the dictionary's (bucket order)
    const dict = r.dims[0]!.buckets.map((b) => String(b.key));
    expect(top).toEqual([...top].sort((a, b) => dict.indexOf(a) - dict.indexOf(b)));
    expect(new Set(top.map((k) => total(r, k)))).toEqual(new Set([1]));
  });
  it('no patients in the safety population: no term', () => {
    expect(topTerms(terms(NONE))).toEqual([]);
  });
});

describe('the hazard-ratio scale', () => {
  it('1 is the middle, the ends 1/4 and 4, values beyond clamped and flagged', () => {
    expect(scalePos(1)).toEqual({ at: 0.5, out: false });
    expect(scalePos(0.25).at).toBeCloseTo(0);
    expect(scalePos(4).at).toBeCloseTo(1);
    expect(scalePos(0.1)).toEqual({ at: 0, out: true });
    expect(scalePos(10)).toEqual({ at: 1, out: true });
    expect(scalePos(0.73).at).toBeLessThan(0.5);
  });
});

describe('each tile’s link carries its state', () => {
  it('the Analysis page reads the address the overview writes (and writes the same)', () => {
    for (const ep of ['PFS', 'OS'] as const) {
      const href = homeHref('km', ep);
      const [path, rest] = href.split('?');
      const query = (rest ?? '').split('#')[0]!;
      expect(path === '/analysis' || path === '/analysis#analysis-km-title').toBe(true);
      expect(readState(new URLSearchParams(query)).ep).toBe(ep);
      expect(query).toBe(writeState({ ...DEFAULT_STATE, ep }));
      expect(href.endsWith('#analysis-km-title')).toBe(true);
    }
  });
  it('every tile: its page and anchor', () => {
    const want: Record<HomeTile, string> = {
      readout: '/analysis#analysis-tte-title',
      km: '/analysis#analysis-km-title',
      response: '/analysis#analysis-resp',
      flow: '/analysis#analysis-flow-title',
      ae: '/analysis#analysis-safety',
      baseline: '/explore',
    };
    for (const [k, v] of Object.entries(want)) expect(homeHref(k as HomeTile)).toBe(v);
    expect(homeHref('response', 'OS')).toBe(want.response);
    expect(DEST.baseline).toBe('explore');
    expect(ANCHOR.baseline).toBeNull();
  });
});

describe('the key results run exactly READOUT_REQUESTS (what the consistency check reads for V14)', () => {
  const src = readFileSync(new URL('./Readout.tsx', import.meta.url), 'utf8');
  it('builds no request of its own: from the request module it takes ARM only, and writes no request literal', () => {
    // every import from the request module, with or without the .ts suffix, by name or namespace
    const imports = [
      ...src.matchAll(/import\s+([^;]*?)\s+from\s+'[^']*\/pages\/requests(?:\.ts)?'/g),
    ];
    expect(imports.length).toBe(1);
    expect(imports[0]![1]!.replace(/\s+/g, ' ').trim()).toBe('{ ARM }');
    // the shape of a request (src/ui/pages/requests.ts, docs/request-protocol.md): `v: 1`, a
    // request `type`, a `source` dataset, a `metric`, a `by` list, `steps`, `subgroups`, `rows`
    const literal =
      /\bv:\s*1\b|\btype:\s*['"](aggregate|km|tte|forest|response|table1|flow)['"]|\bsource:\s*['"]AD|\bmetric:\s*\{|\bby:\s*[[{'"]|\b(steps|subgroups|rows):\s*\[/;
    expect(src).not.toMatch(literal);
    // nor a builder or request constant reached another way (a re-export, an alias)
    expect(src).not.toMatch(
      /\b(tteBody|kmBody|aeBody|aeMapBody|responseBody|forestBody|SUBSEQUENT|TABLE1|ARM_BY_BOR)\b/,
    );
  });
  it('runs every request of the list', () => {
    const taken = /const \{([^}]*)\} = READOUT_REQUESTS;/.exec(src)?.[1] ?? '';
    const alias = Object.fromEntries(
      [...taken.matchAll(/(\w+): (\w+)/g)].map((m) => [m[1]!, m[2]!]),
    );
    const ran = new Set([
      ...[...src.matchAll(/\bone\((\w+)/g)].map((m) => m[1]!),
      ...[...src.matchAll(/useView\([^)]*?, (\w+), null/g)].map((m) => m[1]!),
    ]);
    for (const k of Object.keys(READOUT_REQUESTS)) {
      expect(alias[k], `READOUT_REQUESTS.${k} is taken by Readout.tsx`).toBeDefined();
      expect(ran.has(alias[k]!), `Readout.tsx runs READOUT_REQUESTS.${k}`).toBe(true);
    }
  });
});
