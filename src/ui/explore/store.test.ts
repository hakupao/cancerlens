import { describe, expect, it } from 'vitest';
import { useGroup } from '../data/group';
import { fromGroup } from './draft.ts';
import { applyDraft, useExplore } from './store';

/**
 * Apply and the line of a condition just removed (Step 21 B2, re-review L2): an Apply that the
 * site takes ends the line (its Undo would no longer undo the last edit); one refused keeps it.
 */
const SEX = { v: 1, population: 'ITT', where: { field: 'ADSL.SEX', op: 'in', value: ['F'] } };
const draft = fromGroup(SEX as never);
const removed = { block: 'b', at: 0, height: 40, key: 'k', before: draft };

describe('Apply and the removed line', () => {
  it('a refused Apply keeps the line', () => {
    const setGroup = useGroup.getState().setGroup;
    useGroup.setState({ setGroup: () => false });
    try {
      useExplore.setState({ draft, removed });
      expect(applyDraft()).toBe(false);
      expect(useExplore.getState().removed).toBe(removed);
    } finally {
      useGroup.setState({ setGroup });
    }
  });
  it('an Apply taken ends it', () => {
    useExplore.setState({ draft, removed });
    expect(applyDraft()).toBe(true);
    expect(useExplore.getState().removed).toBeNull();
  });
});
