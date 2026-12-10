/** What the pipeline page is told about the repository, gathered when the site is built
 * (`src/app/[locale]/pipeline/facts.ts`). */
import type { Hashes } from '../data/protocol.ts';

export interface ScanRecord {
  from: number;
  to: number;
  outcome: string;
  seed: number | null;
  tried: number;
  comparison: string;
  versions: Record<string, string | number>;
  seeds: {
    seed: number;
    decision: string;
    failed: string[];
    ambiguous: string[];
    conformance: number[];
  }[];
}

/** Record counts per layer and table (form, domain, dataset). */
export type GoldenRecords = Record<'cdash' | 'sdtm' | 'adam', Readonly<Record<string, number>>>;

export interface RepoFacts {
  packages: {
    runtime: [string, string][];
    tools: [string, string][];
    engines: [string, string][];
  };
  tests: {
    /** Vitest files under src/ and under scripts/tests/. */
    unitSrc: number;
    unitScripts: number;
    /** Vitest files elsewhere under scripts/ (scripts/lib/). */
    unitOther: number;
    /** The golden-hash test files and the time zones `pnpm test:golden` runs them in. */
    goldenFiles: number;
    goldenZones: number;
    /** Playwright: end-to-end specs, long combination runs, screenshot baselines. */
    e2e: number;
    combo: number;
    baselines: number;
    /** Reference scripts of the statistics engine (Python). */
    reference: number;
  };
  /** The script names `pnpm verify` runs, in order. */
  verify: string[];
  /** The committed fingerprints of the published seed (spec/golden/). */
  golden: Hashes;
  /** The committed record counts of the published seed per layer and table (spec/golden/). */
  goldenRecords: GoldenRecords;
  pipeline: {
    rules: number;
    aeTerms: number;
    dcut: string;
    seed: number;
    /** Kinds of defect of the dirty-data demonstration, and places per kind. */
    defectKinds: number;
    perKind: number;
    /** Languages of the site (one dictionary each). */
    locales: number;
  };
  scan: ScanRecord;
}
