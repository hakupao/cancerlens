/**
 * Where each overview tile leads, with the tile's state: the Analysis page's address
 * (`analysis/address.ts` `writeState`, written here for the one key the overview sets so that the
 * first paint does not carry the field registry; a unit test keeps the two equal) and the anchor of the matching tile or section, or the Explore page.
 * The current group needs no parameter: it is the site's one group on every page. Pure.
 */
import type { PageKey } from '../shell/pages.ts';

export type HomeTile = 'readout' | 'km' | 'response' | 'flow' | 'ae' | 'baseline';
export type HomeEndpoint = 'PFS' | 'OS';

/** The page each tile opens. */
export const DEST: Record<HomeTile, PageKey> = {
  readout: 'analysis',
  km: 'analysis',
  response: 'analysis',
  flow: 'analysis',
  ae: 'analysis',
  baseline: 'explore',
};

/** The element the destination brings into view (an id on the Analysis page), or null. */
export const ANCHOR: Record<HomeTile, string | null> = {
  // the comparison of the arms: the hazard ratio, its interval and p, the medians
  readout: 'analysis-tte-title',
  km: 'analysis-km-title',
  // the response section: the objective response rate table and the response bar
  response: 'analysis-resp',
  flow: 'analysis-flow-title',
  ae: 'analysis-safety',
  baseline: null,
};

/** The address a tile's link opens (without the language prefix, which the link adds). The KM
 * tile carries its endpoint; the other tiles show the Analysis page's default view. */
export function homeHref(tile: HomeTile, ep: HomeEndpoint = 'PFS'): string {
  if (DEST[tile] === 'explore') return '/explore';
  const q = tile === 'km' && ep === 'OS' ? 'ep=OS' : '';
  return `/analysis${q ? `?${q}` : ''}${ANCHOR[tile] ? `#${ANCHOR[tile]}` : ''}`;
}

/** The texts of a tile, the same in its frame and in the drawn tile. */
export interface TileText {
  title: string;
  caption: string;
  method: string;
}
