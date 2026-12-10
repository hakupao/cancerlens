/**
 * The data of the analysis page's tumour genomics tiles, shaped in the browser from the ADGF rows
 * of the current group's subjects (no engine request, as the waterfall; data-spec §5.0 ADGF):
 *
 * - **OncoPrint** (`oncoRun`): per gene of the ORV-Seq9 panel, the patients with an alteration and
 *   their classes, overall and per planned arm (ADGF `TRTP`); the genes sorted by how many
 *   patients have an alteration (ties in panel order, `PARAMN`); per arm, the patients as columns
 *   sorted gene by gene in that order (an altered patient before one without, amplification,
 *   truncating, missense, then the patient id), so the altered patients of the top gene come
 *   first and the blocks of the next genes form under them.
 * - **Lollipop** (`lollipopRun`): for one gene, the patients with a protein change at each codon
 *   (ADGF `AAPOS`), with every change there (`AACHG`) and its class, overall and per arm.
 *
 * The denominator is the group's patients with an ADGF record: the panel tests randomized
 * patients only, so a group of screened patients counts its randomized ones. Each patient has at
 * most one alteration per gene (data-spec F20), so the counts are patients. Pure: no DOM.
 */
import type { Row } from '../../pipeline/adam/types.ts';
import { ARM_CTL, ARM_EXP, type Token } from '../charts/tokens.ts';

/** The panel's genes in panel order (ADGF `PARAMN` 1–9). */
export const PANEL = [
  'KRAS',
  'NRAS',
  'BRAF',
  'APC',
  'TP53',
  'PIK3CA',
  'SMAD4',
  'FBXW7',
  'ERBB2',
] as const;
export type Gene = (typeof PANEL)[number];

/** The length of each gene's reference protein (amino acids): the lollipop's axis. The same as
 * `spec/sdtm.json` `panel` (a unit test checks it), kept here so the page does not load the spec. */
export const PROTEIN_LENGTH: Readonly<Record<Gene, number>> = {
  KRAS: 189,
  NRAS: 189,
  BRAF: 766,
  APC: 2843,
  TP53: 393,
  PIK3CA: 1068,
  SMAD4: 552,
  FBXW7: 707,
  ERBB2: 1255,
};

/** The genes with protein changes: ERBB2's alterations are amplifications, with no position. */
export const LOLLIPOP_GENES: readonly Gene[] = PANEL.filter((g) => g !== 'ERBB2');
export const LOLLIPOP_DEFAULT: Gene = 'KRAS';

/** The alteration classes (ADGF `AVALC` other than NONE). */
export const CLASSES = ['MISSENSE', 'TRUNCATING', 'AMPLIFICATION'] as const;
export type AltClass = (typeof CLASSES)[number];
const isClass = (v: unknown): v is AltClass => (CLASSES as readonly unknown[]).includes(v);
/** The colour of each class (the same on the OncoPrint, the lollipop and their legends); the
 * shape tells them apart too (`Oncoprint.tsx`, `genomicsBuild.ts`). */
export const CLASS_TOKEN: Readonly<Record<AltClass, Token>> = {
  MISSENSE: 'cat-1',
  TRUNCATING: 'data-1',
  AMPLIFICATION: 'grd-3',
};
/** The order of the columns within an altered gene (the largest change first). */
const CLASS_RANK: Record<AltClass, number> = { AMPLIFICATION: 0, TRUNCATING: 1, MISSENSE: 2 };

/** The arms in the order of the pages' columns; another value (none in the data) after them. */
const ARM_ORDER = [ARM_EXP, ARM_CTL];
const armOrder = (keys: Iterable<string>) =>
  [...keys].sort((a, b) => {
    const ia = ARM_ORDER.indexOf(a);
    const ib = ARM_ORDER.indexOf(b);
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || (a < b ? -1 : a > b ? 1 : 0);
  });

export type ClassCounts = Record<AltClass, number>;
const noCounts = (): ClassCounts => ({ MISSENSE: 0, TRUNCATING: 0, AMPLIFICATION: 0 });

export interface Alteration {
  cls: AltClass;
  /** The protein change (`p.G12D`); null for an amplification. */
  change: string | null;
}

export interface OncoPatient {
  id: string;
  arm: string;
  /** Per gene, in the order of `OncoRun.genes`: the alteration, or null (not detected). */
  cells: (Alteration | null)[];
}

export interface GeneCounts {
  /** Patients with an alteration of the gene. */
  altered: number;
  byClass: ClassCounts;
}

export interface OncoGene extends GeneCounts {
  gene: Gene;
  /** Per arm key. */
  arms: Record<string, GeneCounts>;
}

export interface OncoArm {
  key: string;
  /** The arm's patients with panel results. */
  n: number;
  /** In column order. */
  patients: OncoPatient[];
}

export interface OncoRun {
  /** The group's patients with panel results. */
  n: number;
  /** Patients with at least one alteration of the panel. */
  anyAltered: number;
  /** The genes, most often altered first (ties in panel order). */
  genes: OncoGene[];
  /** The arms with patients, in the pages' order. */
  arms: OncoArm[];
}

/** The group's ADGF records by patient: gene → alteration (null: not detected). */
function byPatient(adgf: readonly Row[], subjects: ReadonlySet<string>) {
  const out = new Map<string, { arm: string; genes: Map<Gene, Alteration | null> }>();
  for (const r of adgf) {
    const id = r['USUBJID'];
    const gene = r['PARAMCD'];
    if (typeof id !== 'string' || !subjects.has(id)) continue;
    if (!(PANEL as readonly unknown[]).includes(gene)) continue;
    // a record without a planned arm (none in the data: ADGF is ITT only) has no panel to go in
    const arm = r['TRTP'];
    if (typeof arm !== 'string' || arm === '') continue;
    let p = out.get(id);
    if (!p) {
      p = { arm, genes: new Map() };
      out.set(id, p);
    }
    const cls = r['AVALC'];
    p.genes.set(
      gene as Gene,
      isClass(cls)
        ? { cls, change: typeof r['AACHG'] === 'string' ? (r['AACHG'] as string) : null }
        : null,
    );
  }
  return out;
}

/** The OncoPrint of the group's patients with panel results. */
export function oncoRun(adgf: readonly Row[], subjects: ReadonlySet<string>): OncoRun {
  const patients = byPatient(adgf, subjects);
  const armKeys = armOrder(new Set([...patients.values()].map((p) => p.arm)));
  const counts = new Map<Gene, OncoGene>(
    PANEL.map((g) => [
      g,
      {
        gene: g,
        altered: 0,
        byClass: noCounts(),
        arms: Object.fromEntries(armKeys.map((a) => [a, { altered: 0, byClass: noCounts() }])),
      },
    ]),
  );
  let anyAltered = 0;
  for (const p of patients.values()) {
    let any = false;
    for (const [g, alt] of p.genes) {
      if (!alt) continue;
      any = true;
      const c = counts.get(g)!;
      c.altered += 1;
      c.byClass[alt.cls] += 1;
      c.arms[p.arm]!.altered += 1;
      c.arms[p.arm]!.byClass[alt.cls] += 1;
    }
    if (any) anyAltered += 1;
  }
  const genes = PANEL.map((g) => counts.get(g)!).sort(
    (a, b) => b.altered - a.altered || PANEL.indexOf(a.gene) - PANEL.indexOf(b.gene),
  );
  const rank = (a: Alteration | null) => (a ? CLASS_RANK[a.cls] : 3);
  const arms = armKeys.map((key): OncoArm => {
    const cols: OncoPatient[] = [...patients]
      .filter(([, p]) => p.arm === key)
      .map(([id, p]) => ({
        id,
        arm: key,
        cells: genes.map((g) => p.genes.get(g.gene) ?? null),
      }));
    cols.sort((a, b) => {
      for (let i = 0; i < genes.length; i++) {
        const d = rank(a.cells[i]!) - rank(b.cells[i]!);
        if (d) return d;
      }
      return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
    });
    return { key, n: cols.length, patients: cols };
  });
  return { n: patients.size, anyAltered, genes, arms };
}

export interface LolliChange {
  /** `p.G12D` */
  change: string;
  pos: number;
  cls: AltClass;
  n: number;
  /** Per arm key (every arm of the run, 0 included). */
  arms: Record<string, number>;
}

export interface LolliPos {
  pos: number;
  /** Patients with a change at this codon. */
  n: number;
  arms: Record<string, number>;
  /** The classes at this codon, the one of the most patients first (ties: missense first). */
  classes: AltClass[];
  /** The changes at this codon, the one of the most patients first (ties by name). */
  changes: LolliChange[];
  /** `p.G12D/V/C/A`: the reference residue and codon, then every new residue, most patients first. */
  label: string;
}

export interface LolliRun {
  gene: Gene;
  /** The length of the reference protein. */
  length: number;
  /** The group's patients with panel results. */
  n: number;
  /** The arms with patients, in the pages' order, with their size. */
  arms: { key: string; n: number }[];
  /** Patients with an alteration of the gene. */
  altered: number;
  /** Of them, those whose alteration has no codon (an amplification). */
  noPosition: number;
  /** The codons with a change, in protein order. */
  positions: LolliPos[];
  /** Every change, in protein order (ties by name). */
  changes: LolliChange[];
}

const CHANGE = /^p\.([A-Z])(\d+)(.+)$/;
const byName = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** The lollipop of one gene for the group's patients with panel results. */
export function lollipopRun(
  adgf: readonly Row[],
  subjects: ReadonlySet<string>,
  gene: Gene,
): LolliRun {
  const patients = byPatient(adgf, subjects);
  const armKeys = armOrder(new Set([...patients.values()].map((p) => p.arm)));
  const zero = () => Object.fromEntries(armKeys.map((a) => [a, 0])) as Record<string, number>;
  const changes = new Map<string, LolliChange>();
  let altered = 0;
  let noPosition = 0;
  for (const r of adgf) {
    const id = r['USUBJID'];
    if (r['PARAMCD'] !== gene || typeof id !== 'string' || !patients.has(id)) continue;
    const cls = r['AVALC'];
    if (!isClass(cls)) continue;
    altered += 1;
    const change = r['AACHG'];
    const pos = r['AAPOS'];
    if (typeof change !== 'string' || typeof pos !== 'number') {
      noPosition += 1;
      continue;
    }
    let c = changes.get(change);
    if (!c) {
      c = { change, pos, cls, n: 0, arms: zero() };
      changes.set(change, c);
    }
    c.n += 1;
    c.arms[patients.get(id)!.arm] = (c.arms[patients.get(id)!.arm] ?? 0) + 1;
  }
  const list = [...changes.values()].sort((a, b) => a.pos - b.pos || byName(a.change, b.change));
  const positions: LolliPos[] = [];
  for (const c of list) {
    let p = positions.find((x) => x.pos === c.pos);
    if (!p) {
      p = { pos: c.pos, n: 0, arms: zero(), classes: [], changes: [], label: '' };
      positions.push(p);
    }
    p.n += c.n;
    for (const a of armKeys) p.arms[a]! += c.arms[a]!;
    p.changes.push(c);
  }
  for (const p of positions) {
    p.changes.sort((a, b) => b.n - a.n || byName(a.change, b.change));
    const perClass = new Map<AltClass, number>();
    for (const c of p.changes) perClass.set(c.cls, (perClass.get(c.cls) ?? 0) + c.n);
    p.classes = [...perClass]
      .sort((a, b) => b[1] - a[1] || CLASSES.indexOf(a[0]) - CLASSES.indexOf(b[0]))
      .map(([k]) => k);
    const parts = p.changes.map((c) => CHANGE.exec(c.change));
    const head = parts[0];
    p.label = head
      ? `p.${head[1]}${head[2]}${parts.map((m) => (m ? m[3] : '?')).join('/')}`
      : p.changes[0]!.change;
  }
  const armN = armKeys.map((key) => ({
    key,
    n: [...patients.values()].filter((p) => p.arm === key).length,
  }));
  return {
    gene,
    length: PROTEIN_LENGTH[gene],
    n: patients.size,
    arms: armN,
    altered,
    noPosition,
    positions,
    changes: list,
  };
}
