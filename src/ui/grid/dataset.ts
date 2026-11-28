/**
 * The tables of one data load: column metadata and the subject index of every table, built once
 * when the data arrives (each table's rows are walked once).
 */
import type { PipelineResult } from '../../pipeline/index.ts';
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
  type LayerData,
  type LayerId,
  type Row,
  type Value,
  type TableMeta,
} from './columns.ts';
import { cdashSubjects, indexTable, usubjidOf, type TableIndex } from './model.ts';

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

export function buildGridData(specs: ColumnSpecs, data: PipelineResult): GridData {
  const layers = layerData(data);
  const cdashKey = cdashSubjects(layers.sdtm['DM'] ?? []);
  const tables = buildTables(specs, layers).map((meta) => ({
    meta,
    index: indexTable(
      layers[meta.layer][meta.table] ?? [],
      meta.layer === 'cdash' ? cdashKey : usubjidOf,
    ),
  }));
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
  };
}
