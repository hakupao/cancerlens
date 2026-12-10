import type { Randomized } from './population.ts';
import type { Rng } from './rng.ts';

/**
 * The central tumour genomic panel ORV-Seq9 (data-spec §3 F20, §6.3; study-design §6 revision 7): nine genes,
 * tested for randomized subjects only. KRAS, NRAS and BRAF keep the status of the local test
 * (F07) and only add the protein change; the other six are drawn here. Every number is a
 * fictional design value from four tiers (0.65 / 0.50 / 0.15 / 0.05), halved or doubled for a
 * textbook-level qualitative relation; candidate changes have weight 2 (a textbook hotspot) or 1.
 * No prognostic or predictive effect: survival is drawn without the panel.
 * Protein changes are written as one-letter HGVS-style short forms without the parentheses of a
 * predicted change (p.G12D, p.R1450*, p.E1309fs), a sponsor convention (data-spec F20).
 */
export type PanelGene =
  'KRAS' | 'NRAS' | 'BRAF' | 'APC' | 'TP53' | 'PIK3CA' | 'SMAD4' | 'FBXW7' | 'ERBB2';

export interface PanelResult {
  gene: PanelGene;
  detected: boolean;
  /** Protein change for a detected sequence variant; null when not detected or for an amplification. */
  protein: string | null;
}

type Candidates = readonly (readonly [string, number])[];
const w = (hot: readonly string[], other: readonly string[]): Candidates => [
  ...hot.map((h) => [`p.${h}`, 2] as const),
  ...other.map((o) => [`p.${o}`, 1] as const),
];

const KRAS = w(['G12D', 'G12V'], ['G13D', 'G12C', 'G12A', 'Q61H', 'A146T']);
const NRAS = w(['Q61K', 'Q61R'], ['Q61L', 'G12D', 'G13R']);
const APC_TRUNCATING = w(
  ['E1309fs', 'R1450*', 'Q1367*', 'S1465fs', 'Q1378*', 'E1306*', 'K1462fs'],
  ['R876*', 'R564*', 'R213*', 'R232*', 'Q1045*', 'R302*'],
);
const APC_MISSENSE = w([], ['R1114K', 'T1556A']);
const TP53_MISSENSE = w(
  ['R175H', 'R248W', 'R248Q', 'R273H', 'R273C', 'R282W', 'G245S'],
  ['Y220C', 'C176F', 'V157F'],
);
const TP53_TRUNCATING = w([], ['R196*', 'R213*', 'R306*', 'R342*']);
const PIK3CA = w(['E545K', 'E542K', 'H1047R'], ['Q546K', 'C420R', 'H1047L']);
const SMAD4 = w(['R361H', 'R361C'], ['D351H', 'R497H', 'Q311*', 'R135*']);
const FBXW7 = w(['R465C', 'R465H', 'R505C'], ['R479Q', 'S582L']);

/** Draw the panel of one randomized subject, in panel order. */
export function drawPanel(root: Rng, s: Randomized): PanelResult[] {
  const g = root.fork('genomics').fork(s.index);
  const ras = s.kras || s.nras;
  const out: PanelResult[] = [];
  const add = (gene: PanelGene, protein: string | null, detected = protein !== null) =>
    out.push({ gene, detected, protein });
  // KRAS / NRAS / BRAF: the local result stands; a detected variant gets its protein change.
  add('KRAS', s.kras ? g.fork('KRAS').weighted(KRAS) : null);
  add('NRAS', s.nras ? g.fork('NRAS').weighted(NRAS) : null);
  add('BRAF', s.braf ? 'p.V600E' : null);
  // Each further gene has a stream of its own: the draws for one gene never shift another.
  const apc = g.fork('APC');
  add(
    'APC',
    apc.chance(s.braf ? 0.325 : 0.65)
      ? apc.chance(0.9)
        ? apc.weighted(APC_TRUNCATING)
        : apc.weighted(APC_MISSENSE)
      : null,
  );
  const tp53 = g.fork('TP53');
  add(
    'TP53',
    tp53.chance(0.5)
      ? tp53.chance(0.75)
        ? tp53.weighted(TP53_MISSENSE)
        : tp53.weighted(TP53_TRUNCATING)
      : null,
  );
  const pik = g.fork('PIK3CA');
  add('PIK3CA', pik.chance(ras ? 0.15 : 0.075) ? pik.weighted(PIK3CA) : null);
  const smad4 = g.fork('SMAD4');
  add('SMAD4', smad4.chance(0.15) ? smad4.weighted(SMAD4) : null);
  const fbxw7 = g.fork('FBXW7');
  add('FBXW7', fbxw7.chance(0.05) ? fbxw7.weighted(FBXW7) : null);
  // ERBB2 amplification only in RAS and BRAF wild-type tumours.
  const erbb2 = g.fork('ERBB2');
  add('ERBB2', null, !ras && !s.braf && erbb2.chance(0.05));
  return out;
}
