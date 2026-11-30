import { describe, expect, it } from 'vitest';
import { validate, type ErrorCode } from '../../engine/query/index.ts';
import en from '../../i18n/en.json';
import ja from '../../i18n/ja.json';
import zh from '../../i18n/zh.json';
import { fromCondition, indexDraft, newLeaf, toGroup, type DNode, type Draft } from './draft.ts';
import { PLACE, placeErrors, type Slot } from './errors.ts';
import { pickField } from './fields.ts';

const kindOf = (f: string) => pickField(f)?.kind ?? null;
const draft = (where: DNode, extra: Partial<Draft> = {}): Draft => ({
  v: 1,
  population: 'ITT',
  where,
  ...extra,
});
const tree = (x: unknown) => fromCondition(x);

/** Where the errors of a draft land: `slot@path text` for inputs, `top CODE` for the rest. */
function land(d: Draft): string[] {
  const ix = indexDraft(d);
  const p = placeErrors(validate(toGroup(d)), ix, kindOf);
  const out: string[] = [];
  for (const [key, m] of p.at)
    for (const [slot, e] of m) out.push(`${e.code} ${slot}@${ix.pathOf.get(key)} ${e.text}`);
  for (const e of p.top) out.push(`${e.code} top`);
  return out;
}

const SEX = { field: 'ADSL.SEX', op: 'in', value: ['F'] };
const chain = (n: number): unknown => (n <= 1 ? { and: [] } : { and: [chain(n - 1)] });

/** One case per error code (two where a code can land at an input or above the builder). */
const CASES: [ErrorCode, Draft, string[]][] = [
  [
    'UNREADABLE',
    draft({
      key: 'r',
      t: 'raw',
      raw: Object.defineProperty({}, 'field', {
        enumerable: true,
        get() {
          throw new Error('no');
        },
      }),
    }),
    ['UNREADABLE top'],
  ],
  ['VERSION', draft(tree(SEX), { v: 2 }), ['VERSION top']],
  ['POPULATION', draft(tree(SEX), { population: 'ALL' }), ['POPULATION top']],
  ['UNKNOWN_KEY', draft(tree({ ...SEX, note: 1 })), ['UNKNOWN_KEY top']],
  [
    'MISSING_KEY',
    draft(tree({ and: [{ field: 'ADSL.AGE', op: 'lt' }, { exists: 'ADAE' }] })),
    ['MISSING_KEY value@where.and[0] enterValue', 'MISSING_KEY top'],
  ],
  [
    'NODE_SHAPE',
    draft({ key: 'a', t: 'and', kids: [{ ...newLeaf(), key: 'l' }, tree(5)] }),
    ['NODE_SHAPE field@where.and[0] chooseField', 'NODE_SHAPE top'],
  ],
  [
    'UNKNOWN_FIELD',
    draft(tree({ field: 'ADSL.NOPE', op: 'in', value: ['x'] })),
    ['UNKNOWN_FIELD top'],
  ],
  ['UNKNOWN_OP', draft(tree({ field: 'ADSL.SEX', op: 'eq', value: 'F' })), ['UNKNOWN_OP top']],
  ['OP_KIND', draft(tree({ field: 'ADSL.DTHFL', op: 'isMissing' })), ['OP_KIND top']],
  [
    'VALUE_TYPE',
    draft(
      tree({
        and: [
          { field: 'ADSL.AGE', op: 'between', value: { min: '6o' } },
          { field: 'ADSL.AGE', op: 'gt', value: 'x' },
          { field: 'ADSL.RANDDT', op: 'between', value: { max: 20230101 } },
          { field: 'ADSL.SEX', op: 'in', value: [null] },
        ],
      }),
    ),
    [
      'VALUE_TYPE min@where.and[0] number',
      'VALUE_TYPE value@where.and[1] number',
      'VALUE_TYPE max@where.and[2] date',
      'VALUE_TYPE top',
    ],
  ],
  [
    'VALUE_NOT_ALLOWED',
    draft(tree({ field: 'ADSL.SEX', op: 'in', value: ['Q'] })),
    ['VALUE_NOT_ALLOWED top'],
  ],
  [
    'EMPTY',
    draft(
      tree({
        and: [
          { field: 'ADSL.SEX', op: 'in', value: [] },
          { field: 'ADSL.AGE', op: 'between', value: {} },
        ],
      }),
    ),
    ['EMPTY value@where.and[0] emptyList', 'EMPTY value@where.and[1] emptyRange'],
  ],
  [
    'DATE_INVALID',
    draft(tree({ field: 'ADSL.RANDDT', op: 'between', value: { min: '2023-02-29' } })),
    ['DATE_INVALID min@where date'],
  ],
  [
    'RANGE_REVERSED',
    draft(tree({ field: 'ADSL.AGE', op: 'between', value: { min: 70, max: 60 } })),
    ['RANGE_REVERSED value@where reversed'],
  ],
  ['EXISTS_DATASET', draft(tree({ exists: 'ADSL', where: { and: [] } })), ['EXISTS_DATASET top']],
  [
    'EXISTS_NESTED',
    draft(tree({ exists: 'ADAE', where: { exists: 'ADAE', where: { and: [] } } })),
    ['EXISTS_NESTED top'],
  ],
  ['FIELD_DATASET', draft(tree({ exists: 'ADAE', where: SEX })), ['FIELD_DATASET top']],
  [
    'RECORD_FIELD',
    draft(tree({ field: 'ADAE.ATOXGRN', op: 'in', value: [3] })),
    ['RECORD_FIELD top'],
  ],
  [
    'AT_LEAST',
    draft(tree({ exists: 'ADAE', atLeast: 0, where: { and: [] } })),
    ['AT_LEAST atLeast@where atLeast'],
  ],
  ['TOO_DEEP', draft(tree(chain(13))), ['TOO_DEEP top']],
  [
    'TOO_LARGE',
    draft(
      tree({
        and: [
          {
            field: 'ADSL.USUBJID',
            op: 'in',
            value: Array.from({ length: 1001 }, (_, i) => `S${i}`),
          },
          ...Array.from({ length: 499 }, () => SEX),
        ],
      }),
    ),
    ['TOO_LARGE value@where.and[0] tooMany', 'TOO_LARGE top'],
  ],
];

describe('every error code lands at its input or above the builder', () => {
  it('the cases cover the 21 codes', () => {
    expect(CASES.map((c) => c[0]).sort()).toEqual(Object.keys(PLACE).sort());
    expect(Object.keys(PLACE)).toHaveLength(21);
  });
  it.each(CASES)('%s', (_code, d, expected) => {
    expect(land(d)).toEqual(expected);
  });
  it('a code placed "top" never lands at an input', () => {
    for (const [, d] of CASES)
      for (const line of land(d)) {
        const code = line.split(' ')[0] as ErrorCode;
        if (PLACE[code] === 'top') expect(line).toBe(`${code} top`);
      }
  });
  it('an input shows its first error only', () => {
    const d = draft(tree({ field: 'ADSL.RANDDT', op: 'between', value: { min: 'x', max: 'y' } }));
    const placed = placeErrors(validate(toGroup(d)), indexDraft(d), kindOf);
    const m = placed.at.get(d.where.key)!;
    expect([...m.keys()] as Slot[]).toEqual(['min', 'max']);
  });
});

describe('every text has a translation', () => {
  const texts = new Set<string>();
  for (const [, d] of CASES)
    for (const line of land(d)) if (!line.endsWith(' top')) texts.add(line.split(' ')[2]!);
  it.each([
    ['en', en],
    ['ja', ja],
    ['zh', zh],
  ])('%s', (_l, dict) => {
    const ex = (
      dict as { explore: { error: Record<string, string>; code: Record<string, string> } }
    ).explore;
    for (const t of texts) expect(ex.error[t], t).toBeTruthy();
    for (const c of Object.keys(PLACE)) expect(ex.code[c], c).toBeTruthy();
  });
});
