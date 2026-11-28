/** The three layers and the table each opens on (no other dependency: the page shell reads it). */
export type LayerId = 'cdash' | 'sdtm' | 'adam';
export const LAYER_IDS: readonly LayerId[] = ['cdash', 'sdtm', 'adam'];
export const DEFAULT_TABLE: Record<LayerId, string> = { cdash: 'F01', sdtm: 'DM', adam: 'ADSL' };
