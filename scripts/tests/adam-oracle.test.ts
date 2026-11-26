import { describe, expect, it } from 'vitest';
import type { Row } from '../../src/pipeline/sdtm/types.ts';
import { runPipeline } from '../../src/pipeline/index.ts';
import { oracle } from '../lib/adam-oracle.ts';

/**
 * The independent oracle (scripts/lib/adam-oracle.ts) against the ADaM derivation, every ITT
 * subject of seeds 1-20: PFS and OS (AVAL, CNSR) and BOR must agree row by row. The branch
 * counts show which PFS rules the comparison actually exercised.
 */
describe('independent oracle: OS, PFS and BOR on seeds 1-20', () => {
  const branches: Record<string, number> = {};
  let subjects = 0;
  it('0 differences', { timeout: 240_000 }, () => {
    const diffs: string[] = [];
    for (let seed = 1; seed <= 20; seed += 1) {
      const { sdtm, adam } = runPipeline(seed);
      const tte = new Map<string, Row>();
      for (const r of adam.datasets['ADTTE'] ?? [])
        tte.set(`${String(r['USUBJID'])}|${String(r['PARAMCD'])}`, r);
      const bor = new Map<string, unknown>();
      for (const r of adam.datasets['ADRS'] ?? [])
        if (r['PARAMCD'] === 'BOR') bor.set(String(r['USUBJID']), r['AVALC']);
      const rows = oracle(sdtm);
      expect(rows.length).toBe([...tte.keys()].filter((k) => k.endsWith('|PFS')).length);
      for (const o of rows) {
        subjects += 1;
        branches[o.PFS.branch] = (branches[o.PFS.branch] ?? 0) + 1;
        const pfs = tte.get(`${o.USUBJID}|PFS`);
        const os = tte.get(`${o.USUBJID}|OS`);
        const got = {
          PFS: [pfs?.['AVAL'], pfs?.['CNSR']],
          OS: [os?.['AVAL'], os?.['CNSR']],
          BOR: bor.get(o.USUBJID) ?? null,
        };
        const want = { PFS: [o.PFS.AVAL, o.PFS.CNSR], OS: [o.OS.AVAL, o.OS.CNSR], BOR: o.BOR };
        if (JSON.stringify(got) !== JSON.stringify(want))
          diffs.push(
            `seed ${seed} ${o.USUBJID}: ${JSON.stringify(got)} != ${JSON.stringify(want)}`,
          );
      }
    }
    console.log(`oracle: ${subjects} ITT subjects; PFS branches ${JSON.stringify(branches)}`);
    expect(diffs.slice(0, 20)).toEqual([]);
    // every PFS rule must have been exercised, or 0 differences proves little for it
    for (const b of ['1 new therapy', '2 missed', '3 PD', '4 death', '5 last', '6 none'])
      expect(branches[b] ?? 0, b).toBeGreaterThan(0);
  });
});
