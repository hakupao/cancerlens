import type { PipelineResult } from '../run.ts';
import { crfDate, isoDate } from '../generate/dates.ts';
import { Rng } from '../generate/rng.ts';
import { RULES } from './catalog.ts';
import { cdashKey, recordKey } from './context.ts';
import { crfDays, FULL_ISO, isoDays } from './dates.ts';
import type { ConformanceResult, Issue, Layer, Row, Value } from './types.ts';

/**
 * Dirty-data demonstration: put known defects into a copy of a pipeline output, at places chosen
 * from a seed, and record each one as the answer the conformance rules should give. Each defect
 * is written into one layer, as if that layer had gone wrong, and the layers after it are not
 * re-derived: the point is to show which rule, of which layer, notices it.
 */
export type DefectKind =
  | 'crf-date'
  | 'date-format'
  | 'date-order'
  | 'ct-value'
  | 'orphan-usubjid'
  | 'duplicate-key'
  | 'seq-gap'
  | 'required-null'
  | 'after-cutoff'
  | 'pfs-gt-os'
  | 'bor-pchg'
  | 'cnsr-value';

interface Kind {
  layer: Exclude<Layer, 'CROSS'>;
  rule: string;
  description: string;
}

/** Each kind of defect: where it is written and which rule should report it. */
export const DEFECTS: Readonly<Record<DefectKind, Kind>> = {
  'crf-date': {
    layer: 'CDASH',
    rule: 'CL-C001',
    description: 'An AE end date on the CRF that does not exist (day 32).',
  },
  'date-format': {
    layer: 'SDTM',
    rule: 'CL-S004',
    description: 'AEENDTC left in the CRF format (DD-MON-YYYY) instead of ISO 8601.',
  },
  'date-order': {
    layer: 'SDTM',
    rule: 'CL-S011',
    description: 'An adverse event that starts the day before the first dose.',
  },
  'ct-value': {
    layer: 'SDTM',
    rule: 'CL-S006',
    description: 'AEOUT = RESOLVED, a value outside the codelist.',
  },
  'orphan-usubjid': {
    layer: 'SDTM',
    rule: 'CL-S001',
    description: 'An AE record whose USUBJID has no DM record.',
  },
  'duplicate-key': {
    layer: 'SDTM',
    rule: 'CL-S002',
    description: 'An AE record written twice (same USUBJID and AESEQ).',
  },
  'seq-gap': {
    layer: 'SDTM',
    rule: 'CL-S003',
    description: 'The last EXSEQ of a subject skips a number.',
  },
  'required-null': {
    layer: 'SDTM',
    rule: 'CL-S007',
    description: 'DSTERM, a Required variable, left empty.',
  },
  'after-cutoff': {
    layer: 'SDTM',
    rule: 'CL-S005',
    description: 'An AE end date 30 days after the data cut-off.',
  },
  'pfs-gt-os': {
    layer: 'ADaM',
    rule: 'CL-A004',
    description: 'PFS made 30 days longer than OS.',
  },
  'bor-pchg': {
    layer: 'ADaM',
    rule: 'CL-A008',
    description: 'The best % change of a partial responder set to -10%.',
  },
  'cnsr-value': {
    layer: 'ADaM',
    rule: 'CL-A009',
    description: 'CNSR = 2 on a censored PFS record.',
  },
};
export const DEFECT_KINDS = Object.keys(DEFECTS) as DefectKind[];

export interface InjectOptions {
  /** Chooses the places (default 1). */
  seed?: number;
  /** Which kinds to inject (default: all). */
  kinds?: readonly DefectKind[];
  /** Places per kind (default 2). */
  perKind?: number;
}

/** One injected defect: where it is, what was there, and the rule expected to report it. */
export interface InjectedDefect {
  kind: DefectKind;
  layer: Kind['layer'];
  rule: string;
  dataset: string;
  usubjid: string;
  key: string | null;
  variable: string;
  before: Value;
  after: Value;
}

type Data = {
  cdash: Record<string, Row[]>;
  sdtm: Record<string, Row[]>;
  adam: Record<string, Row[]>;
};
interface Place {
  layer: 'cdash' | 'sdtm' | 'adam';
  dataset: string;
  index: number;
  u: string;
}
interface Plan {
  candidates: (d: Data, x: Extra) => Place[];
  apply: (
    d: Data,
    p: Place,
    i: number,
    x: Extra,
  ) => Omit<InjectedDefect, 'kind' | 'layer' | 'rule'>;
}
interface Extra {
  study: string;
  dcut: number;
  lastAlive: Map<string, number | null>;
  firstDose: Map<string, number | null>;
  dead: Set<string>;
}

const places = (
  d: Data,
  layer: Place['layer'],
  dataset: string,
  ok: (r: Row) => boolean,
  u?: (r: Row) => string,
) =>
  (d[layer][dataset] ?? []).flatMap((r, index) =>
    ok(r) ? [{ layer, dataset, index, u: u ? u(r) : String(r['USUBJID']) }] : [],
  );
const rowOf = (d: Data, p: Place) => d[p.layer][p.dataset]?.[p.index] as Row;
/** Sets `v` and returns the defect record (location taken after the change). */
function put(d: Data, p: Place, variable: string, v: Value, row: Row = rowOf(d, p)) {
  const before = row[variable] ?? null;
  row[variable] = v;
  return {
    dataset: p.dataset,
    usubjid: p.u,
    key: recordKey(p.dataset, row),
    variable,
    before,
    after: v,
  };
}
const nonFatalAe = (r: Row) => r['AEOUT'] !== 'FATAL' && r['AEOUT'] !== null;
/** A date that LSTALVDT may rest on is left alone: changing it would also break that rule. */
const notAliveDate = (x: Extra, r: Row, v: string) =>
  isoDays(r[v]) !== x.lastAlive.get(String(r['USUBJID']));

const PLANS: Record<DefectKind, Plan> = {
  'crf-date': {
    candidates: (d, x) =>
      places(
        d,
        'cdash',
        'F13',
        (r) => r['AEYN'] === 'Y' && r['AEOUT'] !== 'FATAL' && crfDays(r['AEENDAT']) !== null,
        (r) => `${x.study}-${cdashKey(r)}`,
      ),
    apply: (d, p) => {
      const v = String(rowOf(d, p)['AEENDAT']);
      return put(d, p, 'AEENDAT', `32${v.slice(2)}`);
    },
  },
  'date-format': {
    candidates: (d, x) =>
      places(
        d,
        'sdtm',
        'AE',
        (r) =>
          nonFatalAe(r) && FULL_ISO.test(String(r['AEENDTC'])) && notAliveDate(x, r, 'AEENDTC'),
      ),
    apply: (d, p) => {
      const days = isoDays(rowOf(d, p)['AEENDTC']) as number;
      return put(d, p, 'AEENDTC', crfDate(days));
    },
  },
  'date-order': {
    candidates: (d, x) =>
      places(
        d,
        'sdtm',
        'AE',
        (r) =>
          nonFatalAe(r) &&
          isoDays(r['AESTDTC']) !== null &&
          typeof x.firstDose.get(String(r['USUBJID'])) === 'number' &&
          notAliveDate(x, r, 'AESTDTC'),
      ),
    apply: (d, p, _i, x) => put(d, p, 'AESTDTC', isoDate((x.firstDose.get(p.u) as number) - 1)),
  },
  'ct-value': {
    candidates: (d) => places(d, 'sdtm', 'AE', nonFatalAe),
    apply: (d, p) => put(d, p, 'AEOUT', 'RESOLVED'),
  },
  'orphan-usubjid': {
    candidates: (d) => places(d, 'sdtm', 'AE', nonFatalAe),
    apply: (d, p, i, x) => {
      const copy: Row = { ...rowOf(d, p), AESEQ: 1 };
      const u = `${x.study}-999-${String(i + 1).padStart(4, '0')}`;
      const before = copy['USUBJID'] ?? null;
      copy['USUBJID'] = u;
      (d.sdtm['AE'] as Row[]).push(copy);
      return {
        dataset: 'AE',
        usubjid: u,
        key: recordKey('AE', copy),
        variable: 'USUBJID',
        before,
        after: u,
      };
    },
  },
  'duplicate-key': {
    candidates: (d) => places(d, 'sdtm', 'AE', nonFatalAe),
    apply: (d, p) => {
      const copy: Row = { ...rowOf(d, p) };
      (d.sdtm['AE'] as Row[]).push(copy);
      const seq = copy['AESEQ'] ?? null;
      return {
        dataset: 'AE',
        usubjid: p.u,
        key: recordKey('AE', copy),
        variable: 'AESEQ',
        before: seq,
        after: seq,
      };
    },
  },
  'seq-gap': {
    candidates: (d) => {
      const last = new Map<string, number>();
      const count = new Map<string, number>();
      (d.sdtm['EX'] ?? []).forEach((r, i) => {
        const u = String(r['USUBJID']);
        count.set(u, (count.get(u) ?? 0) + 1);
        const j = last.get(u);
        if (
          j === undefined ||
          (r['EXSEQ'] as number) > ((d.sdtm['EX'] as Row[])[j]?.['EXSEQ'] as number)
        )
          last.set(u, i);
      });
      return [...last]
        .filter(([u]) => (count.get(u) ?? 0) >= 2)
        .map(([u, index]) => ({ layer: 'sdtm' as const, dataset: 'EX', index, u }));
    },
    apply: (d, p) => put(d, p, 'EXSEQ', (rowOf(d, p)['EXSEQ'] as number) + 1),
  },
  'required-null': {
    candidates: (d) => places(d, 'sdtm', 'DS', (r) => r['DSTERM'] !== null),
    apply: (d, p) => put(d, p, 'DSTERM', null),
  },
  'after-cutoff': {
    candidates: (d, x) =>
      places(
        d,
        'sdtm',
        'AE',
        (r) =>
          nonFatalAe(r) &&
          FULL_ISO.test(String(r['AEENDTC'])) &&
          !x.dead.has(String(r['USUBJID'])) &&
          notAliveDate(x, r, 'AEENDTC'),
      ),
    apply: (d, p, _i, x) => put(d, p, 'AEENDTC', isoDate(x.dcut + 30)),
  },
  'pfs-gt-os': {
    candidates: (d) => {
      const os = new Map(
        (d.adam['ADTTE'] ?? []).filter((r) => r['PARAMCD'] === 'OS').map((r) => [r['USUBJID'], r]),
      );
      return places(
        d,
        'adam',
        'ADTTE',
        (r) =>
          r['PARAMCD'] === 'PFS' &&
          r['EVNTDESC'] !== 'DEATH' &&
          typeof os.get(r['USUBJID'])?.['AVAL'] === 'number',
      );
    },
    apply: (d, p) => {
      const os = (d.adam['ADTTE'] as Row[]).find(
        (r) => r['USUBJID'] === p.u && r['PARAMCD'] === 'OS',
      ) as Row;
      return put(d, p, 'AVAL', (os['AVAL'] as number) + 30);
    },
  },
  'bor-pchg': {
    candidates: (d) => {
      const pr = new Set(
        (d.adam['ADRS'] ?? [])
          .filter((r) => r['PARAMCD'] === 'BOR' && r['AVALC'] === 'PR')
          .map((r) => r['USUBJID']),
      );
      return places(d, 'adam', 'ADTR', (r) => r['DTYPE'] === 'MINIMUM' && pr.has(r['USUBJID']));
    },
    apply: (d, p) => put(d, p, 'PCHG', -10),
  },
  'cnsr-value': {
    candidates: (d) => places(d, 'adam', 'ADTTE', (r) => r['PARAMCD'] === 'PFS' && r['CNSR'] === 1),
    apply: (d, p) => put(d, p, 'CNSR', 2),
  },
};

const copy = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

/**
 * Returns a copy of `data` with the defects written in, and the list of what was injected where.
 * Places are drawn per kind from `Rng(seed).fork(kind)`, among records where the defect is the only
 * thing that changes, and no two defects share a subject. The plan always covers every kind in a
 * fixed order, so a kind lands on the same records whether it is injected alone or with others.
 * Throws when the data has too few places for a kind.
 */
export function injectDefects(
  data: PipelineResult,
  options: InjectOptions = {},
): { data: PipelineResult; injected: InjectedDefect[] } {
  const seed = options.seed ?? 1;
  const perKind = options.perKind ?? 2;
  const kinds = new Set(options.kinds ?? DEFECT_KINDS);
  const out: PipelineResult = {
    cdash: [...kinds].some((k) => DEFECTS[k].layer === 'CDASH') ? copy(data.cdash) : data.cdash,
    sdtm: [...kinds].some((k) => DEFECTS[k].layer === 'SDTM') ? copy(data.sdtm) : data.sdtm,
    adam: [...kinds].some((k) => DEFECTS[k].layer === 'ADaM') ? copy(data.adam) : data.adam,
  };
  const d: Data = {
    cdash: out.cdash.forms as unknown as Record<string, Row[]>,
    sdtm: out.sdtm.domains,
    adam: out.adam.datasets,
  };
  const adsl = data.adam.datasets['ADSL'] ?? [];
  const num = (v: unknown) => (typeof v === 'number' ? v : null);
  const x: Extra = {
    study: data.sdtm.meta.STUDYID,
    dcut: isoDays(data.sdtm.meta.DCUTDT) as number,
    lastAlive: new Map(adsl.map((r) => [String(r['USUBJID']), num(r['LSTALVDT'])])),
    firstDose: new Map(
      (data.sdtm.domains['DM'] ?? []).map((r) => [String(r['USUBJID']), isoDays(r['RFXSTDTC'])]),
    ),
    dead: new Set(adsl.filter((r) => r['DTHFL'] === 'Y').map((r) => String(r['USUBJID']))),
  };
  const rng = new Rng(seed);
  const used = new Set<string>();
  // Plan every kind (so a kind's places do not depend on which others are asked for) ...
  const plan = DEFECT_KINDS.map((kind) => {
    const pool = PLANS[kind].candidates(data2(data), x).filter((p) => !used.has(p.u));
    const r = rng.fork(kind);
    const chosen: Place[] = [];
    while (chosen.length < perKind) {
      const left = pool.filter((p) => !chosen.some((c) => c.u === p.u));
      if (left.length === 0) throw new Error(`injectDefects: no place left for ${kind}`);
      chosen.push(left[r.int(0, left.length - 1)] as Place);
    }
    for (const c of chosen) used.add(c.u);
    return { kind, chosen };
  });
  // ... then write only the kinds asked for.
  const injected: InjectedDefect[] = [];
  for (const { kind, chosen } of plan) {
    if (!kinds.has(kind)) continue;
    chosen.forEach((p, i) => {
      const k = DEFECTS[kind];
      injected.push({ kind, layer: k.layer, rule: k.rule, ...PLANS[kind].apply(d, p, i, x) });
    });
  }
  return { data: out, injected };
}

/** The unmodified data, in the shape the plans read. */
const data2 = (p: PipelineResult): Data => ({
  cdash: p.cdash.forms as unknown as Record<string, Row[]>,
  sdtm: p.sdtm.domains,
  adam: p.adam.datasets,
});

const loc = (i: Pick<Issue, 'dataset' | 'usubjid' | 'key' | 'variable'>) =>
  `${String(i.dataset)}|${String(i.usubjid)}|${String(i.key)}|${String(i.variable)}`;

/** Per kind: where it was injected, which rules reported its places, and in which layer. */
export function detection(
  injected: readonly InjectedDefect[],
  result: ConformanceResult,
): {
  kind: DefectKind;
  injectedIn: Kind['layer'];
  expectedRule: string;
  places: number;
  found: number;
  rules: string[];
  detectedIn: Layer[];
}[] {
  const byLoc = new Map<string, Issue[]>();
  for (const i of result.issues) {
    const l = byLoc.get(loc(i));
    if (l) l.push(i);
    else byLoc.set(loc(i), [i]);
  }
  const layerOf = new Map(RULES.map((r) => [r.id, r.layer]));
  return DEFECT_KINDS.flatMap((kind) => {
    const mine = injected.filter((x) => x.kind === kind);
    if (mine.length === 0) return [];
    const hits = mine.map((x) => byLoc.get(loc(x)) ?? []);
    const rules = [...new Set(hits.flat().map((i) => i.rule))].sort();
    return [
      {
        kind,
        injectedIn: DEFECTS[kind].layer,
        expectedRule: DEFECTS[kind].rule,
        places: mine.length,
        found: hits.filter((h) => h.some((i) => i.rule === DEFECTS[kind].rule)).length,
        rules,
        detectedIn: [...new Set(rules.map((r) => layerOf.get(r) as Layer))],
      },
    ];
  });
}
