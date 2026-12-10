import { days, matches, memo, overallResponses, type Subject } from './subject.ts';
import {
  assessmentEnd,
  bestResponse,
  firstPd,
  overallSurvival,
  percent,
  progressionFree,
  type Schedule,
  type TteResult,
} from './tte.ts';
import type { AdamRecord, DatasetSpec, Engine, Params, Row, Value } from './types.ts';

/**
 * The named functions of spec/adam.json: record builders (`datasets[].records.builder`) and
 * derive functions (`op: "derive:<name>"`). These registries are the only place they are
 * defined; scripts/tests/adam-spec.test.ts requires that the spec and the registries name the
 * same functions. All are pure: same input, same output.
 */
export interface RecordContext {
  engine: Engine;
  record: AdamRecord;
  /** The record's values so far (rules run in dependency order). */
  out: Row;
  /** The subject's ADSL row (null while ADSL itself is derived). */
  adsl: Row | null;
  /** The values of the rule's `source` references that are on hand for this record. */
  inputs: Value[];
  params: Params;
  where: string;
}

export interface DatasetContext {
  engine: Engine;
  subject: Subject;
  records: { rec: AdamRecord; out: Row }[];
  params: Params;
}

export interface BuilderContext {
  engine: Engine;
  subject: Subject;
  dataset: DatasetSpec;
  params: Params;
}

export type Derive =
  | { scope: 'record'; fn: (c: RecordContext) => Value }
  | { scope: 'dataset'; fn: (c: DatasetContext) => Value[] };

type Where = Record<string, unknown>;

const str = (p: Params, k: string): string => {
  const v = p[k];
  if (typeof v !== 'string') throw new Error(`derive: params.${k} must be a string`);
  return v;
};
const num = (p: Params, k: string): number => {
  const v = p[k];
  if (typeof v !== 'number') throw new Error(`derive: params.${k} must be a number`);
  return v;
};
const strs = (p: Params, k: string): string[] => {
  const v = p[k];
  if (!Array.isArray(v)) throw new Error(`derive: params.${k} must be a list`);
  return v as string[];
};
const whereOf = (p: Params, k = 'where'): Where | undefined => p[k] as Where | undefined;

/** Rows of a domain matching `where` and not matching `exclude`. */
const select = (s: Subject, domain: string, where?: Where, exclude?: Where): Row[] =>
  s.rows(domain).filter((r) => matches(r, where) && (!exclude || !matches(r, exclude)));

const dateOf = (v: Value): number | null => days(v);
const fullDates = (rows: Row[], vars: string[]): number[] =>
  rows.flatMap((r) => vars.map((v) => dateOf(r[v] ?? null))).filter((d): d is number => d !== null);

/** Exact lookup of `key` in the spec table `name`; a value missing from the table is an error. */
export function lookupValue(e: Engine, name: string, key: Value, where: string): Value {
  if (key === null) return null;
  const t = e.spec.lookups[name];
  if (!t) throw new Error(`${where}: unknown lookup ${name}`);
  if (!Object.hasOwn(t.map, String(key))) {
    throw new Error(`${where}: "${String(key)}" not in lookup ${name}`);
  }
  return t.map[String(key)] as Value;
}

/** A partial ISO date with the day imputed (YYYY-MM -> day `day`); full dates unchanged. */
function imputed(v: Value, day: number): { d: number | null; flag: 'D' | null } {
  if (typeof v !== 'string') return { d: null, flag: null };
  const full = days(v);
  if (full !== null) return { d: full, flag: null };
  if (/^\d{4}-\d\d$/.test(v)) return { d: days(`${v}-${String(day).padStart(2, '0')}`), flag: 'D' };
  return { d: null, flag: null };
}

const schedule = (e: Engine): Schedule => e.spec.schedule;

/** The subject's data for the time-to-event and response rules, from SDTM and ADSL. */
function eventInputs(c: { engine: Engine; record: AdamRecord; adsl: Row | null }) {
  const s = c.record.subject;
  const a = c.adsl;
  if (!a) throw new Error(`${s.USUBJID}: no ADSL record`);
  const randdt = a['RANDDT'];
  if (typeof randdt !== 'number') throw new Error(`${s.USUBJID}: no RANDDT`);
  const ovr = overallResponses(s).map((o) => ({ adt: o.adt, avalc: o.avalc, seq: o.seq }));
  const dd = s.rows('DD')[0];
  return {
    randdt,
    dcutdt: c.engine.dcutdt,
    ovr,
    dthdt: (a['DTHDT'] as number | null) ?? null,
    dthSeq: (dd?.['DDSEQ'] as number | undefined) ?? null,
    nactdt: (a['NACTDT'] as number | null) ?? null,
    lstalvdt: a['LSTALVDT'] as number,
  };
}

function tteOf(c: RecordContext): TteResult {
  const kind = c.record.kind;
  return memo(c.record.subject, `tte:${kind}`, () => {
    const x = eventInputs(c);
    const sc = schedule(c.engine);
    if (kind === 'OS') return overallSurvival(x, x.lstalvdt);
    if (kind === 'PFS') {
      return progressionFree(
        {
          ...x,
          startdt: x.randdt,
          startDesc: { desc: 'RANDOMIZATION', dom: 'ADSL', variable: 'RANDDT', seq: null },
        },
        sc,
      );
    }
    if (kind === 'DOR') {
      const first = x.ovr.find((o) => (o.avalc === 'CR' || o.avalc === 'PR') && o.adt <= x.dcutdt);
      if (!first) throw new Error(`${c.record.subject.USUBJID}: DOR without a response`);
      return progressionFree(
        {
          ...x,
          startdt: first.adt,
          startDesc: { desc: 'FIRST RESPONSE', dom: 'RS', variable: 'RSDTC', seq: first.seq },
        },
        sc,
      );
    }
    throw new Error(`timeToEvent: unknown parameter kind ${kind}`);
  });
}

function borOf(c: RecordContext, confirmed: boolean) {
  const sdMin = num(c.params, 'sdMinDays');
  const confirm = num(c.params, 'confirmDays');
  return memo(c.record.subject, `bor:${confirmed}:${sdMin}:${confirm}`, () =>
    bestResponse(eventInputs(c), { confirmed, sdMin, confirm }),
  );
}

/** One SUMDIAM record per scan (and the best-change record), computed once per subject. */
interface ScanRecord {
  kind: 'SCAN' | 'MINIMUM';
  VISIT: Value;
  VISITNUM: Value;
  ADT: number;
  AVAL: number | null;
  BASE: number | null;
  CHG: number | null;
  PCHG: number | null;
  NADIR: number | null;
  PCHGNAD: number | null;
  ABLFL: 'Y' | null;
  ANL01FL: 'Y' | null;
  DTYPE: 'MINIMUM' | null;
}

function scansOf(e: Engine, s: Subject, adsl: Row | null): ScanRecord[] {
  return memo(s, 'scans', () => {
    const targets = new Set(
      s
        .rows('TU')
        .filter((r) => r['TUORRES'] === 'TARGET')
        .map((r) => r['TULNKID']),
    );
    if (targets.size === 0) return [];
    const byGroup = new Map<string, Row[]>();
    for (const r of s.rows('TR')) {
      if (r['TRTESTCD'] !== 'LDIAM' || !targets.has(r['TRLNKID'])) continue;
      const g = String(r['TRLNKGRP']);
      const l = byGroup.get(g);
      if (l) l.push(r);
      else byGroup.set(g, [r]);
    }
    const ref = (adsl?.['TRTSDT'] ?? adsl?.['RANDDT'] ?? null) as number | null;
    const scans = [...byGroup.values()]
      .map((rows) => {
        const r0 = rows[0] as Row;
        const adt = days(r0['TRDTC']);
        if (adt === null) throw new Error(`${s.USUBJID}: TR without a full date`);
        const complete =
          rows.length === targets.size && rows.every((r) => typeof r['TRSTRESN'] === 'number');
        const aval = complete ? rows.reduce((a, r) => a + (r['TRSTRESN'] as number), 0) : null;
        return {
          VISIT: r0['VISIT'] ?? null,
          VISITNUM: r0['VISITNUM'] ?? null,
          ADT: adt,
          AVAL: aval,
        };
      })
      .sort((a, b) => a.ADT - b.ADT);
    let baseAt = -1;
    scans.forEach((x, i) => {
      if (ref !== null && x.ADT <= ref && x.AVAL !== null) baseAt = i;
    });
    const BASE = baseAt >= 0 ? (scans[baseAt]?.AVAL ?? null) : null;
    let nadir: number | null = null;
    const out: ScanRecord[] = scans.map((x, i) => {
      const post = baseAt >= 0 && i > baseAt;
      const rec: ScanRecord = {
        kind: 'SCAN',
        ...x,
        BASE,
        CHG: post && x.AVAL !== null && BASE !== null ? x.AVAL - BASE : null,
        PCHG: post && x.AVAL !== null && BASE !== null ? percent(x.AVAL - BASE, BASE) : null,
        NADIR: post ? nadir : null,
        PCHGNAD: post && x.AVAL !== null && nadir !== null ? percent(x.AVAL - nadir, nadir) : null,
        ABLFL: i === baseAt ? 'Y' : null,
        ANL01FL: x.AVAL !== null ? 'Y' : null,
        DTYPE: null,
      };
      if (i >= baseAt && x.AVAL !== null) nadir = nadir === null ? x.AVAL : Math.min(nadir, x.AVAL);
      return rec;
    });
    // Best % change: the minimum PCHG over post-baseline analysis records up to the earliest of
    // the first PD, the start of new anticancer therapy (a scan on NACTDT counts) and the
    // cut-off (earliest on a tie).
    const nact = adsl?.['NACTDT'];
    const end = assessmentEnd(
      firstPd(overallResponses(s), e.dcutdt),
      typeof nact === 'number' ? nact : null,
      e.dcutdt,
    );
    let best: ScanRecord | null = null;
    for (const r of out) {
      if (r.PCHG === null || r.ANL01FL !== 'Y' || r.ADT > end) continue;
      if (!best || r.PCHG < (best.PCHG as number)) best = r;
    }
    if (best) {
      out.push({
        ...best,
        kind: 'MINIMUM',
        VISIT: null,
        VISITNUM: null,
        NADIR: null,
        PCHGNAD: null,
        ABLFL: null,
        ANL01FL: null,
        DTYPE: 'MINIMUM',
      });
    }
    return out;
  });
}

/** Builders: what one record of a dataset is. */
export const BUILDERS: Record<string, (c: BuilderContext) => AdamRecord[]> = {
  /** ADSL: one record per subject in DM (all screened). */
  subjects: ({ subject }) =>
    subject.rows('DM').map((src) => ({ kind: 'SUBJECT', base: 'DM', src, subject })),

  /** ADRS: each RECIST 1.1 overall response (OVR), plus BOR and CBOR for evaluable subjects. */
  responses: ({ engine, subject }) => {
    const out: AdamRecord[] = overallResponses(subject).map((o) => ({
      kind: 'OVR',
      base: 'RS',
      src: o.row,
      subject,
    }));
    if (engine.adsl.get(subject.USUBJID)?.['RSEVALFL'] === 'Y') {
      for (const kind of ['BOR', 'CBOR']) out.push({ kind, base: null, src: {}, subject });
    }
    return out;
  },

  /** ADTR: one SUMDIAM record per scan with target measurements, plus the best-change record. */
  sumOfDiameters: ({ engine, subject }) =>
    scansOf(engine, subject, engine.adsl.get(subject.USUBJID) ?? null).map((r) => ({
      kind: r.kind,
      base: r.kind === 'SCAN' ? 'TR' : null,
      src: { VISIT: r.VISIT, VISITNUM: r.VISITNUM },
      subject,
    })),

  /** ADTTE: one record per parameter for the subjects its `records` condition selects. */
  parameters: ({ engine, subject, dataset, params }) => {
    const out: AdamRecord[] = [];
    for (const p of dataset.parameters ?? []) {
      const cond = params[p.kind] as
        { dataset: string; paramcd?: string; variable: string; in: string[] } | undefined;
      if (!cond) throw new Error(`parameters: no condition for ${p.kind}`);
      const rows =
        cond.dataset === 'ADSL'
          ? [engine.adsl.get(subject.USUBJID)]
          : (engine.datasets[cond.dataset] ?? []).filter(
              (r) => r['USUBJID'] === subject.USUBJID && r['PARAMCD'] === cond.paramcd,
            );
      if (rows.some((r) => r && cond.in.includes(String(r[cond.variable])))) {
        out.push({ kind: p.kind, base: null, src: {}, subject });
      }
    }
    return out;
  },

  /** ADAE: one record per AE record. */
  adverseEvents: ({ subject }) =>
    subject.rows('AE').map((src) => ({ kind: 'AE', base: 'AE', src, subject })),

  /** ADGF: one record per parameter (gene) for the subjects whose ADSL params.variable is in
   * params.in, built on the gene's GF record: the protein change when there is one, else the
   * detection result of params.detail (SNV / SHRTVAR) or of the amplification test. A gene
   * without any GF record gets no record. */
  genes: ({ engine, subject, dataset, params }) => {
    const adsl = engine.adsl.get(subject.USUBJID);
    if (!adsl || !(params['in'] as Value[]).includes(adsl[str(params, 'variable')] ?? null))
      return [];
    const gf = subject.rows('GF');
    const out: AdamRecord[] = [];
    for (const p of dataset.parameters ?? []) {
      const mine = gf.filter((r) => r['GFSYM'] === p.PARAMCD);
      const src =
        mine.find((r) => r['GFTSTDTL'] === str(params, 'change')) ??
        mine.find((r) => r['GFTSTDTL'] === str(params, 'detection'));
      if (src) out.push({ kind: p.kind, base: 'GF', src, subject });
    }
    return out;
  },
};

export const DERIVES: Record<string, Derive> = {
  /** The first record of params.domain matching params.where: its params.variable (as a date
   * with `as: "date"`, through params.lookup if given). */
  pick: {
    scope: 'record',
    fn: (c) => {
      const p = c.params;
      const r = select(c.record.subject, str(p, 'domain'), whereOf(p))[0];
      const v = r ? (r[str(p, 'variable')] ?? null) : null;
      const val = p['as'] === 'date' ? dateOf(v) : v;
      return typeof p['lookup'] === 'string'
        ? lookupValue(c.engine, p['lookup'], val, c.where)
        : val;
    },
  },

  /** params.yes if params.domain has a record matching params.where, else params.no. */
  exists: {
    scope: 'record',
    fn: (c) => {
      const p = c.params;
      const hit = select(c.record.subject, str(p, 'domain'), whereOf(p)).length > 0;
      return (hit ? p['yes'] : p['no']) as Value;
    },
  },

  /** Earliest / latest full date of params.variables over params.domain records (params.where). */
  minDate: {
    scope: 'record',
    fn: (c) => {
      const d = fullDates(
        select(c.record.subject, str(c.params, 'domain'), whereOf(c.params)),
        strs(c.params, 'variables'),
      );
      return d.length > 0 ? Math.min(...d) : null;
    },
  },
  maxDate: {
    scope: 'record',
    fn: (c) => {
      const d = fullDates(
        select(c.record.subject, str(c.params, 'domain'), whereOf(c.params)),
        strs(c.params, 'variables'),
      );
      return d.length > 0 ? Math.max(...d) : null;
    },
  },

  /** MUTANT if any of params.genes is DETECTED (the GF records of params.where: the SNV
   * detection results), WILD-TYPE if all were tested and none is; null if not tested. */
  geneStatus: {
    scope: 'record',
    fn: (c) => {
      const genes = strs(c.params, 'genes');
      const gf = select(c.record.subject, 'GF', whereOf(c.params));
      const res = genes.map((g) => gf.find((r) => r['GFSYM'] === g)?.['GFSTRESC'] ?? null);
      if (res.some((v) => v === 'DETECTED')) return 'MUTANT';
      return res.every((v) => v === 'NOT DETECTED') ? 'WILD-TYPE' : null;
    },
  },

  /** The gene's alteration from its GF record (inputs GFSTRESC, GFTSTDTL, GFTESTCD), by
   * params.part: "class" MISSENSE (p.X123Y), TRUNCATING (ends in * or fs), AMPLIFICATION (test
   * params.amplification DETECTED) or NONE (NOT DETECTED); "change" the protein change; "position"
   * its codon number. A protein change is a record whose GFTSTDTL is params.change. */
  alteration: {
    scope: 'record',
    fn: (c) => {
      const [res, detail, testcd] = c.inputs;
      const part = str(c.params, 'part');
      const change = detail === str(c.params, 'change') && typeof res === 'string' ? res : null;
      if (part === 'change') return change;
      if (part === 'position') {
        const m = change === null ? null : /^p\.[A-Z](\d+)/.exec(change);
        return m ? Number(m[1]) : null;
      }
      if (change !== null) {
        if (/^p\.[A-Z]\d+[A-Z]$/.test(change)) return 'MISSENSE';
        if (/^p\.[A-Z]\d+(\*|fs)$/.test(change)) return 'TRUNCATING';
        throw new Error(`${c.where}: unrecognised protein change ${change}`);
      }
      if (res === 'NOT DETECTED') return 'NONE';
      if (res === 'DETECTED' && testcd === str(c.params, 'amplification')) return 'AMPLIFICATION';
      return null;
    },
  },

  /** A date of the first params.domain record matching params.where, day imputed to params.day
   * when only year and month are known (with `flag: true`: "D" if imputed, else null). */
  imputedDate: {
    scope: 'record',
    fn: (c) => {
      const p = c.params;
      const r = select(c.record.subject, str(p, 'domain'), whereOf(p))[0];
      const x = imputed(r ? (r[str(p, 'variable')] ?? null) : null, num(p, 'day'));
      return p['flag'] === true ? x.flag : x.d;
    },
  },

  /** Y if the metastatic diagnosis (params.where, day imputed) is within params.days of the
   * initial diagnosis date (first input), else N; null if either is missing. */
  synchronous: {
    scope: 'record',
    fn: (c) => {
      const p = c.params;
      const diag = c.inputs[0];
      const r = select(c.record.subject, str(p, 'domain'), whereOf(p))[0];
      const met = imputed(r ? (r[str(p, 'variable')] ?? null) : null, num(p, 'day')).d;
      if (typeof diag !== 'number' || met === null) return null;
      return met - diag <= num(p, 'days') ? 'Y' : 'N';
    },
  },

  /** Baseline lesion sites (TU, TULOBXFL = Y, target and non-target): params.mode "any" (Y if
   * params.location is among them), "only" (Y if it is the only one), "count" (distinct sites). */
  baselineSites: {
    scope: 'record',
    fn: (c) => {
      const tu = select(c.record.subject, 'TU', {
        TULOBXFL: 'Y',
        TUORRES: ['TARGET', 'NON-TARGET'],
      });
      if (tu.length === 0) return null;
      const locs = new Set(tu.map((r) => String(r['TULOC'])));
      const mode = str(c.params, 'mode');
      if (mode === 'count') return locs.size;
      const loc = str(c.params, 'location');
      if (mode === 'any') return locs.has(loc) ? 'Y' : 'N';
      if (mode === 'only') return locs.size === 1 && locs.has(loc) ? 'Y' : 'N';
      throw new Error(`baselineSites: unknown mode ${mode}`);
    },
  },

  /** params.labels[i] for the first input below params.cuts[i]; the last label at or above all. */
  cutPoints: {
    scope: 'record',
    fn: (c) => {
      const v = c.inputs[0];
      if (typeof v !== 'number') return null;
      const cuts = c.params['cuts'] as number[];
      const labels = c.params['labels'] as Value[];
      const i = cuts.findIndex((x) => v < x);
      return (i < 0 ? labels[cuts.length] : labels[i]) ?? null;
    },
  },

  /** Sum of the baseline (TRLOBXFL = Y) longest diameters of the target lesions (TU TARGET). */
  baselineSld: {
    scope: 'record',
    fn: (c) => {
      const s = c.record.subject;
      const targets = new Set(select(s, 'TU', { TUORRES: 'TARGET' }).map((r) => r['TULNKID']));
      const tr = select(s, 'TR', { TRTESTCD: 'LDIAM', TRLOBXFL: 'Y' }).filter((r) =>
        targets.has(r['TRLNKID']),
      );
      if (targets.size === 0 || tr.length !== targets.size) return null;
      return tr.reduce((a, r) => a + (r['TRSTRESN'] as number), 0);
    },
  },

  /** The first criterion not met (IE, lowest IESEQ) as text; otherwise the end-of-study
   * disposition term. */
  screenFailReason: {
    scope: 'record',
    fn: (c) => {
      const s = c.record.subject;
      const ie = [...s.rows('IE')].sort(
        (a, b) => (a['IESEQ'] as number) - (b['IESEQ'] as number),
      )[0];
      if (ie) return ie['IETEST'] ?? null;
      return select(s, 'DS', { DSSCAT: 'STUDY PARTICIPATION' })[0]?.['DSTERM'] ?? null;
    },
  },

  /** From the DS disposition record of params.scat: params.field "status" (DISCONTINUED, or
   * ONGOING if there is none) or "reason" (DSDECOD). */
  disposition: {
    scope: 'record',
    fn: (c) => {
      const ds = select(c.record.subject, 'DS', {
        DSCAT: 'DISPOSITION EVENT',
        DSSCAT: str(c.params, 'scat'),
      })[0];
      if (str(c.params, 'field') === 'reason') return ds?.['DSDECOD'] ?? null;
      return ds ? 'DISCONTINUED' : 'ONGOING';
    },
  },

  /** LSTALVDT: the death date if dead (first input); else the latest full date, on or before
   * the cut-off, of the records listed in params.alive (each proves the subject was alive). */
  lastKnownAlive: {
    scope: 'record',
    fn: (c) => {
      const dth = c.inputs[0];
      if (typeof dth === 'number' && dth <= c.engine.dcutdt) return dth;
      const s = c.record.subject;
      const list = c.params['alive'] as {
        domain: string;
        variables: string[];
        where?: Where;
        exclude?: Where;
      }[];
      const all = list.flatMap((x) =>
        fullDates(select(s, x.domain, x.where, x.exclude), x.variables),
      );
      const rand = c.inputs[1];
      if (typeof rand === 'number') all.push(rand);
      const ok = all.filter((d) => d <= c.engine.dcutdt);
      return ok.length > 0 ? Math.max(...ok) : null;
    },
  },

  /** Regimen class of the CM record of params.line (CMSCAT) through params.lookup; "NONE" when
   * there is no such line and the subject progressed (RS OVRLRESP = PD). */
  lineClass: {
    scope: 'record',
    fn: (c) => {
      const s = c.record.subject;
      const cm = select(s, 'CM', {
        CMCAT: 'SUBSEQUENT ANTICANCER THERAPY',
        CMSCAT: str(c.params, 'line'),
      })[0];
      if (cm) return lookupValue(c.engine, str(c.params, 'lookup'), cm['CMTRT'] ?? null, c.where);
      return firstPd(overallResponses(s), c.engine.dcutdt) !== null ? 'NONE' : null;
    },
  },

  /** The data cut-off date (spec constants.DCUTDT) as a numeric date. */
  cutoff: { scope: 'record', fn: (c) => c.engine.dcutdt },

  /** Days from the first input to the second, both counted: second - first + 1. */
  duration: {
    scope: 'record',
    fn: (c) => {
      const [a, b] = c.inputs;
      return typeof a === 'number' && typeof b === 'number' ? b - a + 1 : null;
    },
  },

  /** params.value when the first input has a value, else null (a unit next to its number). */
  unitIfValue: {
    scope: 'record',
    fn: (c) => (c.inputs[0] === null ? null : ((c.params['value'] ?? null) as Value)),
  },

  /** The first input as a number (a numeric string), else null. */
  toNumber: {
    scope: 'record',
    fn: (c) => {
      const v = c.inputs[0];
      return typeof v === 'number'
        ? v
        : typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v)
          ? Number(v)
          : null;
    },
  },

  /** One field (params.field) of the PFS / OS / DoR result for this record's parameter
   * (data-spec §5.2: PFS rules 1-6 with the missed-assessment gap rule; OS; DoR). */
  timeToEvent: {
    scope: 'record',
    fn: (c) => tteOf(c)[str(c.params, 'field') as keyof TteResult] as Value,
  },

  /** One field (params.field) of the best overall response (params.confirmed: CBOR). */
  bestResponse: {
    scope: 'record',
    fn: (c) => {
      const r = borOf(c, c.params['confirmed'] === true);
      const f = str(c.params, 'field');
      if (f === 'SRCDOM') return r.SRCSEQ === null ? null : 'RS';
      if (f === 'SRCVAR') return r.SRCSEQ === null ? null : 'RSSTRESC';
      return r[f as 'AVALC' | 'ADT' | 'SRCSEQ'];
    },
  },

  /** ADRS OVR: Y on records dated on or before assessmentEnd (first PD, NACTDT, DCUTDT). */
  beforePdOrNewTherapy: {
    scope: 'record',
    fn: (c) => {
      const adt = c.inputs[0];
      if (typeof adt !== 'number') return null;
      const s = c.record.subject;
      const nact = c.adsl?.['NACTDT'];
      const pd = firstPd(overallResponses(s), c.engine.dcutdt);
      return adt <= assessmentEnd(pd, typeof nact === 'number' ? nact : null, c.engine.dcutdt)
        ? 'Y'
        : null;
    },
  },

  /** One field (params.field) of this record's SUMDIAM values: AVAL, BASE, CHG, PCHG, NADIR,
   * PCHGNAD, ABLFL, ANL01FL, DTYPE, ADT (see the rule description of each variable). */
  sumOfDiameters: {
    scope: 'record',
    fn: (c) => {
      const s = c.record.subject;
      const scans = scansOf(c.engine, s, c.adsl);
      const r =
        c.record.kind === 'MINIMUM'
          ? scans.find((x) => x.kind === 'MINIMUM')
          : scans.find((x) => x.kind === 'SCAN' && x.VISITNUM === c.record.src['VISITNUM']);
      if (!r) throw new Error(`${s.USUBJID}: no SUMDIAM record for ${c.record.kind}`);
      return r[str(c.params, 'field') as keyof ScanRecord] as Value;
    },
  },

  /** TRTEMFL: Y if SAFFL = Y and TRTSDT <= ASTDT <= TRTEDT + params.days, else null. */
  treatmentEmergent: {
    scope: 'record',
    fn: (c) => {
      const [ast, saf, first, last] = c.inputs;
      if (saf !== 'Y' || typeof ast !== 'number') return null;
      if (typeof first !== 'number' || typeof last !== 'number') return null;
      return ast >= first && ast <= last + num(c.params, 'days') ? 'Y' : null;
    },
  },

  /** Y on the first record (by ASTDT, then AESEQ) with the subject's highest ATOXGRN among the
   * treatment-emergent records, per params.by group (none: per subject). */
  firstMaxOccurrence: {
    scope: 'dataset',
    fn: (c) => {
      const by = strs(c.params, 'by');
      const out: Value[] = c.records.map(() => null);
      const best = new Map<string, number>();
      c.records.forEach(({ out: r }, i) => {
        if (r['TRTEMFL'] !== 'Y' || typeof r['ATOXGRN'] !== 'number') return;
        const k = by.map((v) => String(r[v])).join('|');
        const j = best.get(k);
        if (j === undefined) return void best.set(k, i);
        const b = c.records[j]?.out as Row;
        const g = r['ATOXGRN'] as number;
        const bg = b['ATOXGRN'] as number;
        const earlier =
          (r['ASTDT'] as number) - (b['ASTDT'] as number) ||
          (r['AESEQ'] as number) - (b['AESEQ'] as number);
        if (g > bg || (g === bg && earlier < 0)) best.set(k, i);
      });
      for (const i of best.values()) out[i] = 'Y';
      return out;
    },
  },
};
