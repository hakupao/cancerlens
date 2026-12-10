/**
 * flow result -> Sankey. Nodes in the protocol's order (no layout iterations, so the order is
 * kept), only nodes and links with subjects. Arm nodes and the links leaving them take the arm's
 * colour; later links are neutral. Every count is the result's.
 */
import type { FlowResult, Key } from '../../../engine/aggregate/index.ts';
import { sankeyColumn } from '../layout.ts';
import { armStyleOf, type Token } from '../tokens.ts';
import { esc, tipRow, tokenOf } from './common.ts';
import { cell, type Built, type Ctx, type TableModel } from './types.ts';

export const FLOW_RIGHT = 230;
const NODE_WIDTH = 10;
/** Gap between nodes: more than a label's line height, so labels of tiny nodes never overlap. */
export const FLOW_NODE_GAP = 20;
const LINE_FIELDS = new Set(['ADSL.SUBL2C', 'ADSL.SUBL3C']);

export interface FlowNode {
  id: string;
  step: number;
  key: Key;
  label: string;
  token: Token;
  subjects: number;
}
export interface FlowModel {
  steps: { field: string; label: string; subjects: number }[];
  nodes: FlowNode[];
  links: { source: string; target: string; step: number; subjects: number; token: Token }[];
  groupCount: number;
}

const nodeId = (step: number, key: Key) => `${step}:${JSON.stringify(key)}`;

function nodeToken(field: string, step: number, key: Key, index: number): Token {
  if (key === null) return 'data-na';
  if (step === 0) return armStyleOf(field, key)?.token ?? tokenOf(field, key, index);
  if (LINE_FIELDS.has(field)) return key === 'NONE' ? 'data-4' : 'data-2';
  return tokenOf(field, key, index);
}

/** What the builder reads of a `flow` result: the engine's, or the cohort's treatment-line flow
 * (`engine/analysis/rwd-explore.ts`, no population). */
export type FlowInput = Pick<FlowResult, 'steps' | 'nodes' | 'links'> & {
  group: { count: number };
};

/** A page's own colour for a node (the cohort's line flow); null: the default. */
export type FlowTokenOf = (field: string, step: number, key: Key) => Token | null;

export function flowModel(r: FlowInput, ctx: Ctx, tokenOf?: FlowTokenOf): FlowModel {
  const fieldOf = (step: number) => r.steps[step]?.field ?? '';
  const nodes = r.nodes.map((n, i): FlowNode => ({
    id: nodeId(n.step, n.key),
    step: n.step,
    key: n.key,
    label: ctx.labels.value(fieldOf(n.step), n.key),
    token:
      tokenOf?.(fieldOf(n.step), n.step, n.key) ?? nodeToken(fieldOf(n.step), n.step, n.key, i),
    subjects: n.subjects,
  }));
  const tokenById = new Map(nodes.map((n) => [n.id, n.token]));
  return {
    steps: r.steps.map((s) => ({
      field: s.field,
      label: ctx.labels.field(s.field),
      subjects: s.subjects,
    })),
    nodes,
    links: r.links.map((l) => ({
      source: nodeId(l.step, l.from),
      target: nodeId(l.step + 1, l.to),
      step: l.step,
      subjects: l.subjects,
      token: l.step === 0 ? (tokenById.get(nodeId(0, l.from)) ?? 'data-3') : 'data-3',
    })),
    groupCount: r.group.count,
  };
}

export function flowTable(m: FlowModel, ctx: Ctx): TableModel {
  const f = ctx.labels.fmt;
  const byId = new Map(m.nodes.map((n) => [n.id, n]));
  return {
    columns: [
      { label: '', numeric: false },
      { label: ctx.labels.t('patients'), numeric: true },
    ],
    rows: [
      ...m.nodes.map((n) => ({
        head: `${m.steps[n.step]?.label ?? ''} · ${n.label}`,
        cells: [cell(f.int(n.subjects), n.subjects)],
      })),
      ...m.links.map((l) => ({
        head: `${byId.get(l.source)?.label ?? ''} → ${byId.get(l.target)?.label ?? ''}`,
        cells: [cell(f.int(l.subjects), l.subjects)],
      })),
    ],
  };
}

/* On a page narrower than 768 px (`ctx.stack`) the flow is drawn as one two-column Sankey per pair
 * of adjacent steps, stacked, with wrapped labels: three columns and their labels do not fit. */
/** Narrow layout: the second column's place (share of the width) and the gap between nodes (two
 * lines of a wrapped label). */
const NARROW_SPLIT = 0.55;
const NARROW_GAP = 44;
const NARROW_LINE = 18;

/** A node's tooltip; a missing value after the first step says what it means. */
function nodeTip(n: FlowNode, field: string, ctx: Ctx): string {
  const t = ctx.labels.t;
  const f = ctx.labels.fmt;
  const note =
    n.key === null && LINE_FIELDS.has(field)
      ? `<div style="margin-top:4px;max-width:260px;white-space:normal">${esc(t('flowMissing'))}</div>`
      : '';
  return `${esc(n.label)}${tipRow(t('patients'), f.int(n.subjects))}${note}`;
}

/** A link's opacity: the arms' first step a little stronger than the later ones; in the dark
 * theme higher than in the light one, where the hues on the dark panel read much weaker (D71
 * C-7). */
export const linkOpacity = (step: number, dark: boolean) =>
  step === 0 ? (dark ? 0.5 : 0.3) : dark ? 0.4 : 0.28;

function flowNarrow(m: FlowModel, ctx: Ctx, table: TableModel, summary: string): Built {
  const p = ctx.palette;
  const f = ctx.labels.fmt;
  const t = ctx.labels.t;
  const dark = ctx.mode === 'dark';
  const w = ctx.width;
  const col = Math.floor(w * NARROW_SPLIT);
  const shown = m.nodes.filter((n) => n.subjects > 0);
  const byId = new Map(m.nodes.map((n) => [n.id, n]));
  const graphic: Record<string, unknown>[] = [];
  const series: Record<string, unknown>[] = [];
  let top = 0;
  for (let i = 0; i + 1 < m.steps.length; i++) {
    const left = shown.filter((n) => n.step === i);
    const right = shown.filter((n) => n.step === i + 1);
    const rows = Math.max(left.length, right.length);
    const height = Math.max(160, rows * (NARROW_GAP + 24));
    for (const [k, x] of [
      [i, 0],
      [i + 1, col],
    ] as const)
      graphic.push({
        type: 'text',
        left: x,
        top: top + 3,
        style: { text: m.steps[k]!.label, fill: p['ink-2'], font: `400 14px ${p.font}` },
      });
    const label = (width: number) => ({
      position: 'right',
      width,
      overflow: 'break',
      lineHeight: NARROW_LINE,
      color: p['ink-1'],
      fontFamily: p.font,
      fontSize: 14,
      backgroundColor: p['surface-panel'],
      padding: [1, 3],
      borderRadius: 2,
    });
    series.push({
      type: 'sankey',
      left: 0,
      right: w - col - NODE_WIDTH,
      top: top + 44,
      height,
      nodeWidth: NODE_WIDTH,
      nodeGap: NARROW_GAP,
      layoutIterations: 0,
      draggable: false,
      emphasis: { focus: 'adjacency' },
      lineStyle: { curveness: 0.5 },
      data: [...left, ...right].map((n) => ({
        name: n.id,
        depth: n.step - i,
        value: n.subjects,
        itemStyle: { color: p[n.token], borderWidth: 0 },
        label: {
          ...label(n.step === i ? col - NODE_WIDTH - 14 : w - col - NODE_WIDTH - 12),
          formatter: `${n.label} ${f.int(n.subjects)}`,
        },
        tip: nodeTip(n, m.steps[n.step]?.field ?? '', ctx),
      })),
      links: m.links
        .filter((l) => l.step === i && l.subjects > 0)
        .map((l) => ({
          source: l.source,
          target: l.target,
          value: l.subjects,
          lineStyle: {
            color: p[l.token],
            opacity: linkOpacity(l.step, dark),
          },
          tip: `${esc(byId.get(l.source)?.label ?? '')} → ${esc(byId.get(l.target)?.label ?? '')}${tipRow(
            t('patients'),
            f.int(l.subjects),
          )}`,
        })),
    });
    top += 44 + height + 32;
  }
  const option = {
    animation: false,
    tooltip: {
      trigger: 'item',
      confine: true,
      formatter: (q: { data: { tip: string } }) => q.data.tip,
    },
    graphic,
    series,
  };
  return { state: 'chart', option, table, summary, legend: [], height: top - 20 };
}

export function flowBuild(r: FlowInput, ctx: Ctx, tokenOf?: FlowTokenOf): Built {
  const m = flowModel(r, ctx, tokenOf);
  const table = flowTable(m, ctx);
  const f = ctx.labels.fmt;
  const t = ctx.labels.t;
  const summary = t('summary.flow', {
    steps: m.steps.map((s) => s.label).join(' → '),
    n: f.int(m.groupCount),
  });
  if (m.groupCount === 0) return { state: 'empty', reason: 'group', table, summary };
  if (ctx.stack && ctx.width > 0) return flowNarrow(m, ctx, table, summary);
  const p = ctx.palette;
  const dark = ctx.mode === 'dark';
  const nodes = m.nodes
    .filter((n) => n.subjects > 0)
    .map((n) => ({
      name: n.id,
      depth: n.step,
      value: n.subjects,
      itemStyle: { color: p[n.token], borderWidth: 0 },
      label: {
        formatter: `{n|${n.label.replace(/[{}|]/g, '')}} {v|${f.int(n.subjects)}}`,
        position: 'right',
        backgroundColor: p['surface-panel'],
        padding: [2, 4],
        borderRadius: 2,
      },
      tip: nodeTip(n, m.steps[n.step]?.field ?? '', ctx),
    }));
  const byId = new Map(m.nodes.map((n) => [n.id, n]));
  const links = m.links
    .filter((l) => l.subjects > 0)
    .map((l) => ({
      source: l.source,
      target: l.target,
      value: l.subjects,
      lineStyle: {
        color: p[l.token],
        opacity: linkOpacity(l.step, dark),
      },
      tip: `${esc(byId.get(l.source)?.label ?? '')} → ${esc(byId.get(l.target)?.label ?? '')}${tipRow(
        t('patients'),
        f.int(l.subjects),
      )}`,
    }));
  const columns =
    ctx.width > 0
      ? m.steps.map((s, i) => ({
          type: 'text',
          left: sankeyColumn(i, m.steps.length, ctx.width, FLOW_RIGHT, NODE_WIDTH),
          top: 0,
          style: { text: s.label, fill: p['ink-2'], font: `400 14px ${p.font}` },
        }))
      : [];
  const option = {
    animation: false,
    tooltip: { trigger: 'item', formatter: (q: { data: { tip: string } }) => q.data.tip },
    graphic: columns,
    series: [
      {
        type: 'sankey',
        left: 0,
        right: FLOW_RIGHT,
        top: 28,
        bottom: 8,
        nodeWidth: NODE_WIDTH,
        nodeGap: FLOW_NODE_GAP,
        layoutIterations: 0,
        draggable: false,
        emphasis: { focus: 'adjacency' },
        label: {
          color: p['ink-1'],
          fontFamily: p.font,
          fontSize: 14,
          rich: {
            n: { color: p['ink-1'], fontSize: 14, fontFamily: p.font },
            v: { color: p['ink-2'], fontSize: 14, fontFamily: p.font },
          },
        },
        lineStyle: { curveness: 0.5 },
        data: nodes,
        links,
      },
    ],
  };
  return { state: 'chart', option, table, summary, legend: [], height: 0 };
}
