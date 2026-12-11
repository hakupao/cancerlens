/**
 * The cohort's models of a selection (`data/rwd-select.ts`), each computed once per selection and
 * parameter: a page computes each once anyway, and the dashboard's cohort tiles, each a component
 * of its own, share them (two tiles of the overview count the group once).
 */
import type { RwdAnl } from '../../pipeline/rwd/analysis.ts';
import { explore, type RwdExplore } from '../../engine/analysis/rwd-explore.ts';
import { endpoints, type RwdEndpoints } from '../../engine/analysis/rwd-endpoints.ts';
import { overview, type RwdOverview } from '../../engine/analysis/rwd-overview.ts';
import type { RwdSelection } from '../data/rwd-select';

const cache = <T>() => new WeakMap<RwdSelection, Map<string, T>>();
function once<T>(c: WeakMap<RwdSelection, Map<string, T>>, s: RwdSelection, k: string, f: () => T) {
  let m = c.get(s);
  if (!m) c.set(s, (m = new Map()));
  if (!m.has(k)) m.set(k, f());
  return m.get(k)!;
}

const OVERVIEW = cache<RwdOverview>();
const EXPLORE = cache<RwdExplore>();
const ENDPOINTS = cache<RwdEndpoints>();

export const overviewOf = (anl: RwdAnl, s: RwdSelection) =>
  once(OVERVIEW, s, '', () => overview(anl, s.subjects));
export const exploreOf = (anl: RwdAnl, s: RwdSelection) =>
  once(EXPLORE, s, '', () => explore(anl, s.subjects));
export const endpointsOf = (anl: RwdAnl, s: RwdSelection, by: string | null) =>
  once(ENDPOINTS, s, by ?? '', () => endpoints(anl, s.subjects, by));
