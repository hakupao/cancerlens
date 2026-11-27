import { RULES } from './catalog.ts';
import { makeContext } from './context.ts';
import type {
  ConformanceInput,
  ConformanceResult,
  Issue,
  RuleDef,
  RuleResult,
  Severity,
} from './types.ts';

const clean = (v: unknown) => (typeof v === 'string' || typeof v === 'number' ? v : null);

/**
 * Runs the conformance rules on a pipeline output (all three layers, or only some: a rule runs
 * when every layer it needs is given). Synchronous and pure, with no Node or DOM dependency, so it
 * runs as is in a Web Worker. Returns one summary per rule (passed when it has no issues) and the
 * issues, in rule order.
 */
export function runConformance(
  input: ConformanceInput,
  rules: readonly RuleDef[] = RULES,
): ConformanceResult {
  const ctx = makeContext(input);
  const results: RuleResult[] = [];
  const issues: Issue[] = [];
  const totals: Record<Severity, number> = { ERROR: 0, WARNING: 0, INFO: 0 };
  for (const r of rules) {
    const base = { id: r.id, layer: r.layer, severity: r.severity, description: r.description };
    if (!r.needs.every((l) => input[l] !== undefined)) {
      results.push({ ...base, ran: false, issues: 0, crashed: false });
      continue;
    }
    let found: Issue[];
    let crashed = false;
    try {
      found = r.check(input as Required<ConformanceInput>, ctx).map((f) => ({
        rule: r.id,
        dataset: f.dataset,
        usubjid: f.usubjid,
        key: f.key,
        variable: f.variable,
        value: clean(f.value),
        message: f.message,
      }));
    } catch (e) {
      // A rule must never throw; if one does, that is reported, not hidden.
      crashed = true;
      found = [
        {
          rule: r.id,
          dataset: null,
          usubjid: null,
          key: null,
          variable: null,
          value: null,
          message: `rule failed: ${e instanceof Error ? e.message : String(e)}`,
        },
      ];
    }
    const severity: Severity = crashed ? 'ERROR' : r.severity;
    totals[severity] += found.length;
    issues.push(...found);
    results.push({ ...base, severity, ran: true, issues: found.length, crashed });
  }
  return { rules: results, issues, totals };
}
