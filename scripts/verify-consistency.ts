/**
 * `pnpm verify:consistency`: the five consistency checks that run in Node, each printing what it
 * inspected and either OK or its findings. All five run even when one fails; the exit code is 1
 * when any failed. The browser half of check 1 needs a build: `pnpm build && pnpm exec playwright
 * test e2e/consistency.spec.ts`.
 *
 *   1. one population: the groups of e2e/consistency.spec.ts tell the populations apart
 *   2. i18n coverage: every registry field has a name and every shown category value a
 *      translation in en / ja / zh, or is on the allow-list (scripts/lib/i18n-coverage.ts)
 *   3. banned APIs: the generation path's import closure stays inside the determinism lint scope
 *      (as eslint.config.mjs applies it)
 *   4. cycles: the module graph covers workers, .tsx and scripts, and has no cycle
 *   5. spec = implementation: docs/data-spec.md §2, §4, §5.0, §5.5 against spec/ and the code
 */
import { readFileSync } from 'node:fs';
import { cruise } from 'dependency-cruiser';
import extractTSConfig from 'dependency-cruiser/config-utl/extract-ts-config';
import { ESLint } from 'eslint';
import depConfig from '../.dependency-cruiser.mjs';
import { FIELDS } from '../src/engine/fields.ts';
import { prepare } from '../src/engine/query/index.ts';
import { ASSERTIONS, coverage, RULES } from '../src/pipeline/conformance/catalog.ts';
import { PUBLISHED_SEED, runPipeline } from '../src/pipeline/index.ts';
import { READOUT_REQUESTS } from '../src/ui/home/results.ts';
import * as Q from '../src/ui/pages/requests.ts';
import { expected, GROUPS, groupProblems } from './lib/consistency-groups.ts';
import { closure, closureProblems, graphProblems, type ModuleLike } from './lib/dep-closure.ts';
import { compareAdam, compareAssertions, compareSdtm, compareViews } from './lib/doc-spec.ts';
import { countByFamily, i18nCoverage } from './lib/i18n-coverage.ts';

const root = new URL('../', import.meta.url);
const read = (p: string) => readFileSync(new URL(p, root), 'utf8');
const json = (p: string) => JSON.parse(read(p)) as Record<string, unknown>;

interface Outcome {
  inspected: Record<string, unknown>;
  problems: string[];
  notes?: string[];
}

/** Fails a check that inspected nothing: every count must be above zero. */
function nonZero(o: Outcome): Outcome {
  const zero = Object.entries(o.inspected).filter(([, v]) => typeof v === 'number' && v <= 0);
  return zero.length
    ? {
        ...o,
        problems: [
          ...o.problems,
          ...zero.map(([k]) => `inspected 0 ${k}: the check enumerated nothing`),
        ],
      }
    : o;
}

const adam = runPipeline(PUBLISHED_SEED).adam;

/** The engine's counts of the e2e groups; the populations must differ where a swap is to show. */
function populations(): Outcome {
  const p = prepare(adam);
  const rows = GROUPS.map((g) => ({
    name: g.name,
    population: g.group.population,
    e: expected(p, g.group),
  }));
  const { problems, notes } = groupProblems(rows);
  return {
    inspected: { groups: rows.length },
    problems,
    notes: [
      ...rows.map(
        ({ name, e }) =>
          `${name}: N ${e.n}, arms ${e.arms.join(' | ')}, safety by actual arm ${e.safArms.join(' | ')}; ` +
          Object.entries(e.byPopulation)
            .map(([k, v]) => `${k} ${v}`)
            .join(', '),
      ),
      ...notes,
      'the pages themselves: pnpm build && pnpm exec playwright test e2e/consistency.spec.ts',
    ],
  };
}

function i18n(): Outcome {
  const dicts = Object.fromEntries(['en', 'ja', 'zh'].map((l) => [l, json(`src/i18n/${l}.json`)]));
  const r = i18nCoverage(dicts, [...FIELDS.fields, ...FIELDS.derived], adam.datasets as never);
  const fams = countByFamily(r.missing);
  return {
    inspected: r.inspected,
    problems: Object.entries(fams).map(
      ([fam, by]) =>
        `${fam}: missing ${Object.entries(by)
          .map(([l, n]) => `${l} ${n}`)
          .join(
            ', ',
          )} (${[...new Set(r.missing.filter((m) => m.family === fam).map((m) => m.key))].join(', ')})`,
    ),
    notes: r.allowed.map((a) => `shown as stored: ${a.id} (${a.reason})`),
  };
}

const ENTRIES = [
  'src/pipeline/index.ts',
  'src/ui/data/pipeline.worker.ts',
  'src/pipeline/rwd/index.ts',
  'src/ui/data/rwd.worker.ts',
];
/** Files of the generation path outside the lint scope, each with why that is safe. The worker
 * and its protocol are linted (scripts/lib/pipeline-lint.ts: `pipelineWorkerConfig`, and
 * protocol.ts in `pipelineDeterminismConfig`), so only data is left. */
const CLOSURE_ALLOW = [
  { path: '^spec/[^/]+\\.json$', reason: 'specification data, no code (pnpm verify:spec)' },
];

async function cruiseModules(files: string[], withRules: boolean): Promise<ModuleLike[]> {
  const { options, ...rules } = depConfig as { options: Record<string, unknown> };
  const r = await cruise(
    files,
    { ...options, ...(withRules ? { ruleSet: rules, validate: true } : {}) } as never,
    undefined,
    { tsConfig: extractTSConfig('tsconfig.json') } as never,
  );
  if (typeof r.output === 'string') throw new Error('dependency-cruiser: unexpected output');
  return r.output.modules as unknown as ModuleLike[];
}

/** Files of the closure outside the lint scope that the allow-list lets through. */
function allowedFiles(files: readonly string[], linted: ReadonlySet<string>): string[] {
  return files.filter(
    (f) =>
      !linted.has(f) &&
      CLOSURE_ALLOW.some((a) =>
        a.path.startsWith('^') ? new RegExp(a.path).test(f) : a.path === f,
      ),
  );
}

async function bannedApis(): Promise<Outcome> {
  const modules = await cruiseModules(ENTRIES, false);
  const files = closure(modules, ENTRIES);
  // the effective configuration of `pnpm lint` (eslint.config.mjs: its ignores and overrides
  // included); a file is in scope when it is not ignored and the determinism rules are on for it
  const eslint = new ESLint();
  const linted = new Set<string>();
  for (const f of files) {
    if (await eslint.isPathIgnored(f)) continue;
    const cfg = (await eslint.calculateConfigForFile(f)) as
      { rules?: Record<string, unknown> } | undefined;
    const on = (rule: string) => {
      const v = cfg?.rules?.[rule];
      const level = Array.isArray(v) ? v[0] : v;
      return level === 2 || level === 'error';
    };
    if (on('cancerlens/no-local-date-string') && on('no-restricted-globals')) linted.add(f);
  }
  const r = closureProblems(files, ENTRIES, (f) => linted.has(f), CLOSURE_ALLOW);
  const allowed = new Set(allowedFiles(files, linted));
  return {
    ...r,
    notes: [...allowed].map((f) => `outside the lint scope, allowed: ${f}`),
  };
}

async function cycles(): Promise<Outcome> {
  // the same roots as `pnpm check:deps`
  const modules = await cruiseModules(['src', 'scripts', 'e2e'], true);
  return graphProblems(modules, {
    files: ['src/ui/data/pipeline.worker.ts', 'src/ui/data/rwd.worker.ts'],
    prefixes: [
      'src/pipeline/',
      'src/engine/',
      'src/ui/',
      'src/app/',
      'src/i18n/',
      'scripts/',
      'e2e/',
    ],
    extensions: ['.ts', '.tsx'],
  });
}

function specVsCode(): Outcome {
  const doc = read('docs/data-spec.md');
  const sdtm = json('spec/sdtm.json')['rules'] as never;
  const adamRules = json('spec/adam.json')['rules'] as never;
  const views = compareViews(doc, adamRules, {
    table1Rows: Q.TABLE1_ROWS,
    subgroups: Q.SUBGROUPS,
    // V14, the overview's key results: the list Readout.tsx runs (READOUT_REQUESTS; a unit test in
    // src/ui/home/home.test.ts fails when Readout.tsx builds or drops a request of its own).
    // V2-V13: the request builders the pages import (src/ui/pages/requests.ts), with the
    // parameters the pages pass (endpoints, BOR / CBOR, the AE variants): a change inside a
    // builder is seen here; a page that switched to another builder is not (see the notes).
    requests: {
      V2: [Q.TABLE1],
      V3: [Q.kmBody('PFS'), Q.kmBody('OS'), Q.kmBody('DOR')],
      V4: [Q.tteBody('PFS'), Q.tteBody('OS'), Q.tteBody('DOR')],
      V5: [Q.forestBody('PFS')],
      V6: [Q.responseBody('BOR'), Q.responseBody('CBOR')],
      V7: [Q.responseBody('BOR')],
      V11: [Q.aeBody('term', false, false), Q.aeBody('group', true, true)],
      V12: [Q.aeBody('term', false, false)],
      V13: [Q.SUBSEQUENT],
      V14: Object.values(READOUT_REQUESTS),
    },
  });
  const parts = [
    ['§2', views],
    ['§4', compareSdtm(doc, sdtm)],
    ['§5.0', compareAdam(doc, adamRules)],
    [
      '§5.5',
      compareAssertions(doc, read('src/pipeline/README.md'), {
        assertions: ASSERTIONS,
        coverage: coverage(),
        ruleIds: RULES.map((r) => r.id),
      }),
    ],
  ] as const;
  const inspected: Record<string, number> = {};
  for (const [s, c] of parts)
    for (const [k, v] of Object.entries(c.inspected)) inspected[`${s} ${k}`] = v;
  return { inspected, problems: parts.flatMap(([, c]) => c.problems) };
}

const CHECKS: [string, () => Outcome | Promise<Outcome>][] = [
  ['1 one population', populations],
  ['2 i18n coverage', i18n],
  ['3 banned APIs (generation closure)', bannedApis],
  ['4 cycles', cycles],
  ['5 spec = implementation', specVsCode],
];

let failed = 0;
for (const [name, check] of CHECKS) {
  const t0 = performance.now();
  let o: Outcome;
  try {
    o = nonZero(await check());
  } catch (e) {
    o = { inspected: {}, problems: [`crashed: ${(e as Error).stack ?? String(e)}`] };
  }
  const ms = Math.round(performance.now() - t0);
  const what = Object.entries(o.inspected)
    .map(([k, v]) => `${typeof v === 'object' ? JSON.stringify(v) : v} ${k}`)
    .join(', ');
  if (o.problems.length === 0 && Object.keys(o.inspected).length > 0)
    console.log(`${name}: OK (inspected ${what}) [${ms} ms]`);
  else {
    failed += 1;
    console.log(`${name}: FAILED, ${o.problems.length} finding(s) (inspected ${what}) [${ms} ms]`);
    for (const p of o.problems) console.log(`  - ${p}`);
  }
  for (const n of o.notes ?? []) console.log(`    note: ${n}`);
}
console.log(
  failed
    ? `verify-consistency: ${failed} of ${CHECKS.length} checks failed`
    : 'verify-consistency: all checks passed',
);
process.exit(failed ? 1 : 0);
