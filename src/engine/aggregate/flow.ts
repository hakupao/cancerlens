/**
 * `flow`: how the subjects of a group move through 2 to 5 subject-level categories, for a Sankey
 * diagram (docs/request-protocol.md §3).
 */
import type { Value } from '../fields.ts';
import type { FieldInfo } from '../query/catalog.ts';
import type { Prepared } from '../query/prepare.ts';
import { has, type Ctx, type Obj } from './ctx.ts';
import { buildAxis, type Axis } from './dims.ts';
import type { RequestType, Selection } from './protocol.ts';
import { REQUEST_LIMITS, type FlowResult, type RequestError } from './types.ts';

export interface FlowC {
  steps: FieldInfo[];
  missing: 'bucket' | 'drop';
}

const KEYS = new Set(['steps', 'missing']);
const STEP_KINDS = new Set(['category', 'ordinal', 'flag']);

function compile(ctx: Ctx, x: Obj): FlowC | null {
  const steps: FieldInfo[] = [];
  if (!has(x, 'steps')) ctx.err('MISSING_KEY', 'steps', 'a flow needs steps');
  else {
    const list = x['steps'];
    const len = Array.isArray(list) ? list.length : -1; // read once
    if (len < 2 || len > REQUEST_LIMITS.steps)
      ctx.err('DIM_COUNT', 'steps', `steps is a list of 2 to ${REQUEST_LIMITS.steps} fields`);
    else
      for (let i = 0; i < len; i++) {
        const p = `steps[${i}]`;
        const f = ctx.field((list as unknown[])[i], p);
        if (!f || !ctx.level(f, null, p)) continue;
        if (!STEP_KINDS.has(f.kind))
          ctx.err(
            'DIM_KIND',
            p,
            `a flow step is a category, ordinal or flag; ${f.id} is ${f.kind}`,
          );
        else steps.push(f);
      }
  }
  let missing: FlowC['missing'] = 'bucket';
  if (has(x, 'missing')) {
    const m = x['missing'];
    if (m !== 'bucket' && m !== 'drop')
      ctx.err('OPTION', 'missing', 'missing is "bucket" or "drop"');
    else missing = m;
  }
  return ctx.errors.length ? null : { steps, missing };
}

function execute(
  prepared: Prepared,
  c: FlowC,
  sel: Selection,
): FlowResult | { ok: false; errors: RequestError[] } {
  const group: number[] = [];
  for (let s = 0; s < prepared.n; s++) if (sel.mask[s]) group.push(s);
  const EMPTY: Value[] = [];
  const cols = c.steps.map((f) => prepared.subjectColumns.get(f.id) ?? EMPTY);
  const axes: Axis[] = [];
  for (let i = 0; i < c.steps.length; i++) {
    const r = buildAxis(
      { t: 'value', f: c.steps[i]!, level: 'subject', empty: true, missing: true },
      group.map((s) => cols[i]![s]),
    );
    if ('code' in r)
      return { ok: false, errors: [{ code: r.code, path: `steps[${i}]`, message: r.message }] };
    axes.push(r.axis);
  }
  const drop = c.missing === 'drop';
  const nodeCount = axes.map((ax) => new Array<number>(ax.buckets.length).fill(0));
  const linkCount = axes.slice(1).map(() => new Map<number, number>());
  for (const s of group) {
    let prev = -1;
    for (let i = 0; i < axes.length; i++) {
      const b = axes[i]!.index(cols[i]![s]);
      if (drop && axes[i]!.buckets[b]!.role === 'missing') break; // leaves the flow here
      nodeCount[i]![b]!++;
      if (i > 0) {
        const at = prev * axes[i]!.buckets.length + b;
        linkCount[i - 1]!.set(at, (linkCount[i - 1]!.get(at) ?? 0) + 1);
      }
      prev = b;
    }
  }
  const nodes: FlowResult['nodes'] = [];
  const steps: FlowResult['steps'] = [];
  axes.forEach((ax, i) => {
    let sum = 0;
    ax.buckets.forEach((b, j) => {
      const k = nodeCount[i]![j]!;
      sum += k;
      // Listed values always; values outside the list when they occur; missing unless dropped.
      if (b.role === 'missing' ? !drop : b.role === 'regular' || k > 0)
        nodes.push({ step: i, key: b.key, subjects: k });
    });
    steps.push({ field: c.steps[i]!.id, subjects: sum });
  });
  const links: FlowResult['links'] = [];
  linkCount.forEach((m, i) => {
    const w = axes[i + 1]!.buckets.length;
    for (const at of [...m.keys()].sort((a, b) => a - b))
      links.push({
        step: i,
        from: axes[i]!.buckets[Math.floor(at / w)]!.key,
        to: axes[i + 1]!.buckets[at % w]!.key,
        subjects: m.get(at)!,
      });
  });
  return {
    ok: true,
    type: 'flow',
    group: { population: sel.population, base: sel.base, count: sel.count },
    missing: c.missing,
    steps,
    nodes,
    links,
  };
}

const form = (c: FlowC) => ({ missing: c.missing, steps: c.steps.map((f) => f.id) });

export const FLOW: RequestType<FlowC> = { keys: KEYS, compile, execute, form };
