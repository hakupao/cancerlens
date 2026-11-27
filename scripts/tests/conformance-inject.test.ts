import { beforeAll, describe, expect, it } from 'vitest';
import {
  DEFECT_KINDS,
  DEFECTS,
  detection,
  injectDefects,
  RULES,
  runConformance,
  type InjectedDefect,
  type Issue,
} from '../../src/pipeline/conformance/index.ts';
import { runPipeline, type PipelineResult } from '../../src/pipeline/run.ts';

const SEEDS = [1, 2, 3];
const loc = (i: Pick<Issue, 'dataset' | 'usubjid' | 'key' | 'variable'>) =>
  `${String(i.dataset)}|${String(i.usubjid)}|${String(i.key)}|${String(i.variable)}`;
/** Every ERROR / WARNING finding as rule + place. */
const problems = (p: PipelineResult) => {
  const sev = new Map(RULES.map((r) => [r.id, r.severity]));
  return runConformance(p)
    .issues.filter((i) => sev.get(i.rule) !== 'INFO')
    .map((i) => `${i.rule}@${loc(i)}`)
    .sort();
};
const expected = (inj: InjectedDefect[]) => inj.map((x) => `${x.rule}@${loc(x)}`).sort();

describe('dirty-data injection (each kind found by its rule, nowhere else)', () => {
  const clean: Record<number, PipelineResult> = {};
  beforeAll(() => {
    for (const s of SEEDS) clean[s] = runPipeline(s);
  });

  it('clean data: 0 ERROR and 0 WARNING on seeds 1-3', () => {
    for (const s of SEEDS) {
      const r = runConformance(clean[s] as PipelineResult);
      expect(r.totals.ERROR + r.totals.WARNING, `seed ${s}`).toBe(0);
      expect(r.rules.every((x) => x.ran && !x.crashed)).toBe(true);
    }
  });

  for (const kind of DEFECT_KINDS) {
    it(`${kind}: alone, exactly the injected places, by ${DEFECTS[kind].rule} (seeds 1-3)`, () => {
      for (const s of SEEDS) {
        const { data, injected } = injectDefects(clean[s] as PipelineResult, {
          seed: s,
          kinds: [kind],
        });
        expect(injected).toHaveLength(2);
        expect(problems(data), `seed ${s}`).toEqual(expected(injected));
      }
    });
  }

  it('all kinds together: each still found at its own places, and nothing else', () => {
    for (const s of SEEDS) {
      const { data, injected } = injectDefects(clean[s] as PipelineResult, { seed: s });
      expect(injected).toHaveLength(2 * DEFECT_KINDS.length);
      expect(problems(data), `seed ${s}`).toEqual(expected(injected));
      const alone = DEFECT_KINDS.flatMap(
        (k) => injectDefects(clean[s] as PipelineResult, { seed: s, kinds: [k] }).injected,
      );
      expect(injected).toEqual(alone);
      const m = detection(injected, runConformance(data));
      expect(m.map((x) => [x.kind, x.found, x.places, x.rules])).toEqual(
        DEFECT_KINDS.map((k) => [k, 2, 2, [DEFECTS[k].rule]]),
      );
    }
  });

  it('other placement seeds (2-6) on data seed 1: still exactly the injected places', () => {
    for (const seed of [2, 3, 4, 5, 6]) {
      const { data, injected } = injectDefects(clean[1] as PipelineResult, { seed });
      expect(problems(data), `seed ${seed}`).toEqual(expected(injected));
    }
  });

  it('places are distinct subjects, the input is not changed, and the same seed gives the same places', () => {
    const before = JSON.stringify(clean[1]);
    const a = injectDefects(clean[1] as PipelineResult, { seed: 7 });
    const b = injectDefects(clean[1] as PipelineResult, { seed: 7 });
    expect(JSON.stringify(clean[1])).toBe(before);
    expect(a.injected).toEqual(b.injected);
    expect(new Set(a.injected.map((x) => x.usubjid)).size).toBe(a.injected.length);
    expect(injectDefects(clean[1] as PipelineResult, { seed: 8 }).injected).not.toEqual(a.injected);
  });
});
