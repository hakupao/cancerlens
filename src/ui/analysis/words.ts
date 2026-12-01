'use client';

/**
 * A group in words for the analysis page (the CONSORT boxes, a subgroup): the population's name
 * and the condition written by `group/describe.ts`, with the data page's variable labels and the
 * order of the ordinal values.
 */
import { useTranslations } from 'next-intl';
import { useCallback } from 'react';
import { FIELDS } from '../../engine/fields.ts';
import type { Group } from '../../engine/query/index.ts';
import { pickField } from '../explore/fields.ts';
import { describeCondition, type Translate } from '../group/describe';

const ORDINALS = new Map<string, readonly unknown[]>(
  [...FIELDS.fields, ...FIELDS.derived]
    .filter((f) => f.kind === 'ordinal' && f.values)
    .map((f) => [f.id, f.values!]),
);
const label = (f: string) => pickField(f)?.label ?? null;
const order = (f: string) => ORDINALS.get(f) ?? null;

/** `(group) => { population, condition }`; the condition is null when there is none. */
export function useGroupWords() {
  const tg = useTranslations('groupText');
  const tc = useTranslations('chart');
  return useCallback(
    (g: Group) => {
      const where = g.where as { and?: unknown[] };
      const empty = Array.isArray(where?.and) && where.and.length === 0;
      return {
        population: tc(`populations.${g.population}`),
        condition: empty
          ? null
          : describeCondition(g.where, tg as unknown as Translate, label, order),
      };
    },
    [tg, tc],
  );
}
