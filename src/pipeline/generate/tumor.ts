import type { Course } from './course.ts';
import type { Lesion, Randomized } from './population.ts';
import type { Rng } from './rng.ts';

/** What one scan measured. Target values are whole mm; null = NOT DONE. */
export interface ScanResult {
  visit: string;
  date: number;
  targets: (number | null)[];
  nonTargets: ('PRESENT' | 'ABSENT' | 'UNEQUIVOCAL')[];
  newLesions: { id: string; organ: string }[];
  target: 'CR' | 'PR' | 'SD' | 'PD' | 'NE';
  nonTarget: 'CR' | 'NON-CR/NON-PD' | 'PD' | null; // null: no non-target lesions
  newLesion: 'Y' | 'N';
  overall: 'CR' | 'PR' | 'SD' | 'PD' | 'NE';
}

export const scanVisit = (week: number) => `WEEK ${week} TUMOR ASSESSMENT`;

/**
 * RECIST 1.1 time-point response from whole-mm target diameters (non-nodal targets only).
 * PR: sum <= 70% of baseline. PD: sum >= 120% of the nadir and >= nadir + 5 mm. Integer
 * comparisons only, so the result cannot depend on floating-point rounding.
 */
export function targetResponse(
  values: readonly (number | null)[],
  baseline: number,
  nadir: number,
): ScanResult['target'] {
  if (values.some((v) => v === null)) return 'NE';
  const sum = (values as number[]).reduce((a, b) => a + b, 0);
  if (5 * sum >= 6 * nadir && sum - nadir >= 5) return 'PD';
  if (sum === 0) return 'CR';
  if (100 * sum <= 70 * baseline) return 'PR';
  return 'SD';
}

export function overallResponse(
  target: ScanResult['target'],
  nonTarget: ScanResult['nonTarget'],
  newLesion: 'Y' | 'N',
): ScanResult['overall'] {
  if (newLesion === 'Y' || target === 'PD' || nonTarget === 'PD') return 'PD';
  if (target === 'NE') return 'NE';
  if (target === 'CR') return nonTarget === null || nonTarget === 'CR' ? 'CR' : 'PR';
  return target;
}

function nonTargetResponse(states: ScanResult['nonTargets']): ScanResult['nonTarget'] {
  if (states.length === 0) return null;
  if (states.includes('UNEQUIVOCAL')) return 'PD';
  return states.every((x) => x === 'ABSENT') ? 'CR' : 'NON-CR/NON-PD';
}

const sum = (xs: readonly (number | null)[]) => xs.reduce<number>((a, b) => a + (b ?? 0), 0);

/** Depth of best response (fractional change of the SLD at its nadir) from an arm mixture. */
function drawDepth(rng: Rng, kvr: boolean): number {
  const mix: [() => number, number][] = kvr
    ? [
        [() => -1, 0.07],
        [() => rng.uniform(-0.85, -0.45), 0.4],
        [() => rng.uniform(-0.45, -0.33), 0.28],
        [() => rng.uniform(-0.28, 0), 0.18],
        [() => rng.uniform(0, 0.15), 0.07],
      ]
    : [
        [() => -1, 0.05],
        [() => rng.uniform(-0.85, -0.45), 0.3],
        [() => rng.uniform(-0.45, -0.33), 0.3],
        [() => rng.uniform(-0.28, 0), 0.25],
        [() => rng.uniform(0, 0.15), 0.1],
      ];
  return rng.weighted(mix)();
}

const NEW_LESION_ORGANS: readonly (readonly [string, number])[] = [
  ['LIVER', 0.4],
  ['LUNG', 0.3],
  ['PERITONEUM', 0.12],
  ['LYMPH NODE', 0.12],
  ['BONE', 0.06],
];

/**
 * Tumour trajectory (study-design §5.3). Before latent progression the SLD falls toward the
 * subject's depth over 1-3 scans and plateaus, and no scan may meet PD criteria. At the PD scan,
 * progression shows as target growth (~60%), a new lesion (~30%) or unequivocal non-target
 * progression (~10%). The investigator's responses are the RECIST algorithm applied to the
 * recorded measurements, so they always agree with them.
 */
export function drawTumour(root: Rng, s: Randomized, course: Course): ScanResult[] {
  const rng = root.fork('tumour').fork(s.index);
  const targets = s.lesions.filter((l: Lesion) => l.target);
  const nonTargets = s.lesions.filter((l: Lesion) => !l.target);
  const base = targets.map((l) => l.size);
  const baseline = sum(base);
  const depth = drawDepth(rng, s.arm === 'KVR');
  const scansToNadir = rng.int(1, 3);
  const nonTargetsVanish =
    nonTargets.length > 0 && rng.chance(depth === -1 ? 0.6 : depth <= -0.6 ? 0.2 : 0);
  // PD shows as target growth / new lesion / non-target progression in ~60 / 30 / 10% overall
  // (study-design §5.3). Only the ~61% with non-target lesions can show the third, so their
  // weights are scaled up to keep the overall shares.
  const pdKind = rng.weighted(
    nonTargets.length > 0
      ? ([
          ['TARGET', 0.557],
          ['NEW', 0.279],
          ['NONTARGET', 0.164],
        ] as const)
      : ([
          ['TARGET', 2 / 3],
          ['NEW', 1 / 3],
        ] as const),
  );

  const results: ScanResult[] = [];
  let nadir = baseline;
  let previous: number[] = base.slice();
  course.scans.forEach((scan, j) => {
    const isPd = scan.date === course.pdScan;
    const step = Math.min(1, (j + 1) / scansToNadir);
    let values: (number | null)[];
    let nt: ScanResult['nonTargets'] = nonTargets.map(() =>
      nonTargetsVanish && j + 1 >= scansToNadir ? 'ABSENT' : 'PRESENT',
    );
    const newLesions: ScanResult['newLesions'] = [];
    if (!isPd) {
      const m = 1 + depth * step;
      let v = base.map((b) => {
        if (depth === -1 && step === 1) return 0;
        return Math.max(3, Math.round(b * m * (1 + rng.uniform(-0.04, 0.04))));
      });
      // Before progression no scan may meet PD criteria: keep the previous values instead.
      if (targetResponse(v, baseline, nadir) === 'PD') v = previous.slice();
      values = v;
      previous = v;
      // Occasionally one target is not measured (NOT DONE) -> target and overall NE.
      if (rng.chance(0.015)) values = v.map((x, i) => (i === 0 ? null : x));
      else nadir = Math.min(nadir, sum(v));
    } else {
      const kind = pdKind;
      if (kind === 'TARGET') {
        const goal =
          Math.max(Math.ceil((6 * nadir) / 5), nadir + 5) +
          rng.int(0, Math.max(1, Math.round(nadir * 0.15)));
        const cur = sum(previous);
        let v: number[];
        if (cur === 0) v = previous.map((_, i) => (i === 0 ? goal : 0));
        else v = previous.map((x) => Math.round((x * goal) / cur));
        const short = goal - sum(v);
        if (short > 0) v[0] = (v[0] as number) + short;
        values = v;
      } else {
        values = previous.slice();
        if (kind === 'NEW')
          newLesions.push({ id: 'NEW01', organ: rng.weighted(NEW_LESION_ORGANS) });
        else nt = nt.map((x, i) => (i === 0 ? 'UNEQUIVOCAL' : x));
      }
    }
    const target = targetResponse(values, baseline, nadir);
    const nonTarget = nonTargetResponse(nt);
    const newLesion = newLesions.length > 0 ? 'Y' : 'N';
    results.push({
      visit: scanVisit(scan.week),
      date: scan.date,
      targets: values,
      nonTargets: nt,
      newLesions,
      target,
      nonTarget,
      newLesion,
      overall: overallResponse(target, nonTarget, newLesion),
    });
  });
  return results;
}
