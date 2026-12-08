/**
 * A condition of docs/request-protocol.md §1 in words, for the tags of the current group and
 * the explore page. Pure: the words come from the dictionaries (`groupText` in src/i18n/*.json)
 * through `t`, the variable names through `label`, the order of ordinal values through `order`,
 * the names of categorical values through `name` (the pages pass the dictionary's, Step 21 U1;
 * without it a value is written as stored).
 * Any valid condition can be written (leaf, and, or, not, exists).
 *
 * - A variable is its label and name: `Age (AGE)`; a field without a label is its name. With
 *   `codes` false (the data page's "Labels" mode, and every page outside the data page: D58 ⑧),
 *   a labelled variable is its label alone: `Age`.
 * - Conditions on one field read as one: `Baseline ECOG (ECOGBL): 0, 2`; adjacent values of an
 *   ordinal as a span `3–5`; the bins of a number (`between { min }` and `lt`) as `60 ≤ … < 70`;
 *   a closed range in words, both ends included (`−40 to −20 (inclusive)`, `2024-01-01 to
 *   2024-06-30 (inclusive)`, as `between` is closed: docs/request-protocol.md). Negative numbers use the
 *   minus sign (U+2212); text values and flags (`Y` / `N`) are kept as written.
 * - A record-level condition starts with a short prefix: `ADAE ≥ 1 record: …`.
 * - Values are joined with the list separator (`, `, `、`); when one of them holds that separator
 *   itself (`COLON, ASCENDING`), with semicolons (`; `, `；`) instead; when one of them holds a
 *   semicolon (`;`, or `；` in Chinese and Japanese), every value is quoted (`“…”` in English and
 *   in Chinese (D56 ④), `『…』` in Japanese, whose `not` is `「…」ではない`) and they are joined
 *   with semicolons. Beside a curly quote, a space whose other side is a Chinese or Japanese
 *   character (or full-width punctuation) is dropped (`“…”或 …`, `不是“…”`, D57 ④); a space whose
 *   other side is a Latin letter, a digit or half-width punctuation stays (`SEX: “…”`,
 *   `“…” or …`), as the dictionaries space Chinese and Japanese from Latin letters and digits.
 * - and / or join their parts; a part that is itself a list of several is put in brackets (no
 *   space between a connective and a full-width bracket or quote).
 * - `describeParts` splits the text in two: the head (the variable, with its prefix) and the
 *   tail (the values), so a tag can shorten the head and always show the values. A list of more
 *   than 5 values is shortened there to its first 3 and the number of the others (`A, B, C and 4
 *   more`); `describeCondition` always writes every value (a tag's title and screen-reader text).
 */

export type Translate = (key: string, values?: Record<string, string | number>) => string;
/** The label of a field id (`ADSL.AGE` -> `Age`), or null. */
export type Label = (field: string) => string | null;
/** The values of an ordinal field in order (null: not an ordinal). */
export type Order = (field: string) => readonly unknown[] | null;
/** The name of a categorical value of a field in the reader's language, or null (as stored). */
export type ValueName = (field: string, value: unknown) => string | null;

const isObj = (x: unknown): x is Record<string, unknown> =>
  typeof x === 'object' && x !== null && !Array.isArray(x);
const list = (n: Record<string, unknown>, k: 'and' | 'or'): unknown[] | null =>
  Array.isArray(n[k]) ? (n[k] as unknown[]) : null;

/** A value as written; a negative number with the minus sign. */
const valueText = (v: unknown) =>
  typeof v === 'number' ? (v < 0 ? `−${String(-v)}` : String(v)) : String(v);

/** The one field that a node of leaves under and / or reads, or null. */
function oneField(node: unknown): string | null {
  if (!isObj(node)) return null;
  if (typeof node['field'] === 'string') return node['field'];
  const kids = list(node, 'and') ?? list(node, 'or');
  if (!kids || kids.length === 0) return null;
  const fs = kids.map(oneField);
  return fs.every((f) => f !== null && f === fs[0]) ? fs[0]! : null;
}

interface Ctx {
  t: Translate;
  label: Label;
  order: Order;
  name: ValueName;
  /** Shorten lists of more than `LIST_SHOWN_MAX` values. */
  short: boolean;
  /** Write a labelled variable's name after its label. */
  codes: boolean;
}

/** A tag lists at most this many values whole; a longer list shows `LIST_SHOWN_SHORT`. */
export const LIST_SHOWN_MAX = 5;
export const LIST_SHOWN_SHORT = 3;

/** Adjacent values of a numeric ordinal (two or more, in list order, every value a number, such
 * as toxicity grades): their first and last. Named values (CR, PR, SD) are always listed: a span
 * would hide the ones in between. */
function span(values: unknown[], field: string, order: Order): [unknown, unknown] | null {
  const o = order(field);
  if (!o || values.length < 2 || !values.every((v) => typeof v === 'number')) return null;
  const at = values.map((v) => o.indexOf(v));
  if (at.some((i, k) => i < 0 || (k > 0 && i !== at[k - 1]! + 1))) return null;
  return [values[0], values[values.length - 1]];
}

function test(leaf: Record<string, unknown>, c: Ctx): string {
  const { t } = c;
  const op = leaf['op'];
  const v = leaf['value'];
  const r = isObj(v) ? v : {};
  // a categorical value by its name (Step 21 U1), else as written
  const field = String(leaf['field']);
  const named = (x: unknown) => c.name(field, x) ?? valueText(x);
  switch (op) {
    case 'in':
    case 'notIn': {
      const vals = Array.isArray(v) ? v : [];
      const s = op === 'in' ? span(vals, String(leaf['field']), c.order) : null;
      // adjacent values: their names at both ends, as `between` writes them
      if (s) return t('span', { min: named(s[0]), max: named(s[1]) });
      const texts = vals.map(named);
      // a value that holds the list separator: semicolons; one that holds a semicolon too: every
      // value quoted, then semicolons
      const sep = t('sep');
      const semi = t('sepSemi');
      const hasSemi = texts.some((x) => x.includes(';') || x.includes(semi.trim()));
      const hasSep = texts.some((x) => x.includes(sep.trim()));
      const cut = c.short && texts.length > LIST_SHOWN_MAX;
      const shown = cut ? texts.slice(0, LIST_SHOWN_SHORT) : texts;
      const joined = hasSemi
        ? shown.map((x) => t('quoted', { x })).join(semi)
        : shown.join(hasSep ? semi : sep);
      const values = cut
        ? t('more', { values: joined, n: texts.length - LIST_SHOWN_SHORT })
        : joined;
      return t(op, { values });
    }
    case 'between':
      if ('min' in r && 'max' in r)
        return t('closed', { min: named(r['min']), max: named(r['max']) });
      return 'min' in r
        ? t('atLeast', { min: named(r['min']) })
        : t('atMost', { max: named(r['max']) });
    case 'lt':
    case 'gt':
      return t(op, { v: valueText(v) });
    case 'is':
      return v === 'Y' ? t('is_Y') : t('is_N');
    case 'isMissing':
    case 'notMissing':
      return t(op);
    default:
      return String(op);
  }
}

const isBin = (k: Record<string, unknown>) => {
  const kids = list(k, 'and');
  return !!kids && kids.length === 2 && isObj(kids[0]) && kids[0]['op'] === 'between';
};

/** The test of a node on one field (leaves under and / or), without the field. */
function tests(node: Record<string, unknown>, c: Ctx): string {
  if (typeof node['field'] === 'string') return test(node, c);
  const and = list(node, 'and');
  const kids = (and ?? list(node, 'or'))!.filter(isObj);
  if (kids.length === 1) return tests(kids[0]!, c);
  // one bin: between { min } and lt
  const [a, b] = kids;
  if (
    and &&
    kids.length === 2 &&
    a!['op'] === 'between' &&
    isObj(a!['value']) &&
    !('max' in a!['value']) &&
    b!['op'] === 'lt'
  )
    return c.t('range', { min: valueText(a!['value']['min']), max: valueText(b!['value']) });
  const parts = kids.map((k) => {
    const s = tests(k, c);
    const inner = list(k, 'and') ?? list(k, 'or');
    return inner && inner.length > 1 && !isBin(k) ? c.t('paren', { x: s }) : s;
  });
  return joinParts(parts, c.t(and ? 'andSep' : 'orSep'));
}

/** A part that starts or ends with a full-width bracket or quote. */
const FULL_OPEN = /^[（「『]/;
const FULL_CLOSE = /[）」』]$/;
/** Parts joined by a connective; no space between the connective and a full-width bracket or
 * quote (`または（…）`, `（…）且`, `かつ『…』`), which carries its own space. */
function joinParts(parts: string[], sep: string): string {
  return parts.reduce((out, p, i) => {
    if (i === 0) return p;
    let s = sep;
    if (FULL_CLOSE.test(out)) s = s.trimStart();
    if (FULL_OPEN.test(p)) s = s.trimEnd();
    return out + s + p;
  }, '');
}

function fieldText(field: string, c: Ctx): string {
  const name = field.slice(field.indexOf('.') + 1);
  const l = c.label(field);
  if (!l) return name;
  return c.codes ? c.t('field', { label: l, name }) : l;
}

/** The text of a condition in two parts: the variable (with its prefix) and the values. */
export interface Parts {
  head: string;
  tail: string;
}

function parts(node: unknown, c: Ctx): Parts {
  const { t } = c;
  if (!isObj(node)) return { head: '', tail: String(node) };
  const f = oneField(node);
  if (f !== null) return { head: t('head', { field: fieldText(f, c) }), tail: tests(node, c) };
  const and = list(node, 'and');
  const or = list(node, 'or');
  if (and || or) {
    const kids = (and ?? or)!;
    if (kids.length === 0) return { head: '', tail: t(and ? 'everyone' : 'nobody') };
    if (kids.length === 1) return parts(kids[0], c);
    const text = joinParts(
      kids.map((k) => {
        const s = whole(k, c);
        const inner = isObj(k) ? (list(k, 'and') ?? list(k, 'or')) : null;
        return inner && inner.length > 1 && oneField(k) === null ? t('paren', { x: s }) : s;
      }),
      t(and ? 'andSep' : 'orSep'),
    );
    return { head: '', tail: text };
  }
  if ('not' in node) return { head: '', tail: t('not', { x: whole(node['not'], c) }) };
  if ('exists' in node) {
    const n = typeof node['atLeast'] === 'number' ? node['atLeast'] : 1;
    const where = node['where'];
    const inner = isObj(where) ? list(where, 'and') : null;
    const dataset = String(node['exists']);
    if (inner && inner.length === 0) return { head: '', tail: t('existsAny', { dataset, n }) };
    const p = parts(where, c);
    return { head: t('existsHead', { dataset, n }) + p.head, tail: p.tail };
  }
  return { head: '', tail: JSON.stringify(node) };
}

/** A Chinese or Japanese character or full-width punctuation. */
const CJK = '\u3000-\u30ff\u3400-\u9fff\uff00-\uffef';
const QUOTE_SPACE = new RegExp(`(?<=[${CJK}]) (?=“)|(?<=”) (?=[${CJK}])`, 'g');
/** No space between a curly quote and a CJK character (see the file header). */
const tight = (s: string) => s.replace(QUOTE_SPACE, '');

const whole = (node: unknown, c: Ctx) => {
  const p = parts(node, c);
  return p.head + p.tail;
};

const noOrder: Order = () => null;
const asStored: ValueName = () => null;

/** A condition in words, in two parts (see the file header). */
export function describeParts(
  node: unknown,
  t: Translate,
  label: Label,
  order: Order = noOrder,
  name: ValueName = asStored,
  codes = true,
): Parts {
  const p = parts(node, { t, label, order, name, short: true, codes });
  return { head: tight(p.head), tail: tight(p.tail) };
}

/** A condition in words. */
export function describeCondition(
  node: unknown,
  t: Translate,
  label: Label,
  order: Order = noOrder,
  name: ValueName = asStored,
  codes = true,
): string {
  return tight(whole(node, { t, label, order, name, short: false, codes }));
}
