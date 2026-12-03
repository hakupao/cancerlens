/**
 * The conformance results as the pipeline page groups them. Every count is a field of the rule
 * results (`runConformance`, run by the data worker or the demonstration worker); nothing here
 * runs a rule. Pure: no DOM.
 */
import type { Issue, Layer, RuleResult, Severity } from '../../pipeline/conformance/index.ts';
import type { LayerId } from './address.ts';

export const SEVERITIES: readonly Severity[] = ['ERROR', 'WARNING', 'INFO'];

/** The rule layer of each page layer. Rules across layers compare ADaM with the SDTM it came
 * from, so the ADaM layer shows them, as a group of their own. */
export const RULE_LAYER: Record<LayerId, Exclude<Layer, 'CROSS'>> = {
  cdash: 'CDASH',
  sdtm: 'SDTM',
  adam: 'ADaM',
};

/** The rule groups of a layer: its own rules, and for ADaM the rules across layers. */
export function layerGroups(
  rules: readonly RuleResult[],
  layer: LayerId,
): { layer: Layer; rules: RuleResult[] }[] {
  const own = {
    layer: RULE_LAYER[layer] as Layer,
    rules: rules.filter((r) => r.layer === RULE_LAYER[layer]),
  };
  if (layer !== 'adam') return [own];
  return [own, { layer: 'CROSS', rules: rules.filter((r) => r.layer === 'CROSS') }];
}

export interface Summary {
  rules: number;
  /** Findings by severity (a rule that failed counts as an ERROR). */
  findings: Record<Severity, number>;
  /** Rules not run (a layer they need was missing). */
  notRun: number;
  /** Rules that threw. */
  crashed: number;
}

export function summarize(rules: readonly RuleResult[]): Summary {
  const findings: Record<Severity, number> = { ERROR: 0, WARNING: 0, INFO: 0 };
  for (const r of rules) findings[r.severity] += r.issues;
  return {
    rules: rules.length,
    findings,
    notRun: rules.filter((r) => !r.ran).length,
    crashed: rules.filter((r) => r.crashed).length,
  };
}

/** Rules grouped by severity, in the order ERROR, WARNING, INFO; empty groups left out. */
export const bySeverity = (rules: readonly RuleResult[]) =>
  SEVERITIES.map((severity) => ({
    severity,
    rules: rules.filter((r) => r.severity === severity),
  })).filter((g) => g.rules.length > 0);

/** The findings of one rule that the list shows, and how many more it has. */
export function findingsOf(
  issues: readonly Issue[],
  rule: RuleResult,
  cap: number,
): { shown: Issue[]; more: number } {
  const shown = issues.filter((i) => i.rule === rule.id).slice(0, cap);
  return { shown, more: Math.max(0, rule.issues - shown.length) };
}

/** A rule's state: passed, findings, not run, failed. */
export type RuleState = 'passed' | 'found' | 'notRun' | 'crashed';
export const ruleState = (r: RuleResult): RuleState =>
  r.crashed ? 'crashed' : !r.ran ? 'notRun' : r.issues > 0 ? 'found' : 'passed';
