/**
 * Facts about the repository that the pipeline page shows, gathered when the site is built (this
 * module runs in the build, never in the browser): the packages and their versions from
 * package.json, the test files by kind counted in the repository, the steps of `pnpm verify`,
 * the seed scan record (spec/seed-scan.json, without the per-seed values) and a few numbers of
 * the pipeline itself. Nothing here is typed by hand: every value is read or counted.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import SCAN from '../../../../spec/seed-scan.json';
import ADAM_GOLDEN from '../../../../spec/golden/adam.json';
import CDASH_GOLDEN from '../../../../spec/golden/cdash.json';
import SDTM_GOLDEN from '../../../../spec/golden/sdtm.json';
import type { RepoFacts } from '../../../ui/pipeline/repo.ts';
import { ADAM_SPEC } from '../../../pipeline/adam/index.ts';
import { PUBLISHED_SEED } from '../../../pipeline/published.ts';
import { DEFECT_KINDS, RULES } from '../../../pipeline/conformance/index.ts';
import { routing } from '../../../i18n/routing.ts';
import { INJECT_PER_KIND } from '../../../ui/pipeline/demoConfig.ts';
import { SDTM_SPEC } from '../../../pipeline/sdtm/index.ts';

const count = (dir: string, re: RegExp) => readdirSync(dir).filter((f) => re.test(f)).length;
function countDeep(dir: string, re: RegExp): number {
  let n = 0;
  for (const e of readdirSync(dir, { withFileTypes: true }))
    n += e.isDirectory() ? countDeep(join(dir, e.name), re) : re.test(e.name) ? 1 : 0;
  return n;
}

/** The facts of the repository at `root` (the build runs at the repository root). */
export function repoFacts(root = process.cwd()): RepoFacts {
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as {
    dependencies: Record<string, string>;
    devDependencies: Record<string, string>;
    engines: Record<string, string>;
    scripts: Record<string, string>;
  };
  const golden = pkg.scripts['test:golden'] ?? '';
  return {
    packages: {
      runtime: Object.entries(pkg.dependencies),
      tools: Object.entries(pkg.devDependencies),
      engines: Object.entries(pkg.engines),
    },
    tests: {
      unitSrc: countDeep(join(root, 'src'), /\.test\.ts$/),
      unitScripts: count(join(root, 'scripts/tests'), /\.test\.ts$/),
      // Vitest also runs the test files elsewhere under scripts/ (scripts/lib/ today)
      unitOther:
        countDeep(join(root, 'scripts'), /\.test\.ts$/) -
        count(join(root, 'scripts/tests'), /\.test\.ts$/),
      goldenFiles: new Set(golden.match(/scripts\/tests\/[\w-]+\.test\.ts/g) ?? []).size,
      goldenZones: (golden.match(/\bTZ=/g) ?? []).length,
      e2e: count(join(root, 'e2e'), /\.spec\.ts$/),
      combo: count(join(root, 'e2e'), /\.combo\.ts$/),
      baselines: count(join(root, 'e2e/baselines'), /\.png$/),
      reference: count(join(root, 'scripts/reference'), /\.py$/),
    },
    verify: (pkg.scripts['verify'] ?? '')
      .split('&&')
      .map((s) => s.trim().replace(/^pnpm\s+/, ''))
      .filter(Boolean),
    golden: { cdash: CDASH_GOLDEN.sha256, sdtm: SDTM_GOLDEN.sha256, adam: ADAM_GOLDEN.sha256 },
    goldenRecords: {
      cdash: CDASH_GOLDEN.records,
      sdtm: SDTM_GOLDEN.records,
      adam: ADAM_GOLDEN.records,
    },
    pipeline: {
      rules: RULES.length,
      aeTerms: Object.keys(SDTM_SPEC.lookups['aeDictionary']?.map ?? {}).length,
      dcut: ADAM_SPEC.constants.DCUTDT,
      seed: PUBLISHED_SEED,
      defectKinds: DEFECT_KINDS.length,
      perKind: INJECT_PER_KIND,
      locales: routing.locales.length,
    },
    scan: {
      from: SCAN.from,
      to: SCAN.to,
      outcome: SCAN.outcome,
      seed: SCAN.seed,
      tried: SCAN.tried,
      comparison: SCAN.comparison,
      versions: SCAN.versions,
      seeds: SCAN.seeds.map((s) => ({
        seed: s.seed,
        decision: s.decision,
        failed: s.failed,
        ambiguous: s.ambiguous,
        conformance: s.conformance,
      })),
    },
  };
}
