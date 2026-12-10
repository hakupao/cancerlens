/**
 * The tumour genomics tiles of the analysis page (Step 41): the data shaping of the OncoPrint and
 * the lollipop on the published seed against counts made here another way (straight from the
 * ADGF rows), the orders (genes, columns, codons), the codon aggregation, the states a group can
 * reach (empty, one arm, no change), the table views and summaries, the protein lengths against
 * the specification and the address key.
 */
import { readFileSync } from 'node:fs';
import { createTranslator } from 'next-intl';
import { beforeAll, describe, expect, it } from 'vitest';
import { PUBLISHED_SEED, runPipeline } from '../../pipeline/index.ts';
import type { Row } from '../../pipeline/adam/types.ts';
import en from '../../i18n/en.json';
import type { Ctx } from '../charts/build/types.ts';
import { makeFormat } from '../charts/format.ts';
import { makeLabels, type T } from '../charts/labels.ts';
import { ARM_CTL, ARM_EXP, namePalette } from '../charts/tokens.ts';
import { DEFAULT_STATE, readGene, readState, writeState } from './address.ts';
import {
  CLASSES,
  LOLLIPOP_GENES,
  PANEL,
  PROTEIN_LENGTH,
  lollipopRun,
  oncoRun,
  type AltClass,
  type Gene,
} from './genomics.ts';
import {
  countAxis,
  lengthTicks,
  LABEL_APART_NARROW,
  labelled,
  lolliBuild,
  lolliSummary,
  lolliTable,
  oncoSummary,
  oncoTable,
} from './genomicsBuild.ts';

const messages = en as unknown as Record<string, unknown>;
const translator = (namespace: string): T => {
  const t = createTranslator({
    locale: 'en',
    messages: messages as never,
    namespace: namespace as never,
  });
  return (k, v) => (t as (a: string, b?: unknown) => string)(k, v);
};
const tChart = translator('chart');
const tg = translator('genomics');
const ctx: Ctx = {
  palette: namePalette(),
  labels: makeLabels(messages, tChart, makeFormat('en', tChart('nr'))),
  mode: 'light',
  width: 900,
  labelWidth: 0,
};

let adgf: Row[];
let adsl: Row[];
let itt: Set<string>;
beforeAll(() => {
  const d = runPipeline(PUBLISHED_SEED).adam.datasets as Record<string, Row[]>;
  adgf = d['ADGF']!;
  adsl = d['ADSL']!;
  itt = new Set(adsl.filter((r) => r['ITTFL'] === 'Y').map((r) => String(r['USUBJID'])));
}, 60_000);

/** Patients of `subjects` with an alteration of `gene` (of `cls`; in `arm`), counted straight
 * from the rows. */
const naive = (subjects: Set<string>, gene: string, cls?: AltClass, arm?: string) =>
  new Set(
    adgf
      .filter(
        (r) =>
          subjects.has(String(r['USUBJID'])) &&
          r['PARAMCD'] === gene &&
          r['AVALC'] !== 'NONE' &&
          (cls === undefined || r['AVALC'] === cls) &&
          (arm === undefined || r['TRTP'] === arm),
      )
      .map((r) => r['USUBJID']),
  ).size;

describe('OncoPrint data (published seed, every ITT patient)', () => {
  it('every gene: the patients with an alteration, per class and per arm', () => {
    const r = oncoRun(adgf, itt);
    expect(r.n).toBe(467);
    expect(r.arms.map((a) => [a.key, a.n])).toEqual([
      [ARM_EXP, 236],
      [ARM_CTL, 231],
    ]);
    // the design's prototype counts (Step 35 §1.3, seed 1016)
    expect(Object.fromEntries(r.genes.map((g) => [g.gene, g.altered]))).toEqual({
      KRAS: 166,
      NRAS: 15,
      BRAF: 37,
      APC: 309,
      TP53: 235,
      SMAD4: 82,
      PIK3CA: 44,
      FBXW7: 23,
      ERBB2: 15,
    });
    for (const g of r.genes) {
      expect(g.altered, g.gene).toBe(naive(itt, g.gene));
      for (const c of CLASSES) expect(g.byClass[c], `${g.gene} ${c}`).toBe(naive(itt, g.gene, c));
      for (const a of [ARM_EXP, ARM_CTL]) {
        expect(g.arms[a]!.altered, `${g.gene} ${a}`).toBe(naive(itt, g.gene, undefined, a));
        for (const c of CLASSES)
          expect(g.arms[a]!.byClass[c], `${g.gene} ${a} ${c}`).toBe(naive(itt, g.gene, c, a));
      }
    }
    // the patients with any alteration
    const any = new Set(
      adgf
        .filter((x) => x['AVALC'] !== 'NONE' && itt.has(String(x['USUBJID'])))
        .map((x) => x['USUBJID']),
    );
    expect(r.anyAltered).toBe(any.size);
  });

  it('genes: most often altered first, ties in panel order', () => {
    const r = oncoRun(adgf, itt);
    expect(r.genes.map((g) => g.gene)).toEqual([
      'APC',
      'TP53',
      'KRAS',
      'SMAD4',
      'PIK3CA',
      'BRAF',
      'FBXW7',
      // NRAS and ERBB2 both 15: panel order
      'NRAS',
      'ERBB2',
    ]);
  });

  it('columns: gene by gene in row order, altered first (by class), then the patient id', () => {
    const r = oncoRun(adgf, itt);
    const rank = (c: { cls: AltClass } | null) =>
      c === null ? 3 : { AMPLIFICATION: 0, TRUNCATING: 1, MISSENSE: 2 }[c.cls];
    for (const a of r.arms) {
      expect(new Set(a.patients.map((p) => p.arm))).toEqual(new Set([a.key]));
      for (let i = 1; i < a.patients.length; i++) {
        const [p, q] = [a.patients[i - 1]!, a.patients[i]!];
        const k = p.cells.findIndex((c, j) => rank(c) !== rank(q.cells[j]!));
        if (k < 0) expect(p.id < q.id).toBe(true);
        else expect(rank(p.cells[k]!)).toBeLessThan(rank(q.cells[k]!));
      }
      // the top gene's altered patients come first, as one block
      const top = a.patients.map((p) => p.cells[0] !== null);
      expect(top.indexOf(false)).toBe(r.genes[0]!.arms[a.key]!.altered);
      expect(top.slice(top.indexOf(false)).includes(true)).toBe(false);
    }
    // each cell is the patient's record of that gene
    const p = r.arms[0]!.patients[0]!;
    for (const [i, g] of r.genes.entries()) {
      const rec = adgf.find((x) => x['USUBJID'] === p.id && x['PARAMCD'] === g.gene)!;
      expect(p.cells[i]).toEqual(
        rec['AVALC'] === 'NONE' ? null : { cls: rec['AVALC'], change: rec['AACHG'] },
      );
    }
  });

  it('a group of screened patients counts its randomized ones; empty and one-arm groups', () => {
    const all = new Set(adsl.map((r) => String(r['USUBJID'])));
    expect(oncoRun(adgf, all).n).toBe(467);
    const none = oncoRun(adgf, new Set());
    expect([none.n, none.genes.length, none.arms.length]).toEqual([0, 9, 0]);
    const ctl = new Set(
      adsl.filter((r) => r['TRT01P'] === ARM_CTL).map((r) => String(r['USUBJID'])),
    );
    const one = oncoRun(adgf, ctl);
    expect(one.arms.map((a) => [a.key, a.n])).toEqual([[ARM_CTL, 231]]);
    expect(oncoTable(one, ctx, tg).columns.map((c) => c.label)).toEqual([
      'Gene',
      'Alteration',
      'Control (n = 231)',
    ]);
  });

  it('the table view: per gene any alteration and each class, n (%) per arm and in total', () => {
    const r = oncoRun(adgf, itt);
    const t = oncoTable(r, ctx, tg);
    expect(t.columns.map((c) => c.label)).toEqual([
      'Gene',
      'Alteration',
      'KVR-3318 (n = 236)',
      'Control (n = 231)',
      'Total (n = 467)',
    ]);
    // any alteration, then each class some patient has: 9 genes, 12 classes
    expect(t.rows).toHaveLength(9 + 12);
    const kras = t.rows.filter((x) => x.head === 'KRAS');
    expect(kras.map((x) => x.cells[0]!.text)).toEqual([
      'Any alteration',
      'Missense (one amino acid changed)',
    ]);
    expect(t.rows.filter((x) => x.head === 'APC').map((x) => x.cells[0]!.text)).toEqual([
      'Any alteration',
      'Missense (one amino acid changed)',
      'Truncating (stop or frameshift)',
    ]);
    expect(kras[0]!.cells.slice(1).map((c) => c.text)).toEqual([
      '84 (35.6%)',
      '82 (35.5%)',
      '166 (35.5%)',
    ]);
    expect(kras[0]!.cells[3]!.value).toBe(166);
    expect(oncoSummary(r, ctx, tg)).toBe(
      'OncoPrint of the ORV-Seq9 panel: KVR-3318, 236 patients, ' +
        `${r.arms[0]!.patients.filter((p) => p.cells.some((c) => c)).length} with at least one alteration, ` +
        `Control, 231 patients, ${r.arms[1]!.patients.filter((p) => p.cells.some((c) => c)).length} with at least one alteration. ` +
        'Most often altered: APC 66.2%, TP53 50.3%, KRAS 35.5%.',
    );
  });
});

describe('lollipop data', () => {
  it('KRAS: the patients per codon, the changes of a codon counted together', () => {
    const r = lollipopRun(adgf, itt, 'KRAS');
    expect([r.length, r.n, r.altered, r.noPosition]).toEqual([189, 467, 166, 0]);
    expect(r.positions.map((p) => [p.pos, p.n])).toEqual([
      [12, 114],
      [13, 20],
      [61, 15],
      [146, 17],
    ]);
    const g12 = r.positions[0]!;
    expect(g12.n).toBe(g12.changes.reduce((a, c) => a + c.n, 0));
    expect(g12.changes.map((c) => c.change)).toEqual(['p.G12D', 'p.G12V', 'p.G12A', 'p.G12C']);
    expect(g12.label).toBe('p.G12D/V/A/C');
    expect(g12.classes).toEqual(['MISSENSE']);
    for (const p of r.positions)
      expect(p.arms[ARM_EXP]! + p.arms[ARM_CTL]!, String(p.pos)).toBe(p.n);
  });

  it('every gene: each change and codon counted straight from the rows', () => {
    for (const gene of LOLLIPOP_GENES) {
      const r = lollipopRun(adgf, itt, gene);
      const recs = adgf.filter(
        (x) => x['PARAMCD'] === gene && x['AVALC'] !== 'NONE' && itt.has(String(x['USUBJID'])),
      );
      expect(r.altered, gene).toBe(recs.length);
      for (const c of r.changes) {
        const of = recs.filter((x) => x['AACHG'] === c.change);
        expect(c.n, c.change).toBe(of.length);
        expect(c.pos, c.change).toBe(of[0]!['AAPOS']);
        expect(c.cls, c.change).toBe(of[0]!['AVALC']);
        expect(c.arms[ARM_EXP], c.change).toBe(of.filter((x) => x['TRTP'] === ARM_EXP).length);
      }
      for (const p of r.positions)
        expect(p.n, `${gene} ${p.pos}`).toBe(recs.filter((x) => x['AAPOS'] === p.pos).length);
      // protein order, every codon on the axis
      expect(r.positions.map((p) => p.pos)).toEqual(
        [...r.positions.map((p) => p.pos)].sort((a, b) => a - b),
      );
      expect(r.positions.every((p) => p.pos >= 1 && p.pos <= r.length)).toBe(true);
    }
  });

  it('truncating changes and mixed labels: APC and TP53', () => {
    const apc = lollipopRun(adgf, itt, 'APC');
    const r1450 = apc.positions.find((p) => p.pos === 1450)!;
    expect([r1450.label, r1450.classes]).toEqual(['p.R1450*', ['TRUNCATING']]);
    expect(apc.positions.find((p) => p.pos === 1309)!.label).toBe('p.E1309fs');
    const tp53 = lollipopRun(adgf, itt, 'TP53');
    expect(tp53.positions.find((p) => p.pos === 248)!.label).toMatch(/^p\.R248[WQ]\/[WQ]$/);
  });

  it('the labelled codons: the most patients (at least half the tallest), none close to another', () => {
    const kras = lollipopRun(adgf, itt, 'KRAS');
    // codon 12 has 114 patients; every other codon fewer than 57
    expect([...labelled(kras)]).toEqual([12]);
    const tp53 = lollipopRun(adgf, itt, 'TP53');
    // 273 (47); 248 (42) is 25 codons away (6% of 393 is 23.6); 282 (25) is next to 273
    expect([...labelled(tp53)].sort((a, b) => a - b)).toEqual([248, 273]);
    // on a phone, a quarter of the protein apart: 248 is too close
    expect([...labelled(tp53, LABEL_APART_NARROW)]).toEqual([273]);
    const apc = lollipopRun(adgf, itt, 'APC');
    const l = [...labelled(apc)];
    expect(l.length).toBeLessThanOrEqual(3);
    for (const a of l)
      for (const b of l) if (a !== b) expect(Math.abs(a - b)).toBeGreaterThanOrEqual(0.06 * 2843);
  });

  it('ERBB2 is not offered; a group without changes; an empty group', () => {
    expect(LOLLIPOP_GENES).not.toContain('ERBB2');
    const erbb2 = lollipopRun(adgf, itt, 'ERBB2' as Gene);
    expect([erbb2.altered, erbb2.noPosition, erbb2.positions.length]).toEqual([15, 15, 0]);
    const wild = new Set(
      adgf
        .filter((x) => x['PARAMCD'] === 'KRAS' && x['AVALC'] === 'NONE')
        .map((x) => String(x['USUBJID'])),
    );
    const r = lollipopRun(adgf, wild, 'KRAS');
    expect([r.n, r.altered, r.positions.length]).toEqual([wild.size, 0, 0]);
    expect(lollipopRun(adgf, new Set(), 'KRAS').n).toBe(0);
  });

  it('the table view, the summary and the chart', () => {
    const r = lollipopRun(adgf, itt, 'KRAS');
    const t = lolliTable(r, ctx, tg);
    expect(t.columns.map((c) => c.label)).toEqual([
      'Protein change',
      'Position (codon)',
      'Class',
      'KVR-3318: patients',
      'Control: patients',
      'Total',
    ]);
    expect(t.rows.map((x) => x.head)).toEqual(r.changes.map((c) => c.change));
    expect(t.rows.reduce((a, x) => a + x.cells[4]!.value!, 0)).toBe(166);
    expect(lolliSummary(r, ctx, tg)).toBe(
      'KRAS protein changes: 166 patients of 467 (35.5%); most often p.G12D/V/A/C (114), p.G13D (20), p.A146T (17).',
    );
    const b = lolliBuild(r, ctx, tg, false);
    const series = (b.option['series'] as { data: { value: number[] }[] }[])[0]!;
    expect(series.data.map((d) => d.value)).toEqual(r.positions.map((p) => [p.pos, p.n]));
    expect((b.option['xAxis'] as { max: number }).max).toBe(189);
    // by arm: KVR-3318 up, control down, one scale
    const s = lolliBuild(r, ctx, tg, true);
    // the line at 0, then the sticks
    const v = (s.option['series'] as { data: { value: number[] }[] }[])[1]!.data.map(
      (d) => d.value,
    );
    expect(v.filter(([, y]) => y! > 0).reduce((a, [, y]) => a + y!, 0)).toBe(84);
    expect(v.filter(([, y]) => y! < 0).reduce((a, [, y]) => a - y!, 0)).toBe(82);
    const y = s.option['yAxis'] as { min: number; max: number };
    expect(y.min).toBe(-y.max);
  });

  it('the x axis: whole steps, none crowding the length, then the length', () => {
    expect(lengthTicks(189, 6)).toEqual([0, 50, 100, 150, 189]);
    expect(lengthTicks(189, 3)).toEqual([0, 100, 189]);
    expect(lengthTicks(393, 6)).toEqual([0, 100, 200, 300, 393]);
    expect(lengthTicks(2843, 6)).toEqual([0, 500, 1000, 1500, 2000, 2500, 2843]);
    expect(lengthTicks(766, 6)).toEqual([0, 200, 400, 600, 766]);
  });

  it('a record without a planned arm is left out (no panel to draw it in)', () => {
    const one = adgf.filter((x) => x['USUBJID'] === adgf[0]!['USUBJID']);
    const ids = new Set([String(adgf[0]!['USUBJID'])]);
    const bare = one.map((x) => ({ ...x, TRTP: null }));
    expect(oncoRun(bare, ids).n).toBe(0);
    expect(lollipopRun(bare, ids, 'KRAS').n).toBe(0);
    expect(oncoRun(one, ids).arms.map((a) => a.n)).toEqual([1]);
  });

  it('a whole-number count axis of about three steps', () => {
    expect(countAxis(1)).toEqual({ max: 1, interval: 1 });
    expect(countAxis(7)).toEqual({ max: 10, interval: 5 });
    expect(countAxis(114)).toEqual({ max: 150, interval: 50 });
  });
});

describe('the panel', () => {
  it('the protein lengths are those of spec/sdtm.json', () => {
    const spec = JSON.parse(
      readFileSync(new URL('../../../spec/sdtm.json', import.meta.url), 'utf8'),
    ) as { panel: { genes: { symbol: string; length: number }[] } };
    expect(spec.panel.genes.map((g) => g.symbol)).toEqual([...PANEL]);
    for (const g of spec.panel.genes)
      expect(PROTEIN_LENGTH[g.symbol as Gene], g.symbol).toBe(g.length);
  });
});

describe('the address', () => {
  it('gene: a panel gene with protein changes, KRAS left out', () => {
    expect(readGene(null)).toBe('KRAS');
    expect(readGene('TP53')).toBe('TP53');
    expect(readGene('ERBB2')).toBe('KRAS');
    expect(readGene('tp53')).toBe('KRAS');
    expect(writeState({ ...DEFAULT_STATE, gene: 'KRAS' })).toBe('');
    expect(writeState({ ...DEFAULT_STATE, gene: 'APC' })).toBe('gene=APC');
    expect(readState(new URLSearchParams('gene=BRAF&cut=55'))).toEqual({
      ...DEFAULT_STATE,
      gene: 'BRAF',
      cut: 55,
    });
  });
});
