/**
 * The cohort search page's views from its model (`engine/analysis/rwd-explore.ts`): the ECharts
 * options, the table views and the text summaries, in the language shown. Pure (unit-tested): no
 * DOM, no ECharts runtime. It computes nothing: every count is a field of the model, every share
 * is written by `format.ts` (`share`) with its denominator named in the table view.
 *
 * Every cancer keeps its colour (`CANCER_TOKEN`, as on the overview); stage and ECOG take the
 * ordered ramp (`ord-*`; ECOG 4 the neutral ramp with a texture, as the trial's), a value not
 * recorded `data-na`. The treatment-line flow is the charts' own Sankey builder (`build/flow.ts`).
 */
import { esc, fillStyle, joinList, labelColor, tipRow } from '../charts/build/common.ts';
import { FLOW_NODE_GAP, FLOW_RIGHT, flowBuild, type FlowTokenOf } from '../charts/build/flow.ts';
import { cell, type Ctx, type LegendItem, type TableModel } from '../charts/build/types.ts';
import { share } from '../charts/format.ts';
import type { Token } from '../charts/tokens.ts';
import { CANCERS, type Cancer } from '../../engine/analysis/rwd-overview.ts';
import {
  ECOGS,
  endKey,
  FLOW_ENDS,
  MARKERS,
  STAGES,
  type CancerCounts,
  type RwdExplore,
  type RwdFlow,
} from '../../engine/analysis/rwd-explore.ts';
import { CANCER_TOKEN, cancerName, type RwdT, type RwdView } from './overviewBuild.ts';

/** Field and value names of the cohort (`rwd.fields`, `rwd.values`), as `useRwdNames` gives. */
export interface RwdNames {
  field: (id: string) => string | null;
  value: (id: string, v: unknown) => string | null;
}

/** Heights of the charts (px). */
import { AGE_HEIGHT, FLOW_HEIGHT, MARKER_HEIGHT, RATE_HEIGHT, STACK_HEIGHT } from './reserves.ts';
export { AGE_HEIGHT, FLOW_HEIGHT, MARKER_HEIGHT, RATE_HEIGHT, STACK_HEIGHT };

const valueName = (names: RwdNames, id: string, v: unknown) => names.value(id, v) ?? String(v);

// ---------- age ----------

export function ageView(m: RwdExplore, t: RwdT, ctx: Ctx): RwdView {
  const f = ctx.labels.fmt;
  const bins = m.age.bins.map((b) =>
    b.lo === null
      ? t('explore.age.binFirst', { hi: b.hi! - 1 })
      : b.hi === null
        ? t('explore.age.binLast', { lo: b.lo })
        : t('explore.age.bin', { lo: b.lo, hi: b.hi - 1 }),
  );
  const totals = m.age.bins.map((_, i) => m.age.cancers.reduce((a, c) => a + c.counts[i]!, 0));
  const table: TableModel = {
    columns: [
      { label: t('explore.age.x'), numeric: false },
      { label: ctx.labels.t('total'), numeric: true },
      ...CANCERS.map((c) => ({ label: cancerName(t, c), numeric: true })),
    ],
    rows: bins.map((b, i) => ({
      head: b,
      cells: [
        cell(f.int(totals[i]!), totals[i]!),
        ...m.age.cancers.map((c) => cell(f.int(c.counts[i]!), c.counts[i]!)),
      ],
    })),
  };
  const summary = t('explore.age.summary', {
    list: joinList(
      m.age.cancers
        .filter((c) => c.n > 0)
        .map((c) => {
          const top = c.counts.indexOf(Math.max(...c.counts));
          return t('explore.age.item', {
            cancer: cancerName(t, c.cancer),
            n: f.int(c.n),
            bin: bins[top]!,
          });
        }),
      ctx,
    ),
  });
  const legend: LegendItem[] = CANCERS.map((c) => ({
    label: cancerName(t, c),
    token: CANCER_TOKEN[c],
  }));
  const option = {
    animation: false,
    grid: { left: 56, right: 16, top: 28, bottom: 52 },
    xAxis: {
      type: 'category',
      data: bins,
      name: t('explore.age.x'),
      nameLocation: 'middle',
      nameGap: 34,
      axisTick: { show: false },
      axisLabel: { hideOverlap: true },
    },
    yAxis: {
      type: 'value',
      name: t('explore.patients'),
      nameTextStyle: { align: 'left' },
      axisLabel: { formatter: (v: number) => f.int(v) },
    },
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'shadow' },
      formatter: (ps: { dataIndex: number }[]) => {
        const i = ps[0]?.dataIndex ?? 0;
        return `<div style="margin-bottom:4px">${esc(bins[i]!)}</div>${m.age.cancers
          .map((c) => tipRow(cancerName(t, c.cancer), f.int(c.counts[i]!)))
          .join('')}${tipRow(ctx.labels.t('total'), f.int(totals[i]!))}`;
      },
    },
    series: m.age.cancers.map((c) => ({
      type: 'bar',
      name: cancerName(t, c.cancer),
      stack: 'age',
      barMaxWidth: 36,
      emphasis: { disabled: true },
      itemStyle: fillStyle(CANCER_TOKEN[c.cancer], ctx),
      data: c.counts,
    })),
  };
  return { option, table, summary, legend };
}

// ---------- stage, ECOG: one bar per cancer, the shares of its patients ----------

interface Level {
  key: string;
  label: string;
  token: Token;
  pattern: number;
}

const STAGE_TOKEN: Record<string, Token> = { I: 'ord-1', II: 'ord-2', III: 'ord-3', IV: 'ord-4' };
const ECOG_TOKEN: Record<string, Token> = {
  '0': 'ord-1',
  '1': 'ord-2',
  '2': 'ord-3',
  '3': 'ord-4',
};

function levelsOf(kind: 'stage' | 'ecog', names: RwdNames, t: RwdT): Level[] {
  const id = kind === 'stage' ? 'ADSL.STAGEGR' : 'ADSL.ECOG';
  const list: readonly (string | number)[] = kind === 'stage' ? STAGES : ECOGS;
  const tokens = kind === 'stage' ? STAGE_TOKEN : ECOG_TOKEN;
  return [
    ...list.map((v) => ({
      key: String(v),
      label: valueName(names, id, v),
      // ECOG 4: the ramp has four steps; the neutral ramp with a texture (as the trial's)
      token: tokens[String(v)] ?? 'data-4',
      pattern: tokens[String(v)] ? 0 : 1,
    })),
    { key: 'missing', label: t('explore.notRecorded'), token: 'data-na', pattern: 0 },
  ];
}

export function stackView(
  kind: 'stage' | 'ecog',
  rows: readonly CancerCounts[],
  t: RwdT,
  names: RwdNames,
  ctx: Ctx,
): RwdView {
  const f = ctx.labels.fmt;
  const levels = levelsOf(kind, names, t);
  const counts = (c: CancerCounts) => [...c.counts, c.missing];
  const cancers = rows.map((c) => cancerName(t, c.cancer));
  const table: TableModel = {
    columns: [
      { label: t('survival.cancer'), numeric: false },
      { label: t('explore.patients'), numeric: true },
      ...levels.map((l) => ({ label: l.label, numeric: true })),
    ],
    rows: rows.map((c) => ({
      head: cancerName(t, c.cancer),
      cells: [
        cell(f.int(c.n), c.n),
        ...counts(c).map((n) => {
          const s = share(n, c.n);
          return { text: t('explore.nShare', { n: f.int(n), pct: f.pct(s) }), value: n, share: s };
        }),
      ],
    })),
  };
  const summary = t(`explore.${kind}.summary`, {
    list: joinList(
      rows
        .filter((c) => c.n > 0)
        .map((c) =>
          t('explore.levelsItem', {
            cancer: cancerName(t, c.cancer),
            levels: joinList(
              counts(c).map((n, i) =>
                t('explore.levelShare', { label: levels[i]!.label, pct: f.pct(share(n, c.n)) }),
              ),
              ctx,
            ),
          }),
        ),
      ctx,
    ),
  });
  const option = {
    animation: false,
    grid: { left: Math.max(96, ctx.labelWidth), right: 16, top: 8, bottom: 44 },
    xAxis: {
      type: 'value',
      max: 1,
      name: t('explore.shareOfCancer'),
      nameLocation: 'middle',
      nameGap: 28,
      axisLabel: { formatter: (v: number) => f.pct0(v), hideOverlap: true },
    },
    yAxis: { type: 'category', inverse: true, data: cancers, axisTick: { show: false } },
    tooltip: {
      trigger: 'item',
      formatter: (p: { dataIndex: number; seriesIndex: number }) => {
        const c = rows[p.dataIndex]!;
        const n = counts(c)[p.seriesIndex]!;
        return `<div style="margin-bottom:4px">${esc(cancers[p.dataIndex]!)} · ${esc(levels[p.seriesIndex]!.label)}</div>${tipRow(t('explore.patients'), f.int(n))}${tipRow(t('explore.share'), f.pct(share(n, c.n)))}`;
      },
    },
    series: levels.map((l, i) => ({
      type: 'bar',
      name: l.label,
      stack: kind,
      barMaxWidth: 24,
      emphasis: { disabled: true },
      itemStyle: fillStyle(l.token, ctx, l.pattern),
      // a cancer without patients in the group has no bar
      data: rows.map((c) => share(counts(c)[i]!, c.n) ?? 0),
    })),
  };
  const legend: LegendItem[] = levels.map((l) => ({
    label: l.label,
    token: l.token,
    ...(l.pattern ? { pattern: l.pattern } : {}),
  }));
  return { option, table, summary, legend };
}

// ---------- markers ----------

/** A marker row's name: the cancer and the marker (`Lung · EGFR`). */
export const markerName = (t: RwdT, key: string, cancer: Cancer) =>
  t('explore.markers.row', {
    cancer: cancerName(t, cancer),
    marker: t(`explore.markers.name.${key}`),
  });

export function markerView(m: RwdExplore, t: RwdT, names: RwdNames, ctx: Ctx): RwdView {
  const f = ctx.labels.fmt;
  // every marker of the cohort, in the same place in every group: a cancer without patients in
  // the group keeps its rows, empty
  const rows = MARKERS.map((def) => {
    const got = m.markers.find((x) => x.key === def.key);
    const results = def.values.map((value) => ({
      value,
      label: valueName(names, `ADSL.${def.variable}`, value),
      n: got?.results.find((r) => r.value === value)?.n ?? 0,
    }));
    return {
      def,
      name: markerName(t, def.key, def.cancer),
      n: got?.n ?? 0,
      tested: got?.tested ?? 0,
      notTested: got?.notTested ?? 0,
      results,
      missingLabel: def.tested ? t('explore.markers.notTested') : t('explore.notRecorded'),
    };
  });
  const most = Math.max(...rows.map((r) => r.results.length));
  const table: TableModel = {
    columns: [
      { label: t('explore.markers.marker'), numeric: false },
      { label: t('explore.markers.patients'), numeric: true },
      { label: t('explore.markers.tested'), numeric: true },
      { label: t('explore.markers.results'), numeric: false },
      { label: t('explore.markers.notTestedCol'), numeric: true },
    ],
    rows: rows.map((r) => ({
      head: r.name,
      cells: [
        cell(f.int(r.n), r.n),
        {
          text: t('explore.nShare', { n: f.int(r.tested), pct: f.pct(share(r.tested, r.n)) }),
          value: r.tested,
          share: share(r.tested, r.n),
        },
        cell(
          r.tested > 0
            ? joinList(
                r.results.map((x) =>
                  t('explore.markers.result', {
                    label: x.label,
                    n: f.int(x.n),
                    pct: f.pct(share(x.n, r.tested)),
                  }),
                ),
                ctx,
              )
            : '–',
        ),
        {
          text: t('explore.nShare', { n: f.int(r.notTested), pct: f.pct(share(r.notTested, r.n)) }),
          value: r.notTested,
          share: share(r.notTested, r.n),
        },
      ],
    })),
  };
  const summary = t('explore.markers.summary', {
    list: joinList(
      rows
        .filter((r) => r.n > 0)
        .map((r) =>
          t('explore.markers.item', {
            marker: r.name,
            pct: f.pct(share(r.tested, r.n)),
            results: joinList(
              r.results.map((x) =>
                t('explore.levelShare', { label: x.label, pct: f.pct(share(x.n, r.tested)) }),
              ),
              ctx,
            ),
          }),
        ),
      ctx,
    ),
  });
  // the results in the neutral ramp by their place, then "not tested" / "not recorded"
  const RAMP: Token[] = ['data-1', 'data-2', 'data-3', 'data-4'];
  const segments = [...Array.from({ length: most }, (_, i) => i), -1];
  const series = segments.map((i) => ({
    type: 'bar',
    stack: 'markers',
    barMaxWidth: 26,
    emphasis: { disabled: true },
    data: rows.map((r) => {
      const n = i < 0 ? r.notTested : (r.results[i]?.n ?? 0);
      const token: Token = i < 0 ? 'data-na' : RAMP[i % RAMP.length]!;
      const label = i < 0 ? r.missingLabel : (r.results[i]?.label ?? '');
      const s = share(n, r.n) ?? 0;
      return {
        value: s,
        itemStyle: fillStyle(token, ctx),
        label: {
          // a name inside its segment where it fits (never on a phone: the bars are short)
          show: !ctx.narrow && s >= 0.14,
          position: 'inside',
          color: labelColor(token, ctx),
          fontSize: 12,
          fontFamily: ctx.palette.font,
          formatter: () => label,
        },
        tip: `<div style="margin-bottom:4px">${esc(r.name)} · ${esc(label)}</div>${tipRow(t('explore.patients'), f.int(n))}${tipRow(t('explore.share'), f.pct(share(n, r.n)))}`,
      };
    }),
  }));
  const option = {
    animation: false,
    // on a phone the markers' names wrap in a narrower column
    grid: { left: ctx.narrow ? 118 : Math.max(150, ctx.labelWidth), right: 16, top: 8, bottom: 44 },
    xAxis: {
      type: 'value',
      max: 1,
      name: t('explore.shareOfCancer'),
      nameLocation: 'middle',
      nameGap: 28,
      axisLabel: { formatter: (v: number) => f.pct0(v), hideOverlap: true },
    },
    yAxis: {
      type: 'category',
      inverse: true,
      data: rows.map((r) => r.name),
      axisTick: { show: false },
      axisLabel: ctx.narrow ? { width: 108, overflow: 'break', lineHeight: 15 } : {},
    },
    tooltip: {
      trigger: 'item',
      formatter: (p: { data: { tip: string } }) => p.data.tip,
    },
    series,
  };
  const legend: LegendItem[] = [
    { label: t('explore.markers.legendResult'), token: 'data-2' },
    { label: t('explore.markers.legendMissing'), token: 'data-na' },
  ];
  return {
    option,
    table,
    summary,
    legend,
    notes: [t('explore.markers.note')],
  };
}

// ---------- testing rate by year ----------

export function rateView(m: RwdExplore, t: RwdT, ctx: Ctx, years: readonly number[]): RwdView {
  const f = ctx.labels.fmt;
  const SERIES = [
    { key: 'egfrAlk', cancer: 'NSCLC', dash: null },
    { key: 'pdl1', cancer: 'NSCLC', dash: [6, 4] },
    { key: 'receptor', cancer: 'BREAST', dash: null },
    { key: 'hrr', cancer: 'PROSTATE', dash: null },
  ] as const;
  const shown = SERIES.map((s) => ({
    ...s,
    name: t('explore.rate.series', {
      cancer: cancerName(t, s.cancer),
      test: t(`explore.rate.test.${s.key}`),
    }),
    years:
      m.rates.find((r) => r.key === s.key)?.years ??
      years.map((year) => ({ year, tested: 0, of: 0 })),
  }));
  const table: TableModel = {
    columns: [
      { label: t('explore.rate.test.label'), numeric: false },
      ...years.map((y) => ({ label: String(y), numeric: true })),
    ],
    rows: shown.map((s) => ({
      head: s.name,
      cells: s.years.map((y) => {
        const r = share(y.tested, y.of);
        return {
          text:
            y.of > 0
              ? t('explore.rate.cell', { pct: f.pct(r), n: f.int(y.tested), of: f.int(y.of) })
              : '–',
          value: y.tested,
          share: r,
        };
      }),
    })),
  };
  const summary = t('explore.rate.summary', {
    list: joinList(
      shown
        .filter((s) => s.years.some((y) => y.of > 0))
        .map((s) => {
          const with_ = s.years.filter((y) => y.of > 0);
          const a = with_[0]!;
          const b = with_[with_.length - 1]!;
          return t('explore.rate.item', {
            test: s.name,
            from: String(a.year),
            a: f.pct(share(a.tested, a.of)),
            to: String(b.year),
            b: f.pct(share(b.tested, b.of)),
          });
        }),
      ctx,
    ),
  });
  const option = {
    animation: false,
    grid: { left: 56, right: 24, top: 28, bottom: 48 },
    xAxis: {
      type: 'category',
      data: years.map(String),
      name: t('enrolment.x'),
      nameLocation: 'middle',
      nameGap: 32,
      boundaryGap: false,
      axisTick: { show: false },
    },
    yAxis: {
      type: 'value',
      min: 0,
      max: 1,
      name: t('explore.rate.y'),
      nameTextStyle: { align: 'left' },
      axisLabel: { formatter: (v: number) => f.pct0(v), hideOverlap: true },
    },
    tooltip: {
      trigger: 'item',
      formatter: (p: { seriesIndex: number; dataIndex: number }) => {
        const s = shown[p.seriesIndex]!;
        const y = s.years[p.dataIndex]!;
        return `<div style="margin-bottom:4px">${esc(s.name)} · ${y.year}</div>${tipRow(t('explore.rate.y'), f.pct(share(y.tested, y.of)))}${tipRow(t('explore.rate.of'), `${f.int(y.tested)} / ${f.int(y.of)}`)}`;
      },
    },
    series: shown.map((s) => ({
      type: 'line',
      name: s.name,
      symbol: 'circle',
      symbolSize: 7,
      emphasis: { disabled: true },
      lineStyle: { color: ctx.palette[CANCER_TOKEN[s.cancer]], width: 2, type: s.dash ?? 'solid' },
      itemStyle: { color: ctx.palette[CANCER_TOKEN[s.cancer]] },
      // a year without patients of that cancer in the group has no point
      data: s.years.map((y) => share(y.tested, y.of)),
    })),
  };
  const legend: LegendItem[] = shown.map((s) => ({
    label: s.name,
    token: CANCER_TOKEN[s.cancer],
    line: true,
    dash: s.dash ? [...s.dash] : null,
  }));
  return { option, table, summary, legend };
}

// ---------- treatment-line flow ----------

/** The labels of the flow: its steps and its nodes (regimen classes and ends). */
export function flowLabels(t: RwdT, classes: readonly string[]) {
  const node: Record<string, string> = {};
  for (const c of [...classes, 'UNCLASSIFIED']) node[c] = t(`regimen.${c}`);
  for (const e of FLOW_ENDS) node[endKey(e)] = t(`explore.flow.end.${e}`);
  return {
    fields: {
      LOT1: t('explore.flow.step.LOT1'),
      LOT2: t('explore.flow.step.LOT2'),
      LOT3: t('explore.flow.step.LOT3'),
      AFTER: t('explore.flow.step.AFTER'),
    },
    values: { LOT1: node, LOT2: node, LOT3: node, AFTER: node },
  };
}

/** The nodes' colours: regimen classes the cancer's colour (as on the overview); the ends neutral,
 * each its own step: a recorded death the darkest (ink), still followed without a next line and a
 * fourth line two steps of the neutral ramp, records that stopped the lightest ink (the missing
 * colour is too faint on the dark panel for a node). */
export const flowTokenOf =
  (cancer: Cancer): FlowTokenOf =>
  (_field, _step, key) => {
    if (key === endKey('DEATH')) return 'ink-2';
    if (key === endKey('RECORDS_END')) return 'ink-3';
    if (key === endKey('NO_NEXT')) return 'data-2';
    if (key === endKey('LINE4')) return 'data-3';
    return CANCER_TOKEN[cancer];
  };

/** The flow's node width and the sankey series' top and bottom margins (`build/flow.ts`). */
const FLOW_NODE_W = 10;
const FLOW_TOP = 28;
const FLOW_BOTTOM = 8;
/** A node's name takes this much height (14 px text and its padding). */
export const FLOW_LABEL_H = 22;

/**
 * The names a flow can show without one touching another: the node layout of ECharts' Sankey
 * with no layout iterations (as `build/flow.ts` draws it), recomputed here: one scale for every
 * column (the fullest column fills the height), nodes stacked from the top in their order with
 * `FLOW_NODE_GAP` between them, each name centred on its node. Down each column a name is shown
 * only when its centre is at least `FLOW_LABEL_H` below the last one shown; the others are named
 * on hover and in the table view. Every name is cut (an ellipsis) at the next column.
 */
export function flowLabelPlan(
  nodes: readonly { step: number; subjects: number }[],
  steps: number,
  width: number,
  height: number,
): { show: boolean[]; width: number[] } {
  const inner = height - FLOW_TOP - FLOW_BOTTOM;
  let ky = Infinity;
  for (let d = 0; d < steps; d++) {
    const col = nodes.filter((n) => n.step === d);
    const sum = col.reduce((a, n) => a + n.subjects, 0);
    if (sum > 0) ky = Math.min(ky, (inner - (col.length - 1) * FLOW_NODE_GAP) / sum);
  }
  const spacing = steps > 1 ? (width - FLOW_RIGHT - FLOW_NODE_W) / (steps - 1) : width;
  const show = nodes.map(() => false);
  const last = new Map<number, number>();
  const y = new Map<number, number>();
  nodes.forEach((n, i) => {
    const top = y.get(n.step) ?? FLOW_TOP;
    const h = n.subjects * ky;
    const centre = top + h / 2;
    y.set(n.step, top + h + FLOW_NODE_GAP);
    if (centre - (last.get(n.step) ?? -Infinity) >= FLOW_LABEL_H) {
      show[i] = true;
      last.set(n.step, centre);
    }
  });
  const widthOf = (step: number) =>
    Math.floor(step === steps - 1 ? FLOW_RIGHT - 16 : spacing - FLOW_NODE_W - 16);
  return { show, width: nodes.map((n) => widthOf(n.step)) };
}

export function flowView(
  f: RwdFlow,
  t: RwdT,
  ctx: Ctx,
  height = FLOW_HEIGHT,
): RwdView & { height: number } {
  const fm = ctx.labels.fmt;
  const built = flowBuild(f, ctx, flowTokenOf(f.cancer));
  const notes = [
    t('explore.flow.untreated', {
      n: fm.int(f.untreated),
      of: fm.int(f.patients),
      cancer: cancerName(t, f.cancer),
    }),
  ];
  const summary = t('explore.flow.summary', {
    cancer: cancerName(t, f.cancer),
    n: fm.int(f.group.count),
    untreated: fm.int(f.untreated),
  });
  if (built.state !== 'chart')
    return {
      option: null,
      table: built.table ?? { columns: [], rows: [] },
      summary,
      legend: [],
      notes,
      height: 0,
    };
  // the table view: every node and every link named with its step (a class can be a node of
  // lines 1, 2 and 3, so "A → B" alone would repeat), then the patients not drawn
  const step = (k: number) => ctx.labels.field(f.steps[k]?.field ?? '');
  const node = (k: number, key: string) =>
    `${step(k)} · ${ctx.labels.value(f.steps[k]?.field ?? '', key)}`;
  const table = {
    columns: [
      { label: '', numeric: false },
      { label: ctx.labels.t('patients'), numeric: true },
    ],
    rows: [
      ...f.nodes.map((n) => ({
        head: node(n.step, n.key),
        cells: [cell(fm.int(n.subjects), n.subjects)],
      })),
      ...f.links.map((l) => ({
        head: `${node(l.step, l.from)} → ${node(l.step + 1, l.to)}`,
        cells: [cell(fm.int(l.subjects), l.subjects)],
      })),
      { head: t('explore.flow.untreatedRow'), cells: [cell(fm.int(f.untreated), f.untreated)] },
    ],
  };
  // names that would touch are left to the hover and the table; every name stops before the
  // next column (only where the width is known: the page draws at its box's width)
  let option = built.option;
  if (ctx.width > 0) {
    const plan = flowLabelPlan(f.nodes, f.steps.length, ctx.width, height);
    const o = built.option as { series: { data: { label: Record<string, unknown> }[] }[] };
    const fmt = ctx.labels.fmt;
    option = {
      ...built.option,
      series: [
        {
          ...o.series[0],
          data: o.series[0]!.data.map((d, i) => ({
            ...d,
            label: {
              ...d.label,
              show: plan.show[i],
              // plain text, so that a long name is cut with an ellipsis at the width
              formatter: `${ctx.labels.value(f.steps[f.nodes[i]!.step]!.field, f.nodes[i]!.key)} ${fmt.int(f.nodes[i]!.subjects)}`,
              width: plan.width[i],
              overflow: 'truncate',
              color: ctx.palette['ink-1'],
              fontSize: 14,
              fontFamily: ctx.palette.font,
            },
          })),
        },
      ],
    };
  }
  return {
    option,
    table,
    summary,
    legend: [],
    notes,
    height: built.height,
  };
}
