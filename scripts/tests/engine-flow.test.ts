import { describe, expect, it } from 'vitest';
import {
  canonicalizeRequest,
  prepare,
  run,
  type FlowResult,
  type Population,
  type RequestError,
} from '../../src/engine/index.ts';
import { C, D, E, N, O, X, aggFixture } from '../lib/engine-agg-fixture.ts';

/**
 * flow on the hand-written fixture (engine-agg-fixture.ts): TRT01P -> SUBL2C -> SUBL3C in ITT
 * (T01 T02 T03 T04 T05 T06 T09 T10). Every node and link is worked out by hand from the table
 * there. T05 has no line 2 but a line 3: under `drop` it leaves the flow at the second step and
 * is not counted at the third.
 */
const P = prepare(aggFixture());
const STEPS = ['ADSL.TRT01P', 'ADSL.SUBL2C', 'ADSL.SUBL3C'];
const CT = 'CLINICAL TRIAL';
const flow = (more: Record<string, unknown> = {}, population: Population = 'ITT') => ({
  v: 1,
  type: 'flow',
  group: { v: 1, population, where: { and: [] } },
  steps: STEPS,
  ...more,
});
const ok = (req: unknown): FlowResult => {
  const r = run(P, req);
  if (!r.ok || r.type !== 'flow') throw new Error(JSON.stringify(r));
  return r;
};
const nodes = (r: FlowResult) => r.nodes.map((n) => [n.step, n.key, n.subjects]);
const links = (r: FlowResult) => r.links.map((l) => [l.step, l.from, l.to, l.subjects]);
const codes = (errors: RequestError[]) => errors.map(({ code, path }) => ({ code, path }));

describe('flow x missing: bucket (the default)', () => {
  const r = ok(flow());
  it('nodes: every listed value of every step (0 too), missing last', () => {
    expect(nodes(r)).toEqual([
      [0, X, 4],
      [0, C, 4],
      [0, null, 0],
      [1, D, 3],
      [1, E, 2],
      [1, O, 0],
      [1, CT, 0],
      [1, N, 1],
      [1, null, 2],
      [2, D, 0],
      [2, E, 0],
      [2, O, 3],
      [2, CT, 0],
      [2, N, 2],
      [2, null, 3],
    ]);
  });
  it('links: the pairs that occur, by step, then the order of the from and to nodes', () => {
    expect(links(r)).toEqual([
      [0, X, D, 3],
      [0, X, null, 1],
      [0, C, E, 2],
      [0, C, N, 1],
      [0, C, null, 1],
      [1, D, O, 2],
      [1, D, null, 1],
      [1, E, N, 1],
      [1, E, null, 1],
      [1, N, N, 1],
      [1, null, O, 1],
      [1, null, null, 1],
    ]);
  });
  it('conservation: every step sums to the group; out of a node = into it = the node', () => {
    expect(r.steps).toEqual(STEPS.map((field) => ({ field, subjects: 8 })));
    expect(r.group).toEqual({ population: 'ITT', base: 8, count: 8 });
    for (const n of r.nodes) {
      const out = r.links.filter((l) => l.step === n.step && l.from === n.key);
      const inn = r.links.filter((l) => l.step === n.step - 1 && l.to === n.key);
      if (n.step < STEPS.length - 1)
        expect(out.reduce((s, l) => s + l.subjects, 0)).toBe(n.subjects);
      if (n.step > 0) expect(inn.reduce((s, l) => s + l.subjects, 0)).toBe(n.subjects);
    }
  });
  it('the default and an explicit bucket are one request', () => {
    expect(canonicalizeRequest(flow())).toEqual(canonicalizeRequest(flow({ missing: 'bucket' })));
    expect(canonicalizeRequest(flow())).not.toEqual(canonicalizeRequest(flow({ missing: 'drop' })));
  });
});

describe('flow x missing: drop', () => {
  const r = ok(flow({ missing: 'drop' }));
  it('a subject leaves at its first missing step: T05 is not counted at the third step', () => {
    expect(nodes(r)).toEqual([
      [0, X, 4],
      [0, C, 4],
      [1, D, 3],
      [1, E, 2],
      [1, O, 0],
      [1, CT, 0],
      [1, N, 1],
      [2, D, 0],
      [2, E, 0],
      [2, O, 2],
      [2, CT, 0],
      [2, N, 2],
    ]);
    expect(links(r)).toEqual([
      [0, X, D, 3],
      [0, C, E, 2],
      [0, C, N, 1],
      [1, D, O, 2],
      [1, E, N, 1],
      [1, N, N, 1],
    ]);
  });
  it('conservation: step sums do not increase; the links into step i + 1 sum to step i + 1', () => {
    expect(r.steps.map((s) => s.subjects)).toEqual([8, 6, 4]);
    for (let i = 0; i + 1 < r.steps.length; i++)
      expect(r.links.filter((l) => l.step === i).reduce((s, l) => s + l.subjects, 0)).toBe(
        r.steps[i + 1]!.subjects,
      );
    for (const n of r.nodes) {
      const inn = r.links.filter((l) => l.step === n.step - 1 && l.to === n.key);
      const out = r.links.filter((l) => l.step === n.step && l.from === n.key);
      if (n.step > 0) expect(inn.reduce((s, l) => s + l.subjects, 0)).toBe(n.subjects);
      expect(out.reduce((s, l) => s + l.subjects, 0)).toBeLessThanOrEqual(n.subjects);
    }
  });
});

describe('flow x edge cases', () => {
  it('two steps, a flag with no = null (null is N, no missing node), SCREENED', () => {
    const r = ok(flow({ steps: ['ADSL.SEX', 'ADSL.DTHFL'] }, 'SCREENED'));
    // F: T01 T04 T05 T07 T10 (DTHFL Y: T04 T10); M: T02 T03 T06 T08 T09 (Y: T02).
    expect(nodes(r)).toEqual([
      [0, 'F', 5],
      [0, 'M', 5],
      [0, null, 0],
      [1, 'Y', 3],
      [1, 'N', 7],
    ]);
    expect(links(r)).toEqual([
      [0, 'F', 'Y', 2],
      [0, 'F', 'N', 3],
      [0, 'M', 'Y', 1],
      [0, 'M', 'N', 4],
    ]);
  });
  it('an empty group: nodes at 0, no link', () => {
    const r = ok({ ...flow(), group: { v: 1, population: 'ITT', where: { or: [] } } });
    expect(r.nodes.every((n) => n.subjects === 0)).toBe(true);
    expect(r.links).toEqual([]);
    expect(r.steps.map((s) => s.subjects)).toEqual([0, 0, 0]);
  });
  it('drop with a missing first step: the screen failures never enter', () => {
    const r = ok(flow({ missing: 'drop' }, 'SCREENED'));
    expect(r.group.count).toBe(10);
    expect(r.steps.map((s) => s.subjects)).toEqual([8, 6, 4]);
    const b = ok(flow({}, 'SCREENED'));
    expect(b.nodes.find((n) => n.step === 0 && n.key === null)!.subjects).toBe(2);
    expect(b.links.filter((l) => l.from === null && l.step === 0)).toEqual([
      { step: 0, from: null, to: null, subjects: 2 },
    ]);
  });
  it('the same field twice is allowed: a node flows only into itself', () => {
    const r = ok(flow({ steps: ['ADSL.SEX', 'ADSL.SEX'] }, 'SCREENED'));
    expect(links(r)).toEqual([
      [0, 'F', 'F', 5],
      [0, 'M', 'M', 5],
    ]);
  });
  it('ordinal and derived steps: DERIVED.BOR -> DERIVED.CBOR, five steps at most', () => {
    const r = ok(flow({ steps: ['DERIVED.BOR', 'DERIVED.CBOR'] }));
    // T01 PR -> SD; T02 PD -> PD; T03 - -> -; T04 SD -> SD; T05 CR -> CR; T06 NE -> NE;
    // T09 PR -> PR; T10 SD -> SD.
    expect(links(r)).toEqual([
      [0, 'CR', 'CR', 1],
      [0, 'PR', 'PR', 1],
      [0, 'PR', 'SD', 1],
      [0, 'SD', 'SD', 2],
      [0, 'PD', 'PD', 1],
      [0, 'NE', 'NE', 1],
      [0, null, null, 1],
    ]);
    expect(ok(flow({ steps: [...STEPS, 'ADSL.SEX', 'DERIVED.BOR'] })).steps).toHaveLength(5);
  });
});

describe('flow x errors', () => {
  const CASES: [string, unknown, { code: string; path: string }[]][] = [
    [
      'MISSING_KEY: steps',
      { ...flow(), steps: undefined },
      [{ code: 'MISSING_KEY', path: 'steps' }],
    ],
    ['DIM_COUNT: one step', flow({ steps: ['ADSL.SEX'] }), [{ code: 'DIM_COUNT', path: 'steps' }]],
    [
      'DIM_COUNT: six steps',
      flow({ steps: Array(6).fill('ADSL.SEX') }),
      [{ code: 'DIM_COUNT', path: 'steps' }],
    ],
    ['DIM_COUNT: not a list', flow({ steps: 'ADSL.SEX' }), [{ code: 'DIM_COUNT', path: 'steps' }]],
    [
      'VALUE_TYPE: a step that is not a string',
      flow({ steps: ['ADSL.SEX', { field: 'ADSL.SEX' }] }),
      [{ code: 'VALUE_TYPE', path: 'steps[1]' }],
    ],
    [
      'UNKNOWN_FIELD',
      flow({ steps: ['ADSL.SEX', 'ADSL.NOPE'] }),
      [{ code: 'UNKNOWN_FIELD', path: 'steps[1]' }],
    ],
    [
      'RECORD_FIELD: a record-level field',
      flow({ steps: ['ADSL.SEX', 'ADAE.AEDECOD'] }),
      [{ code: 'RECORD_FIELD', path: 'steps[1]' }],
    ],
    [
      'DIM_KIND: a number',
      flow({ steps: ['ADSL.AGE', 'ADSL.SEX'] }),
      [{ code: 'DIM_KIND', path: 'steps[0]' }],
    ],
    [
      'DIM_KIND: a date',
      flow({ steps: ['ADSL.SEX', 'ADSL.RANDDT'] }),
      [{ code: 'DIM_KIND', path: 'steps[1]' }],
    ],
    ['OPTION: missing', flow({ missing: 'skip' }), [{ code: 'OPTION', path: 'missing' }]],
    ['UNKNOWN_KEY: by on a flow', flow({ by: [] }), [{ code: 'UNKNOWN_KEY', path: 'by' }]],
  ];
  for (const [name, input, expected] of CASES)
    it(name, () => {
      const req = input as Record<string, unknown>;
      if (req['steps'] === undefined) delete req['steps'];
      const r = run(P, req);
      expect(r.ok ? [] : codes(r.errors)).toEqual(expected);
    });
});
