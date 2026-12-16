import { civilFromDays, crfToDays, daysToIso, isoToDays } from './dates.ts';
import { memo, skipped, type Subject } from './subject.ts';
import type { CdashInput, Params, Row, SdtmSpec, Value } from './types.ts';

/**
 * The named derive functions of spec/sdtm.json (`op: "derive:<name>"`). This registry is the only
 * place they are defined; scripts/tests/sdtm-spec.test.ts requires that every name the spec uses
 * is here and that nothing here is unused. All are pure: same input, same output.
 */
export interface RecordContext {
  /** The source value (`source.field` of the record's row, or `source.variable`); null if none. */
  input: Value;
  /** DM only: the source field over all of the subject's rows of `source.form`. */
  inputs: Value[];
  form: string;
  row: Row;
  out: Row;
  subject: Subject;
  params: Params;
  spec: SdtmSpec;
  cdash: CdashInput;
}

/** Runs once per subject and domain, after every record-level value is known. */
export interface DomainContext {
  records: { form: string; row: Row; out: Row }[];
  subject: Subject;
  params: Params;
}

export type Derive =
  | { scope: 'record'; fn: (c: RecordContext) => Value }
  | { scope: 'domain'; fn: (c: DomainContext) => Value[] };

const str = (p: Params, k: string): string => {
  const v = p[k];
  if (typeof v !== 'string') throw new Error(`derive: params.${k} must be a string`);
  return v;
};
const list = (p: Params, k: string): string[] => {
  const v = p[k];
  if (!Array.isArray(v)) throw new Error(`derive: params.${k} must be a list`);
  return v as string[];
};
const iso = (d: number | null): string | null => (d === null ? null : daysToIso(d));
const NUMERIC = /^-?\d+(\.\d+)?$/;
const pad2 = (n: number) => String(n).padStart(2, '0');

function allDates(s: Subject, skip: SdtmSpec['reference']['lastContactSkip']): number[] {
  return memo(s, `dates:${skip.length > 0 ? 'contact' : 'all'}`, () => collectDates(s, skip));
}
function collectDates(s: Subject, skip: SdtmSpec['reference']['lastContactSkip']): number[] {
  const texts = new Set<string>(); // the same date recurs in many fields: convert each once
  for (const [form, rows] of s.forms) {
    for (const r of rows) {
      if (skip.length > 0 && skipped(form, r, skip)) continue;
      for (const k in r) {
        const v = r[k];
        if (typeof v === 'string' && k.endsWith('DAT')) texts.add(v);
      }
    }
  }
  const out: number[] = [];
  for (const t of texts) {
    const d = crfToDays(t);
    if (d !== null) out.push(d);
  }
  return out;
}
const max = (xs: number[]): number | null => (xs.length === 0 ? null : Math.max(...xs));

export const DERIVES: Record<string, Derive> = {
  /**
   * M-RFSTDTC: first dose; null if never dosed (SDTMIG DM assumption 9). Has no source
   * on purpose: it reads the subject's reference dates (spec `reference`), which also drive --DY.
   */
  referenceStart: { scope: 'record', fn: (c) => iso(c.subject.referenceStart) },

  /** M-RF: end-of-study disposition date, else the last contact on or before the cut-off. */
  referenceEnd: {
    scope: 'record',
    fn: (c) => {
      const s = c.subject;
      if (!s.randomized) return null;
      const eos = c.inputs.map(crfToDays).filter((d): d is number => d !== null);
      if (eos.length > 0) return iso(Math.max(...eos));
      const cut = isoToDays(c.cdash.meta.DCUTDT);
      const last = allDates(s, c.spec.reference.lastContactSkip).filter(
        (d) => cut === null || d <= cut,
      );
      return iso(max(last));
    },
  },

  /** M-RF: earliest / latest complete date of the source field over the subject's rows. */
  firstExposure: {
    scope: 'record',
    fn: (c) => {
      const d = c.inputs.map(crfToDays).filter((x): x is number => x !== null);
      return iso(d.length > 0 ? Math.min(...d) : null);
    },
  },
  lastExposure: {
    scope: 'record',
    fn: (c) => {
      const d = c.inputs.map(crfToDays).filter((x): x is number => x !== null);
      return iso(d.length > 0 ? Math.max(...d) : null);
    },
  },

  /** M-RF: RFPENDTC, the latest complete date anywhere in the subject's forms. */
  lastSubjectDate: { scope: 'record', fn: (c) => iso(max(allDates(c.subject, []))) },

  /** M-RF: "Y" when the death form exists, otherwise null. */
  deathFlag: { scope: 'record', fn: (c) => (c.inputs.length > 0 ? 'Y' : null) },

  /** M-AGE: BRTHDTC as YYYY-MM-DD from the birth year, month and day. */
  birthDate: {
    scope: 'record',
    fn: (c) => {
      const y = c.input;
      const m = c.row[str(c.params, 'monthField')];
      const d = c.row[str(c.params, 'dayField')];
      if (typeof y !== 'number' || typeof m !== 'number' || typeof d !== 'number') return null;
      return `${String(y).padStart(4, '0')}-${pad2(m)}-${pad2(d)}`;
    },
  },

  /**
   * M-AGE: whole years at consent from the full birth date (calendar comparison, integers). The
   * (month, day) pairs are compared in order, so someone born on 29 February turns a year older on
   * 1 March in a common year.
   */
  ageAtConsent: {
    scope: 'record',
    fn: (c) => {
      const y = c.input;
      const m = c.row[str(c.params, 'monthField')];
      const d = c.row[str(c.params, 'dayField')];
      if (typeof y !== 'number' || typeof m !== 'number' || typeof d !== 'number') return null;
      if (c.subject.consent === null) return null;
      const at = civilFromDays(c.subject.consent);
      return at.y - y - (at.m < m || (at.m === m && at.d < d) ? 1 : 0);
    },
  },

  /** M-ARM: actual arm from the agents in EX. */
  actualArm: {
    scope: 'record',
    fn: (c) => {
      const given = new Set(c.inputs.filter((v): v is string => typeof v === 'string'));
      if (given.size === 0) return null;
      const any = (k: string) => list(c.params, k).some((t) => given.has(t));
      if (any('KVR')) return 'KVR';
      if (any('chemotherapy') && any('biologic')) return 'SOC';
      throw new Error(`actualArm: ${c.subject.key} received ${[...given].join(', ')}`);
    },
  },

  /** M-ARM: SCREEN FAILURE if never randomized, ASSIGNED, NOT TREATED if never dosed. */
  armNullReason: {
    scope: 'record',
    fn: (c) =>
      !c.subject.randomized
        ? 'SCREEN FAILURE'
        : !c.subject.treated
          ? 'ASSIGNED, NOT TREATED'
          : null,
  },

  /** DM.COUNTRY from the site table in the CDASH metadata. */
  siteCountry: {
    scope: 'record',
    fn: (c) => {
      const site = c.cdash.meta.sites.find((s) => s.SITEID === c.input);
      if (!site) throw new Error(`siteCountry: unknown site ${String(c.input)}`);
      return site.COUNTRY;
    },
  },

  /** M-AE / M-CM: the data cut-off date (ISO) when the ongoing flag is Y. */
  cutoffIfOngoing: { scope: 'record', fn: (c) => (c.input === 'Y' ? c.cdash.meta.DCUTDT : null) },

  /** M-EX: the dose text when it is not a number, otherwise null. */
  textIfNotNumeric: {
    scope: 'record',
    fn: (c) => (typeof c.input === 'string' && !NUMERIC.test(c.input) ? c.input : null),
  },

  /** M-TRLNK: "A" + the scan number of this visit; scans are the visits of params.scanForm by date. */
  scanLinkGroup: {
    scope: 'record',
    fn: (c) => {
      if (c.input === null) return null;
      const form = str(c.params, 'scanForm');
      const byDate = memo(c.subject, `scans:${form}`, () => {
        const scans = new Map<string, number>();
        for (const r of c.subject.rows(form)) {
          const d = crfToDays(r['VISDAT']);
          if (typeof r['VISIT'] === 'string' && d !== null) scans.set(r['VISIT'], d);
        }
        return [...scans.entries()].sort((a, b) => a[1] - b[1]).map(([v]) => v);
      });
      const i = byDate.indexOf(String(c.input));
      if (i < 0) throw new Error(`scanLinkGroup: ${c.subject.key} has no TR record at ${c.input}`);
      return `A${i + 1}`;
    },
  },

  /** M-TRDER: a field of the TU record of the same lesion (params.link = input). */
  linkedLesion: {
    scope: 'record',
    fn: (c) => {
      const p = c.params;
      const tu = c.subject.rows(str(p, 'form')).find((r) => r[str(p, 'link')] === c.input);
      if (!tu) {
        throw new Error(`linkedLesion: ${c.subject.key} has no lesion ${String(c.input)}`);
      }
      return tu[str(p, 'field')] ?? null;
    },
  },

  /**
   * M-TRDER: --LOBXFL = "Y" on the last record with a result, per lesion and test, dated on or
   * before the first dose (randomization if never dosed). Ties on the date: the later CRF row.
   */
  lastBeforeExposure: {
    scope: 'domain',
    fn: (c) => {
      const out: Value[] = c.records.map(() => null);
      const cut = c.subject.treated ? c.subject.firstDose : c.subject.randomization;
      if (cut === null) return out;
      const [lesion, test, date, result] = ['lesion', 'test', 'date', 'result'].map((k) =>
        str(c.params, k),
      ) as [string, string, string, string];
      const best = new Map<string, { i: number; d: number }>();
      c.records.forEach((r, i) => {
        const d = isoToDays(r.out[date]);
        if (d === null || d > cut || r.out[result] === null) return;
        const k = `${String(r.out[lesion])}|${String(r.out[test])}`;
        const b = best.get(k);
        if (!b || d >= b.d) best.set(k, { i, d });
      });
      for (const { i } of best.values()) out[i] = 'Y';
      return out;
    },
  },
};
