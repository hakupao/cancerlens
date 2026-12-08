/**
 * Lineage of a field, generated from the specifications: field registry (spec/fields.json) ->
 * ADaM derivation rule (spec/adam.json) -> SDTM mapping rule (spec/sdtm.json) -> CDASH form and
 * field. Every step is read from the specs; where a spec names no further source, the node says
 * so (`unrecorded`) instead of guessing. Pure: the specs are passed in.
 */

export interface SpecSource {
  domain?: string;
  dataset?: string;
  variable?: string;
  form?: string | string[];
  field?: string;
}
interface AdamRule {
  dataset: string;
  variable: string;
  label?: string;
  op: string;
  rule?: string | null;
  source?: SpecSource[];
  description?: string;
}
interface SdtmRule {
  domain: string;
  variable: string;
  label?: string;
  op: string;
  rule?: string | null;
  source?: SpecSource | SpecSource[];
  description?: string;
}
export interface LineageSpecs {
  registry: {
    fields: { id: string; dataset: string; variable: string }[];
    derived: {
      id: string;
      label: string;
      description: string;
      from: { dataset: string; variable: string; where: unknown };
    }[];
  };
  adam: {
    rules: AdamRule[];
    datasets: { dataset: string; parameters?: { PARAMCD: string; PARAM: string }[] }[];
  };
  sdtm: {
    rules: SdtmRule[];
    domains: {
      domain: string;
      records?: { kind?: string; form?: string; forms?: { form: string }[] };
    }[];
  };
  /** CDASH forms (spec/cdash-meta.json): lets a CDASH field be the start of a lineage. */
  cdash?: { forms: { form: string; fields: { name: string; label: string }[] }[] };
}

export type LineageLevel = 'field' | 'adam' | 'sdtm' | 'cdash' | 'note';
export interface LineageNode {
  level: LineageLevel;
  /** `ADSL.TRT01P`, `DM.ARM`, `F01.ARM`; for a note, its kind. */
  id: string;
  label: string | null;
  /** The rule's one-sentence description, or the note's detail. */
  detail: string | null;
  /** The rule's operation (`copy`, `derive:timeToEvent`, ...). */
  op: string | null;
  /** The data-spec rule group (e.g. `ADSL-TRT`). */
  rule: string | null;
  children: LineageNode[];
}

export type NoteKind = 'unrecorded' | 'noSource' | 'unknownField' | 'repeat';

const note = (kind: NoteKind, detail: string | null = null): LineageNode => ({
  level: 'note',
  id: kind,
  label: null,
  detail,
  op: null,
  rule: null,
  children: [],
});

const MAX_DEPTH = 6;
const fieldsIn = (node: unknown, out: string[], depth = 0): string[] => {
  if (depth > 20 || typeof node !== 'object' || node === null) return out;
  const o = node as Record<string, unknown>;
  if (typeof o['field'] === 'string') out.push(o['field']);
  for (const k of ['and', 'or'])
    if (Array.isArray(o[k])) for (const c of o[k] as unknown[]) fieldsIn(c, out, depth + 1);
  if ('not' in o) fieldsIn(o['not'], out, depth + 1);
  if ('exists' in o) fieldsIn(o['where'], out, depth + 1);
  return out;
};

export function lineage(fieldId: string, specs: LineageSpecs, param?: string): LineageNode {
  const adamRule = new Map(specs.adam.rules.map((r) => [`${r.dataset}.${r.variable}`, r]));
  const sdtmRule = new Map(specs.sdtm.rules.map((r) => [`${r.domain}.${r.variable}`, r]));
  // a domain of visits (SV) is read from every form: one record per visit over all of them
  const allForms = specs.cdash?.forms.map((f) => f.form) ?? [];
  const domainForms = new Map(
    specs.sdtm.domains.map((d) => [
      d.domain,
      d.records?.kind === 'visits'
        ? allForms
        : d.records?.form
          ? [d.records.form]
          : (d.records?.forms ?? []).map((f) => f.form),
    ]),
  );
  const seen = new Set<string>();

  const sdtmNode = (domain: string, variable: string, depth: number): LineageNode => {
    const id = `${domain}.${variable}`;
    const r = sdtmRule.get(id);
    const node: LineageNode = {
      level: 'sdtm',
      id,
      label: r?.label ?? null,
      detail: r?.description ?? null,
      op: r?.op ?? null,
      rule: r?.rule ?? null,
      children: [],
    };
    if (!r) {
      node.children.push(note('unrecorded'));
      return node;
    }
    if (seen.has(`s:${id}`) || depth > MAX_DEPTH) {
      node.children.push(note('repeat'));
      return node;
    }
    seen.add(`s:${id}`);
    const sources = r.source === undefined ? [] : Array.isArray(r.source) ? r.source : [r.source];
    for (const s of sources) {
      if (s.field !== undefined) {
        // A source with its form is one CRF field. A field without one is read on the domain's
        // forms: with the CDASH metadata it becomes one node per form that has the field;
        // without it, the forms are listed as the spec gives them.
        const named = s.form === undefined ? null : Array.isArray(s.form) ? s.form : [s.form];
        const forms = named ?? domainForms.get(domain) ?? [];
        const meta = specs.cdash?.forms;
        const fieldOf = (f: string) =>
          meta?.find((x) => x.form === f)?.fields.find((x) => x.name === s.field);
        if (meta) {
          const own = forms.filter((f) => fieldOf(f));
          for (const f of own)
            node.children.push({
              level: 'cdash',
              id: `${f}.${s.field}`,
              label: fieldOf(f)!.label,
              detail: null,
              op: null,
              rule: null,
              children: [],
            });
          if (!own.length) node.children.push({ ...note('unrecorded'), detail: s.field });
        } else
          node.children.push(
            forms.length
              ? {
                  level: 'cdash',
                  id: named?.length === 1 ? `${named[0]}.${s.field}` : s.field,
                  label: named?.length === 1 ? null : forms.join(' | '),
                  detail: null,
                  op: null,
                  rule: null,
                  children: [],
                }
              : { ...note('unrecorded'), detail: s.field },
          );
      } else if (s.variable !== undefined) {
        node.children.push(sdtmNode(s.domain ?? domain, s.variable, depth + 1));
      }
    }
    if (!sources.length) node.children.push(note('noSource', r.op));
    return node;
  };

  const adamNode = (dataset: string, variable: string, depth: number): LineageNode => {
    const id = `${dataset}.${variable}`;
    const r = adamRule.get(id);
    const node: LineageNode = {
      level: 'adam',
      id,
      label: r?.label ?? null,
      detail: r?.description ?? null,
      op: r?.op ?? null,
      rule: r?.rule ?? null,
      children: [],
    };
    if (!r) {
      node.children.push(note('unrecorded'));
      return node;
    }
    if (seen.has(`a:${id}`) || depth > MAX_DEPTH) {
      node.children.push(note('repeat'));
      return node;
    }
    seen.add(`a:${id}`);
    if (param && variable === 'PARAMCD') {
      const p = specs.adam.datasets
        .find((d) => d.dataset === dataset)
        ?.parameters?.find((x) => x.PARAMCD === param);
      if (p) node.detail = `${node.detail ?? ''} ${p.PARAMCD}: ${p.PARAM}`.trim();
    }
    for (const s of r.source ?? []) {
      if (s.domain !== undefined && s.variable !== undefined)
        node.children.push(sdtmNode(s.domain, s.variable, depth + 1));
      else if (s.dataset !== undefined && s.variable !== undefined)
        node.children.push(adamNode(s.dataset, s.variable, depth + 1));
    }
    if (!(r.source ?? []).length) node.children.push(note('noSource', r.op));
    return node;
  };

  const derived = specs.registry.derived.find((d) => d.id === fieldId);
  if (derived) {
    const extra = [...new Set(fieldsIn(derived.from.where, []))];
    return {
      level: 'field',
      id: fieldId,
      label: derived.label,
      detail: derived.description,
      op: null,
      rule: null,
      children: [
        adamNode(derived.from.dataset, derived.from.variable, 1),
        ...extra.map((f) => {
          const [ds, v] = f.split('.');
          return adamNode(ds ?? '', v ?? '', 1);
        }),
      ],
    };
  }
  const def = specs.registry.fields.find((f) => f.id === fieldId);
  if (def) return adamNode(def.dataset, def.variable, 0);
  // not a searchable field, but still an ADaM variable of the specification
  if (adamRule.has(fieldId)) {
    const [ds, v] = fieldId.split('.');
    return adamNode(ds!, v!, 0);
  }
  // an SDTM variable, traced back to its forms
  if (sdtmRule.has(fieldId)) {
    const [d, v] = fieldId.split('.');
    return sdtmNode(d!, v!, 0);
  }
  // a CDASH field is where the chain starts: the node itself, nothing upstream
  const [form, name] = fieldId.split('.');
  const field = specs.cdash?.forms
    .find((f) => f.form === form)
    ?.fields.find((x) => x.name === name);
  if (field)
    return {
      level: 'cdash',
      id: fieldId,
      label: field.label,
      detail: null,
      op: null,
      rule: null,
      children: [],
    };
  return { ...note('unknownField', fieldId) };
}
