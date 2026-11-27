import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  coxph,
  FIELDS,
  judgeSeed,
  kaplanMeier,
  kmMedian,
  logRank,
  type CheckResult,
} from '../../src/engine/index.ts';
import type { Row } from '../../src/pipeline/adam/types.ts';
import { PUBLISHED_SEED, runPipeline, SDTM_SPEC } from '../../src/pipeline/index.ts';
import { distribution } from '../lib/cdash-stats.ts';
import type { ScanRecord } from '../lib/seed-scan.ts';

/**
 * The layer "data -> value" of the seed-selection judge on seed 1 (a fixed test seed, which fails
 * some targets) and on the published seed (which passes all of them): every quantity recomputed
 * with plain code on the ADaM datasets (the statistics core called directly on arrays), and the
 * baseline rows of T18 compared with the independent CDASH distribution report
 * (scripts/lib/cdash-stats.ts, recomputed from the raw forms).
 */
const X = 'KVR-3318 + Chemotherapy + Biologic';
const C = 'Chemotherapy + Biologic';
const M = 30.4375;
const pct = (a: number, b: number) => (100 * a) / b;
const close = (a: number | null, b: number | null) => {
  if (a === null || b === null) return expect(a).toBe(b);
  expect(Math.abs(a - b)).toBeLessThanOrEqual(1e-12 * Math.max(1, Math.abs(b)));
};

/** The pipeline output of `seed`, its judgement and the ADaM datasets. */
function load(seed: number) {
  const RES = runPipeline(seed);
  const J = judgeSeed(RES);
  const D = RES.adam.datasets as Record<string, Row[]>;
  const ADSL = D['ADSL']!;
  const chk = (id: string): CheckResult => {
    const c = J.checks.find((x) => x.id === id);
    if (!c) throw new Error(id);
    return c;
  };
  return {
    RES,
    J,
    D,
    ADSL,
    ITT: ADSL.filter((r) => r['ITTFL'] === 'Y'),
    chk,
    val: (id: string) => chk(id).value,
  };
}

for (const SEED of [1, PUBLISHED_SEED]) {
  const { RES, J, D, ADSL, ITT, chk, val } = load(SEED);
  const { cdash } = RES;

  function tte(param: string) {
    const rec = new Map<unknown, Row>();
    for (const r of D['ADTTE']!)
      if (r['PARAMCD'] === param && !rec.has(r['USUBJID'])) rec.set(r['USUBJID'], r);
    const s = ITT.filter((x) => rec.has(x['USUBJID']));
    return {
      s,
      t: s.map((x) => rec.get(x['USUBJID'])!['AVAL'] as number),
      e: s.map((x): number => (rec.get(x['USUBJID'])!['CNSR'] === 0 ? 1 : 0)),
      arm: s.map((x) => (x['TRT01P'] === X ? 1 : 0)),
      strata: s.map((x) => [x['STRAT1R'], x['STRAT2R'], x['STRAT3R']].join('|')),
    };
  }
  const pick = <T>(a: T[], keep: (i: number) => boolean) => a.filter((_, i) => keep(i));
  const median = (t: number[], e: number[]) => kmMedian(kaplanMeier(t, e)).t;

  describe(`seed ${SEED}: time-to-event targets against plain code`, () => {
    const pfs = tte('PFS');
    const os = tte('OS');
    it('T1, T2, T3, T8: counts', () => {
      expect(val('T1')).toBe(ITT.length);
      const nk = ITT.filter((r) => r['TRT01P'] === X).length;
      expect(val('T2')).toBe(Math.abs(nk - (ITT.length - nk)));
      expect(val('T3')).toBe(pfs.e.reduce((a, b) => a + b, 0));
      expect(val('T8')).toBe(os.e.reduce((a, b) => a + b, 0));
      // Counted over every ADTTE record, not only ITT: the same number.
      expect(val('T3')).toBe(
        D['ADTTE']!.filter((r) => r['PARAMCD'] === 'PFS' && r['CNSR'] === 0).length,
      );
    });
    it('T4, T5, T9, T10: stratified Cox HR and stratified log-rank p', () => {
      expect(val('T4')).toBe(coxph(pfs.t, pfs.e, pfs.arm, { strata: pfs.strata }).hr);
      expect(val('T5')).toBe(logRank(pfs.t, pfs.e, pfs.arm, pfs.strata).p);
      expect(val('T9')).toBe(coxph(os.t, os.e, os.arm, { strata: os.strata }).hr);
      expect(val('T10')).toBe(logRank(os.t, os.e, os.arm, os.strata).p);
      // Not the unstratified ones.
      expect(val('T4')).not.toBe(coxph(pfs.t, pfs.e, pfs.arm).hr);
    });
    it('T6, T7, T11, T15: medians in months; not reached is null', () => {
      const arm = (d: typeof pfs, k: number) =>
        median(
          pick(d.t, (i) => d.arm[i] === k),
          pick(d.e, (i) => d.arm[i] === k),
        );
      close(val('T6'), arm(pfs, 0)! / M);
      close(val('T7.range'), arm(pfs, 1)! / M);
      const osSoc = arm(os, 0);
      expect(val('T11')).toBe(osSoc === null ? null : osSoc / M);
      expect(chk('T11').pass.raw).toBe(osSoc === null || osSoc / M >= 22);
      close(
        val('T15'),
        median(
          os.t,
          os.e.map((e) => 1 - e),
        )! / M,
      );
    });
    it('T13: the three counts from an unstratified Cox model on each level', () => {
      const subgroups = [
        'AGEGR1',
        'SEX',
        'REGION1',
        'ECOGBL',
        'RASSTAT',
        'BRAFSTAT',
        'PRIMSIDE',
        'LIVMETFL',
        'METORGGR',
        'CHEMOBB',
        'BIOLCAT',
        'PRADJFL',
      ];
      const overall = coxph(pfs.t, pfs.e, pfs.arm).hr!;
      let crossing = 0;
      let extreme = 0;
      let spread = 0;
      let rows = 0;
      for (const v of subgroups) {
        const f = FIELDS.fields.find((x) => x.id === `ADSL.${v}`)!;
        const levels: unknown[] = f.kind === 'flag' ? ['Y', 'N'] : [...(f.values as unknown[])];
        for (const key of levels) {
          const keep = (i: number) =>
            f.kind === 'flag' ? (pfs.s[i]![v] ?? 'N') === key : pfs.s[i]![v] === key;
          const c = coxph(pick(pfs.t, keep), pick(pfs.e, keep), pick(pfs.arm, keep));
          const n = pick(pfs.t, keep).length;
          rows++;
          if (c.status !== 'ok') continue;
          if (c.lower! < 1 && c.upper! > 1) crossing++;
          if (n >= 40 && (c.hr! < 0.45 || c.hr! > 1.4)) extreme++;
          if (Math.abs(c.hr! - overall) > 0.03) spread++;
        }
      }
      expect(rows).toBe((J.detail['forest'] as { rows: unknown[] }).rows.length);
      expect([val('T13.crossesOne'), val('T13.extreme'), val('T13.spread')]).toEqual([
        crossing,
        extreme,
        spread,
      ]);
    });
  });

  describe(`seed ${SEED}: the other targets as step-by-step plain code`, () => {
    it('T12: ORR in RSEVAL by planned arm, and the difference', () => {
      const ev = new Set(ADSL.filter((r) => r['RSEVALFL'] === 'Y').map((r) => r['USUBJID']));
      const bor = D['ADRS']!.filter((r) => r['PARAMCD'] === 'BOR' && ev.has(r['USUBJID']));
      const orr = (arm: string) => {
        const b = bor.filter((r) => r['TRTP'] === arm);
        return pct(b.filter((r) => r['AVALC'] === 'CR' || r['AVALC'] === 'PR').length, b.length);
      };
      close(val('T12.soc'), orr(C));
      close(val('T12.kvr'), orr(X));
      close(val('T12.difference'), orr(X) - orr(C));
    });
    it('T14: LTFU with OS censored, % of ITT', () => {
      const os = new Map(
        D['ADTTE']!.filter((r) => r['PARAMCD'] === 'OS').map((r) => [r['USUBJID'], r]),
      );
      const n = ITT.filter(
        (r) => r['DCSREAS'] === 'LOST TO FOLLOW-UP' && os.get(r['USUBJID'])?.['CNSR'] === 1,
      ).length;
      close(val('T14'), pct(n, ITT.length));
    });
    it('T16, T17: TEAE incidence in the Safety population by actual arm', () => {
      const terms = Object.keys(
        (SDTM_SPEC.lookups as unknown as Record<string, { map: object }>)['aeDictionary']!.map,
      );
      expect(terms).toHaveLength(38);
      const saf = ADSL.filter((r) => r['SAFFL'] === 'Y');
      const te = D['ADAE']!.filter((r) => r['TRTEMFL'] === 'Y');
      const inc = (arm: string, f: (r: Row) => boolean) => {
        const ids = new Set(saf.filter((r) => r['TRT01A'] === arm).map((r) => r['USUBJID']));
        const hit = new Set(
          te.filter((r) => ids.has(r['USUBJID']) && f(r)).map((r) => r['USUBJID']),
        );
        return pct(hit.size, ids.size);
      };
      close(
        val('T16.anySoc'),
        inc(C, () => true),
      );
      close(
        val('T16.anyKvr'),
        inc(X, () => true),
      );
      const rates = terms.map((t) => inc(C, (r) => r['AEDECOD'] === t));
      expect(val('T16.common')).toBe(rates.filter((p) => p > 20).length);
      close(val('T16.rare'), pct(rates.filter((p) => p < 5).length, 38));
      close(
        val('T17.soc'),
        inc(C, (r) => (r['ATOXGRN'] as number) >= 3),
      );
      close(
        val('T17.kvr'),
        inc(X, (r) => (r['ATOXGRN'] as number) >= 3),
      );
    });
  });

  describe(`seed ${SEED}: T18 against the CDASH distribution report`, () => {
    const rep = distribution(cdash);
    const row = (metric: string) => {
      const r = rep.find((x) => x.metric === metric);
      if (!r) throw new Error(metric);
      return r;
    };
    const f1 = (id: string) => (val(id) as number).toFixed(1);
    const PAIRS: [string, string][] = [
      ['T18.screened', 'Screened'],
      ['T18.screenFailRate', 'Screen-failure rate (%)'],
      ['T18.msiScreenFailShare', 'MSI-H / dMMR screen failures (% of screened)'],
      ['T18.randomized', 'Randomized N'],
      ['T18.armSplit', 'abs(n(KVR) − n(SOC))'],
      ['T18.neverTreated', 'Randomized but never treated (% ITT)'],
      ['T18.ageMedian', 'Age median'],
      ['T18.age65', 'Age ≥ 65 (%)'],
      ['T18.male', 'Male (%)'],
      ['T18.ecog0', 'ECOG 0 (%)'],
      ['T18.ecog1', 'ECOG 1 (%)'],
      ['T18.rasMutant', 'RAS mutant (%)'],
      ['T18.braf', 'BRAF V600E (%)'],
      ['T18.mss', 'MSS / pMMR among randomized (%)'],
      ['T18.rightSided', 'Right-sided primary (%)'],
      ['T18.rectum', 'Rectum (% of all)'],
      ['T18.synchronous', 'Synchronous metastases (%)'],
      ['T18.priorAdjuvant', 'Prior adjuvant chemotherapy (% of metachronous)'],
      ['T18.liver', 'Liver metastases (%)'],
      ['T18.liverOnly', 'Liver-only (%)'],
      ['T18.multiSite', '≥ 2 metastatic organ sites (%)'],
      ['T18.folfox', 'FOLFOX (%)'],
      ['T18.antiEgfr', 'Anti-EGFR (%)'],
      ['T18.bevacizumab', 'Bevacizumab (%)'],
      ['T18.regionNorthAmerica', 'Region NORTH AMERICA (%)'],
      ['T18.regionEurope', 'Region EUROPE (%)'],
      ['T18.regionAsiaPacific', 'Region ASIA-PACIFIC (%)'],
    ];
    for (const [id, metric] of PAIRS)
      it(`${id} = "${metric}"`, () => expect(f1(id)).toBe(row(metric).value));
    it('age range, the side splits of RAS and BRAF, BRAF in RAS mutant, cetuximab : panitumumab', () => {
      expect(`${val('T18.ageMin')}–${val('T18.ageMax')}`).toBe(row('Age range').value);
      const side = (metric: string) => /left ([\d.]+) \/ right ([\d.]+)/.exec(row(metric).note!)!;
      const q = (name: string) => (J.detail['baseline'] as Record<string, unknown>)[name];
      const rate = (a: { left: number; right: number }, s: 'left' | 'right') => {
        const sd = q('side') as { left: number; right: number };
        return pct(a[s], sd[s]).toFixed(1);
      };
      const ras = q('rasMutantBySide') as { left: number; right: number };
      const braf = q('brafMutantBySide') as { left: number; right: number };
      // The side rules compare the right-sided share with the left-sided one, not the reverse.
      expect(val('T18.rasBySide')).toBe(pct(ras.right, (q('side') as { right: number }).right));
      expect(val('T18.brafBySide')).toBe(pct(braf.right, (q('side') as { right: number }).right));
      expect([rate(ras, 'left'), rate(ras, 'right')]).toEqual([
        side('RAS mutant (%)')[1],
        side('RAS mutant (%)')[2],
      ]);
      expect([rate(braf, 'left'), rate(braf, 'right')]).toEqual([
        side('BRAF V600E (%)')[1],
        side('BRAF V600E (%)')[2],
      ]);
      expect(row('BRAF V600E (%)').note).toContain(`in RAS mutant: ${val('T18.brafExclusive')}`);
      const bio = q('biologic') as Record<string, number>;
      expect(row('Anti-EGFR (%)').note).toBe(
        `cetuximab ${bio['CETUXIMAB']} : panitumumab ${bio['PANITUMUMAB']}`,
      );
      close(
        val('T18.cetuximabShare'),
        pct(bio['CETUXIMAB']!, bio['CETUXIMAB']! + bio['PANITUMUMAB']!),
      );
      close(val('T18.folfiri'), 100 - (val('T18.folfox') as number));
    });
    it('screen-failure kinds, sides, anti-EGFR rule, countries and sites: plain ADSL code', () => {
      const sf = ADSL.filter((r) => r['RANDFL'] === 'N');
      const kinds = new Set(
        sf.map((r) => {
          const v = r['SCRFREAS'];
          if (v === 'dMMR / MSI-H tumour') return 'msi';
          if (v === 'At least one measurable lesion per RECIST 1.1') return 'measurable';
          if (v === 'ECOG performance status 0 or 1') return 'ecog';
          if (v === 'Adequate organ function') return 'organ';
          if (v === 'WITHDRAWAL BY SUBJECT') return 'consent';
          return 'other';
        }),
      );
      expect(val('T18.screenFailKinds')).toBe(kinds.size);
      const right = new Set([
        'CECUM',
        'COLON, ASCENDING',
        'COLON, HEPATIC FLEXURE',
        'COLON, TRANSVERSE',
      ]);
      expect(val('T18.sides')).toBe(
        ITT.filter((r) => (right.has(r['PRIMSITE'] as string) ? 'RIGHT' : 'LEFT') !== r['PRIMSIDE'])
          .length,
      );
      expect(val('T18.antiEgfrRule')).toBe(
        ITT.filter(
          (r) =>
            r['BIOLCAT'] === 'ANTI-EGFR' &&
            !(
              r['RASSTAT'] === 'WILD-TYPE' &&
              r['BRAFSTAT'] === 'WILD-TYPE' &&
              r['PRIMSIDE'] === 'LEFT'
            ),
        ).length,
      );
      // Counted over screened subjects (study-design §6, revision 6): every ADSL row.
      expect(val('T18.countries')).toBe(new Set(ADSL.map((r) => r['COUNTRY'])).size);
      expect(val('T18.sites')).toBe(new Set(ADSL.map((r) => r['SITEID'])).size);
    });
  });
}

describe('the published seed passes every target, and the judge gives the values of the record', () => {
  const { J, chk } = load(PUBLISHED_SEED);
  const record = JSON.parse(
    readFileSync(new URL('../../spec/seed-scan.json', import.meta.url), 'utf8'),
  ) as ScanRecord;
  it('every included check passes in both modes, none is ambiguous, conformance is clean', () => {
    const used = J.checks.filter((c) => c.include);
    expect(used.length).toBe(record.included.length);
    expect(used.filter((c) => !c.pass.raw || !c.pass.rounded).map((c) => c.id)).toEqual([]);
    expect(used.filter((c) => c.ambiguous.raw).map((c) => c.id)).toEqual([]);
    expect([J.conformance.errors, J.conformance.warnings]).toEqual([0, 0]);
    expect(J.decision).toBe('pass');
  });
  it('the values are the row of the published seed in spec/seed-scan.json', () => {
    const row = record.seeds.find((s) => s.seed === PUBLISHED_SEED)!;
    expect(J.checks.map((c) => c.value)).toEqual(row.values);
    expect(J.checks.map((c) => c.id)).toEqual(record.columns);
  });
  it('the request-protocol examples (§4.6) through the judge', () => {
    expect(chk('T4').rounded).toBe(0.726);
    expect(chk('T5').rounded).toBe(0.0079);
    expect(chk('T9').rounded).toBe(0.719);
    expect(chk('T15').value).toBe(457 / M);
    expect([chk('T12.kvr').rounded, chk('T12.soc').rounded]).toEqual([64, 51.1]);
  });
});

{
  const { RES, J, D, ADSL, ITT, chk } = load(1);
  const { adam } = RES;
  describe('seed 1, perturbed: rules that the generated data never breaks', () => {
    /** Seed 1 with ADSL rows changed by `edit` (the other datasets as generated). */
    const perturbed = (edit: (rows: Row[]) => Row[], drop?: (r: Row) => boolean) => {
      const datasets = Object.fromEntries(
        Object.entries(D).map(([k, v]) => [
          k,
          k === 'ADSL' ? edit(v.map((r) => ({ ...r }))) : drop ? v.filter((r) => !drop(r)) : v,
        ]),
      );
      return judgeSeed({ ...RES, adam: { ...adam, datasets } as typeof adam });
    };
    /** Seed 1 with any dataset's rows changed. */
    const edited = (edit: (name: string, rows: Row[]) => Row[]) =>
      judgeSeed({
        ...RES,
        adam: {
          ...adam,
          datasets: Object.fromEntries(
            Object.entries(D).map(([k, v]) => [
              k,
              edit(
                k,
                v.map((r) => ({ ...r })),
              ),
            ]),
          ),
        } as typeof adam,
      });
    const value = (j: ReturnType<typeof judgeSeed>, id: string) =>
      j.checks.find((c) => c.id === id)!;
    it('T14 counts only lost-to-follow-up subjects whose OS is censored: one who died drops out', () => {
      const os = new Map(
        D['ADTTE']!.filter((r) => r['PARAMCD'] === 'OS').map((r) => [r['USUBJID'], r]),
      );
      const u = ITT.find(
        (r) => r['DCSREAS'] === 'LOST TO FOLLOW-UP' && os.get(r['USUBJID'])?.['CNSR'] === 1,
      )!['USUBJID'];
      const j = edited((k, rows) =>
        k === 'ADTTE'
          ? rows.map((r) => (r['USUBJID'] === u && r['PARAMCD'] === 'OS' ? { ...r, CNSR: 0 } : r))
          : rows,
      );
      expect(value(j, 'T14').exact![0]).toBe(chk('T14').exact![0] - 100);
    });
    it('TEAEs are counted by actual arm (TRT01A), not by randomized arm', () => {
      const u = ADSL.find((r) => r['SAFFL'] === 'Y' && r['TRT01A'] === C)!['USUBJID'];
      const j = edited((k, rows) =>
        k === 'ADSL' ? rows.map((r) => (r['USUBJID'] === u ? { ...r, TRT01A: X } : r)) : rows,
      );
      const before = (J.detail['ae'] as { safety: Record<string, number> }).safety;
      const after = (j.detail['ae'] as { safety: Record<string, number> }).safety;
      expect([after[X], after[C]]).toEqual([before[X]! + 1, before[C]! - 1]);
    });
    it('ECOG 1 is counted as ECOGBL = 1, not as ITT minus ECOG 0', () => {
      const u = ITT.find((r) => r['ECOGBL'] === 1)!['USUBJID'];
      const j = edited((k, rows) =>
        k === 'ADSL' ? rows.map((r) => (r['USUBJID'] === u ? { ...r, ECOGBL: 2 } : r)) : rows,
      );
      expect(value(j, 'T18.ecog1').exact![0]).toBe(chk('T18.ecog1').exact![0] - 100);
      expect(value(j, 'T18.ecog0').exact).toEqual(chk('T18.ecog0').exact);
    });
    it('a missing primary site breaks the side convention', () => {
      const u = ITT[0]!['USUBJID'];
      const j = edited((k, rows) =>
        k === 'ADSL' ? rows.map((r) => (r['USUBJID'] === u ? { ...r, PRIMSITE: null } : r)) : rows,
      );
      expect(value(j, 'T18.sides').value).toBe(1);
    });
    it('sites are counted over screened subjects: a site with only screen failures still counts', () => {
      const siteOf = (r: Row) => r['SITEID'];
      // A site with both randomized subjects and screen failures.
      const site = [...new Set(ITT.map(siteOf))].find((x) =>
        ADSL.some((r) => siteOf(r) === x && r['RANDFL'] === 'N'),
      )!;
      const gone = new Set(ITT.filter((r) => siteOf(r) === site).map((r) => r['USUBJID']));
      const drop = (keep: (r: Row) => boolean) =>
        edited((k, rows) => (k === 'ADSL' ? rows.filter(keep) : rows));
      const onlyFailures = drop((r) => !gone.has(r['USUBJID']));
      expect(value(onlyFailures, 'T18.sites').value).toBe(48);
      expect(value(onlyFailures, 'T18.sites').pass.raw).toBe(true);
      const none = drop((r) => siteOf(r) !== site);
      expect(value(none, 'T18.sites').value).toBe(47);
      expect(value(none, 'T18.sites').pass.raw).toBe(false);
    });
    it('countries are counted over screened subjects too', () => {
      const country = ITT[0]!['COUNTRY'];
      const randomized = new Set(
        ITT.filter((r) => r['COUNTRY'] === country).map((r) => r['USUBJID']),
      );
      const keepFailures = edited((k, rows) =>
        k === 'ADSL' ? rows.filter((r) => !randomized.has(r['USUBJID'])) : rows,
      );
      const hasFailures = ADSL.some((r) => r['COUNTRY'] === country && r['RANDFL'] === 'N');
      expect(value(keepFailures, 'T18.countries').value).toBe(hasFailures ? 10 : 9);
      const none = edited((k, rows) =>
        k === 'ADSL' ? rows.filter((r) => r['COUNTRY'] !== country) : rows,
      );
      expect(value(none, 'T18.countries').value).toBe(9);
    });
    it('an anti-EGFR subject who is BRAF mutant breaks the anti-EGFR rule', () => {
      const u = ITT.find((r) => r['BIOLCAT'] === 'ANTI-EGFR')!['USUBJID'];
      const j = perturbed((rows) =>
        rows.map((r) => (r['USUBJID'] === u ? { ...r, BRAFSTAT: 'MUTANT' } : r)),
      );
      expect(j.checks.find((c) => c.id === 'T18.antiEgfrRule')!.value).toBe(1);
    });
    it('ORR is taken in RSEVAL: a subject outside it leaves the denominator', () => {
      const u = ITT.find((r) => r['TRT01P'] === C)!['USUBJID'];
      const j = perturbed(
        (rows) => rows.map((r) => (r['USUBJID'] === u ? { ...r, RSEVALFL: 'N' } : r)),
        (r) => r['USUBJID'] === u && r['PARAMCD'] === 'BOR',
      );
      const bor = new Map(
        D['ADRS']!.filter((r) => r['PARAMCD'] === 'BOR').map((r) => [r['USUBJID'], r['AVALC']]),
      );
      const s = ITT.filter((r) => r['TRT01P'] === C && r['USUBJID'] !== u);
      const x = s.filter((r) => ['CR', 'PR'].includes(bor.get(r['USUBJID']) as string)).length;
      expect(j.checks.find((c) => c.id === 'T12.soc')!.exact).toEqual([100 * x, s.length]);
    });
  });
}

describe('seed 3: a positive ORR difference inside 8-18 points', () => {
  const j = judgeSeed(runPipeline(3));
  it('T12.difference passes (KVR - SOC about 10.43 points)', () => {
    const d = j.checks.find((c) => c.id === 'T12.difference')!;
    expect(d.value!).toBeCloseTo(10.428, 3);
    expect(d.exact![0] / d.exact![1]).toBeCloseTo(10.428, 3);
    expect(d.pass).toEqual({ raw: true, rounded: true });
  });
});

describe('seeds 13 and 63: a conformance warning (mis-stratification above 3%) fails the seed', () => {
  for (const seed of [13, 63]) {
    const j = judgeSeed(runPipeline(seed));
    it(`seed ${seed}`, () => {
      expect(j.conformance.errors).toBe(0);
      expect(j.conformance.warnings).toBeGreaterThan(0);
      expect(j.conformance.rules).toEqual(['CL-C012', 'CL-S014', 'CL-A016']);
      expect(j.conformance.pass).toBe(false);
      expect(j.decision).toBe('fail');
    });
  }
  it('seed 63 meets every target: the conformance condition alone rejects it', () => {
    const j = judgeSeed(runPipeline(63));
    expect(j.checks.filter((c) => c.include && !c.pass.raw)).toEqual([]);
    expect(j.decision).toBe('fail');
  });
});
