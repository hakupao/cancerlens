#!/usr/bin/env node
/**
 * Denylist scanner — blocks commits that contain any term from a private word list.
 *
 * The list itself is never committed (it would defeat the purpose): it lives in the
 * git-ignored private/ folder, and any staged path under private/ is blocked outright.
 * Lookup order: $CANCERLENS_DENYLIST, then private/denylist.txt.
 * If no list is found the scan FAILS (fail closed): a missing list must never
 * look like a clean result.
 *
 * Usage:
 *   node scripts/scan-denylist.mjs                 # staged files (pre-commit)
 *   node scripts/scan-denylist.mjs --all           # every tracked + untracked, non-ignored file
 *   node scripts/scan-denylist.mjs --file <path>   # one file (used by the commit-msg hook)
 *
 * Contents must not name anything inside private/ either (a path such as private/<name>): the
 * process records stay local, and a reference to one is blocked like a listed term. Naming the
 * folder itself (private/, private/**) is allowed, as the ignore and lint configs must.
 *
 * Matching: ASCII-only terms are case-insensitive; others are exact substrings.
 * File paths are checked as well as contents. Binary files (images etc.) cannot
 * be checked by text and are listed as a warning so a human looks at them.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const listPath = [process.env.CANCERLENS_DENYLIST, resolve(root, 'private/denylist.txt')]
  .filter(Boolean)
  .find((p) => existsSync(p));

if (!listPath) {
  console.error('[denylist] No denylist found. Set CANCERLENS_DENYLIST or create private/denylist.txt.');
  console.error('[denylist] Refusing to pass without a list (fail closed).');
  process.exit(2);
}

const terms = readFileSync(listPath, 'utf8')
  .split('\n')
  .map((l) => l.trim())
  .filter((l) => l && !l.startsWith('#'))
  .map((t) => ({ raw: t, ascii: /^[\x20-\x7e]+$/.test(t), lower: t.toLowerCase() }));

const git = (...args) => execFileSync('git', args, { cwd: root, maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'pipe'] });
const split0 = (buf) => buf.toString('utf8').split('\0').filter(Boolean);

const args = process.argv.slice(2);
let files; // [{ path, read: () => Buffer }]
if (args[0] === '--file') {
  const p = resolve(args[1]);
  files = [{ path: args[1], read: () => readFileSync(p), skipPath: true }];
} else if (args[0] === '--all') {
  files = split0(git('ls-files', '-z', '--cached', '--others', '--exclude-standard'))
    .filter((p) => existsSync(resolve(root, p)))
    .map((p) => ({ path: p, read: () => readFileSync(resolve(root, p)) }));
} else {
  files = split0(git('diff', '--cached', '--name-only', '--diff-filter=ACMR', '-z')).map((p) => ({
    path: p,
    read: () => git('show', `:${p}`),
  }));
}

// a path inside the private folder (private/ followed by a name); this file names its own list
const PRIVATE_PATH = /(^|[^A-Za-z0-9_])private\/[A-Za-z0-9_.-]/;
const SELF = 'scripts/scan-denylist.mjs';

const hitsIn = (text) => {
  const lower = text.toLowerCase();
  return terms.filter((t) => (t.ascii ? lower.includes(t.lower) : text.includes(t.raw))).map((t) => t.raw);
};

const findings = [];
const binaries = [];
for (const f of files) {
  if (!f.skipPath && (f.path === 'private' || f.path.startsWith('private/'))) findings.push(`${f.path}  (path)  → private/ is local-only`);
  if (!f.skipPath) for (const h of hitsIn(f.path)) findings.push(`${f.path}  (path)  → ${h}`);
  let buf;
  try {
    buf = f.read();
  } catch {
    findings.push(`${f.path}  → unreadable as a file (embedded repo / submodule?) — not allowed`);
    continue;
  }
  if (buf.includes(0)) {
    binaries.push(f.path);
    continue;
  }
  const lines = buf.toString('utf8').split('\n');
  lines.forEach((line, i) => {
    for (const h of hitsIn(line)) findings.push(`${f.path}:${i + 1}  → ${h}`);
    if (f.path !== SELF && PRIVATE_PATH.test(line))
      findings.push(`${f.path}:${i + 1}  → names a path inside private/ (local-only records)`);
  });
}

if (binaries.length) {
  console.warn(`[denylist] ${binaries.length} binary file(s) not text-scannable — check them by eye:`);
  for (const b of binaries) console.warn(`  ${b}`);
}
if (findings.length) {
  console.error(`[denylist] BLOCKED: ${findings.length} hit(s).`);
  for (const x of findings) console.error(`  ${x}`);
  process.exit(1);
}
console.log(`[denylist] clean — ${files.length} file(s) checked against ${terms.length} term(s).`);
