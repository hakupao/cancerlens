import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  judgeSeed,
  SEED_TARGETS,
  type Judgement,
  type TargetSpec,
} from '../../src/engine/index.ts';
import { GENERATOR_VERSION } from '../../src/pipeline/generate/constants.ts';
import { runPipeline } from '../../src/pipeline/index.ts';
import { hashOf } from './determinism-trap.ts';

/**
 * The sequential seed scan of docs/study-design.md §6: from a fixed start, every seed in order is
 * run through the whole pipeline and judged against spec/seed-targets.json; the scan stops at
 * the first seed that passes every included check, or at the first seed whose outcome depends on
 * an ambiguous comparison (it is neither accepted nor skipped). The record holds one row per
 * seed tried and no time stamp, machine or path, so the same scan gives the same bytes.
 */
export interface ScanRow {
  seed: number;
  decision: Judgement['decision'];
  /** Included checks that fail in the selected mode, and `conformance` when that condition fails. */
  failed: string[];
  /** Included checks that are ambiguous in the selected mode. */
  ambiguous: string[];
  /** The raw value of every check, in the order of `columns` (null: not reached / not estimable). */
  values: (number | null)[];
  /** ERROR and WARNING findings of the seed's conformance report. */
  conformance: [errors: number, warnings: number];
}

export interface ScanRecord {
  description: string;
  from: number;
  to: number;
  outcome: 'selected' | 'ambiguous' | 'none';
  /** The selected seed (outcome selected), the seed the scan stopped at (ambiguous), or null. */
  seed: number | null;
  tried: number;
  versions: {
    generator: number;
    sdtmSpec: number;
    adamSpec: number;
    targets: number;
    studyDesignRevision: number;
    /** SHA-256 of spec/seed-targets.json as committed. */
    targetsSha256: string;
    /** sourceHash() of the pipeline, engine and spec files the scan ran with, and their number. */
    sourceSha256: string;
    sourceFiles: number;
  };
  comparison: Judgement['comparison'];
  ambiguityScope: string;
  /** Every check, in the order of the spec; `included` lists the ones that decide. */
  columns: string[];
  included: string[];
  /** SHA-256 of the ADaM output of the stopping seed (stable serialization, as the golden hash). */
  adamSha256: string | null;
  seeds: ScanRow[];
}

const TARGETS_PATH = new URL('../../spec/seed-targets.json', import.meta.url);
const ROOT = fileURLToPath(new URL('../../', import.meta.url));

export type ScanArgs = { from: number; to: number; out: string | undefined } | { error: string };

/** The command line of scripts/scan-seeds.ts: --from defaults to the spec's scan.start, --to is
 * required, both are positive whole numbers. */
export function parseScanArgs(argv: readonly string[], spec: TargetSpec = SEED_TARGETS): ScanArgs {
  const arg = (name: string) => {
    const i = argv.indexOf(`--${name}`);
    return i < 0 ? undefined : argv[i + 1];
  };
  const from = arg('from') ?? String(spec.scan.start);
  const to = arg('to');
  if (to === undefined) return { error: '--to is required' };
  if (!/^\d+$/.test(from) || !/^\d+$/.test(to))
    return { error: 'seeds are positive whole numbers' };
  return { from: Number(from), to: Number(to), out: arg('out') };
}

/** The source that generates and judges a dataset: the pipeline and engine code, the spec data. */
export const SOURCE_DIRS = ['src/pipeline', 'src/engine', 'spec'] as const;
/** The scan's own code outside those directories: the command line, this module and the hash
 * of the stopping seed's data. */
export const SOURCE_EXTRA = [
  'scripts/scan-seeds.ts',
  'scripts/lib/seed-scan.ts',
  'scripts/lib/determinism-trap.ts',
] as const;

/** The scan record itself: under spec/ but not hashed, because writing the record would
 * otherwise change the hash it records. */
export const RECORD_FILE = 'spec/seed-scan.json';

/** Every source file under `dirs` (code .ts without tests, data .json, but not the scan record)
 * and the `extra` files, relative to root with forward slashes, sorted by code point. */
export function sourceFiles(
  root: string = ROOT,
  dirs: readonly string[] = SOURCE_DIRS,
  extra: readonly string[] = SOURCE_EXTRA,
): string[] {
  const out: string[] = [...extra];
  for (const d of dirs)
    for (const e of readdirSync(join(root, d), { recursive: true, withFileTypes: true })) {
      if (!e.isFile()) continue;
      const rel = join(e.parentPath, e.name)
        .slice(root.length)
        .split('\\')
        .join('/')
        .replace(/^\//, '');
      if (rel === RECORD_FILE) continue;
      if ((/\.ts$/.test(rel) && !/\.test\.ts$/.test(rel)) || /\.json$/.test(rel)) out.push(rel);
    }
  return out.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

/** SHA-256 over the relative path and content hash of each file, in order: a content hash of
 * the code version that does not depend on git, time stamps or the machine. */
export function sourceHash(
  root: string = ROOT,
  files: readonly string[] = sourceFiles(root),
): string {
  const h = createHash('sha256');
  for (const f of files)
    h.update(
      `${f}\n${createHash('sha256')
        .update(readFileSync(join(root, f)))
        .digest('hex')}\n`,
    );
  return h.digest('hex');
}

/** Scan from..to; `spec` defaults to spec/seed-targets.json (another one only in tests). */
export function scanSeeds(from: number, to: number, spec: TargetSpec = SEED_TARGETS): ScanRecord {
  if (!Number.isInteger(from) || !Number.isInteger(to) || from < 1 || to < from)
    throw new Error(`bad range ${from}..${to}`);
  const columns = spec.checks.map((c) => c.id);
  const seeds: ScanRow[] = [];
  let outcome: ScanRecord['outcome'] = 'none';
  let stop: number | null = null;
  let adamSha256: string | null = null;
  let versions = { sdtmSpec: 0, adamSpec: 0 };
  for (let seed = from; seed <= to; seed++) {
    const data = runPipeline(seed);
    const { sdtm, adam } = data;
    versions = { sdtmSpec: sdtm.meta.specVersion, adamSpec: adam.meta.specVersion };
    const j = judgeSeed(data, spec);
    const mode = j.comparison;
    const used = j.checks.filter((c) => c.include);
    seeds.push({
      seed,
      decision: j.decision,
      failed: [
        ...used.filter((c) => !c.pass[mode]).map((c) => c.id),
        ...(j.conformance.pass ? [] : ['conformance']),
      ],
      ambiguous: used.filter((c) => c.ambiguous[mode]).map((c) => c.id),
      values: j.checks.map((c) => c.value),
      conformance: [j.conformance.errors, j.conformance.warnings],
    });
    if (j.decision !== 'fail') {
      outcome = j.decision === 'pass' ? 'selected' : 'ambiguous';
      stop = seed;
      adamSha256 = hashOf(adam);
      break;
    }
  }
  return {
    description:
      'Sequential seed scan of docs/study-design.md §6 against spec/seed-targets.json: every seed from `from` in order, ' +
      'stopping at the first that passes every included check and has a clean conformance report (outcome selected) ' +
      'or whose outcome depends on an ' +
      'ambiguous comparison (outcome ambiguous). Produced by scripts/scan-seeds.ts.',
    from,
    to,
    outcome,
    seed: stop,
    tried: seeds.length,
    versions: {
      generator: GENERATOR_VERSION,
      ...versions,
      targets: spec.version,
      studyDesignRevision: spec.studyDesignRevision,
      targetsSha256: createHash('sha256').update(readFileSync(TARGETS_PATH)).digest('hex'),
      sourceSha256: sourceHash(),
      sourceFiles: sourceFiles().length,
    },
    comparison: spec.comparison,
    ambiguityScope: spec.ambiguity.scope,
    columns,
    included: spec.checks.filter((c) => c.include !== false).map((c) => c.id),
    adamSha256,
    seeds,
  };
}

/** The record as committed: one line per seed, so a diff shows the seeds. */
export function formatRecord(r: ScanRecord): string {
  const { seeds, ...head } = r;
  const body = JSON.stringify(head, null, 2)
    .replace(/\n}$/, '')
    // Lists of ids on one line.
    .replace(
      /\[\n\s+("[^[\]{}]*?")\n\s+\]/g,
      (_, inner: string) => `[${inner.split(/,\n\s+/).join(', ')}]`,
    );
  const rows = seeds.map((s) => `    ${JSON.stringify(s)}`).join(',\n');
  return `${body},\n  "seeds": [\n${rows}\n  ]\n}\n`;
}
