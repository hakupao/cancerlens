import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import {
  RWD_GENERATOR_VERSION,
  RWD_SPEC,
  runRwd,
  runRwdConformance,
} from '../../src/pipeline/rwd/index.ts';
import { judgeRwd, RWD_TARGETS } from '../../src/pipeline/rwd/targets.ts';
import { hashOf } from './determinism-trap.ts';

/**
 * The sequential seed scan of the OSKELAN-RW cohort (docs/rwd-data-spec.md §11): from
 * spec/rwd-targets.json `scan.start`, every seed in order is generated, checked and judged; the
 * scan stops at the first seed that meets every target with no conformance ERROR. The record has
 * no time stamp, machine or path, so the same scan gives the same bytes.
 */
export interface RwdScanRow {
  seed: number;
  failed: string[];
  values: number[];
  /** ERROR and WARNING findings of the seed's conformance report. */
  conformance: [errors: number, warnings: number];
}
export interface RwdScanRecord {
  description: string;
  from: number;
  outcome: 'selected' | 'none';
  seed: number | null;
  tried: number;
  versions: { generator: number; spec: number; targets: number; targetsSha256: string };
  columns: string[];
  /** SHA-256 of the ANL layer of the selected seed (equals spec/golden/rwd-anl.json). */
  anlSha256: string | null;
  seeds: RwdScanRow[];
}

export const RWD_SCAN_RECORD = new URL('../../spec/rwd-seed-scan.json', import.meta.url);
const TARGETS_PATH = new URL('../../spec/rwd-targets.json', import.meta.url);

export function scanRwdSeeds(from: number, to: number): RwdScanRecord {
  const columns = RWD_TARGETS.targets.map((t) => t.id);
  const seeds: RwdScanRow[] = [];
  let selected: number | null = null;
  let anl: string | null = null;
  for (let seed = from; seed <= to; seed += 1) {
    const data = runRwd(seed);
    const c = runRwdConformance(data);
    const j = judgeRwd(data, c.totals.ERROR);
    seeds.push({
      seed,
      failed: j.failed,
      values: columns.map((k) => j.values[k] as number),
      conformance: [c.totals.ERROR, c.totals.WARNING],
    });
    if (j.pass) {
      selected = seed;
      anl = hashOf(data.anl);
      break;
    }
  }
  return {
    description:
      'Sequential seed scan of the OSKELAN-RW cohort against spec/rwd-targets.json: every seed from `from` in order, stopping at the first that meets every target with no conformance ERROR. Produced by scripts/scan-rwd-seeds.ts.',
    from,
    outcome: selected === null ? 'none' : 'selected',
    seed: selected,
    tried: seeds.length,
    versions: {
      generator: RWD_GENERATOR_VERSION,
      spec: RWD_SPEC.specVersion,
      targets: RWD_TARGETS.version,
      targetsSha256: createHash('sha256').update(readFileSync(TARGETS_PATH)).digest('hex'),
    },
    columns,
    anlSha256: anl,
    seeds,
  };
}

/** The record as written: two-space JSON, one seed row per line. */
export function formatRwdRecord(r: RwdScanRecord): string {
  const { seeds, ...head } = r;
  const body = JSON.stringify(head, null, 2).replace(/\n}$/, '');
  const rows = seeds.map((s) => `    ${JSON.stringify(s)}`).join(',\n');
  return `${body},\n  "seeds": [\n${rows}\n  ]\n}\n`;
}
