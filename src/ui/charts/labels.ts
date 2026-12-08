/**
 * Display names for fields and values, from the dictionaries (src/i18n/*.json: `fields`,
 * `values`) with honest fallbacks: a field without a translated name shows its ADaM label (the
 * data page's, untranslated; a derived field the registry's label), never its id; a category
 * value without one shows the value as stored. Bins and periods are written from the bucket's
 * own bounds. Nothing here is English text of its own.
 *
 * `field` is the one name of a field everywhere a chart names it: titles, captions, the ⓘ text,
 * axes, table heads, the read-out summary, the dashboard. A date grouped by a period is named
 * with it: the dictionary's own text for that period (`ADSL_RANDDT__quarter`) when it has one,
 * else the name and the period (`chart.byPeriod`).
 */
import { pickField } from '../explore/fields.ts';
import type { Bucket, Key } from '../../engine/aggregate/index.ts';
import type { Format } from './format.ts';

/** Message keys cannot contain '.', which next-intl uses for nesting. */
export const msgKey = (s: string): string => s.replace(/\./g, '_');

/** A translator for one namespace, as next-intl's `useTranslations` returns. */
export type T = (key: string, values?: Record<string, string | number>) => string;

export interface Labels {
  /** Chart texts (the `chart` namespace). */
  t: T;
  fmt: Format;
  /** `axis`: an axis or a table head, with its unit ("Age, years"); `text`: a title, a caption,
   * the ⓘ text or a sentence read out, without it ("Age"). */
  field: (id: string, interval?: string, use?: 'axis' | 'text') => string;
  /** The display name of a bucket or level. `bucket` gives bin and period bounds. */
  value: (field: string, key: Key, bucket?: Bucket, interval?: string) => string;
  /** A two-sided comparison's other level when the group has none of its patients: the field's
   * first listed level other than `key` (absent where the labels carry no field registry, as on
   * the overview's first paint). */
  otherLevel?: (field: string, key: Key) => Key | undefined;
}

type Tree = { [k: string]: string | Tree };

/** A field's ADaM label; in running text without a trailing unit in brackets ("Total Treatment
 * Duration (Days)" -> "Total Treatment Duration"), the unit being the registry's. */
function withoutUnit(f: ReturnType<typeof pickField>, use: 'axis' | 'text'): string {
  if (!f) return '';
  if (use === 'axis' || !f.unit) return f.label;
  const m = / \(([^()]+)\)$/.exec(f.label);
  return m && m[1]!.toLowerCase() === f.unit.toLowerCase() ? f.label.slice(0, m.index) : f.label;
}

export function makeLabels(messages: Record<string, unknown>, t: T, fmt: Format): Labels {
  const fields = (messages['fields'] ?? {}) as Tree;
  const values = (messages['values'] ?? {}) as Tree;
  const field = (id: string, interval?: string, use: 'axis' | 'text' = 'axis') => {
    const k = msgKey(id);
    if (interval) {
      const own = fields[`${k}__${interval}`];
      if (typeof own === 'string') return own;
    }
    const text = use === 'text' ? fields[`${k}__text`] : undefined;
    const v = typeof text === 'string' ? text : fields[k];
    const name = typeof v === 'string' ? v : withoutUnit(pickField(id), use) || id;
    return interval ? t('byPeriod', { field: name, period: t(`periods.${interval}`) }) : name;
  };
  const value = (f: string, key: Key, bucket?: Bucket, interval?: string): string => {
    if (key === null) {
      const own = values[msgKey(f)];
      const v = own && typeof own === 'object' ? own['_missing'] : undefined;
      return typeof v === 'string' ? v : t('missing');
    }
    if (bucket && (bucket.min !== undefined || bucket.max !== undefined)) {
      const { min, max, minIncluded, maxIncluded } = bucket;
      const n = (x: number) => fmt.num(x, Number.isInteger(x) ? 0 : 2);
      if (min === null || min === undefined) return `< ${n(max!)}`;
      if (max === null || max === undefined) return `> ${n(min)}`;
      return `${minIncluded === false ? '(' : '['}${n(min)}, ${n(max)}${maxIncluded ? ']' : ')'}`;
    }
    if (bucket?.from !== undefined) {
      if (interval === 'month') return fmt.month(bucket.from);
      if (interval === 'year') return bucket.from.slice(0, 4);
      if (interval === 'quarter')
        return t('quarter', {
          year: bucket.from.slice(0, 4),
          q: String(Math.floor(Number(bucket.from.slice(5, 7)) / 3) + 1),
        });
      return fmt.date(bucket.from);
    }
    const table = values[msgKey(f)];
    if (table && typeof table === 'object') {
      const v = table[msgKey(String(key))];
      if (typeof v === 'string') return v;
    }
    if (key === 'Y') return t('yes');
    if (key === 'N') return t('no');
    return String(key);
  };
  const otherLevel = (f: string, key: Key) => pickField(f)?.values?.find((v) => v !== key);
  return { t, fmt, field, value, otherLevel };
}
