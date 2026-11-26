import { mkdtempSync, mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { findNonDataFiles } from './spec-data-only.ts';

describe('findNonDataFiles', () => {
  it('accepts json and md, reports code files in any subfolder', () => {
    const dir = mkdtempSync(join(tmpdir(), 'spec-'));
    mkdirSync(join(dir, 'sub'));
    writeFileSync(join(dir, 'a.json'), '{}');
    writeFileSync(join(dir, 'README.md'), '');
    expect(findNonDataFiles(dir)).toEqual([]);
    writeFileSync(join(dir, 'sub', 'helper.ts'), '');
    writeFileSync(join(dir, 'x.js'), '');
    expect(findNonDataFiles(dir).sort()).toEqual(['sub/helper.ts', 'x.js']);
  });

  it('reports symbolic links, even ones named like data', () => {
    const dir = mkdtempSync(join(tmpdir(), 'spec-'));
    writeFileSync(join(dir, 'real.json'), '{}');
    symlinkSync(join(dir, 'real.json'), join(dir, 'link.json'));
    expect(findNonDataFiles(dir)).toEqual(['link.json']);
  });
});
