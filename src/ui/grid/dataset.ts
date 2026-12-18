/**
 * The tables of one data load: column metadata and the subject index of every table, built when
 * the data arrives (each table's rows are walked once). Two steps (Step 56b): with ADaM and the
 * summary of SDTM and CDASH (../data/summary.ts), every table's metadata and ADaM's indexes
 * (`buildGridBase`); once SDTM and CDASH are there, their indexes (`withLayers`). The metadata is
 * the same in both steps.
 */
import type { PipelineResult } from '../../pipeline/index.ts';
import type { LayerSummary, TrialData, TrialLayers } from '../data/protocol.ts';
import { columnsOf, summarize } from '../data/summary.ts';
import {
  ARM_STYLE,
  fixedToken,
  HATCHED,
  OUTLINED,
  type ArmStyle,
  type Token,
} from '../charts/tokens.ts';
import {
  buildTables,
  type ColumnSpecs,
  type LayerColumns,
  type LayerData,
  type LayerId,
  type Row,
  type Value,
  type TableMeta,
} from './columns.ts';
import { cdashSubjects, indexTable, usubjidOf, type TableIndex, type VisitOrder } from './model.ts';

export interface GridTable {
  meta: TableMeta;
  index: TableIndex;
}
export interface GridData {
  tables: GridTable[];
  byKey: Map<string, GridTable>;
  /** The colours of the cells: the site's one map (charts/tokens.ts) and the arm lookup (code
   * to arm) of the SDTM specification. They come with the tables, so the page's own code does
   * not share the colour module with the chart pages. */
  colours: Colours;
  /** CDASH records that the SDTM rule M-SV does not turn into a visit (spec/sdtm.json, SV
   * `skip`): a survival contact attempted but not reached. */
  svSkip: { form: string; where: Record<string, Value> }[];
  /** DM's subjects (USUBJID). */
  subjects: ReadonlySet<string>;
  /** Each visit name's visit number (SV): visit names sort by it in every layer. */
  visits: VisitOrder;
  /** Each table's number of records (`tableKey`), there before SDTM and CDASH are. */
  records: ReadonlyMap<string, number>;
  /** Whether SDTM and CDASH are indexed; until then their tables have empty indexes. */
  layers: boolean;
}

export interface Colours {
  arms: Record<string, string>;
  armStyle: Record<string, ArmStyle>;
  fixed: (field: string, key: unknown) => Token | null;
  hatched: ReadonlySet<Token>;
  outlined: ReadonlySet<Token>;
}

export const tableKey = (layer: LayerId, table: string) => `${layer}:${table}`;

export function layerData(data: PipelineResult): LayerData {
  return {
    cdash: data.cdash.forms as unknown as Record<string, Row[]>,
    sdtm: data.sdtm.domains as unknown as Record<string, Row[]>,
    adam: data.adam.datasets as unknown as Record<string, Row[]>,
  };
}

/** The columns of every table of the data. */
export const layerColumns = (data: LayerData): LayerColumns => ({
  cdash: columnsOf(data.cdash),
  sdtm: columnsOf(data.sdtm),
  adam: columnsOf(data.adam),
});

const NOTHING = indexTable([], usubjidOf);

/** Every table's metadata, and the indexes of ADaM's. */
export function buildGridBase(specs: ColumnSpecs, data: TrialData): GridData {
  const adam = data.adam.datasets as unknown as Record<string, Row[]>;
  const s: LayerSummary = data.summary;
  const tables = buildTables(specs, { ...s.columns, adam: columnsOf(adam) }).map((meta) => ({
    meta,
    index: meta.layer === 'adam' ? indexTable(adam[meta.table] ?? [], usubjidOf) : NOTHING,
  }));
  const records = new Map<string, number>();
  for (const l of ['cdash', 'sdtm'] as const)
    for (const [k, n] of Object.entries(s.records[l])) records.set(tableKey(l, k), n);
  for (const [k, rows] of Object.entries(adam)) records.set(tableKey('adam', k), rows.length);
  return {
    tables,
    byKey: new Map(tables.map((t) => [tableKey(t.meta.layer, t.meta.table), t])),
    colours: {
      arms: specs.sdtm.lookups['arm']?.map ?? {},
      armStyle: ARM_STYLE,
      fixed: fixedToken,
      hatched: HATCHED,
      outlined: OUTLINED,
    },
    svSkip: specs.sdtm.domains.find((d) => d.domain === 'SV')?.records?.skip ?? [],
    subjects: new Set(s.subjects),
    visits: new Map(s.visits),
    records,
    layers: false,
  };
}

/** The same tables with SDTM and CDASH indexed (ADaM's tables are kept as they are). */
export function withLayers(base: GridData, data: TrialLayers): GridData {
  const rows = {
    cdash: data.cdash.forms as unknown as Record<string, Row[]>,
    sdtm: data.sdtm.domains as unknown as Record<string, Row[]>,
  };
  const cdashKey = cdashSubjects(rows.sdtm['DM'] ?? []);
  const tables = base.tables.map((t) =>
    t.meta.layer === 'adam'
      ? t
      : {
          meta: t.meta,
          index: indexTable(
            rows[t.meta.layer][t.meta.table] ?? [],
            t.meta.layer === 'cdash' ? cdashKey : usubjidOf,
          ),
        },
  );
  return {
    ...base,
    tables,
    byKey: new Map(tables.map((t) => [tableKey(t.meta.layer, t.meta.table), t])),
    layers: true,
  };
}

/** Both steps at once, from the whole result. */
export function buildGridData(specs: ColumnSpecs, data: PipelineResult): GridData {
  return withLayers(buildGridBase(specs, { adam: data.adam, summary: summarize(data) }), data);
}
