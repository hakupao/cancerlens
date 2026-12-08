/**
 * What a builder returns: one model of the result, turned into the chart option, the table view
 * and the text summary. All three are made from the same model in the same call, so the table
 * can never show other numbers than the chart.
 */
import type { Labels } from '../labels.ts';
import type { Palette, ThemeMode, Token } from '../tokens.ts';

export interface Ctx {
  palette: Palette;
  labels: Labels;
  mode: ThemeMode;
  /** Width of the chart area in px (0 when unknown, e.g. in tests). */
  width: number;
  /** Width of the label column on the left (KM risk table, forest), measured by the caller. */
  labelWidth: number;
  /** The page is narrower than 600 px (a phone): layouts that change there. */
  narrow?: boolean;
  /** The page is narrower than 768 px: the Sankey's stacked layout. */
  stack?: boolean;
  /** The page is narrower than 1024 px (a phone or a tablet): the butterfly plot's narrow layout. */
  tablet?: boolean;
  /** A record-level source counted in patients by two subject-level dimensions: the patients of
   * the group in each combination (the same `by` counted on ADSL; key: the cell key as JSON). */
  joint?: ReadonlyMap<string, number> | null;
}

export interface TableCell {
  text: string;
  /** The engine number behind the text (for tests and the e2e reconciliation); null for text. */
  value: number | null;
  /** An interval: the engine's two ends (null where an end is missing or not reached). */
  range?: [number | null, number | null];
  /** A share written next to the count (0..1, null when its denominator is 0). */
  share?: number | null;
}
export interface TableModel {
  columns: { label: string; numeric: boolean }[];
  rows: { head: string; cells: TableCell[] }[];
}

export interface LegendItem {
  label: string;
  token: Token;
  /** Line sample (arm curves) instead of a square swatch. */
  line?: boolean;
  dash?: number[] | null;
  hatch?: boolean;
  /** Texture over the colour (1..4), as on the chart. */
  pattern?: number;
  /** A dashed empty box: a category the request hides (it has no colour on the chart). */
  ghost?: boolean;
}

/** Why there is nothing to draw. */
export type EmptyReason = 'group' | 'nodata' | 'toomany' | 'summary' | 'overlap' | 'form';

export type Built =
  | {
      state: 'chart';
      option: Record<string, unknown>;
      table: TableModel;
      summary: string;
      legend: LegendItem[];
      /** Chart height in px wanted by this content (rows of a forest, ...); 0 = the default. */
      height: number;
      /** Two short notes under the axis, left and right (the forest plot's directions). */
      footer?: [string, string];
      /** Lines of text under the chart: the estimates a chart does not show as marks. */
      notes?: string[];
    }
  | { state: 'empty'; reason: EmptyReason; table: TableModel | null; summary: string }
  | { state: 'status'; text: string; table: TableModel | null; summary: string };

export const cell = (text: string, value: number | null = null): TableCell => ({ text, value });
export const rangeCell = (text: string, lo: number | null, hi: number | null): TableCell => ({
  text,
  value: null,
  range: [lo, hi],
});
