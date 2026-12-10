import { describe, expect, it } from 'vitest';
import { canonicalize, LIMITS, validate, type Group } from '../../engine/query/index.ts';
import {
  addNode,
  canAdd,
  canUnwrapExists,
  canWrap,
  fromCondition,
  fromGroup,
  indexDraft,
  newLeaf,
  newNode,
  opsFor,
  removeNode,
  setAtLeast,
  setConnective,
  setDataset,
  setField,
  setOp,
  setPopulation,
  setValue,
  toGroup,
  unwrapNode,
  wrapNot,
  type AddKind,
  type DNode,
  type Draft,
} from './draft.ts';
import { pickField, PICK_FIELDS } from './fields.ts';
import { newSeen, randomGroups } from './testGroups.ts';

const key = (g: unknown) => {
  const r = canonicalize(g);
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return r.key;
};
const codes = (g: unknown) => validate(g).map((e) => `${e.code} ${e.path}`);
const g = (where: unknown, population = 'ITT') => ({ v: 1, population, where }) as Group;

const SEX = { field: 'ADSL.SEX', op: 'in', value: ['F'] };
const AGE = { field: 'ADSL.AGE', op: 'between', value: { min: 60 } };
const ECOG = { field: 'ADSL.ECOGBL', op: 'in', value: [0, 1] };
const GRADE3 = {
  exists: 'ADAE',
  where: { field: 'ADAE.ATOXGRN', op: 'between', value: { min: 3 } },
};

/** The key of the node at a path. */
const at = (d: Draft, path: string) => indexDraft(d).keyOf.get(path)!;

describe('a valid group loaded into the draft and not edited stays the same group', () => {
  it('2,000 seeded random groups of every shape: same JSON, same canonical form', () => {
    const seen = newSeen();
    const groups = randomGroups(20261130, 2000, seen);
    for (const grp of groups) {
      expect(validate(grp)).toEqual([]);
      const back = toGroup(fromGroup(grp));
      expect(back).toEqual(grp);
      expect(key(back)).toBe(key(grp));
    }
    // the generator reaches every shape the protocol has
    expect([...seen.roots].sort()).toEqual(['and', 'exists', 'leaf', 'not', 'or']);
    const kindOps = PICK_FIELDS.flatMap((f) => opsFor(f).map((o) => `${f.kind}:${o}`));
    expect([...seen.kindOps].sort()).toEqual([...new Set(kindOps)].sort());
    expect([...seen.datasets].sort()).toEqual(['ADAE', 'ADGF', 'ADRS', 'ADTR', 'ADTTE']);
    expect([...seen.atLeast].sort()).toEqual(['absent', 'present']);
    expect(seen.nullFlags).toBeGreaterThan(50);
    expect(seen.open).toBeGreaterThan(50);
    expect(seen.oneEnded).toBeGreaterThan(50);
    // some groups reach the depth limit
    expect(groups.some((x) => indexDraft(fromGroup(x)).depth.size > 0 && deepest(x) === 12)).toBe(
      true,
    );
  });

  it('a group written by the data page (exists, a joined ADSL column) and the examples', () => {
    for (const grp of [
      g({
        and: [
          {
            exists: 'ADAE',
            where: { and: [{ field: 'ADAE.ATOXGRN', op: 'in', value: [3, 4, 5] }] },
          },
          SEX,
        ],
      }),
      g({
        or: [
          { field: 'ADSL.AGE', op: 'isMissing' },
          { and: [AGE, { field: 'ADSL.AGE', op: 'lt', value: 70 }] },
        ],
      }),
      g({ exists: 'ADTR', atLeast: 1, where: { and: [] } }),
      g({ not: { not: SEX } }, 'SCREENED'),
      g(SEX),
      g({ and: [] }),
      g({ or: [] }),
    ]) {
      expect(validate(grp)).toEqual([]);
      expect(toGroup(fromGroup(grp))).toEqual(grp);
    }
  });

  it('an explicit atLeast: 1 is kept as written', () => {
    const grp = g({ exists: 'ADAE', atLeast: 1, where: { and: [] } });
    expect(toGroup(fromGroup(grp))).toEqual(grp);
  });

  it('every node has its own key, and the keys are not written', () => {
    const d = fromGroup(g({ and: [SEX, SEX, { not: AGE }] }));
    const ix = indexDraft(d);
    expect(new Set(ix.pathOf.keys()).size).toBe(ix.size);
    expect(JSON.stringify(toGroup(d))).not.toMatch(/"key"/);
  });

  it('anything the builder does not know is kept verbatim (raw)', () => {
    const odd = { field: 'ADSL.SEX', op: 'in', value: ['F'], extra: 1 };
    const n = fromCondition(odd);
    expect(n.t).toBe('raw');
    const d: Draft = { v: 2, population: 'X', where: { key: 'r', t: 'raw', raw: odd } };
    expect(toGroup(d)).toEqual({ v: 2, population: 'X', where: odd });
  });
});

function deepest(grp: Group): number {
  const ix = indexDraft(fromGroup(grp));
  return Math.max(...ix.depth.values());
}

describe('edits', () => {
  const base = fromGroup(g({ and: [SEX, AGE, ECOG] }));

  it('remove the middle condition: the others keep their keys', () => {
    const keys = [0, 1, 2].map((i) => at(base, `where.and[${i}]`));
    const d = removeNode(base, keys[1]!);
    expect(toGroup(d)).toEqual(g({ and: [SEX, ECOG] }));
    expect([at(d, 'where.and[0]'), at(d, 'where.and[1]')]).toEqual([keys[0], keys[2]]);
    expect(validate(toGroup(d))).toEqual([]);
    // the input is left alone
    expect(toGroup(base)).toEqual(g({ and: [SEX, AGE, ECOG] }));
  });

  it('add a condition: incomplete until a field and a value are chosen', () => {
    const leaf = newLeaf();
    let d = addNode(base, base.where.key, leaf);
    expect(codes(toGroup(d))).toEqual(['NODE_SHAPE where.and[3]']);
    d = setField(d, leaf.key, 'ADSL.RASSTAT', pickField);
    expect(codes(toGroup(d))).toEqual(['EMPTY where.and[3].value']);
    d = setValue(d, leaf.key, ['MUTANT']);
    expect(validate(toGroup(d))).toEqual([]);
  });

  it('change the operator: in <-> notIn keeps the list; other operators start again', () => {
    const k = at(base, 'where.and[0]');
    let d = setOp(base, k, 'notIn');
    expect(toGroup(d)).toEqual(g({ and: [{ ...SEX, op: 'notIn' }, AGE, ECOG] }));
    d = setOp(d, k, 'isMissing');
    expect(toGroup(d)).toEqual(g({ and: [{ field: 'ADSL.SEX', op: 'isMissing' }, AGE, ECOG] }));
    d = setOp(d, k, 'in');
    expect(codes(toGroup(d))).toEqual(['EMPTY where.and[0].value']);
    const a = at(base, 'where.and[1]');
    d = setOp(base, a, 'lt');
    expect(codes(toGroup(d))).toEqual(['MISSING_KEY where.and[1].value']);
    d = setValue(d, a, 70);
    expect(validate(toGroup(d))).toEqual([]);
  });

  it('change a value: wrong values give the expected errors', () => {
    const a = at(base, 'where.and[1]');
    expect(codes(toGroup(setValue(base, a, { min: 70, max: 60 })))).toEqual([
      'RANGE_REVERSED where.and[1].value',
    ]);
    expect(codes(toGroup(setValue(base, a, { min: '6o' })))).toEqual([
      'VALUE_TYPE where.and[1].value.min',
    ]);
    expect(codes(toGroup(setValue(base, a, {})))).toEqual(['EMPTY where.and[1].value']);
  });

  it('switch and / or, change the population', () => {
    let d = setConnective(base, base.where.key, 'or');
    expect(toGroup(d)).toEqual(g({ or: [SEX, AGE, ECOG] }));
    d = setPopulation(d, 'SAF');
    expect(toGroup(d)).toEqual(g({ or: [SEX, AGE, ECOG] }, 'SAF'));
  });

  it('wrap in not and take it away again', () => {
    const k = at(base, 'where.and[0]');
    const d = wrapNot(base, k);
    expect(toGroup(d)).toEqual(g({ and: [{ not: SEX }, AGE, ECOG] }));
    const n = at(d, 'where.and[0]');
    const back = unwrapNode(d, n);
    expect(toGroup(back)).toEqual(toGroup(base));
    expect(at(back, 'where.and[0]')).toBe(k);
  });

  it('take an exists away: only when its condition uses no record field', () => {
    const rec = fromGroup(
      g({ and: [SEX, { exists: 'ADAE', where: { field: 'ADAE.ATOXGRN', op: 'in', value: [3] } }] }),
    );
    const ex = indexDraft(rec).node.get(at(rec, 'where.and[1]'))!;
    expect(canUnwrapExists(ex, pickField)).toBe(false);
    const empty = fromGroup(g({ exists: 'ADAE', where: { and: [] } }));
    expect(canUnwrapExists(empty.where, pickField)).toBe(true);
    expect(toGroup(unwrapNode(empty, empty.where.key))).toEqual(g({ and: [] }));
  });

  it('change an exists dataset: fields of the old one must be chosen again', () => {
    const d0 = fromGroup(g(GRADE3));
    const d = setDataset(d0, d0.where.key, 'ADRS', pickField);
    expect(codes(toGroup(d))).toEqual(['NODE_SHAPE where.where']);
    expect(validate(toGroup(setDataset(d0, d0.where.key, 'ADAE', pickField)))).toEqual([]);
  });

  it('atLeast: a count out of range is the expected error', () => {
    const d0 = fromGroup(g(GRADE3));
    expect(codes(toGroup(setAtLeast(d0, d0.where.key, 0)))).toEqual(['AT_LEAST where.atLeast']);
    expect(codes(toGroup(setAtLeast(d0, d0.where.key, 'x')))).toEqual(['AT_LEAST where.atLeast']);
    expect(validate(toGroup(setAtLeast(d0, d0.where.key, 2)))).toEqual([]);
  });

  it('removing the only condition of a not or an exists removes it; the root becomes and []', () => {
    const d0 = fromGroup(g({ and: [{ not: SEX }, GRADE3] }));
    const d1 = removeNode(d0, at(d0, 'where.and[0].not'));
    expect(toGroup(d1)).toEqual(g({ and: [GRADE3] }));
    const d2 = removeNode(d1, at(d1, 'where.and[0].where'));
    expect(toGroup(d2)).toEqual(g({ and: [] }));
    const leafRoot = fromGroup(g(SEX));
    expect(toGroup(removeNode(leafRoot, leafRoot.where.key))).toEqual(g({ and: [] }));
  });

  it('adding to a root that is not a block puts both in an and', () => {
    const d0 = fromGroup(g(SEX));
    const d = addNode(d0, d0.where.key, fromCondition(AGE));
    expect(toGroup(d)).toEqual(g({ and: [SEX, AGE] }));
  });

  it('the four add buttons, inside a block and on a field', () => {
    let d = fromGroup(g({ and: [] }));
    for (const kind of ['leaf', 'block', 'not', 'exists'] as AddKind[])
      d = addNode(d, d.where.key, newNode(kind, 'ADRS'));
    expect(toGroup(d)).toEqual(
      g({ and: [{}, { and: [] }, { not: {} }, { exists: 'ADRS', where: { and: [] } }] }),
    );
    expect(codes(toGroup(d))).toEqual(['NODE_SHAPE where.and[0]', 'NODE_SHAPE where.and[2].not']);
  });

  it('a field change starts the operator and value again, for each kind', () => {
    const empty = fromGroup(g({ and: [] }));
    const fresh = newLeaf();
    const d0 = addNode(empty, empty.where.key, fresh);
    const k = fresh.key;
    for (const f of PICK_FIELDS.filter((x) => x.table === null)) {
      const d = setField(d0, k, f.id, pickField);
      const leaf = indexDraft(d).node.get(k) as Extract<DNode, { t: 'leaf' }>;
      expect(leaf.op).toBe(opsFor(f)[0]);
      const errs = validate(toGroup(d)).map((e) => e.code);
      // a flag starts as "yes" (complete); the others wait for a value
      if (f.kind === 'flag') expect(errs).toEqual([]);
      else expect(errs).toEqual(['EMPTY']);
    }
  });

  it('a flag that writes "no" as null has no missing-value test', () => {
    expect(opsFor(pickField('ADSL.DTHFL')!)).toEqual(['is']);
    expect(opsFor(pickField('ADSL.ITTFL')!)).toEqual(['is', 'isMissing', 'notMissing']);
  });
});

describe('limits: offered exactly when the engine accepts the result', () => {
  const chain = (levels: number): unknown =>
    levels <= 1 ? { and: [] } : { and: [chain(levels - 1)] };
  /** The innermost block of a chain. */
  const innermost = (d: Draft) => {
    const ix = indexDraft(d);
    let best = d.where.key;
    for (const [k, depth] of ix.depth) if (depth > ix.depth.get(best)!) best = k;
    return best;
  };
  const limitErrors = (x: unknown) =>
    validate(x).filter((e) => e.code === 'TOO_DEEP' || e.code === 'TOO_LARGE');

  for (const levels of [9, 10, 11, 12])
    for (const kind of ['leaf', 'block', 'not', 'exists'] as AddKind[])
      it(`depth: add a ${kind} under a block at depth ${levels}`, () => {
        const d = fromGroup(g(chain(levels)));
        const parent = innermost(d);
        const blocked = canAdd(d, indexDraft(d), parent, kind);
        const next = toGroup(addNode(d, parent, newNode(kind)));
        expect(blocked === null).toBe(limitErrors(next).length === 0);
        expect(blocked === 'depth').toBe(limitErrors(next).some((e) => e.code === 'TOO_DEEP'));
      });

  it('depth: wrapping moves the whole subtree down', () => {
    for (const levels of [10, 11, 12]) {
      const d = fromGroup(g(chain(levels)));
      const k = at(d, 'where.and[0]');
      const blocked = canWrap(indexDraft(d), k);
      const next = toGroup(wrapNot(d, k));
      expect(blocked === null).toBe(limitErrors(next).length === 0);
    }
  });

  it('depth: adding to a root that is not a block moves everything down', () => {
    let not: unknown = SEX;
    for (let i = 0; i < 11; i++) not = { not: not };
    const d = fromGroup(g(not));
    expect(Math.max(...indexDraft(d).depth.values())).toBe(12);
    expect(canAdd(d, indexDraft(d), d.where.key, 'leaf')).toBe('depth');
    expect(limitErrors(toGroup(addNode(d, d.where.key, newLeaf())))[0]?.code).toBe('TOO_DEEP');
  });

  for (const n of [497, 498, 499])
    for (const kind of ['leaf', 'not'] as AddKind[])
      it(`nodes: ${n} nodes, add a ${kind}`, () => {
        const d = fromGroup(g({ and: Array.from({ length: n - 1 }, () => SEX) }));
        expect(indexDraft(d).size).toBe(n);
        const blocked = canAdd(d, indexDraft(d), d.where.key, kind);
        const next = toGroup(addNode(d, d.where.key, newNode(kind)));
        expect(blocked === null).toBe(limitErrors(next).length === 0);
        if (blocked) expect(blocked).toBe('nodes');
      });

  it('nodes: wrapping adds one', () => {
    for (const n of [499, 500]) {
      const d = fromGroup(g({ and: Array.from({ length: n - 1 }, () => SEX) }));
      const blocked = canWrap(indexDraft(d), at(d, 'where.and[0]'));
      const next = toGroup(wrapNot(d, at(d, 'where.and[0]')));
      expect(blocked === null).toBe(limitErrors(next).length === 0);
    }
  });

  it('the limits are the engine limits', () => {
    expect(LIMITS.depth).toBe(12);
    expect(LIMITS.nodes).toBe(500);
  });
});
