import { crfToIso, isoToDays } from './dates.ts';
import { DERIVES, type RecordContext } from './derive.ts';
import { buildSubjects, matches, noSubject, skipped, type Subject } from './subject.ts';
import type {
  CdashInput,
  DomainSpec,
  MissedVisits,
  Op,
  Params,
  Row,
  Rule,
  SdtmData,
  SdtmSpec,
  Source,
  Value,
} from './types.ts';

/**
 * The CDASH -> SDTM engine. It knows only the ops of spec/sdtm.json; what each variable means is
 * in the spec. Phases per domain: build the source records (one per CDASH row, subject, visit or
 * qualifier), evaluate the record-level rules in dependency order, run the per-subject derives
 * (--LOBXFL), number --SEQ, then emit every record with exactly the spec's variables, in order.
 * Pure and synchronous; dates are whole days; output is plain JSON.
 */

interface SourceRecord {
  form: string;
  row: Row;
  subject: Subject;
}
interface Built extends SourceRecord {
  out: Row;
}

const cmp = (a: Value, b: Value): number => {
  if (a === b) return 0;
  if (a === null) return 1; // nulls last
  if (b === null) return -1;
  if (typeof a !== typeof b) throw new Error(`sort: cannot compare ${a} with ${b}`);
  return a < b ? -1 : 1;
};

/** Pseudo sort key of a seq rule: the position of the record's form in records.forms. */
const FORM_KEY = '@form';

const formsOf = (s: Source | undefined): string[] | null =>
  s && 'field' in s && s.form !== undefined ? (Array.isArray(s.form) ? s.form : [s.form]) : null;

/** A rule as it applies to records of one form: byForm overrides applied, source forms listed. */
interface Step {
  rule: Rule;
  op: Op;
  source?: Source;
  params: Params;
  restrict: string[] | null;
  where: string;
}

function stepFor(rule: Rule, form: string): Step {
  const o = rule.byForm?.[form];
  const source = o?.source ?? rule.source;
  return {
    rule,
    op: o?.op ?? rule.op,
    source,
    params: o?.params ?? rule.params ?? {},
    restrict: formsOf(source),
    where: `${rule.domain}.${rule.variable}`,
  };
}

/** Planned visit numbers n of a series (e.g. WEEK n TUMOR ASSESSMENT), up to `max`. */
function plannedNumbers(m: MissedVisits, max: number): number[] {
  const out: number[] = [];
  for (const s of m.schedule) {
    for (let n = s.from; n <= Math.min(s.to ?? max, max); n += s.step) out.push(n);
  }
  return out;
}

/**
 * Planned visits of the series that are missing between the first and the last one that took
 * place: the subject was still being assessed, so the visit was skipped. A miss after the last
 * visit that took place cannot be told apart from the end of follow-up, so it is not reported.
 */
function missedVisits(m: MissedVisits, subject: Subject): string[] {
  const seen = new Set<number>();
  for (const row of subject.rows(m.form)) {
    const v = row['VISIT'];
    if (typeof v !== 'string' || !v.startsWith(m.prefix) || !v.endsWith(m.suffix)) continue;
    const n = v.slice(m.prefix.length, v.length - m.suffix.length);
    if (/^\d+$/.test(n)) seen.add(Number(n));
  }
  if (seen.size === 0) return [];
  const lo = Math.min(...seen);
  const hi = Math.max(...seen);
  return plannedNumbers(m, hi)
    .filter((n) => n > lo && n < hi && !seen.has(n))
    .map((n) => `${m.prefix}${n}${m.suffix}`);
}

function sourceRecords(d: DomainSpec, subjects: Subject[]): SourceRecord[] {
  const out: SourceRecord[] = [];
  const r = d.records;
  if (r.kind === 'static') {
    const subject = noSubject();
    return r.rows.map((row) => ({ form: '', row, subject }));
  }
  for (const subject of subjects) {
    if (r.kind === 'subject') {
      for (const row of subject.rows(r.form)) out.push({ form: r.form, row, subject });
    } else if (r.kind === 'rows') {
      for (const f of r.forms) {
        for (const row of subject.rows(f.form)) {
          if (!f.where || matches(row, f.where)) out.push({ form: f.form, row, subject });
        }
      }
    } else if (r.kind === 'pivot') {
      for (const row of subject.rows(r.form)) {
        for (const q of r.qualifiers) {
          const QVAL = row[q.field];
          if (QVAL === undefined) throw new Error(`${d.domain}: ${r.form} has no field ${q.field}`);
          if (QVAL === null) continue; // QVAL is Required: no record for an empty value
          out.push({
            form: r.form,
            row: { SITEID: subject.SITEID, SUBJID: subject.SUBJID, ...q, QVAL },
            subject,
          });
        }
      }
    } else {
      // visits: one record per distinct (VISIT, VISDAT) over all forms (M-SV)
      const seen = new Set<string>();
      const forms = [...subject.forms.keys()].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
      for (const form of forms) {
        for (const row of subject.rows(form)) {
          const { VISIT, VISDAT } = row;
          if (typeof VISIT !== 'string' || typeof VISDAT !== 'string') continue;
          if (skipped(form, row, r.skip)) continue;
          const k = `${VISIT}|${VISDAT}`;
          if (seen.has(k)) continue;
          seen.add(k);
          out.push({
            form,
            row: { SITEID: subject.SITEID, SUBJID: subject.SUBJID, VISIT, VISDAT, OCCUR: 'Y' },
            subject,
          });
        }
      }
      if (r.missed) {
        for (const VISIT of missedVisits(r.missed, subject)) {
          out.push({
            form: r.missed.form,
            row: {
              SITEID: subject.SITEID,
              SUBJID: subject.SUBJID,
              VISIT,
              VISDAT: null,
              OCCUR: 'N',
            },
            subject,
          });
        }
      }
    }
  }
  return out;
}

/** Rule order for evaluation: a rule reading another variable (`source.variable`) comes after it. */
function evaluationOrder(rules: Rule[]): Rule[] {
  const byVar = new Map(rules.map((r) => [r.variable, r]));
  const done = new Set<string>();
  const out: Rule[] = [];
  const visit = (r: Rule, path: string[]) => {
    if (done.has(r.variable)) return;
    if (path.includes(r.variable))
      throw new Error(`spec: cycle ${[...path, r.variable].join(' -> ')}`);
    const deps = [r.source, ...Object.values(r.byForm ?? {}).map((o) => o.source)]
      .filter((s): s is Source => !!s && 'variable' in s)
      .map((s) => (s as { variable: string }).variable);
    if (r.op === 'usubjid') deps.push('STUDYID');
    for (const v of deps) {
      const dep = byVar.get(v);
      if (!dep) throw new Error(`spec: ${r.domain}.${r.variable} reads unknown ${v}`);
      visit(dep, [...path, r.variable]);
    }
    done.add(r.variable);
    out.push(r);
  };
  for (const r of rules) visit(r, []);
  return out;
}

function visitnum(spec: SdtmSpec, visit: Value): Value {
  if (visit === null) return null;
  const v = String(visit);
  const exact = spec.visits.exact[v];
  if (exact !== undefined) return exact;
  for (const p of spec.visits.patterns) {
    if (!v.startsWith(p.prefix) || !v.endsWith(p.suffix)) continue;
    const n = v.slice(p.prefix.length, v.length - p.suffix.length);
    if (/^\d+$/.test(n)) return p.base + Number(n);
  }
  throw new Error(`visitnum: unknown visit "${v}"`);
}

function epoch(s: Subject, date: Value): Value {
  const d = isoToDays(date);
  if (d === null || s.consent === null || d < s.consent) return null;
  if (s.treated) {
    const first = s.firstDose as number;
    const last = s.lastDose as number;
    return d < first ? 'SCREENING' : d <= last ? 'TREATMENT' : 'FOLLOW-UP';
  }
  if (s.randomized && s.randomization !== null) {
    return d < s.randomization ? 'SCREENING' : d > s.randomization ? 'FOLLOW-UP' : null;
  }
  return 'SCREENING'; // screen failure: everything after consent is screening (SDTMIG DS example 1)
}

function studyDay(s: Subject, date: Value): Value {
  const d = isoToDays(date);
  const ref = s.referenceStart;
  if (d === null || ref === null) return null;
  return d >= ref ? d - ref + 1 : d - ref;
}

function lookup(spec: SdtmSpec, params: Params, input: Value, where: string): Value {
  if (input === null) return null;
  const name = params['lookup'];
  const table = typeof name === 'string' ? spec.lookups[name] : undefined;
  if (!table) throw new Error(`${where}: unknown lookup ${String(name)}`);
  const key = String(input);
  if (!Object.hasOwn(table.map, key))
    throw new Error(`${where}: "${key}" is not in lookup ${name}`);
  const hit = table.map[key] as string | null | Record<string, string>;
  if (hit === null || typeof hit === 'string') return hit;
  const col = params['column'];
  if (typeof col !== 'string' || !Object.hasOwn(hit, col)) {
    throw new Error(`${where}: lookup ${name} needs params.column`);
  }
  return hit[col] as string;
}

const NUMBER = /^-?\d+(\.\d+)?$/;

function evaluate(
  step: Step,
  rec: SourceRecord,
  out: Row,
  kind: DomainSpec['records']['kind'],
  spec: SdtmSpec,
  cdash: CdashInput,
): Value {
  const { rule, op, source, params, restrict, where } = step;
  // DM: a source on another form is read from the subject's rows of that form.
  const crossForm = kind === 'subject' && restrict !== null && !restrict.includes(rec.form);
  if (restrict !== null && !crossForm && !restrict.includes(rec.form)) return null;
  let inputs: Value[] = [];
  const readsInput = op !== 'const' && op !== 'usubjid' && op !== 'seq';
  const read = (r: Row, field: string): Value => {
    const v = r[field];
    if (v === undefined) throw new Error(`${where}: field ${field} missing on ${rec.form}`);
    return v;
  };
  if (!readsInput) {
    // no source value needed
  } else if (source && 'variable' in source) {
    inputs = [out[source.variable] ?? null];
  } else if (source && crossForm) {
    inputs = restrict.flatMap((f) => rec.subject.rows(f)).map((r) => read(r, source.field));
  } else if (source) {
    inputs = [read(rec.row, source.field)];
  }
  if (inputs.length > 1 && !op.startsWith('derive:')) {
    throw new Error(`${where}: ${inputs.length} source rows for one ${rule.domain} record`);
  }
  const input = inputs[0] ?? null;
  switch (op) {
    case 'const':
      return (params['value'] ?? null) as Value;
    case 'copy':
      return input;
    case 'usubjid':
      return `${String(out['STUDYID'])}-${rec.subject.SITEID}-${rec.subject.SUBJID}`;
    case 'ct_map':
      return lookup(spec, params, input, where);
    case 'dtc': {
      if (input === null) return null;
      const r = crfToIso(String(input));
      return r.ok ? r.iso : input; // invalid: kept as collected, so conformance reports it
    }
    case 'dy':
      return studyDay(rec.subject, input);
    case 'epoch':
      return epoch(rec.subject, input);
    case 'visitnum':
      return visitnum(spec, input);
    case 'num':
      return typeof input === 'number'
        ? input
        : typeof input === 'string' && NUMBER.test(input)
          ? Number(input)
          : null;
    case 'seq':
      return null; // numbered after all records exist
    default: {
      const name = op.slice('derive:'.length);
      const d = Object.hasOwn(DERIVES, name) ? DERIVES[name] : undefined;
      if (!d) throw new Error(`${where}: unknown derive ${name}`);
      if (d.scope === 'domain') return null; // filled per subject below
      const ctx: RecordContext = {
        input,
        inputs,
        form: rec.form,
        row: rec.row,
        out,
        subject: rec.subject,
        params,
        spec,
        cdash,
      };
      return d.fn(ctx);
    }
  }
}

function mapDomain(d: DomainSpec, spec: SdtmSpec, cdash: CdashInput, subjects: Subject[]): Row[] {
  const rules = spec.rules.filter((r) => r.domain === d.domain);
  if (rules.length === 0) throw new Error(`spec: domain ${d.domain} has no rules`);
  const order = evaluationOrder(rules);
  const plans = new Map<string, Step[]>();
  const planFor = (form: string): Step[] => {
    let p = plans.get(form);
    if (!p) plans.set(form, (p = order.map((r) => stepFor(r, form))));
    return p;
  };
  const built: Built[] = sourceRecords(d, subjects).map((rec) => {
    const out: Row = {};
    for (const step of planFor(rec.form))
      out[step.rule.variable] = evaluate(step, rec, out, d.records.kind, spec, cdash);
    return { ...rec, out };
  });

  // Per subject: domain-scope derives, then --SEQ, then the row order.
  const bySubject = new Map<Subject, Built[]>();
  for (const b of built) {
    const list = bySubject.get(b.subject);
    if (list) list.push(b);
    else bySubject.set(b.subject, [b]);
  }
  const seqRule = rules.find((r) => r.op === 'seq');
  const sortBy = seqRule ? (seqRule.params?.['sortBy'] as string[]) : (d.order ?? []);
  // "@form" sorts by the source form's position in records.forms (not an output variable).
  const formOrder = d.records.kind === 'rows' ? d.records.forms.map((f) => f.form) : [];
  const key = (b: Built, k: string): Value =>
    k === FORM_KEY ? formOrder.indexOf(b.form) : (b.out[k] ?? null);
  const result: Row[] = [];
  for (const [subject, recs] of bySubject) {
    for (const rule of rules) {
      if (!rule.op.startsWith('derive:')) continue;
      const fn = DERIVES[rule.op.slice('derive:'.length)];
      if (fn?.scope !== 'domain') continue;
      const values = fn.fn({ records: recs, subject, params: rule.params ?? {} });
      recs.forEach((r, i) => (r.out[rule.variable] = values[i] ?? null));
    }
    const sorted = recs
      .map((r, i) => ({ r, i }))
      .sort((a, b) => {
        for (const k of sortBy) {
          const c = cmp(key(a.r, k), key(b.r, k));
          if (c !== 0) return c;
        }
        return a.i - b.i; // ties keep CRF order
      })
      .map((x) => x.r);
    sorted.forEach((r, i) => {
      if (seqRule) r.out[seqRule.variable] = i + 1;
      const row: Row = {};
      for (const rule of rules) row[rule.variable] = r.out[rule.variable] ?? null;
      result.push(row);
    });
  }
  return result;
}

/** CDASH -> SDTM by the given specification. */
export function mapToSdtm(cdash: CdashInput, spec: SdtmSpec): SdtmData {
  const subjects = buildSubjects(cdash, spec);
  const domains: Record<string, Row[]> = {};
  for (const d of spec.domains) domains[d.domain] = mapDomain(d, spec, cdash, subjects);
  return {
    meta: {
      STUDYID: cdash.meta.STUDYID,
      standard: spec.standard,
      specVersion: spec.specVersion,
      cdash: {
        seed: cdash.meta.seed ?? null,
        generatorVersion: cdash.meta.generatorVersion ?? null,
      },
      DCUTDT: cdash.meta.DCUTDT,
      domains: spec.domains.map((d) => d.domain),
    },
    domains,
  };
}
