import { recordKey } from './context.ts';
import type { Context, ConformanceInput, Finding, Layer, Row, RuleDef, Severity } from './types.ts';

/** A finding on one record. */
export const at = (dataset: string, r: Row, variable: string | null, message: string): Finding => ({
  dataset,
  usubjid: typeof r['USUBJID'] === 'string' ? r['USUBJID'] : null,
  key: recordKey(dataset, r),
  variable,
  value: variable === null ? null : (r[variable] ?? null),
  message,
});

/** A finding on one subject (no single record), or on a dataset when `usubjid` is null. */
export const on = (
  dataset: string | null,
  usubjid: string | null,
  variable: string | null,
  value: unknown,
  message: string,
): Finding => ({
  dataset,
  usubjid,
  key: null,
  variable,
  value: typeof value === 'string' || typeof value === 'number' ? value : null,
  message,
});

type Check = (input: Required<ConformanceInput>, ctx: Context) => Finding[];

/** Builds a catalog entry; the dictionary key is reserved from the id. */
export function define(
  layer: Layer,
  needs: RuleDef['needs'],
): (
  id: string,
  severity: Severity,
  description: string,
  basis: string[],
  assertions: string[],
  check: Check,
) => RuleDef {
  return (id, severity, description, basis, assertions, check) => ({
    id,
    layer,
    severity,
    description,
    i18nKey: `conformance.rules.${id}`,
    basis,
    assertions,
    check,
    needs,
  });
}

/** Runs `fn` per subject and collects what it pushes. */
export function perSubject<S>(subjects: S[], fn: (s: S, out: Finding[]) => void): Finding[] {
  const out: Finding[] = [];
  for (const s of subjects) fn(s, out);
  return out;
}
