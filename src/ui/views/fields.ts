/**
 * The fields a request uses, with the part of the request that names them: dimensions (`by`),
 * record and group conditions (`where`), the population, the metric, the analysis parameter,
 * flow steps, forest subgroups and the rows of a baseline table. Read from the request itself, so an edited request lists its
 * own fields. Never throws on odd input.
 */
export type FieldRole =
  'by' | 'where' | 'group' | 'population' | 'metric' | 'param' | 'steps' | 'subgroups' | 'rows';

export interface UsedField {
  field: string;
  role: FieldRole;
}

const POPULATION_FLAG: Record<string, string> = {
  ITT: 'ADSL.ITTFL',
  SAF: 'ADSL.SAFFL',
  RSEVAL: 'ADSL.RSEVALFL',
};
/** Time-to-event parameters are ADTTE records; response parameters are derived fields. */
const PARAM_FIELDS: Record<string, string[]> = {
  PFS: ['ADTTE.PARAMCD', 'ADTTE.AVAL', 'ADTTE.CNSR'],
  OS: ['ADTTE.PARAMCD', 'ADTTE.AVAL', 'ADTTE.CNSR'],
  DOR: ['ADTTE.PARAMCD', 'ADTTE.AVAL', 'ADTTE.CNSR'],
  BOR: ['DERIVED.BOR'],
  CBOR: ['DERIVED.CBOR'],
};

const isObj = (x: unknown): x is Record<string, unknown> =>
  typeof x === 'object' && x !== null && !Array.isArray(x);

function walk(node: unknown, role: FieldRole, out: UsedField[], depth = 0): void {
  if (depth > 40 || !isObj(node)) return;
  if (typeof node['field'] === 'string') out.push({ field: node['field'], role });
  for (const k of ['and', 'or']) {
    const list = node[k];
    if (Array.isArray(list)) for (const c of list.slice(0, 500)) walk(c, role, out, depth + 1);
  }
  if ('not' in node) walk(node['not'], role, out, depth + 1);
  if ('exists' in node) walk(node['where'], role, out, depth + 1);
}

export function usedFields(request: unknown): UsedField[] {
  const out: UsedField[] = [];
  try {
    if (!isObj(request)) return out;
    const by = request['by'];
    if (typeof by === 'string') out.push({ field: by, role: 'by' });
    else if (Array.isArray(by))
      for (const d of by.slice(0, 10))
        if (isObj(d) && typeof d['field'] === 'string') out.push({ field: d['field'], role: 'by' });
    walk(request['where'], 'where', out);
    const metric = request['metric'];
    if (isObj(metric) && typeof metric['summary'] === 'string')
      out.push({ field: metric['summary'], role: 'metric' });
    const param = request['param'];
    if (typeof param === 'string')
      for (const f of PARAM_FIELDS[param] ?? []) out.push({ field: f, role: 'param' });
    for (const [key, role] of [
      ['steps', 'steps'],
      ['subgroups', 'subgroups'],
      ['rows', 'rows'],
    ] as const) {
      const list = request[key];
      if (Array.isArray(list))
        for (const f of list.slice(0, 50)) if (typeof f === 'string') out.push({ field: f, role });
    }
    const group = request['group'];
    if (isObj(group)) {
      const pop = group['population'];
      if (typeof pop === 'string' && POPULATION_FLAG[pop])
        out.push({ field: POPULATION_FLAG[pop]!, role: 'population' });
      walk(group['where'], 'group', out);
    }
  } catch {
    // a getter that throws: list what was read so far
  }
  const seen = new Set<string>();
  return out.filter((u) => {
    const k = `${u.role}:${u.field}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}
