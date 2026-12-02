/**
 * The preset dashboards (data only, read by `dashboard.ts`): the default one, shown to a reader
 * who has never changed the dashboard, and three others to start from. Each tile is a chart the
 * builder can make or a fixed view of the Analysis page (`dashboard.ts` checks them like stored
 * tiles, `dashboard.test.ts`), with its place on the grid (6 columns). Their names are in the dictionaries (`dashboard.presets.<id>`).
 * A change here changes what such a reader sees, so the version is part of the test's snapshot.
 */
import type { Body } from '../views/registry.ts';
import type { Draw } from './config.ts';

export const PRESETS_VERSION = 3;

export const PRESET_IDS = ['overview', 'patients', 'efficacy', 'safety'] as const;
export type PresetId = (typeof PRESET_IDS)[number];
export const DEFAULT_PRESET: PresetId = 'overview';

/** Its place: column, row, width in columns, height in rows. */
type At = [number, number, number, number];
export type PresetTile =
  | { id: string; kind: 'aggregate'; body: Body; draw: Draw; at: At }
  | { id: string; kind: 'view'; view: 'km' | 'forest'; params: { ep: 'PFS' | 'OS' }; at: At }
  | { id: string; kind: 'view'; view: 'borbar'; params: { cbor: boolean }; at: At }
  | { id: string; kind: 'view'; view: 'aebutterfly'; params: { g3: boolean }; at: At };

const ARM = { field: 'ADSL.TRT01P', missing: false };
const subjects = (by: unknown[], source = 'ADSL'): Body => ({
  v: 1,
  type: 'aggregate',
  source,
  by,
  metric: { count: 'subjects' },
});
const V = 'v' as const;

export const PRESETS: Record<PresetId, readonly PresetTile[]> = {
  // the trial at a glance: the primary endpoint's curves (D44 ②), then response, stage,
  // enrolment and the worst adverse event, by arm
  overview: [
    { id: 'overview-km-pfs', kind: 'view', view: 'km', params: { ep: 'PFS' }, at: [0, 0, 6, 14] },
    {
      id: 'overview-response',
      kind: 'aggregate',
      body: subjects([ARM, { field: 'DERIVED.BOR' }]),
      draw: { form: 'stacked100', orientation: V },
      at: [0, 14, 3, 11],
    },
    {
      id: 'overview-enrolment',
      kind: 'aggregate',
      body: subjects([{ field: 'ADSL.RANDDT', interval: 'quarter' }]),
      draw: { form: 'line', orientation: V },
      at: [3, 14, 3, 11],
    },
    {
      id: 'overview-stage',
      kind: 'aggregate',
      body: subjects([ARM, { field: 'ADSL.STAGEDX' }]),
      draw: { form: 'stacked', orientation: V },
      at: [0, 25, 3, 11],
    },
    {
      id: 'overview-aeworst',
      kind: 'aggregate',
      body: subjects([ARM, { field: 'DERIVED.AEWORST' }]),
      draw: { form: 'stacked100', orientation: V },
      at: [3, 25, 3, 11],
    },
  ],
  // who the patients are at baseline
  patients: [
    {
      id: 'patients-age',
      kind: 'aggregate',
      body: subjects([{ field: 'ADSL.AGE', bins: { width: 10 } }]),
      draw: { form: 'histogram', orientation: V },
      at: [0, 0, 3, 11],
    },
    {
      id: 'patients-sex',
      kind: 'aggregate',
      body: subjects([ARM, { field: 'ADSL.SEX' }]),
      draw: { form: 'grouped', orientation: V },
      at: [3, 0, 3, 11],
    },
    {
      id: 'patients-ecog',
      kind: 'aggregate',
      body: subjects([ARM, { field: 'ADSL.ECOGBL' }]),
      draw: { form: 'stacked100', orientation: V },
      at: [0, 11, 3, 11],
    },
    {
      id: 'patients-region',
      kind: 'aggregate',
      body: subjects([{ field: 'ADSL.REGION1' }]),
      draw: { form: 'pie', orientation: V },
      at: [3, 11, 3, 11],
    },
  ],
  // efficacy: the survival curves of both endpoints, the patients with a PFS event, best overall
  // response, and the subgroups of the primary endpoint
  efficacy: [
    { id: 'efficacy-km-pfs', kind: 'view', view: 'km', params: { ep: 'PFS' }, at: [0, 0, 6, 14] },
    {
      id: 'efficacy-borbar',
      kind: 'view',
      view: 'borbar',
      params: { cbor: false },
      at: [0, 14, 3, 11],
    },
    {
      id: 'efficacy-pfs-events',
      kind: 'aggregate',
      body: subjects([ARM, { field: 'DERIVED.PFSEVFL' }]),
      draw: { form: 'stacked100', orientation: V },
      at: [3, 14, 3, 11],
    },
    { id: 'efficacy-km-os', kind: 'view', view: 'km', params: { ep: 'OS' }, at: [0, 25, 6, 14] },
    {
      id: 'efficacy-forest',
      kind: 'view',
      view: 'forest',
      params: { ep: 'PFS' },
      at: [0, 39, 6, 26],
    },
  ],
  // safety: the butterfly plot of the common adverse events, body systems, grades and the worst
  // grade per patient
  safety: [
    {
      id: 'safety-butterfly',
      kind: 'view',
      view: 'aebutterfly',
      params: { g3: false },
      at: [0, 0, 6, 17],
    },
    {
      id: 'safety-bodsys',
      kind: 'aggregate',
      body: subjects([{ field: 'ADAE.AEBODSYS' }, ARM], 'ADAE'),
      draw: { form: 'grouped', orientation: 'h' },
      at: [0, 17, 6, 12],
    },
    {
      id: 'safety-grade',
      kind: 'aggregate',
      body: subjects([{ field: 'ADAE.ATOXGRN' }, ARM], 'ADAE'),
      draw: { form: 'grouped', orientation: V },
      at: [0, 29, 3, 11],
    },
    {
      id: 'safety-aeworst',
      kind: 'aggregate',
      body: subjects([ARM, { field: 'DERIVED.AEWORST' }]),
      draw: { form: 'stacked100', orientation: V },
      at: [3, 29, 3, 11],
    },
  ],
};
