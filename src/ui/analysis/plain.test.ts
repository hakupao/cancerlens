/**
 * Plain language and term explanations on the analysis page: every tile has its plain wording
 * and its "how to read" line in the three languages; the overlay only replaces keys that exist;
 * the address key; the term dictionary (keys of data-spec §8, one sentence each, in the three
 * languages) and where a term is explained (the first occurrence, a whole word).
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import en from '../../i18n/en.json';
import ja from '../../i18n/ja.json';
import zh from '../../i18n/zh.json';
import { termEntries, termHits } from '../components/Term';
import { DEFAULT_STATE, readState, writeState } from './address';
import { PLAIN_TILES, plainMessages } from './plain';

const LANGS = { en, ja, zh } as unknown as Record<'en' | 'ja' | 'zh', Record<string, unknown>>;
type Tree = { [k: string]: string | Tree };
const get = (t: unknown, path: string[]): unknown =>
  path.reduce<unknown>((o, k) => (o && typeof o === 'object' ? (o as Tree)[k] : undefined), t);
const leaves = (t: Tree, path: string[] = []): string[][] =>
  Object.entries(t).flatMap(([k, v]) =>
    typeof v === 'object' ? leaves(v, [...path, k]) : [[...path, k]],
  );
const src = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
const PAGE =
  src('../pages/AnalysisPage.tsx') +
  src('./ResponseCharts.tsx') +
  src('./CompetingSection.tsx') +
  src('./GenomicsSection.tsx') +
  src('./ReplaySection.tsx');

describe('plain language: every tile', () => {
  it('the tiles of the page are exactly the plain tiles', () => {
    const ids = [...PAGE.matchAll(/<(?:ViewTile|DataTile)\s+id="analysis-([a-z0-9]+)"/g)].map(
      (m) => m[1],
    );
    // a tile's id written out, or given by the section's `tile(name)` (`analysis-<name>` on the
    // page, the dashboard's own id on the dashboard)
    const own = [
      ...PAGE.matchAll(/\n\s+(?:id="analysis-|\{\.\.\.tile\(')([a-z0-9]+)(?:"|'\)\})\n\s+howTo=/g),
    ].map((m) => m[1]);
    expect(new Set(own)).toEqual(new Set(PLAIN_TILES));
    expect(ids.every((i) => (PLAIN_TILES as readonly string[]).includes(i!))).toBe(true);
  });
  it.each(['en', 'ja', 'zh'] as const)(
    '%s: a how-to line per tile, one sentence, no result',
    (l) => {
      for (const tile of PLAIN_TILES) {
        const s = get(LANGS[l], ['plain', 'read', tile]);
        expect(typeof s, tile).toBe('string');
        expect((s as string).length).toBeGreaterThan(20);
        // reading instructions, never a result of the data: only the scale's own marks (100%, 30%, the
        // line at 1, "2 groups", the drug code), no estimate
        expect(s as string, tile).not.toMatch(/\d+[.,]\d/);
        for (const n of (s as string).match(/\d+/g) ?? [])
          expect(['1', '2', '30', '100', '3318'], tile).toContain(n);
      }
    },
  );
  it.each(['en', 'ja', 'zh'] as const)(
    '%s: every overlay key replaces an existing text (a typo would be silently unused)',
    (l) => {
      const over = get(LANGS[l], ['plain', 'overlay']) as Tree;
      const keys = leaves(over);
      expect(keys.length).toBeGreaterThan(100);
      for (const k of keys) expect(typeof get(LANGS[l], k), k.join('.')).toBe('string');
    },
  );
  it('the three languages overlay the same keys', () => {
    const k = (l: 'en' | 'ja' | 'zh') =>
      leaves(get(LANGS[l], ['plain', 'overlay']) as Tree)
        .map((p) => p.join('.'))
        .sort();
    expect(k('ja')).toEqual(k('en'));
    expect(k('zh')).toEqual(k('en'));
  });
  it('the overlay replaces only its keys; the original is left as it is', () => {
    const m = plainMessages(LANGS.en);
    expect(get(m, ['chart', 'ci95'])).toBe('Likely range (95%)');
    expect(get(m, ['chart', 'patients'])).toBe(get(LANGS.en, ['chart', 'patients']));
    expect(get(LANGS.en, ['chart', 'ci95'])).toBe('95% CI');
    // every tile title and caption the page shows by a key of `views` / `analysis` with a
    // technical word has a plain one
    for (const k of [
      'views.km.pfs.title',
      'views.km.os.title',
      'views.km.dor.title',
      'views.tte.pfs.title',
      'views.tte.pfs.caption',
      'views.forest.caption.pfs',
      'views.response.title',
      'analysis.orr.title.bor',
      'analysis.borbar.title.bor',
      'analysis.ae.table.caption',
      'analysis.ae.bfly.title.all',
      'analysis.ae.bfly.caption',
    ])
      expect(get(m, k.split('.')), k).not.toBe(get(LANGS.en, k.split('.')));
  });
  it('the AE table keeps the demo dictionary wording of data-spec §6 in both modes', () => {
    for (const l of ['en', 'ja', 'zh'] as const)
      expect(get(plainMessages(LANGS[l]), ['analysis', 'ae', 'table', 'title'])).toBe(
        get(LANGS[l], ['analysis', 'ae', 'table', 'title']),
      );
  });
});

describe('plain language: wording rules (fix round 1)', () => {
  /** Every plain text of a language: the overlay, the how-to lines and the term explanations. */
  const texts = (l: 'en' | 'ja' | 'zh') => {
    const plain = get(LANGS[l], ['plain']) as Tree;
    const all = [
      ...leaves(plain['overlay'] as Tree).map((k) => get(plain['overlay'], k) as string),
      ...Object.values(plain['read'] as Record<string, string>),
      ...Object.values(
        get(LANGS[l], ['term']) as Record<string, { def: string; match: string }>,
      ).flatMap((t) => [t.def, t.match]),
    ];
    return all;
  };
  it('a treatment arm is never a "group" / グループ / 组 (those name the current group only)', () => {
    const rules = {
      en: [/current group|organ-system group/gi, /\bgroups?\b/i],
      ja: [/現在のグループ|器官系グループ|サブグループ/g, /グループ/],
      zh: [/治疗组|对照组|当前组|系统分组|亚组|入组|KVR-3318 组/g, /组/],
    } as const;
    for (const l of ['en', 'ja', 'zh'] as const)
      for (const t of texts(l))
        // placeholders ({groups}) are not words
        expect(t.replace(/\{[^{}]*\}/g, '').replace(rules[l][0], ''), `${l}: ${t}`).not.toMatch(
          rules[l][1],
        );
  });
  it('an adverse event is a health problem during treatment, never a side effect (no cause implied)', () => {
    for (const [l, re] of [
      ['en', /side.?effect/i],
      ['ja', /副作用/],
      ['zh', /副作用/],
    ] as const)
      for (const t of texts(l)) expect(t, `${l}: ${t}`).not.toMatch(re);
  });
  it('PFS includes death; ja says イベント, not 出来事; zh percentage points are 百分点; no efficacy verdict', () => {
    for (const [l, re] of [
      ['en', /alive/i],
      ['ja', /生存/],
      ['zh', /存活/],
    ] as const) {
      const o = get(LANGS[l], ['plain', 'overlay']);
      expect(get(o, ['analysis', 'ep', 'PFS']), l).toMatch(re);
      expect(get(o, ['views', 'km', 'pfs', 'title']), l).toMatch(re);
    }
    for (const t of texts('ja')) expect(t).not.toMatch(/出来事|効いた|体の不調/);
    // the forest plot shows an event ratio, not a difference in time
    for (const l of ['en', 'ja', 'zh'] as const)
      for (const t of texts(l))
        expect(t, `${l}: ${t}`).not.toMatch(/difference in time|期間の差|时间的差/);
    // progression (PD) is growth by 20% or a new tumour: the short label says both
    for (const [l, re] of [
      ['en', /PD \{[^}]*new[^}]*\}/],
      ['ja', /PD \{[^}]*新[^}]*\}/],
      ['zh', /PD \{[^}]*新[^}]*\}/],
    ] as const)
      expect(get(LANGS[l], ['plain', 'overlay', 'chart', 'responseCode']), l).toMatch(re);
    for (const t of texts('zh')) expect(t).not.toMatch(/个百分比|（百分比）|有效/);
    // a how-to line or caption says nothing about the data ("few patients have died")
    for (const l of ['en', 'ja', 'zh'] as const)
      for (const t of texts(l))
        expect(t, `${l}: ${t}`).not.toMatch(/Few patients|死亡はまだ少数|死亡的患者还不多/);
  });
  it('the OS caution in plain words: early, so only a description; no study jargon', () => {
    for (const [l, bad] of [
      ['en', /interim|secondary endpoint|data cut-off/i],
      ['ja', /中間|副次評価項目|データカットオフ/],
      ['zh', /中期|次要终点|数据截止/],
    ] as const) {
      const s = get(LANGS[l], ['plain', 'overlay', 'chart', 'tte', 'osCaution']) as string;
      expect(typeof s, l).toBe('string');
      expect(s, l).not.toMatch(bad);
      // the technical sentence gives the reason: an early (interim) look at this cut-off
      expect(get(LANGS[l], ['chart', 'tte', 'osCaution']), l).toMatch(/interim|中間|中期/);
    }
  });
  it('the p value says its direction (smaller: harder to explain by chance)', () => {
    for (const [l, re] of [
      ['en', /smaller: harder to explain by chance/],
      ['ja', /小さいほど偶然では説明しにくい/],
      ['zh', /越小越难用偶然解释/],
    ] as const)
      expect(get(LANGS[l], ['plain', 'overlay', 'chart', 'tte', 'p']), l).toMatch(re);
  });
  it('term matching words are noun phrases, not pieces of a sentence', () => {
    for (const l of ['en', 'ja', 'zh'] as const)
      for (const t of termEntries(LANGS[l]))
        for (const w of t.words)
          expect(w, `${l} ${t.key}`).not.toMatch(
            /^(the|a|an) |higher a line|below 1|より小さ|小于|线越高|線が高く|さまざまな患者|kinds of patients|^Course of$/i,
          );
  });
});

describe('plain language: the address', () => {
  it('only `1` is on; written as plain=1; other values fall back', () => {
    expect(readState(new URLSearchParams('plain=1')).plain).toBe(true);
    for (const v of ['true', '', 'yes', '00'])
      expect(readState(new URLSearchParams(`plain=${v}`))).toEqual(DEFAULT_STATE);
    expect(writeState({ ...DEFAULT_STATE, plain: true })).toBe('plain=1');
    const s = { ...DEFAULT_STATE, plain: true, aeG3: true, cbor: true };
    expect(readState(new URLSearchParams(writeState(s)))).toEqual(s);
    // plain=0 is kept when another switch writes the address (the remembered choice may not
    // turn it on again)
    const off = readState(new URLSearchParams('plain=0'));
    expect(off).toEqual({ ...DEFAULT_STATE, plainOff: true });
    expect(writeState({ ...off, aeRel: true })).toBe('aerel=1&plain=0');
  });
});

describe('term explanations', () => {
  const SPEC = readFileSync(new URL('../../../docs/data-spec.md', import.meta.url), 'utf8');
  const glossary = SPEC.slice(SPEC.indexOf('## 8. Glossary'), SPEC.indexOf('## 9.'));
  const KEYS = new Set([...glossary.matchAll(/^\| ([a-z0-9_]+) \|/gm)].map((m) => m[1]));
  it.each(['en', 'ja', 'zh'] as const)('%s: keys of data-spec §8, one sentence each', (l) => {
    const t = termEntries(LANGS[l]);
    expect(t.length).toBe(25);
    for (const e of t) {
      expect(KEYS.has(e.key), e.key).toBe(true);
      expect(e.words.length).toBeGreaterThan(0);
      // one sentence: one full stop, at the end
      const stops = e.def.match(/[.。](?=\s|$)/g) ?? [];
      expect(stops.length, `${e.key}: ${e.def}`).toBe(1);
      expect(e.def).toMatch(/[.。]$/);
    }
  });
  it('the three languages explain the same terms', () => {
    const k = (l: 'en' | 'ja' | 'zh') => termEntries(LANGS[l]).map((e) => e.key);
    expect(k('ja')).toEqual(k('en'));
    expect(k('zh')).toEqual(k('en'));
  });
  it('the first occurrence only, a whole word, once per tile', () => {
    const E = termEntries(LANGS.en);
    const seen = new Set<string>();
    const a = termHits('Progression-free survival (PFS) and the hazard ratio', E, seen);
    expect(a.map((h) => h.e.key)).toEqual(['pfs', 'hr']);
    expect(a[0]!.at).toBe(0);
    // already explained in this tile: not again
    expect(termHits('The hazard ratio again', E, seen)).toEqual([]);
    // not inside another word
    expect(termHits('Unrandomizedly', E, new Set())).toEqual([]);
    // case: "Randomized" at the start of a sentence
    expect(termHits('Randomized patients', E, new Set()).map((h) => h.e.key)).toEqual([
      'randomization',
    ]);
  });
});
