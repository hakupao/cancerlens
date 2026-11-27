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

export function flowModel(r: FlowResult, ctx: Ctx): FlowModel {
  const fieldOf = (step: number) => r.steps[step]?.field ?? '';
  const nodes = r.nodes.map((n, i): FlowNode => ({
    id: nodeId(n.step, n.key),
    step: n.step,
    key: n.key,
    label: ctx.labels.value(fieldOf(n.step), n.key),
    token: nodeToken(fieldOf(n.step), n.step, n.key, i),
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

export function flowBuild(r: FlowResult, ctx: Ctx): Built {
  const m = flowModel(r, ctx);
  const table = flowTable(m, ctx);
  const f = ctx.labels.fmt;
  const t = ctx.labels.t;
  const summary = t('summary.flow', {
    steps: m.steps.map((s) => s.label).join(' → '),
    n: f.int(m.groupCount),
  });
  if (m.groupCount === 0) return { state: 'empty', reason: 'group', table, summary };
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
      tip: `${esc(n.label)}${tipRow(t('patients'), f.int(n.subjects))}`,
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
        opacity: l.step === 0 ? (dark ? 0.26 : 0.3) : dark ? 0.22 : 0.28,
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
