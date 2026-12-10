'use client';

/**
 * The cohort's fields for its condition builder (spec/rwd-fields.json) and their names in the
 * reader's language (`rwd.fields`, `rwd.values`): the builder of the trial's explore page with the
 * cohort's registry (`explore/fieldset.ts`), never the trial's fields or dictionaries (field ids
 * such as `ADSL.AGE` exist in both). The variables' labels (the field list's second line) are
 * those of spec/rwd.json `anl`.
 */
import { useTranslations } from 'next-intl';
import { useMemo } from 'react';
import { RWD_FIELDS } from '../../engine/rwd-fields.ts';
import { RWD_SPEC } from '../../pipeline/rwd/design.ts';
import { fieldNames, type FieldNames } from '../components/fieldNames';
import { makeFieldSet, type FieldSet } from '../explore/fieldset.ts';

const LABELS = new Map(
  Object.entries(RWD_SPEC.anl.datasets).flatMap(([ds, vars]) =>
    (vars as { variable: string; label: string }[]).map((v) => [`${ds}.${v.variable}`, v.label]),
  ),
);

/** "Common", first in the field list: the cancer and what the overview and the search page show
 * by it (age, sex, stage, ECOG), then the year of the advanced diagnosis and the histology. */
export const RWD_COMMON_IDS: readonly string[] = [
  'CANCTYPE',
  'AGE',
  'SEX',
  'STAGEGR',
  'ECOG',
  'INDEXYR',
  'HISTOL',
].map((v) => `ADSL.${v}`);

export const RWD_FIELD_SET: FieldSet = makeFieldSet(
  RWD_FIELDS,
  (id) => LABELS.get(id),
  RWD_COMMON_IDS,
);

/** The cohort's field and value names (`rwd.fields`, `rwd.values`). */
export function useRwdNames(): FieldNames {
  const t = useTranslations('rwd');
  return useMemo(() => fieldNames({ fields: t.raw('fields'), values: t.raw('values') }), [t]);
}
