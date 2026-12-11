/**
 * The fixed views as dashboard tiles (`FixedTile.tsx`): their requests, the group they run in and
 * their address on the page they come from. Pure (no React), so the tile's population is pinned
 * by a unit test (`views.test.ts`).
 */
import type { Group } from '../../engine/query/index.ts';
import { DEFAULT_STATE, writeState, type AnalysisState } from '../analysis/address.ts';
import { configOf, writeParams } from '../builder/config.ts';
import { EXAMPLES, type CohortRef, type CohortView, type ViewRef } from '../builder/dashboard.ts';
import {
  aeBody,
  forestBody,
  kmBody,
  RESPONSE,
  responseBody,
  SUBSEQUENT,
  tteBody,
} from '../pages/requests.ts';
import type { Body, ViewDef } from '../views/registry.ts';

/** The tile on the Analysis page that shows a view (its anchor is `<id>-title`). */
export const ANALYSIS_TILE: Record<Exclude<ViewRef['view'], 'age' | 'enrolment'>, string> = {
  km: 'analysis-km',
  tte: 'analysis-tte',
  forest: 'analysis-forest',
  response: 'analysis-response',
  borbar: 'analysis-borbar',
  flow: 'analysis-flow',
  aebutterfly: 'analysis-aebutterfly',
  cif: 'analysis-cif',
  cutpoint: 'analysis-cutpoint',
  oncoprint: 'analysis-oncoprint',
  lollipop: 'analysis-lollipop',
};

/** The address of a fixed view on its own page, with its parameters: the Charts page's chart, or
 * the Analysis page's view (at its tile). */
export function viewHref(tile: ViewRef) {
  if (tile.view === 'age' || tile.view === 'enrolment') {
    const ex = EXAMPLES[tile.view];
    const c = configOf(ex.body, ex.draw);
    const q = c ? writeParams(c) : '';
    return q
      ? { pathname: '/charts', query: Object.fromEntries(new URLSearchParams(q)) }
      : '/charts';
  }
  const state: AnalysisState = { ...DEFAULT_STATE };
  const p = tile.params as Record<string, unknown>;
  if ('ep' in p) state.ep = p['ep'] as 'PFS' | 'OS';
  if (tile.view === 'borbar') state.cbor = tile.params.cbor;
  if (tile.view === 'aebutterfly') state.aeG3 = tile.params.g3;
  if (tile.view === 'cif') state.cif = tile.params.cif;
  if (tile.view === 'cutpoint') state.cut = tile.params.cut;
  if (tile.view === 'lollipop') state.gene = tile.params.gene;
  const q = writeState(state);
  const hash = `${ANALYSIS_TILE[tile.view]}-title`;
  return q
    ? { pathname: '/analysis', query: Object.fromEntries(new URLSearchParams(q)), hash }
    : { pathname: '/analysis', hash };
}

/** The request of a fixed view (its page's, `pages/requests.ts`), or null for a view drawn from
 * the data in the browser (competing risks, the cut-point, the OncoPrint, the lollipop plot). */
export function viewBody(tile: ViewRef): Body | null {
  switch (tile.view) {
    case 'age':
    case 'enrolment':
      return EXAMPLES[tile.view].body;
    case 'km':
      return kmBody(tile.params.ep);
    case 'tte':
      return tteBody(tile.params.ep);
    case 'forest':
      return forestBody(tile.params.ep);
    case 'response':
      return RESPONSE;
    case 'borbar':
      return responseBody(tile.params.cbor ? 'CBOR' : 'BOR');
    case 'flow':
      return SUBSEQUENT;
    case 'aebutterfly':
      return aeBody('term', tile.params.g3, false);
    default:
      return null;
  }
}

/** The group a fixed view runs in, when it is not the current group: the butterfly plot runs in
 * the safety population (treated patients, by the treatment received) under the current group's
 * conditions, whatever the group's own population, as on the analysis page (D41 ①). */
export function viewScope(tile: ViewRef, current: Group): ViewDef['scope'] {
  return tile.view === 'aebutterfly'
    ? { group: { ...current, population: 'SAF' } as Group, kind: 'safety' }
    : null;
}

/** The any-grade term table the butterfly plot chooses its common terms from. */
export const ANY_TERMS = aeBody('term', false, false);

/** The cohort's page and tile that show a cohort view (Step 44b; the tile's anchor is
 * `<id>-title`). */
export const COHORT_TILE: Record<
  CohortView,
  { page: 'rwd' | 'rwdExplore' | 'rwdEndpoints'; tile: string }
> = {
  rwSurvival: { page: 'rwd', tile: 'rwd-km' },
  rwCancers: { page: 'rwd', tile: 'rwd-composition' },
  rwYears: { page: 'rwd', tile: 'rwd-enrolment' },
  rwCompleteness: { page: 'rwd', tile: 'rwd-completeness' },
  rwAge: { page: 'rwdExplore', tile: 'rwdx-age' },
  rwStage: { page: 'rwdExplore', tile: 'rwdx-stage' },
  rwEcog: { page: 'rwdExplore', tile: 'rwdx-ecog' },
  rwMarkers: { page: 'rwdExplore', tile: 'rwdx-markers' },
  rwTesting: { page: 'rwdExplore', tile: 'rwdx-rate' },
  rwFlow: { page: 'rwdExplore', tile: 'rwdx-flow' },
  rwKm: { page: 'rwdEndpoints', tile: 'rwde-rwos' },
  rwCif: { page: 'rwdEndpoints', tile: 'rwde-cif' },
};
const COHORT_PATH = { rwd: '/rwd', rwdExplore: '/rwd/explore', rwdEndpoints: '/rwd/endpoints' };

/** The address of a cohort view on its page, at its tile. The cohort's pages keep no choice in
 * their address (the flow's cancer, the endpoints' split and event): the page opens as it
 * always does. */
export function cohortHref(tile: CohortRef) {
  const at = COHORT_TILE[tile.view];
  const hash =
    tile.view === 'rwKm' && tile.params.ep === 'rwttnt' ? 'rwde-rwttnt-title' : `${at.tile}-title`;
  return { pathname: COHORT_PATH[at.page], hash };
}
