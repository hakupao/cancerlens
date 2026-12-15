/**
 * docs/data-spec.md against spec/ and the implementation, beyond the §3 form tables that
 * `tests/cdash-meta.test.ts` already compares: the §2.1 view table and the §2.2 coverage matrix
 * (against spec/adam.json and the requests the pages run), the §4 SDTM domain table (against
 * spec/sdtm.json), the §5.0 ADaM variable lists (against spec/adam.json) and the §5.5 assertion
 * list with the assertion -> rule table of src/pipeline/README.md (against the conformance
 * catalog). Pure: the caller reads the files. Every function returns what it inspected and the
 * drifts it found, each written as "section, row: doc says / code does".
 */

export interface DocCheck {
  /** What was compared, by kind ("domains", "variables" ...): a check that compared nothing fails. */
  inspected: Record<string, number>;
  problems: string[];
}

/** The lines of the section whose heading starts with `heading` (e.g. "### 2.1"), up to the next
 * heading of the same or a higher level. Throws when there is no such heading: a renamed section
 * must not turn the comparison into a silent "nothing to compare". */
export function section(doc: string, heading: string): string {
  const lines = doc.split('\n');
  const start = lines.findIndex((l) => l.startsWith(`${heading} `) || l === heading);
  if (start < 0) throw new Error(`data-spec: no heading "${heading}"`);
  const level = /^#+/.exec(lines[start]!)![0].length;
  const end = lines.findIndex(
    (l, i) => i > start && /^#+ /.test(l) && /^#+/.exec(l)![0].length <= level,
  );
  return lines.slice(start, end < 0 ? undefined : end).join('\n');
}

/** The body rows of every Markdown table in `text`, as trimmed cells (header and rule rows dropped). */
export function tableRows(text: string): { header: string[]; cells: string[] }[] {
  const out: { header: string[]; cells: string[] }[] = [];
  let header: string[] | null = null;
  const split = (l: string) =>
    l
      .replace(/^\|/, '')
      .replace(/\|\s*$/, '')
      .split('|')
      .map((c) => c.trim());
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i += 1) {
    const l = lines[i]!;
    if (!l.startsWith('|')) {
      header = null;
      continue;
    }
    if (header === null) {
      header = split(l);
      i += 1; // the |---| rule
      continue;
    }
    out.push({ header, cells: split(l) });
  }
  return out;
}

const sorted = (s: Iterable<string>) => [...s].sort();
const minus = (a: Iterable<string>, b: Set<string>) => sorted([...a].filter((x) => !b.has(x)));

/** `STRAT1R`–`STRAT3R` -> STRAT1R STRAT2R STRAT3R; every other `NAME` as itself. */
export function backticked(text: string): string[] {
  const out: string[] = [];
  const re = /`([A-Z][A-Z0-9]{1,7})`(?:\s*[–-]\s*`([A-Z][A-Z0-9]{1,7})`)?/g;
  for (const m of text.matchAll(re)) {
    const [, a, b] = m as unknown as [string, string, string | undefined];
    const ra = /^(.*?)(\d+)(\D*)$/.exec(a);
    const rb = b ? /^(.*?)(\d+)(\D*)$/.exec(b) : null;
    if (ra && rb && ra[1] === rb[1] && ra[3] === rb[3])
      for (let n = Number(ra[2]); n <= Number(rb[2]); n += 1) out.push(`${ra[1]}${n}${ra[3]}`);
    else out.push(a, ...(b ? [b] : []));
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// §4 SDTM domains

export interface SdtmRule {
  domain: string;
  variable: string;
  core: string;
  op: string;
  params?: { value?: unknown } | null;
  /** per-form overrides: a rule with one is not a null column (RSSTRESN, ECOG only) */
  byForm?: Record<string, unknown>;
}

/** STUDYID, DOMAIN and USUBJID are on every domain and "not repeated in the tables" (§4). */
const SDTM_IMPLICIT = new Set(['STUDYID', 'DOMAIN', 'USUBJID']);
const isNullColumn = (r: SdtmRule) => r.op === 'const' && r.params?.value === null && !r.byForm;

export function compareSdtm(doc: string, rules: readonly SdtmRule[]): DocCheck {
  const problems: string[] = [];
  const rows = tableRows(section(doc, '## 4.')).filter((r) => /^\*\*[A-Z]+\*\*$/.test(r.cells[0]!));
  let variables = 0;
  const docDomains = new Set<string>();
  for (const { header, cells } of rows) {
    const domain = cells[0]!.replace(/\*/g, '');
    docDomains.add(domain);
    const at = (name: string) => cells[header.indexOf(name)] ?? '';
    const populated = at('Variables populated (Core)');
    // "VAR (Req)", "VAR (Exp, null)", "MHLOC (added ...)": a variable and its Core
    const listed = new Map<string, { core: string | null; nullNote: boolean }>();
    for (const m of populated.matchAll(/\b([A-Z][A-Z0-9]{1,7}) \((Req|Exp|Perm|added)([^)]*)\)/g))
      listed.set(m[1]!, {
        core: m[2] === 'added' ? null : m[2]!,
        nullNote: /^, null/.test(m[3] ?? ''),
      });
    const nullExp = new Set(
      at('Null Exp')
        .split(',')
        .map((s) => s.trim())
        .filter((s) => /^[A-Z][A-Z0-9]+$/.test(s)),
    );
    const mine = rules.filter(
      (r) => r.domain === domain && !(SDTM_IMPLICIT.has(r.variable) && !listed.has(r.variable)),
    );
    const specPopulated = new Set(mine.filter((r) => !isNullColumn(r)).map((r) => r.variable));
    const specNull = new Set(mine.filter(isNullColumn).map((r) => r.variable));
    const docPopulated = new Set([...listed].filter(([, v]) => !v.nullNote).map(([k]) => k));
    const docNull = new Set([
      ...nullExp,
      ...[...listed].filter(([, v]) => v.nullNote).map(([k]) => k),
    ]);
    variables += listed.size + nullExp.size;
    const where = `§4 ${domain}`;
    for (const v of minus(docPopulated, specPopulated))
      problems.push(
        `${where}: doc lists ${v} as populated / spec/sdtm.json ${specNull.has(v) ? 'keeps it as a null column' : 'has no such variable'}`,
      );
    for (const v of minus(specPopulated, docPopulated))
      problems.push(
        `${where}: spec/sdtm.json populates ${v} / doc ${docNull.has(v) ? 'lists it as a null column' : 'does not list it'}`,
      );
    for (const v of minus(docNull, specNull))
      if (!specPopulated.has(v))
        problems.push(
          `${where}: doc lists ${v} as a null column / spec/sdtm.json has no such variable`,
        );
    for (const v of minus(specNull, docNull))
      if (!docPopulated.has(v))
        problems.push(
          `${where}: spec/sdtm.json keeps ${v} as a null column / doc does not list it (column "Null Exp")`,
        );
    for (const r of mine) {
      const d = listed.get(r.variable);
      if (d?.core && d.core !== r.core)
        problems.push(
          `${where} ${r.variable}: doc says Core ${d.core} / spec/sdtm.json says ${r.core}`,
        );
    }
  }
  const specDomains = new Set(rules.map((r) => r.domain));
  for (const d of minus(specDomains, docDomains))
    problems.push(`§4: spec/sdtm.json has domain ${d} / the doc's table has no row for it`);
  for (const d of minus(docDomains, specDomains))
    problems.push(`§4: doc has a row for ${d} / spec/sdtm.json has no such domain`);
  return { inspected: { domains: docDomains.size, variables }, problems };
}

// ---------------------------------------------------------------------------------------------
// §5.0 ADaM variable lists

export interface AdamRule {
  dataset: string;
  variable: string;
}

/** Every ADaM dataset carries STUDYID and USUBJID; ADTTE lists them, the others do not. */
const ADAM_IMPLICIT = new Set(['STUDYID', 'USUBJID']);

/**
 * Variables the doc documents inside another variable's row rather than in a row of their own:
 * `<dataset>.<companion>` -> the row (its first cell) that must name it. Nothing else counts as
 * listed: a capitalised word in a derivation note is not a listing.
 */
export const ADAM_COMPANIONS: Readonly<Record<string, string>> = {
  'ADSL.DIAGDTF': 'DIAGDT', // "imputation flag DIAGDTF = "D" when the day was imputed"
};

export function compareAdam(
  doc: string,
  rules: readonly AdamRule[],
  companions: Readonly<Record<string, string>> = ADAM_COMPANIONS,
): DocCheck {
  const problems: string[] = [];
  const text = section(doc, '### 5.0');
  const parts = text.split(/^\*\*(AD[A-Z]+)\*\*/m);
  const docDatasets = new Set<string>();
  let variables = 0;
  for (let i = 1; i < parts.length; i += 2) {
    const ds = parts[i]!;
    const body = parts[i + 1]!;
    docDatasets.add(ds);
    const named = new Set<string>();
    /** Companions found in the row the allow-list names for them. */
    const mentioned = new Set<string>();
    const tables = tableRows(body);
    if (ds === 'ADSL') {
      for (const { cells } of tables.filter((t) => t.header[0] === 'Variable')) {
        const own = cells[0]!.split(/[,/]/).map((s) => s.trim());
        for (const n of own) if (/^[A-Z][A-Z0-9]+$/.test(n)) named.add(n);
        for (const [id, row] of Object.entries(companions)) {
          const [d, v] = id.split('.') as [string, string];
          if (d === ds && own.includes(row) && new RegExp(`\\b${v}\\b`).test(cells.join(' ')))
            mentioned.add(v);
        }
      }
    } else {
      for (const n of backticked(body)) named.add(n);
      for (const m of body.matchAll(/`([A-Z][A-Z0-9]{1,7}) = /g)) named.add(m[1]!);
      // a PARAMCD / PARAM table, or "`PARAMCD = X`, "its PARAM"", documents both
      for (const t of tables)
        for (const h of t.header) if (/^[A-Z][A-Z0-9]+$/.test(h)) named.add(h);
      if (/`PARAMCD = [A-Z0-9]+`, "[^"]+"/.test(body)) named.add('PARAM');
    }
    const spec = new Set(rules.filter((r) => r.dataset === ds).map((r) => r.variable));
    variables += named.size;
    for (const v of minus(named, spec))
      problems.push(`§5.0 ${ds}: doc names ${v} / spec/adam.json has no ${ds}.${v}`);
    for (const v of minus(spec, named))
      if (!ADAM_IMPLICIT.has(v) && !mentioned.has(v))
        problems.push(
          `§5.0 ${ds}: spec/adam.json derives ${ds}.${v} / the doc's ${ds} list does not name it`,
        );
  }
  const specDatasets = new Set(rules.map((r) => r.dataset));
  for (const d of minus(specDatasets, docDatasets))
    problems.push(`§5.0: spec/adam.json has dataset ${d} / the doc has no list for it`);
  for (const d of minus(docDatasets, specDatasets))
    problems.push(`§5.0: doc lists dataset ${d} / spec/adam.json has no such dataset`);
  return { inspected: { datasets: docDatasets.size, variables }, problems };
}

// ---------------------------------------------------------------------------------------------
// §2.1 view table and §2.2 coverage matrix

export const ADAM_DATASETS = ['ADSL', 'ADTTE', 'ADRS', 'ADTR', 'ADAE', 'ADGF'] as const;

/** The ADaM datasets a request reads: the group (always ADSL), the analysis dataset of its type,
 * and the dataset of every field it names (`ADAE.TRTEMFL`, `ADSL.TRT01A` ...). */
export function requestDatasets(body: Record<string, unknown>): Set<string> {
  const out = new Set<string>(['ADSL']);
  const type = body['type'];
  if (type === 'km' || type === 'tte' || type === 'forest') out.add('ADTTE');
  if (type === 'response') out.add('ADRS');
  if (type === 'aggregate' && typeof body['source'] === 'string') out.add(body['source']);
  const json = JSON.stringify(body);
  for (const m of json.matchAll(/"(AD[A-Z]+)\.[A-Z0-9]+"/g)) out.add(m[1]!);
  // a derived field reads its own dataset (spec/fields.json `derived[].from.dataset`)
  if (/"DERIVED\.(BOR|CBOR)"/.test(json)) out.add('ADRS');
  if (/"DERIVED\.AEWORST"/.test(json)) out.add('ADAE');
  if (/"DERIVED\.(PFSEVFL|OSEVFL)"/.test(json)) out.add('ADTTE');
  return out;
}

export interface ViewCode {
  /** §2.1 V2: the rows of Table 1 the analysis page asks for. */
  table1Rows: readonly string[];
  /** §2.1 V5: the forest plot's subgroups. */
  subgroups: readonly string[];
  /** Per view id, the requests the site runs for it (from src/ui/pages/requests.ts). */
  requests: Readonly<Record<string, readonly Record<string, unknown>[]>>;
}

export function compareViews(doc: string, rules: readonly AdamRule[], code: ViewCode): DocCheck {
  const problems: string[] = [];
  const spec = new Set(rules.map((r) => `${r.dataset}.${r.variable}`));
  const views = tableRows(section(doc, '### 2.1')).filter((r) => /^V\d+$/.test(r.cells[0]!));
  const inputs = new Map<string, Set<string>>();
  let variables = 0;
  for (const { header, cells } of views) {
    const id = cells[0]!;
    const cell = cells[header.indexOf('ADaM inputs')] ?? '';
    const datasets = new Set<string>();
    // "all ADaM" / "all": every dataset; "as V6": the inputs of that view
    if (/^all( ADaM)?$/.test(cell)) for (const d of ADAM_DATASETS) datasets.add(d);
    const same = /^as (V\d+)$/.exec(cell);
    if (same) for (const d of inputs.get(same[1]!) ?? []) datasets.add(d);
    // each `VAR` belongs to the dataset named last before it ("ADSL: `AGE` ...", "ADRS OVR (`ADT`")
    let current: string | null = null;
    for (const m of cell.matchAll(
      /\b(AD(?:SL|TTE|RS|TR|AE|GF))\b|`[^`]+`(?:\s*[–-]\s*`[^`]+`)?/g,
    )) {
      if (m[1]) {
        current = m[1];
        datasets.add(current);
        continue;
      }
      for (const v of backticked(m[0])) {
        if (['BOR', 'CBOR', 'SUMDIAM', 'MINIMUM'].includes(v)) continue; // parameter / DTYPE values
        variables += 1;
        if (!current) problems.push(`§2.1 ${id}: doc names \`${v}\` before any dataset`);
        else if (!spec.has(`${current}.${v}`))
          problems.push(
            `§2.1 ${id}: doc names ${current}.${v} / spec/adam.json has no such variable`,
          );
      }
    }
    inputs.set(id, datasets);
    if (id === 'V2') {
      const names = backticked(cell).map((v) => `ADSL.${v}`);
      if (names.join(' ') !== code.table1Rows.join(' '))
        problems.push(
          `§2.1 V2: doc lists ${names.join(' ')} / Table 1 (TABLE1_ROWS) shows ${code.table1Rows.join(' ')}`,
        );
    }
    if (id === 'V5') {
      const names = backticked(cell.slice(cell.indexOf('subgroup'))).map((v) => `ADSL.${v}`);
      if (names.join(' ') !== code.subgroups.join(' '))
        problems.push(
          `§2.1 V5: doc lists ${names.join(' ')} / the forest plot (SUBGROUPS) uses ${code.subgroups.join(' ')}`,
        );
    }
  }
  const matrix = tableRows(section(doc, '### 2.2')).filter((r) => /^V\d+ /.test(r.cells[0]!));
  let marks = 0;
  for (const { header, cells } of matrix) {
    const id = cells[0]!.split(' ')[0]!;
    const direct = new Set(ADAM_DATASETS.filter((d) => cells[header.indexOf(d)] === '●'));
    marks += direct.size;
    const own = inputs.get(id);
    if (!own) {
      problems.push(`§2.2 ${id}: a matrix row without a §2.1 row`);
      continue;
    }
    for (const d of minus(own, direct))
      problems.push(`§2.2 ${id}: §2.1 names ${d} as an input / the matrix has no ● for ${d}`);
    for (const d of minus(direct, own))
      problems.push(`§2.2 ${id}: the matrix marks ${d} ● / §2.1 does not name ${d} as an input`);
    const req = code.requests[id];
    if (req) {
      const read = new Set(req.flatMap((b) => [...requestDatasets(b)]));
      for (const d of minus(read, direct))
        problems.push(
          `§2.2 ${id}: the site's requests for this view read ${d} / the matrix has no ● for ${d}`,
        );
      for (const d of minus(direct, read))
        problems.push(
          `§2.2 ${id}: the matrix marks ${d} ● / the site's requests for this view do not read ${d}`,
        );
    }
  }
  for (const id of inputs.keys())
    if (!matrix.some((r) => r.cells[0]!.split(' ')[0] === id))
      problems.push(`§2.2: §2.1 has ${id} / the matrix has no row for it`);
  return {
    inspected: {
      views: views.length,
      matrixRows: matrix.length,
      variables,
      marks,
      viewsWithRequests: Object.keys(code.requests).length,
    },
    problems,
  };
}

// ---------------------------------------------------------------------------------------------
// §5.5 assertions, src/pipeline/README.md and the conformance catalog

export interface Catalog {
  assertions: readonly string[];
  coverage: readonly { assertion: string; rules: string[] }[];
  ruleIds: readonly string[];
}

export function compareAssertions(doc: string, readme: string, catalog: Catalog): DocCheck {
  const problems: string[] = [];
  const docIds = tableRows(section(doc, '### 5.5'))
    .map((r) => r.cells[0]!)
    .filter((c) => /^A\d\d$/.test(c));
  if (docIds.join(' ') !== catalog.assertions.join(' '))
    problems.push(
      `§5.5: doc lists ${docIds.join(' ')} / the catalog (ASSERTIONS) has ${catalog.assertions.join(' ')}`,
    );
  // README: "Which rules implement each data-spec §5.5 assertion" table and the paragraph after it
  const start = readme.indexOf('Which rules implement each data-spec §5.5 assertion');
  if (start < 0) throw new Error('src/pipeline/README.md: no assertion -> rule table');
  const tail = readme.slice(start);
  const tableEnd = tail.search(/\n\n(?!\|)/);
  const afterTable = tail.slice(tableEnd);
  const beyond = afterTable.slice(0, afterTable.search(/\n#+ /));
  const table = tableRows(tail).filter((r) => /^A\d\d$/.test(r.cells[0]!));
  const readmeRows = new Map(
    table.map((r) => [r.cells[0]!, sorted(r.cells[1]!.match(/CL-[CSAX]\d{3}/g) ?? [])]),
  );
  for (const c of catalog.coverage) {
    const doc = readmeRows.get(c.assertion);
    if (!doc)
      problems.push(
        `src/pipeline/README.md: no row for ${c.assertion} / coverage() gives ${c.rules.join(', ') || '—'}`,
      );
    else if (doc.join(' ') !== sorted(c.rules).join(' '))
      problems.push(
        `src/pipeline/README.md ${c.assertion}: README says ${doc.join(', ') || '—'} / coverage() gives ${sorted(c.rules).join(', ') || '—'}`,
      );
  }
  for (const a of readmeRows.keys())
    if (!catalog.coverage.some((c) => c.assertion === a))
      problems.push(`src/pipeline/README.md: row ${a} / not an assertion of the catalog`);
  const inTable = new Set([...readmeRows.values()].flat());
  const inBeyond = new Set(beyond.match(/CL-[CSAX]\d{3}/g) ?? []);
  const ids = new Set(catalog.ruleIds);
  for (const id of catalog.ruleIds)
    if (!inTable.has(id) && !inBeyond.has(id))
      problems.push(
        `src/pipeline/README.md: rule ${id} is in the catalog / neither the assertion table nor "Rules beyond §5.5" names it`,
      );
  for (const id of sorted(new Set([...inTable, ...inBeyond])))
    if (!ids.has(id))
      problems.push(`src/pipeline/README.md: names ${id} / the catalog has no such rule`);
  return {
    inspected: {
      assertions: docIds.length,
      readmeRows: readmeRows.size,
      rules: catalog.ruleIds.length,
    },
    problems,
  };
}
