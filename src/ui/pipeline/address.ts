/**
 * The pipeline page's state in the address: `layer` (cdash / sdtm / adam), the layer whose
 * specification and conformance results are shown. No parameter is the first layer, CDASH. A
 * value that cannot be read (another case, empty, unknown, repeated with a bad first value)
 * falls back to the default; the address is left as written. The dataset picked inside a layer,
 * the search text and the dirty-data demonstration are not in the address. Pure: no DOM.
 */
export type LayerId = 'cdash' | 'sdtm' | 'adam';
export const LAYER_IDS: readonly LayerId[] = ['cdash', 'sdtm', 'adam'];
export const DEFAULT_LAYER: LayerId = 'cdash';
export const PARAM_KEYS = ['layer'] as const;

/** The layer of an address; `get` returns the first value of a repeated parameter. */
export function readLayer(q: URLSearchParams): LayerId {
  const v = q.get('layer');
  return (LAYER_IDS as readonly (string | null)[]).includes(v) ? (v as LayerId) : DEFAULT_LAYER;
}

/** The address parameters of a layer (the default left out). */
export const writeLayer = (layer: LayerId): string =>
  layer === DEFAULT_LAYER ? '' : `layer=${layer}`;

/** The address after choosing `layer`, other parameters kept; null when that layer is the one
 * shown (a click on it adds no history entry, and a bad value it fell back from stays). */
export function nextAddress(pathname: string, search: string, layer: LayerId): string | null {
  const q = new URLSearchParams(search);
  if (readLayer(q) === layer) return null;
  for (const k of PARAM_KEYS) q.delete(k);
  for (const [k, v] of new URLSearchParams(writeLayer(layer))) q.append(k, v);
  const str = q.toString();
  return `${pathname}${str ? `?${str}` : ''}`;
}
