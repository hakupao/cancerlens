'use client';

/**
 * Field and value names in the reader's language, from the dictionaries (`fields.*`, `values.*`
 * of src/i18n/*.json), for the pages that show the registry's fields to choose from or in a
 * table: the Explore page (field list, values, the group's words), the Charts page's builder and
 * the Data page in "Labels" mode (Step 21 U1). Each returns null when the dictionary has no
 * name, so the caller keeps its own (the ADaM label, the value as stored). The variable names,
 * the Inspector and the CSV keep the codes. The charts name fields and values through
 * `charts/labels.ts`, with the same dictionaries.
 */
import { useMessages } from 'next-intl';
import { useMemo } from 'react';
import { requireNamespaces } from '../../i18n/scopes';
import { fieldNames, type FieldNames } from './fieldNames';

export { fieldNames, unitName, type FieldNames } from './fieldNames';

type Tree = Record<string, unknown>;

export function useFieldNames(): FieldNames {
  const messages = useMessages() as Tree;
  return useMemo(() => {
    requireNamespaces(messages, ['fields', 'values']);
    return fieldNames(messages);
  }, [messages]);
}
