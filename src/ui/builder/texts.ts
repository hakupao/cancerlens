/**
 * The words of a builder chart, written from its request (without group) in the language shown:
 * the title, the caption (what each number is and what it is out of, docs/request-protocol.md
 * §2.2), the ⓘ method (counting unit, missing values, bins; no numbers) and the sentence read out
 * when the chart changes. The Charts page and the dashboard use the same functions, so none of
 * these texts is stored: they follow the language.
 *
 * Fields are named by the chart layer's one name function (passed in: the dictionary's name in
 * the language shown, else the ADaM label; a date with its period); the connectives, units and
 * metrics are in the three languages (`builder` namespace). Pure: no React, nothing throws.
 */
import type { AggForm } from '../charts/build/aggregate.ts';
import { factsOf, fromBody, metricKind, type Dim, type Source } from './config.ts';

/** A translator of the `builder` namespace. */
export type T = (key: string, values?: Record<string, string | number>) => string;

/** The name of a field in the language shown, with the period of a date dimension: the chart
 * layer's one name function (`charts/labels.ts`, `Labels.field`). */
export type Names = (id: string, interval?: string, use?: 'axis' | 'text') => string;

/** Japanese and Chinese put a space between their own script and Latin letters or digits only:
 * the templates space every name, and a name in the language itself loses those spaces. */
const CJK = '[\\u3000-\\u30ff\\u3400-\\u9fff\\uff00-\\uffef]';
const tidy = (s: string) => s.replace(new RegExp(`(${CJK}) (?=${CJK})`, 'g'), '$1');

type Spec = NonNullable<ReturnType<typeof fromBody>>;

/** Loose reading of a request: the builder's own shape, else nothing. */
const specOf = (body: unknown): Spec | null => fromBody(body);

const subjectLevel = (d: Dim | null) => !!d && factsOf(d.field)?.table === null;

/** How each bar of a count is to be read. */
export type Reading =
  'summary' | 'group' | 'row' | 'rate' | 'rateCell' | 'withRecords' | 'records' | 'recordsRow';

/** Which denominator the chart's shares use (docs/request-protocol.md §2.2). */
export function readingOf(s: Spec): Reading {
  const m = metricKind(s.metric);
  if (m === 'summary') return 'summary';
  const two = s.d2 !== null;
  if (m === 'records') return two ? 'recordsRow' : 'records';
  if (s.source === 'ADSL') return two ? 'row' : 'group';
  // a record-level source counted in patients: a rate when a dimension is subject-level, over
  // the patients of the combination when both are
  if (subjectLevel(s.d1) && subjectLevel(s.d2)) return 'rateCell';
  return subjectLevel(s.d1) || subjectLevel(s.d2) ? 'rate' : 'withRecords';
}

export function chartTitle(body: unknown, t: T, name: Names): string {
  const s = specOf(body);
  if (!s) return t('title.other');
  const dims = [s.d1, s.d2]
    .filter((d): d is Dim => d !== null)
    .map((d) => name(d.field, d.interval, 'text'));
  const what = dims.length ? dims.join(' × ') : t('title.all');
  const r = readingOf(s);
  const metric =
    'summary' in s.metric
      ? t('title.summary', { field: name(s.metric.summary, undefined, 'text') })
      : r === 'rate' || r === 'rateCell'
        ? t('title.rate', { records: t(`records.${s.source}`) })
        : r === 'withRecords'
          ? t('title.withRecords', { records: t(`records.${s.source}`) })
          : r === 'records' || r === 'recordsRow'
            ? t('title.records', { records: t(`records.${s.source}`) })
            : t('title.patients');
  return tidy(t('title.join', { what, metric }));
}

export function chartCaption(body: unknown, t: T, name: Names): string {
  return tidy(captionText(body, t, name));
}

function captionText(body: unknown, t: T, name: Names): string {
  const s = specOf(body);
  if (!s) return t('caption.other');
  const d1 = s.d1 ? name(s.d1.field, s.d1.interval, 'text') : '';
  const d2 = s.d2 ? name(s.d2.field, s.d2.interval, 'text') : '';
  const records = t(`records.${s.source as Source}`);
  switch (readingOf(s)) {
    case 'summary':
      return t(s.d2 ? 'caption.summaryTwo' : s.d1 ? 'caption.summary' : 'caption.summaryAll', {
        field: name((s.metric as { summary: string }).summary, undefined, 'text'),
        units: s.source === 'ADSL' ? t('units.patients') : records,
        d1,
        d2,
      });
    case 'group':
      return t('caption.group', { d1 });
    case 'row':
      return t('caption.row', { d1, d2 });
    case 'rate': {
      // the subject-level dimension gives the denominator: the second one when both are
      const sub = subjectLevel(s.d2) ? s.d2! : s.d1!;
      const other = sub === s.d2 ? s.d1 : s.d2;
      return other
        ? t('caption.rateTwo', {
            sub: name(sub.field, sub.interval, 'text'),
            other: name(other.field, other.interval, 'text'),
            records,
          })
        : t('caption.rateOne', { sub: name(sub.field, sub.interval, 'text'), records });
    }
    case 'rateCell':
      return t('caption.rateCell', { d1, d2, records });
    case 'withRecords':
      return s.d2
        ? t('caption.withRecordsTwo', { d1, d2, records })
        : t('caption.withRecordsOne', { d1, records });
    case 'records':
      return t('caption.records', { d1, records });
    case 'recordsRow':
      return t('caption.recordsRow', { d1, d2, records });
  }
}

export function chartMethod(body: unknown, t: T): string {
  const s = specOf(body);
  if (!s) return t('method.other');
  const records = t(`records.${s.source as Source}`);
  const r = readingOf(s);
  const sentences: string[] = [];
  sentences.push(
    r === 'summary'
      ? t('method.unitSummary', {
          units: s.source === 'ADSL' ? t('units.patients') : records,
        })
      : r === 'group' || r === 'row'
        ? t('method.unitPatients')
        : r === 'records' || r === 'recordsRow'
          ? t('method.unitRecords', { records })
          : t('method.unitWithRecords', { records }),
  );
  const dims = [s.d1, s.d2].filter((d): d is Dim => d !== null);
  if (dims.length)
    sentences.push(
      dims.some((d) => !d.missing) ? t('method.missingHidden') : t('method.missingShown'),
    );
  const kinds = dims.map((d) => factsOf(d.field)?.kind);
  const date = dims.find((d) => factsOf(d.field)?.kind === 'date');
  if (kinds.includes('number')) sentences.push(t('method.bins'));
  else if (date) sentences.push(t(`method.periods.${date.interval ?? 'month'}`));
  return tidy(sentences.reduce((a, b) => t('twoSentences', { a, b })));
}

/** The sentence read out when the chart changes: title, form and the group's size. */
export function chartAnnounce(
  body: unknown,
  form: AggForm,
  n: number,
  t: T,
  formName: (f: AggForm) => string,
  name: Names,
): string {
  return tidy(t('announce', { title: chartTitle(body, t, name), form: formName(form), n }));
}

/** The message key of each unit of the field registry (spec/fields.json). */
const UNIT_KEYS: Record<string, string> = {
  years: 'years',
  days: 'days',
  'organ sites': 'organSites',
  mm: 'mm',
  '%': 'percent',
};
/** A unit of the registry in the language shown (`builder.unitNames`); a unit without a name
 * there is shown as written. */
export function unitName(unit: string, t: T): string {
  const k = UNIT_KEYS[unit];
  return k ? t(`unitNames.${k}`) : unit;
}
