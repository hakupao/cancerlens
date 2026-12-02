/**
 * The fixed views of the Analysis page as dashboard tiles (`FixedTile.tsx`): their requests, the
 * group they run in and their address on the Analysis page. Pure (no React), so the tile's
 * population is pinned by a unit test (`views.test.ts`).
 */
import type { Group } from '../../engine/query/index.ts';
import { DEFAULT_STATE, writeState } from '../analysis/address.ts';
import type { ViewRef } from '../builder/dashboard.ts';
import { aeBody, forestBody, kmBody, responseBody } from '../pages/requests.ts';
import type { Body, ViewDef } from '../views/registry.ts';

/** The Analysis page's address of a fixed view, with its parameters. */
export function analysisHref(tile: ViewRef) {
  const state = { ...DEFAULT_STATE };
  if (tile.view === 'km' || tile.view === 'forest') state.ep = tile.params.ep;
  if (tile.view === 'borbar') state.cbor = tile.params.cbor;
  if (tile.view === 'aebutterfly') state.aeG3 = tile.params.g3;
  const q = writeState(state);
  return q
    ? { pathname: '/analysis', query: Object.fromEntries(new URLSearchParams(q)) }
    : '/analysis';
}

/** The request of a fixed view (the analysis page's, `pages/requests.ts`). */
export function viewBody(tile: ViewRef): Body {
  switch (tile.view) {
    case 'km':
      return kmBody(tile.params.ep);
    case 'forest':
      return forestBody(tile.params.ep);
    case 'borbar':
      return responseBody(tile.params.cbor ? 'CBOR' : 'BOR');
    case 'aebutterfly':
      return aeBody('term', tile.params.g3, false);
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
