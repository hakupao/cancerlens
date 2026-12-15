/** The plain strings of a part of a dictionary. */
export function strings(ns: unknown): string[] {
  const all: string[] = [];
  const walk = (v: unknown) => {
    if (typeof v === 'string') all.push(v);
    else if (v && typeof v === 'object') Object.values(v).forEach(walk);
  };
  walk(ns);
  return all;
}

const CJK = /[぀-ヿ㐀-鿿]/;

/** The shortest length that makes a sentence a marker: a Latin text needs 26 characters, a
 * Japanese or Chinese one 11 (the same sentence is about a third as long). */
const minLength = (s: string) => (CJK.test(s) ? 11 : 26);

/** A plain sentence of a part, found verbatim in an HTML file that carries it; `avoid`: text in
 * which it must not occur (the same words also stand in a delivered part). */
export function marker(ns: unknown, avoid = ''): string | undefined {
  return strings(ns).find(
    (s) => s.length >= minLength(s) && /^[^{}"'<>&\\]+$/.test(s) && !avoid.includes(s),
  );
}

type Dict = Record<string, unknown>;
const at = (d: Dict, p: string) => p.split('.').reduce<unknown>((o, k) => (o as Dict)[k], d);

/** What a page's HTML is checked for: each delivered part (`present`) and each part that no list
 * delivers (`absent`; the largest such part, down to a path that is a prefix of a delivered one),
 * each with its marker or none. `notFound` is left out: the server renders the 404 page's texts
 * (all three languages, `src/app/not-found.tsx`) into every page's payload as its not-found
 * boundary. */
export function markerChecks(d: Dict, delivered: readonly string[]) {
  const covered = (p: string) => delivered.some((q) => p === q || p.startsWith(`${q}.`));
  const deliveredText = delivered.flatMap((p) => strings(at(d, p))).join('\n');
  const present = delivered.map((path) => ({ path, marker: marker(at(d, path)) }));
  const absent: { path: string; marker: string | undefined }[] = [];
  const walk = (node: Dict, path: string) => {
    for (const [k, v] of Object.entries(node)) {
      const p = path ? `${path}.${k}` : k;
      if (covered(p) || p === 'notFound') continue;
      if (delivered.some((q) => q.startsWith(`${p}.`))) walk(v as Dict, p);
      else absent.push({ path: p, marker: marker(v, deliveredText) });
    }
  };
  walk(d, '');
  return { present, absent };
}
