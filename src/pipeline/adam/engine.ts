import { BUILDERS, DERIVES, lookupValue, type RecordContext } from './derive.ts';
import { buildSubjects, days } from './subject.ts';
import type {
  AdamData,
  AdamRecord,
  Engine,
  Subject,
  AdamSpec,
  DatasetSpec,
  Op,
  Params,
  Ref,
  Row,
  Rule,
  SdtmData,
  Value,
} from './types.ts';

/**
 * The SDTM -> ADaM engine. It knows only the ops of spec/adam.json. Per dataset, in spec order
 * (each dataset may read the ones before it): the named record builder makes the records (one per
 * subject, per SDTM row, per parameter...), the rules are evaluated per record in dependency
 * order, the dataset-scope derives run per subject, and the records are sorted and emitted with
 * exactly the spec's variables. Pure and synchronous; dates are whole days; output is plain JSON.
 */

const cmp = (a: Value, b: Value): number => {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  if (typeof a !== typeof b) throw new Error(`sort: cannot compare ${a} with ${b}`);
  return a < b ? -1 : 1;
};

interface Step {
  rule: Rule;
  op: Op;
  source: Ref[];
  params: Params;
}

const stepFor = (rule: Rule, kind: string): Step => {
  const o = rule.byKind?.[kind];
  return {
    rule,
    op: o?.op ?? rule.op,
    source: o?.source ?? rule.source,
    params: o?.params ?? rule.params ?? {},
  };
};

/** Same-dataset variables a rule reads (its own sources, overrides and `when`). */
function ownDeps(rule: Rule): string[] {
  const refs = [rule.source, ...Object.values(rule.byKind ?? {}).map((o) => o.source ?? [])].flat();
  const out = refs
    .filter((r): r is { dataset: string; variable: string } => 'dataset' in r)
    .filter((r) => r.dataset === rule.dataset)
    .map((r) => r.variable);
  if (rule.when) out.push(rule.when.variable);
  return out;
}

function evaluationOrder(rules: Rule[]): Rule[] {
  const byVar = new Map(rules.map((r) => [r.variable, r]));
  const done = new Set<string>();
  const out: Rule[] = [];
  const visit = (r: Rule, path: string[]) => {
    if (done.has(r.variable)) return;
    if (path.includes(r.variable)) {
      throw new Error(`spec: cycle ${[...path, r.variable].join(' -> ')}`);
    }
    for (const v of ownDeps(r)) {
      const dep = byVar.get(v);
      if (!dep) throw new Error(`spec: ${r.dataset}.${r.variable} reads unknown ${v}`);
      if (dep !== r) visit(dep, [...path, r.variable]);
    }
    done.add(r.variable);
    out.push(r);
  };
  for (const r of rules) visit(r, []);
  return out;
}

/** The value a reference points at, seen from this record (null when it is not on hand). */
function resolve(e: Engine, ref: Ref, rec: AdamRecord, out: Row, dataset: string): Value {
  if ('domain' in ref) return rec.base === ref.domain ? (rec.src[ref.variable] ?? null) : null;
  if (ref.dataset === dataset) return out[ref.variable] ?? null;
  if (ref.dataset === 'ADSL') return e.adsl.get(rec.subject.USUBJID)?.[ref.variable] ?? null;
  return null;
}

function lookup(e: Engine, params: Params, input: Value, where: string): Value {
  const name = params['lookup'];
  if (typeof name !== 'string') throw new Error(`${where}: params.lookup must be a string`);
  return lookupValue(e, name, input, where);
}

function evaluate(e: Engine, d: DatasetSpec, step: Step, rec: AdamRecord, out: Row): Value {
  const { rule, op, source, params } = step;
  const where = `${rule.dataset}.${rule.variable}`;
  const inputs = source.map((r) => resolve(e, r, rec, out, d.dataset));
  const input = inputs[0] ?? null;
  switch (op) {
    case 'const':
      return (params['value'] ?? null) as Value;
    case 'copy':
      return input;
    case 'lookup':
      return lookup(e, params, input, where);
    case 'date':
      return days(input);
    case 'day': {
      const [date, ref] = inputs as [Value, Value];
      if (typeof date !== 'number' || typeof ref !== 'number') return null;
      return date >= ref ? date - ref + 1 : date - ref;
    }
    case 'param': {
      const p = d.parameters?.find((x) => x.kind === rec.kind);
      if (!p) return null;
      return p[String(params['field']) as 'PARAMCD' | 'PARAM' | 'PARAMN'] ?? null;
    }
    default: {
      const name = op.slice('derive:'.length);
      const fn = Object.hasOwn(DERIVES, name) ? DERIVES[name] : undefined;
      if (!fn) throw new Error(`${where}: unknown derive ${name}`);
      if (fn.scope === 'dataset') return null; // filled per subject below
      const ctx: RecordContext = {
        engine: e,
        record: rec,
        out,
        adsl: e.adsl.get(rec.subject.USUBJID) ?? null,
        inputs,
        params,
        where,
      };
      return fn.fn(ctx);
    }
  }
}

function deriveDataset(e: Engine, d: DatasetSpec): Row[] {
  const rules = e.spec.rules.filter((r) => r.dataset === d.dataset);
  if (rules.length === 0) throw new Error(`spec: dataset ${d.dataset} has no rules`);
  const order = evaluationOrder(rules);
  const build = Object.hasOwn(BUILDERS, d.records.builder) ? BUILDERS[d.records.builder] : null;
  if (!build) throw new Error(`spec: unknown record builder ${d.records.builder}`);
  const bySubject = new Map<Subject, { rec: AdamRecord; out: Row }[]>();
  for (const s of e.subjects) {
    const recs = build({ engine: e, subject: s, dataset: d, params: d.records.params ?? {} });
    if (recs.length === 0) continue;
    const built = recs.map((rec) => {
      const out: Row = {};
      for (const rule of order) {
        const step = stepFor(rule, rec.kind);
        const w = rule.when;
        out[rule.variable] =
          w && !(w.in as Value[]).includes(out[w.variable] ?? null)
            ? null
            : evaluate(e, d, step, rec, out);
      }
      return { rec, out };
    });
    bySubject.set(s, built);
  }
  const result: Row[] = [];
  for (const [subject, recs] of bySubject) {
    for (const rule of rules) {
      if (!rule.op.startsWith('derive:')) continue;
      const fn = DERIVES[rule.op.slice('derive:'.length)];
      if (fn?.scope !== 'dataset') continue;
      const values = fn.fn({
        engine: e,
        subject,
        records: recs,
        params: rule.params ?? {},
      });
      recs.forEach((r, i) => (r.out[rule.variable] = values[i] ?? null));
    }
    for (const { out } of recs) {
      const row: Row = {};
      for (const rule of rules) row[rule.variable] = out[rule.variable] ?? null;
      result.push(row);
    }
  }
  return result
    .map((r, i) => ({ r, i }))
    .sort((a, b) => {
      for (const k of d.sortBy) {
        const c = cmp(a.r[k] ?? null, b.r[k] ?? null);
        if (c !== 0) return c;
      }
      return a.i - b.i;
    })
    .map((x) => x.r);
}

/** SDTM -> ADaM by the given specification. */
export function deriveAdam(sdtm: SdtmData, spec: AdamSpec): AdamData {
  const dcutdt = days(spec.constants.DCUTDT);
  if (dcutdt === null) throw new Error('spec: DCUTDT is not a full ISO date');
  if (spec.constants.DCUTDT !== sdtm.meta.DCUTDT) {
    throw new Error(`spec DCUTDT ${spec.constants.DCUTDT} != SDTM ${sdtm.meta.DCUTDT}`);
  }
  const e: Engine = {
    spec,
    sdtm,
    subjects: buildSubjects(sdtm),
    adsl: new Map(),
    datasets: {},
    dcutdt,
  };
  for (const d of spec.datasets) {
    const rows = deriveDataset(e, d);
    e.datasets[d.dataset] = rows;
    if (d.dataset === 'ADSL') for (const r of rows) e.adsl.set(r['USUBJID'] as string, r);
  }
  return {
    meta: {
      STUDYID: sdtm.meta.STUDYID,
      standard: spec.standard,
      specVersion: spec.specVersion,
      sdtmSpecVersion: sdtm.meta.specVersion,
      DCUTDT: spec.constants.DCUTDT,
      dates: spec.dates,
      datasets: spec.datasets.map((d) => d.dataset),
    },
    datasets: e.datasets,
  };
}
