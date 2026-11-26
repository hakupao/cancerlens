import { readdirSync } from 'node:fs';
import { join, relative } from 'node:path';

const ALLOWED = /\.(json|md)$/;

/** Files under `dir` that are neither .json data nor a .md note, plus any symbolic link. */
export function findNonDataFiles(dir: string): string[] {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isSymbolicLink() || (e.isFile() && !ALLOWED.test(e.name)))
    .map((e) => relative(dir, join(e.parentPath, e.name)));
}
