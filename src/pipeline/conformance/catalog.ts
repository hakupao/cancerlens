import { ADAM_RULES } from './rules/adam.ts';
import { CDASH_RULES } from './rules/cdash.ts';
import { CROSS_RULES } from './rules/cross.ts';
import { SDTM_RULES } from './rules/sdtm.ts';
import type { RuleDef } from './types.ts';

/** Every conformance rule, in display order: CDASH, SDTM, ADaM, then across layers. */
export const RULES: readonly RuleDef[] = [
  ...CDASH_RULES,
  ...SDTM_RULES,
  ...ADAM_RULES,
  ...CROSS_RULES,
];

/**
 * The data-spec §5.5 assertions that no rule on the pipeline output can judge, and what checks
 * them instead. Every other assertion must be implemented by at least one rule.
 */
export const NOT_A_RULE: Readonly<Record<string, string>> = {
  A20: 'Determinism is a property of the code, not of one output: the golden hash tests run each seed in three time zones and require the committed hash.',
  A30: 'The PFS gap rule is checked against the worked examples A-D of data-spec §5.2 in the derivation tests; the output alone cannot tell a correct gap from a wrong one.',
};

/** The §5.5 assertion ids, A01-A32. */
export const ASSERTIONS: readonly string[] = Array.from(
  { length: 32 },
  (_, i) => `A${String(i + 1).padStart(2, '0')}`,
);

/** Which rules implement each §5.5 assertion (empty for the ones in NOT_A_RULE). */
export function coverage(): { assertion: string; rules: string[]; note: string | null }[] {
  return ASSERTIONS.map((a) => ({
    assertion: a,
    rules: RULES.filter((r) => r.assertions.includes(a)).map((r) => r.id),
    note: NOT_A_RULE[a] ?? null,
  }));
}
