import { describe, expect, it } from 'vitest';
import { validate, type Group } from '../../engine/query/index.ts';
import { fieldsOf, placement, topConditions, withCondition, withoutCondition } from './edit.ts';

const g = (where: unknown) => ({ v: 1, population: 'ITT', where }) as Group;
const AGE_60 = {
  and: [
    { field: 'ADSL.AGE', op: 'between', value: { min: 60 } },
    { field: 'ADSL.AGE', op: 'lt', value: 70 },
  ],
};
const AGE_40 = {
  and: [
    { field: 'ADSL.AGE', op: 'between', value: { min: 40 } },
    { field: 'ADSL.AGE', op: 'lt', value: 50 },
  ],
};
const ECOG = { and: [{ field: 'ADSL.ECOGBL', op: 'in', value: [0, 1] }] };
const SEX = { field: 'ADSL.SEX', op: 'in', value: ['F'] };
const GRADE = {
  and: [{ exists: 'ADAE', where: { and: [{ field: 'ADAE.ATOXGRN', op: 'in', value: [3] }] } }],
};

describe('fields of a condition', () => {
  it('every leaf, through and, or, not and exists', () => {
    expect([...fieldsOf({ not: { or: [SEX, ECOG] } })].sort()).toEqual(['ADSL.ECOGBL', 'ADSL.SEX']);
    expect([...fieldsOf(GRADE)]).toEqual(['ADAE.ATOXGRN']);
    expect(fieldsOf({ and: [] }).size).toBe(0);
  });
});

describe('where a new condition goes', () => {
  it('no condition on the field: appended', () => {
    expect(placement(g({ and: [SEX] }), 'ADSL.AGE')).toEqual({
      mode: 'append',
      constrained: false,
    });
  });
  it('exactly one own condition: replaced (a leaf, an and of its leaves, an exists, a not)', () => {
    expect(placement(g({ and: [SEX, AGE_60] }), 'ADSL.AGE')).toEqual({
      mode: 'replace',
      index: 1,
    });
    expect(placement(g({ and: [SEX, AGE_60] }), 'ADSL.SEX')).toEqual({
      mode: 'replace',
      index: 0,
    });
    expect(placement(g({ and: [GRADE, SEX] }), 'ADAE.ATOXGRN')).toEqual({
      mode: 'replace',
      index: 0,
    });
    expect(placement(g({ and: [{ not: SEX }] }), 'ADSL.SEX')).toEqual({
      mode: 'replace',
      index: 0,
    });
  });
  it('two own conditions, or the field also deeper in another: appended, constrained', () => {
    expect(placement(g({ and: [AGE_60, AGE_40] }), 'ADSL.AGE')).toEqual({
      mode: 'append',
      constrained: true,
    });
    expect(placement(g({ and: [AGE_60, { or: [SEX, AGE_40] }] }), 'ADSL.AGE')).toEqual({
      mode: 'append',
      constrained: true,
    });
    expect(placement(g({ and: [{ or: [SEX, AGE_40] }] }), 'ADSL.AGE')).toEqual({
      mode: 'append',
      constrained: true,
    });
  });
  it('a group whose where is not an and: appended; constrained when it uses the field', () => {
    expect(placement(g(SEX), 'ADSL.SEX')).toEqual({ mode: 'append', constrained: true });
    expect(placement(g(SEX), 'ADSL.AGE')).toEqual({ mode: 'append', constrained: false });
  });
});

describe('apply, replace, remove', () => {
  it('appended to the top-level and, never nested', () => {
    const a = withCondition(g({ and: [SEX] }), AGE_60, { mode: 'append', constrained: false });
    expect(a.where).toEqual({ and: [SEX, AGE_60] });
    const b = withCondition(a, ECOG, { mode: 'append', constrained: false });
    expect(b.where).toEqual({ and: [SEX, AGE_60, ECOG] });
    expect(validate(b)).toEqual([]);
  });
  it('another where becomes { and: [where, condition] }', () => {
    const a = withCondition(g(SEX), AGE_60, { mode: 'append', constrained: false });
    expect(a.where).toEqual({ and: [SEX, AGE_60] });
    expect(validate(a)).toEqual([]);
  });
  it('replaced in place', () => {
    const base = g({ and: [SEX, AGE_60, ECOG] });
    const r = withCondition(base, AGE_40, placement(base, 'ADSL.AGE'));
    expect(r.where).toEqual({ and: [SEX, AGE_40, ECOG] });
    expect(validate(r)).toEqual([]);
    // the input is left alone
    expect(base.where).toEqual({ and: [SEX, AGE_60, ECOG] });
  });
  it('removed: the last one leaves { and: [] }', () => {
    const base = g({ and: [SEX, AGE_60] });
    const one = withoutCondition(base, 0);
    expect(one.where).toEqual({ and: [AGE_60] });
    const none = withoutCondition(one, 0);
    expect(none.where).toEqual({ and: [] });
    expect(validate(none)).toEqual([]);
    expect(withoutCondition(g(SEX), 0)).toEqual(g(SEX));
    expect(withoutCondition(base, 5)).toEqual(base);
  });
  it('top-level conditions', () => {
    expect(topConditions(g({ and: [SEX] }))).toEqual([SEX]);
    expect(topConditions(g(SEX))).toBeNull();
  });
});
