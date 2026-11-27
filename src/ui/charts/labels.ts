/**
 * Display names for fields and values, from the dictionaries (src/i18n/*.json: `fields`,
 * `values`) with honest fallbacks: a field without a translated name shows its id, a category
 * value without one shows the value as stored. Bins and periods are written from the bucket's
 * own bounds. Nothing here is English text of its own.
 */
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
  field: (id: string) => string;
  /** The display name of a bucket or level. `bucket` gives bin and period bounds. */
  value: (field: string, key: Key, bucket?: Bucket, interval?: string) => string;
}

type Tree = { [k: string]: string | Tree };

export function makeLabels(messages: Record<string, unknown>, t: T, fmt: Format): Labels {
  const fields = (messages['fields'] ?? {}) as Tree;
  const values = (messages['values'] ?? {}) as Tree;
  const field = (id: string) => {
    const v = fields[msgKey(id)];
    return typeof v === 'string' ? v : id;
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
  return { t, fmt, field, value };
}
