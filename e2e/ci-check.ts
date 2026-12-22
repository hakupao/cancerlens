/**
 * Before the CI browser tests (`pnpm e2e:ci`): every project of `e2e/ci.config.ts` has at least the
 * number of tests below, and none of them is marked as skipped or as expected to fail. Playwright
 * itself fails only when no project has any test, so a lost tag would otherwise go unnoticed.
 * Not seen here: `test.skip()` called inside a test's body, which only a run can tell.
 *
 * Usage: node e2e/ci-check.ts
 */
import { spawnSync } from 'node:child_process';

/** Tests per project: raise these when a tagged test is added. */
const AT_LEAST: Record<string, number> = {
  'hash-chromium': 5,
  'hash-firefox': 5,
  'hash-webkit': 5,
  smoke: 80,
};

interface Suite {
  suites?: Suite[];
  specs: {
    title: string;
    tests: { projectName: string; expectedStatus: string; annotations: { type: string }[] }[];
  }[];
}
interface List {
  config: { projects: { name: string }[] };
  suites: Suite[];
  errors: { message?: string }[];
}

const run = spawnSync(
  'pnpm',
  ['exec', 'playwright', 'test', '--config', 'e2e/ci.config.ts', '--list', '--reporter=json'],
  { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
);
let list: List;
try {
  list = JSON.parse(run.stdout) as List;
} catch {
  console.error('The list of tests from Playwright is not JSON. It starts with:');
  console.error((run.stdout + run.stderr).slice(0, 2000));
  process.exit(1);
}
const specs = (s: Suite): Suite['specs'] => [...s.specs, ...(s.suites ?? []).flatMap(specs)];
const all = list.suites.flatMap(specs);
const problems = list.errors.map((e) => e.message ?? 'unknown error');
const names = new Set([...Object.keys(AT_LEAST), ...list.config.projects.map((p) => p.name)]);
for (const name of names) {
  const n = all.flatMap((s) => s.tests).filter((t) => t.projectName === name).length;
  console.log(`${name}: ${n} tests`);
  const min = AT_LEAST[name] ?? 1;
  if (n < min)
    problems.push(`${name} has ${n} tests, expected ${min} or more: is a tag gone from a title?`);
}
for (const s of all)
  // the list gives a test marked with test.fail() the status "passed": only its annotation tells
  if (
    s.tests.some(
      (t) =>
        t.expectedStatus !== 'passed' ||
        t.annotations.some((a) => ['skip', 'fixme', 'fail'].includes(a.type)),
    )
  )
    problems.push(`skipped or expected to fail: ${s.title}`);
if (problems.length > 0) {
  console.error(problems.join('\n'));
  process.exit(1);
}
