import { describe, expect, it } from 'vitest';
import type { AggregateResult, FlowResult } from '../../engine/aggregate/index.ts';
import { evaluate, prepare, run, type Prepared } from '../../engine/index.ts';
import { PUBLISHED_SEED, runPipeline } from '../../pipeline/index.ts';
import type { Row } from '../../pipeline/adam/types.ts';
import { compose } from '../views/registry.ts';
import {
  AUX_KEYS,
  boxesOf,
  CONSORT_AUX,
  CONSORT_FLOW,
  consortModel,
  STUDY,
  type AuxKey,
} from './consortModel.ts';

/** The model from the engine's results on prepared data, as the tile computes it. */
function model(P: Prepared) {
  const flow = run(P, compose(CONSORT_FLOW, STUDY)) as FlowResult;
  const aux = Object.fromEntries(
    AUX_KEYS.map((k) => [k, run(P, compose(CONSORT_AUX[k], STUDY)) as AggregateResult]),
  ) as Record<AuxKey, AggregateResult>;
  return consortModel(flow, aux)!;
}

describe('CONSORT on the published seed', () => {
  const P = prepare(runPipeline(PUBLISHED_SEED).adam);
  const m = model(P);
  it('every box: setting its group gives exactly the box count (§1 condition, engine count)', () => {
    const boxes = boxesOf(m);
    expect(boxes.length).toBeGreaterThanOrEqual(20);
    for (const b of boxes) {
      const r = evaluate(P, b.group);
      if (!r.ok) throw new Error(`${b.id}: ${JSON.stringify(r.errors)}`);
      expect(r.count, b.id).toBe(b.n);
    }
  });
  it('the trunk adds up: screened = excluded + randomized = the arms; reasons sum to boxes', () => {
    expect(m.screened.n).toBe(591);
    expect(m.excluded!.n + m.randomized.n).toBe(m.screened.n);
    expect(m.arms.reduce((a, x) => a + x.allocated.n, 0)).toBe(m.randomized.n);
    expect(m.excludedReasons.reduce((a, r) => a + r.n, 0)).toBe(m.excluded!.n);
    for (const a of m.arms) {
      expect(a.received.reduce((s, b) => s + b.n, 0)).toBe(a.allocated.n);
      const disc = (bs: typeof a.treatment) => bs.find((b) => b.value === 'DISCONTINUED')!.n;
      expect(a.treatmentReasons.reduce((s, r) => s + r.n, 0)).toBe(disc(a.treatment));
      expect(a.studyReasons.reduce((s, r) => s + r.n, 0)).toBe(disc(a.study));
      // screen failures (no arm) never reach an arm's boxes
      expect(a.studyReasons.some((r) => r.key === 'SCREEN FAILURE')).toBe(false);
    }
  });
  it('an edited trunk is not drawn as a CONSORT diagram', () => {
    const flow = run(P, compose({ ...CONSORT_FLOW, steps: ['ADSL.TRT01P', 'ADSL.SEX'] }, STUDY));
    const aux = Object.fromEntries(
      AUX_KEYS.map((k) => [k, run(P, compose(CONSORT_AUX[k], STUDY))]),
    ) as Record<AuxKey, AggregateResult>;
    expect(consortModel(flow as FlowResult, aux)).toBeNull();
  });
});

describe('CONSORT with a patient treated in the other arm (hand-made data)', () => {
  const X = 'KVR-3318 + Chemotherapy + Biologic';
  const C = 'Chemotherapy + Biologic';
  // 01-03 allocated X: 01 received X, 02 received C (the other arm), 03 not treated;
  // 04-05 allocated C, received C; 06 screen failure
  const rows: [string, string | null, string | null][] = [
    ['01', X, X],
    ['02', X, C],
    ['03', X, null],
    ['04', C, C],
    ['05', C, C],
    ['06', null, null],
  ];
  const ADSL: Row[] = rows.map(([n, p, a]) => ({
    USUBJID: `S-${n}`,
    RANDFL: p ? 'Y' : 'N',
    ITTFL: p ? 'Y' : 'N',
    SAFFL: a ? 'Y' : 'N',
    RSEVALFL: p ? 'Y' : null,
    TRT01P: p,
    TRT01A: a,
    SCRFREAS: p ? null : 'Adequate organ function',
    EOTSTT: a ? 'ONGOING' : null,
    EOSSTT: p ? 'ONGOING' : 'DISCONTINUED',
    DCSREAS: p ? null : 'SCREEN FAILURE',
  }));
  const P = prepare({ datasets: { ADSL } });
  const m = model(P);
  it('the mismatch is a box of its own; the safety population counts as treated', () => {
    const x = m.arms.find((a) => a.key === X)!;
    expect(x.received.map((b) => [b.value, b.n])).toEqual([
      [X, 1],
      [C, 1],
      [null, 1],
    ]);
    const c = m.arms.find((a) => a.key === C)!;
    // SAF by TRT01A: arm C counts its two and the patient allocated X who received C
    expect(c.analysed.map((b) => [b.kind, b.n])).toEqual([
      ['itt', 2],
      ['saf', 3],
      ['rseval', 2],
    ]);
    expect(x.analysed.map((b) => b.n)).toEqual([3, 1, 3]);
    for (const b of boxesOf(m)) {
      const r = evaluate(P, b.group);
      expect(r.ok && r.count, b.id).toBe(b.n);
    }
  });
});
