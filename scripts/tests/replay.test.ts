import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  ADAM_SPEC,
  cutCdash,
  generate,
  hashOf,
  PUBLISHED_SEED,
  REPLAY_CUTOFFS,
  replayFrame,
  runPipeline,
  stableSerialize,
  type ReplayFrame,
} from '../../src/pipeline/index.ts';
import { isoDate, parseCrfDate } from '../../src/pipeline/generate/dates.ts';
import { replayHandler } from '../../src/ui/data/replay-protocol.ts';
import { assertDeterministicModule } from '../lib/determinism-trap.ts';

/**
 * The data-maturity replay (src/pipeline/replay.ts): the published CDASH data filtered to each
 * cut-off of spec/adam.json replay.cutoffs, then SDTM and ADaM (ADSL and ADTTE).
 */
const { cdash, adam } = runPipeline(PUBLISHED_SEED);
const SPEC_BEFORE = stableSerialize(ADAM_SPEC);
const frames: ReplayFrame[] = REPLAY_CUTOFFS.map((c) => replayFrame(cdash, c));

describe('replay frames', () => {
  it('seven quarterly cut-offs, the last one the published DCUTDT', () => {
    expect(REPLAY_CUTOFFS).toHaveLength(7);
    expect(REPLAY_CUTOFFS.at(-1)).toBe(adam.meta.DCUTDT);
    expect([...REPLAY_CUTOFFS].sort()).toEqual([...REPLAY_CUTOFFS]);
  });

  it('the frame at DCUTDT: ADTTE and the ITT rows of ADSL are byte for byte the published ones', () => {
    const last = frames.at(-1)!;
    expect(stableSerialize(last.adtte)).toBe(stableSerialize(adam.datasets['ADTTE']));
    const itt = adam.datasets['ADSL']!.filter((r) => r['ITTFL'] === 'Y');
    expect(itt).toHaveLength(467);
    expect(stableSerialize(last.adsl)).toBe(stableSerialize(itt));
  });

  it('ITT subjects, PFS events and OS events never decrease from one frame to the next', () => {
    const count = (f: ReplayFrame) => ({
      itt: f.adsl.length,
      pfs: f.adtte.filter((r) => r['PARAMCD'] === 'PFS' && r['CNSR'] === 0).length,
      os: f.adtte.filter((r) => r['PARAMCD'] === 'OS' && r['CNSR'] === 0).length,
    });
    const counts = frames.map(count);
    for (let i = 1; i < counts.length; i++) {
      expect(counts[i]!.itt).toBeGreaterThanOrEqual(counts[i - 1]!.itt);
      expect(counts[i]!.pfs).toBeGreaterThanOrEqual(counts[i - 1]!.pfs);
      expect(counts[i]!.os).toBeGreaterThanOrEqual(counts[i - 1]!.os);
    }
    // Enrolment is not complete in the first frames.
    expect(counts[0]!.itt).toBeLessThan(467);
  });

  it('per subject: an event of one frame is still the same event, on the same date, in the next', () => {
    let events = 0;
    for (let i = 1; i < frames.length; i++) {
      const next = new Map(
        frames[i]!.adtte.map((r) => [`${r['USUBJID']}/${r['PARAMCD']}`, r] as const),
      );
      for (const r of frames[i - 1]!.adtte) {
        if (r['CNSR'] !== 0) continue;
        events++;
        const later = next.get(`${r['USUBJID']}/${r['PARAMCD']}`)!;
        expect(later['CNSR'], `${r['USUBJID']} ${r['PARAMCD']}`).toBe(0);
        expect(later['ADT']).toBe(r['ADT']);
      }
    }
    expect(events).toBeGreaterThan(1000);
  });

  it('the shared ADaM specification is not changed by the replay', () => {
    expect(stableSerialize(ADAM_SPEC)).toBe(SPEC_BEFORE);
    expect(ADAM_SPEC.constants.DCUTDT).toBe(REPLAY_CUTOFFS.at(-1));
    expect(ADAM_SPEC.datasets.map((d) => d.dataset)).toContain('ADAE');
  });

  it('every frame: one PFS and one OS record per ITT subject, DCUTDT the cut-off, no date after it', () => {
    for (const f of frames) {
      const ids = f.adsl.map((r) => r['USUBJID']);
      for (const p of ['PFS', 'OS'])
        expect(f.adtte.filter((r) => r['PARAMCD'] === p).map((r) => r['USUBJID'])).toEqual(ids);
      const cut = (f.adsl[0]!['DCUTDT'] as number) ?? null;
      for (const r of f.adtte) expect(r['ADT'] as number).toBeLessThanOrEqual(cut);
      for (const r of f.adsl) expect(r['RANDDT'] as number).toBeLessThanOrEqual(cut);
    }
  });

  it('cutCdash is pure: the input is unchanged, rows that change are copies', () => {
    const fresh = generate(PUBLISHED_SEED);
    const before = hashOf(fresh);
    const cut = cutCdash(fresh, REPLAY_CUTOFFS[2]!);
    expect(hashOf(fresh)).toBe(before);
    expect(cut.meta.DCUTDT).toBe(REPLAY_CUTOFFS[2]);
    expect(fresh.meta.DCUTDT).toBe(adam.meta.DCUTDT);
    const original = new Set(fresh.forms.F13);
    const changed = cut.forms.F13.filter((r) => !original.has(r));
    expect(changed.length).toBeGreaterThan(0);
    for (const r of changed) {
      expect(r['AEENDAT']).toBeNull();
      expect(r['AEONGO']).toBe('Y');
    }
  });

  it('a fatal adverse event with the death after the cut-off: not recovered, no death yet', () => {
    const key = (r: Record<string, unknown>) => `${r['SITEID']}/${r['SUBJID']}`;
    let seen = 0;
    // No fatal event of the published data straddles a replay cut-off; the day before each
    // death of a fatal adverse event does.
    const days = cdash.forms.F13.filter((r) => r['AEOUT'] === 'FATAL').map((r) => {
      const death = cdash.forms.F19.find((d) => key(d) === key(r))!['DTHDAT'] as string;
      return isoDate(parseCrfDate(death)! - 1);
    });
    for (const c of [...REPLAY_CUTOFFS, ...days]) {
      const cut = cutCdash(cdash, c);
      const dead = new Set(cut.forms.F19.map(key));
      const fatal = new Map(
        cdash.forms.F13.filter((r) => r['AEOUT'] === 'FATAL').map((r) => [r, true]),
      );
      for (const r of cut.forms.F13) {
        const original = cdash.forms.F13.find(
          (o) => key(o) === key(r) && o['AETERM'] === r['AETERM'] && o['AESTDAT'] === r['AESTDAT'],
        )!;
        if (!fatal.has(original)) continue;
        if (dead.has(key(r))) expect(r).toBe(original);
        else {
          seen++;
          expect(r).toMatchObject({ AEOUT: 'NOT RECOVERED/NOT RESOLVED', AESDTH: 'N' });
          expect(original['AESDTH']).toBe('Y');
        }
      }
    }
    expect(seen).toBeGreaterThan(0);
  });

  it('cutCdash at DCUTDT only drops the subjects never randomized', () => {
    const cut = cutCdash(cdash, adam.meta.DCUTDT);
    const randomized = new Set(cdash.forms.F08.map((r) => `${r['SITEID']}/${r['SUBJID']}`));
    for (const key of Object.keys(cdash.forms) as (keyof typeof cdash.forms)[])
      expect(cut.forms[key]).toEqual(
        cdash.forms[key].filter((r) => randomized.has(`${r['SITEID']}/${r['SUBJID']}`)),
      );
  });

  it('a cut-off that is not a full ISO date is refused', () => {
    expect(() => cutCdash(cdash, '2024-02')).toThrow(/not a full ISO date/);
  });
});

describe('replay worker state', () => {
  it('computes a frame on first request, then answers from the cache; refuses other dates', () => {
    let t = 0;
    const handle = replayHandler(() => t++);
    const a = handle({ cutoff: REPLAY_CUTOFFS[0]! });
    const b = handle({ cutoff: REPLAY_CUTOFFS[0]! });
    expect(a.type).toBe('frame');
    expect(b.type === 'frame' && a.type === 'frame' && b.frame === a.frame).toBe(true);
    expect(a.type === 'frame' && stableSerialize(a.frame) === stableSerialize(frames[0])).toBe(
      true,
    );
    const bad = handle({ cutoff: '2024-01-01' });
    expect(bad).toMatchObject({ type: 'error', cutoff: '2024-01-01' });
  });
});

describe('replay under the determinism trap', () => {
  it('a frame from a small seed: fresh import, two identical hashes', async () => {
    type M = typeof import('../../src/pipeline/index.ts');
    const path = fileURLToPath(new URL('../../src/pipeline/index.ts', import.meta.url));
    const hash = await assertDeterministicModule<M>(path, (m) =>
      m.replayFrame(m.generate(1, { plannedN: 60 }), m.REPLAY_CUTOFFS[1]!),
    );
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
  });
});
