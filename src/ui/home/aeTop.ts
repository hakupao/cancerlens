/**
 * The overview's adverse event terms (D46): the `AE_TOP` terms with the most patients in both
 * arms together, in the butterfly plot's order (`aeChoice`: most first, a tie in the dictionary's
 * order, so a tie at the last place keeps the term that comes first in the dictionary); a group
 * with fewer terms shows all of them. Pure; loaded with the chart code only.
 */
import type { AggregateResult } from '../../engine/aggregate/index.ts';
import { aeChoice } from '../charts/build/ae.ts';

export const AE_TOP = 8;

export const topTerms = (r: AggregateResult): string[] => aeChoice(r).all.slice(0, AE_TOP);
