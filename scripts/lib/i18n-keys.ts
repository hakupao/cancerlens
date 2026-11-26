export type Dictionary = { [key: string]: string | Dictionary };

/** Flatten a nested dictionary to `a.b.c -> value`. Non-string leaves are reported as empty. */
export function flatten(dict: unknown, prefix = ''): Map<string, string> {
  const out = new Map<string, string>();
  if (typeof dict !== 'object' || dict === null || Array.isArray(dict)) {
    out.set(prefix, '');
    return out;
  }
  for (const [k, v] of Object.entries(dict)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (typeof v === 'string') out.set(key, v);
    else for (const [ck, cv] of flatten(v, key)) out.set(ck, cv);
  }
  return out;
}

/** Returns human-readable problems; an empty array means all dictionaries agree. */
export function checkDictionaries(dicts: Record<string, unknown>): string[] {
  const problems: string[] = [];
  const flat = Object.entries(dicts).map(([name, d]) => [name, flatten(d)] as const);
  const all = new Set(flat.flatMap(([, m]) => [...m.keys()]));

  for (const [name, m] of flat) {
    for (const key of [...all].sort()) {
      if (!m.has(key)) problems.push(`${name}: missing key "${key}"`);
    }
    for (const [key, value] of m) {
      if (value.trim() === '') problems.push(`${name}: empty value for "${key}"`);
    }
  }
  return problems;
}
