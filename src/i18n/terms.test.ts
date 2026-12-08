import { describe, expect, it } from 'vitest';
import en from './en.json';
import ja from './ja.json';
import zh from './zh.json';

/**
 * One translation per term (Step 22): the forms the read-through replaced must not come back.
 * The terms follow docs/data-spec.md §8 (ランダム化, ログランク検定, 一次治療, 意向性治疗) and the dictionaries'
 * majority (割り付け, 増悪または死亡, ITT 集団).
 */
const FORBIDDEN: Record<'ja' | 'zh', { re: RegExp; use: string }[]> = {
  ja: [
    // §8 writes 「ランダム化（無作為化）」 once as a gloss; that form is allowed
    { re: /(?<!ランダム化（)無作為化/, use: 'ランダム化' },
    { re: /割付(?!り)/, use: '割り付け' },
    { re: /進行または死亡/, use: '増悪または死亡' },
    { re: /ITT 解析対象/, use: 'ITT 集団' },
    // §8 logrank: ログランク検定
    { re: /log-?rank/i, use: 'ログランク検定' },
    // §8 writes 一次治療; the lines after it in kanji too
    { re: /\d ?次治療/, use: '二次治療 / 三次治療' },
  ],
  zh: [{ re: /意向治疗/, use: '意向性治疗' }],
};

function strings(o: unknown, path: string, out: [string, string][]): [string, string][] {
  if (typeof o === 'string') out.push([path, o]);
  else if (Array.isArray(o)) o.forEach((v, i) => strings(v, `${path}[${i}]`, out));
  else if (o && typeof o === 'object')
    for (const [k, v] of Object.entries(o)) strings(v, path ? `${path}.${k}` : k, out);
  return out;
}

describe('dictionary terms: one translation each', () => {
  for (const [lang, dict] of [
    ['ja', ja],
    ['zh', zh],
  ] as const)
    it(lang, () => {
      const all = strings(dict, '', []);
      expect(all.length).toBeGreaterThan(1000);
      const hits = all.flatMap(([k, v]) =>
        FORBIDDEN[lang].filter((f) => f.re.test(v)).map((f) => `${k}: ${v} (use ${f.use})`),
      );
      expect(hits).toEqual([]);
    });
  it('the gloss of §8 is allowed; the bare forms are not', () => {
    const [rand, assign] = FORBIDDEN.ja;
    expect(rand!.re.test('ランダム化（無作為化）')).toBe(false);
    expect(rand!.re.test('無作為化からの月数')).toBe(true);
    expect(assign!.re.test('割り付けられた群')).toBe(false);
    expect(assign!.re.test('割付群')).toBe(true);
  });
});

describe('a field whose values are the left and right side says so in its name', () => {
  // its values are left / right, never colon / rectum (that is ADSL.PRIMSITE)
  const sided = Object.entries(en.values)
    .filter(([, v]) => Object.keys(v).join() === 'LEFT,RIGHT')
    .map(([k]) => k as keyof typeof en.fields);
  it('ADSL.PRIMSIDE and ADSL.STRAT2R in Chinese and Japanese', () => {
    expect(sided).toEqual(expect.arrayContaining(['ADSL_PRIMSIDE', 'ADSL_STRAT2R']));
    for (const k of sided) {
      expect(zh.fields[k], k).toContain('左右');
      expect(ja.fields[k], k).toContain('左右');
    }
  });
});
