/**
 * Where a variable of the cohort's views comes from, read from the cohort's specification
 * (spec/rwd.json) only: an analysis variable (ANL) with its label and type, or a CDM column with
 * the mapping rules from the two source systems that fill its table. The specification records no
 * rule from the CDM to the analysis variables (docs/rwd-data-spec.md §9 describes them in words),
 * so an analysis variable says so instead of guessing. Pure: the specification is passed in.
 */

export interface RwdSpecPart {
  anl: { datasets: Record<string, { variable: string; label: string; type: string }[]> };
  cdm: { tables: Record<string, string[]> };
  mapping: { rules: { id: string; target: string; A: string; B: string }[] };
}

export type RwdLineageNode =
  | { kind: 'anl'; field: string; dataset: string; label: string; type: string }
  | {
      kind: 'cdm';
      field: string;
      table: string;
      column: string;
      rules: { id: string; target: string; a: string; b: string }[];
    }
  | { kind: 'unknown'; field: string };

/** The rules that fill a CDM column: those of its whole table, and those naming the column. */
function rulesOf(spec: RwdSpecPart, table: string, column: string) {
  return spec.mapping.rules
    .filter((r) => {
      if (r.target === table) return true;
      if (!r.target.startsWith(`${table}.`)) return false;
      return r.target
        .slice(table.length + 1)
        .split('/')
        .map((c) => c.trim())
        .includes(column);
    })
    .map((r) => ({ id: r.id, target: r.target, a: r.A, b: r.B }));
}

export function rwdLineage(field: string, spec: RwdSpecPart): RwdLineageNode {
  const dot = field.indexOf('.');
  const ds = field.slice(0, dot);
  const v = field.slice(dot + 1);
  const anl = spec.anl.datasets[ds]?.find((x) => x.variable === v);
  if (dot > 0 && anl) return { kind: 'anl', field, dataset: ds, label: anl.label, type: anl.type };
  if (dot > 0 && spec.cdm.tables[ds]?.includes(v))
    return { kind: 'cdm', field, table: ds, column: v, rules: rulesOf(spec, ds, v) };
  return { kind: 'unknown', field };
}
