/**
 * The tumour genomics tiles' table views, text summaries and the lollipop chart (pure, no DOM).
 * Every number is a count of `genomics.ts`; shares go through `share`. Loaded on demand with the
 * shaping (`GenomicsSection.tsx`), so the rest of the page does not carry it; the two runs are
 * timed (performance measures `cl-oncoprint`, `cl-lollipop`).
 *
 * The lollipop: one stick per codon with a change, as tall as the patients with a change there;
 * its head is the class of most of them, by colour and by shape (a circle for missense, a diamond
 * for truncating). The codons with the most patients carry their changes as a label
 * (`p.G12D/V/C/A`) unless a label already sits close by; the table view lists every change. By
 * arm, KVR-3318's sticks go up and control's down from the axis, on one scale.
 */
import { esc, joinList, tipRow } from '../charts/build/common.ts';
import { cell, type Ctx, type TableModel } from '../charts/build/types.ts';
import { share } from '../charts/format.ts';
import type { T } from '../charts/labels.ts';
import {
  CLASS_TOKEN,
  CLASSES,
  lollipopRun as runLolli,
  oncoRun as runOnco,
  type AltClass,
  type Gene,
  type LolliPos,
  type LolliRun,
  type OncoRun,
} from './genomics.ts';
import type { Row } from '../../pipeline/adam/types.ts';

/** The OncoPrint of the group, timed (performance measure `cl-oncoprint`). */
export function oncoRun(adgf: readonly Row[], subjects: ReadonlySet<string>): OncoRun {
  const start = performance.now();
  const r = runOnco(adgf, subjects);
  performance.measure('cl-oncoprint', { start, end: performance.now() });
  return r;
}

/** The lollipop of one gene for the group, timed (performance measure `cl-lollipop`). */
export function lollipopRun(
  adgf: readonly Row[],
  subjects: ReadonlySet<string>,
  gene: Gene,
): LolliRun {
  const start = performance.now();
  const r = runLolli(adgf, subjects, gene);
  performance.measure('cl-lollipop', { start, end: performance.now() });
  return r;
}

/** The lollipop's head of each class (amplifications have no codon). */
const CLASS_SYMBOL: Readonly<Record<AltClass, 'circle' | 'diamond'>> = {
  MISSENSE: 'circle',
  TRUNCATING: 'diamond',
  AMPLIFICATION: 'circle',
};

/** The OncoPrint's table view: per gene, the patients with any alteration, then per class that
 * some patient of the group has, each "n (%)" of its column's patients with panel results; per
 * arm with patients, then (with two) the total. `tg`: the `genomics` texts. */
export function oncoTable(run: OncoRun, ctx: Ctx, tg: T): TableModel {
  const f = ctx.labels.fmt;
  const armName = (key: string) => ctx.labels.value('ADSL.TRT01P', key);
  const cols = [
    ...run.arms.map((a) => ({ key: a.key as string | null, label: armName(a.key), n: a.n })),
    ...(run.arms.length > 1 ? [{ key: null, label: tg('total'), n: run.n }] : []),
  ];
  const nShare = (v: number, n: number) => {
    const s = share(v, n);
    return { ...cell(`${f.int(v)} (${f.pct(s)})`, v), share: s };
  };
  return {
    columns: [
      { label: tg('onco.colGene'), numeric: false },
      { label: tg('onco.colKind'), numeric: false },
      ...cols.map((c) => ({ label: tg('onco.colArm', { arm: c.label, n: c.n }), numeric: true })),
    ],
    rows: run.genes.flatMap((g) =>
      [null, ...CLASSES.filter((c) => g.byClass[c] > 0)].map((cls) => ({
        head: g.gene,
        cells: [
          cell(cls === null ? tg('onco.any') : tg(`class.${cls}`)),
          ...cols.map((c) => {
            const counts = c.key === null ? g : g.arms[c.key]!;
            return nShare(cls === null ? counts.altered : counts.byClass[cls], c.n);
          }),
        ],
      })),
    ),
  };
}

/** The OncoPrint in one sentence: per arm its patients and those with an alteration, then the
 * three genes most often altered. */
export function oncoSummary(run: OncoRun, ctx: Ctx, tg: T): string {
  const f = ctx.labels.fmt;
  const armName = (key: string) => ctx.labels.value('ADSL.TRT01P', key);
  const altered = (key: string) =>
    run.arms.find((a) => a.key === key)!.patients.filter((p) => p.cells.some((c) => c !== null))
      .length;
  return tg('onco.summary', {
    list: joinList(
      run.arms.map((a) =>
        tg('onco.summaryArm', { arm: armName(a.key), n: a.n, altered: altered(a.key) }),
      ),
      ctx,
    ),
    top: joinList(
      run.genes
        .filter((g) => g.altered > 0)
        .slice(0, 3)
        .map((g) => tg('onco.summaryGene', { gene: g.gene, pct: f.pct(share(g.altered, run.n)) })),
      ctx,
    ),
  });
}

export const LOLLI_HEIGHT = 300;
/** Codons labelled with their changes: the most patients first, at most this many, each with at
 * least half the patients of the tallest stick. */
const LABELS = 3;
/** A codon closer than this share of the protein to a labelled one is not labelled too (on a
 * phone, where the axis is a few hundred pixels wide, a quarter). */
export const LABEL_APART = 0.06;
export const LABEL_APART_NARROW = 0.25;

/** The codons labelled on the chart. */
export function labelled(run: LolliRun, apart = LABEL_APART): Set<number> {
  const out: LolliPos[] = [];
  const order = [...run.positions].sort((a, b) => b.n - a.n || a.pos - b.pos);
  const tallest = order[0]?.n ?? 0;
  for (const p of order) {
    if (out.length >= LABELS || p.n * 2 < tallest) break;
    if (out.some((q) => Math.abs(q.pos - p.pos) < apart * run.length)) continue;
    out.push(p);
  }
  return new Set(out.map((p) => p.pos));
}

/** A whole-number axis step and top for counts up to `max` (about three steps). */
export function countAxis(max: number): { max: number; interval: number } {
  const steps = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500];
  const interval = steps.find((s) => s * 3 >= max) ?? 1000;
  return { max: Math.max(interval, Math.ceil(max / interval) * interval), interval };
}

/** The x axis' ticks: whole steps of 1, 2 or 5 × 10ⁿ (about `count` of them) from 0, the last one
 * dropped when it is within 8% of the length, then the length itself. */
export function lengthTicks(length: number, count: number): number[] {
  const raw = length / count;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= raw) ?? 10 * pow;
  const out: number[] = [];
  for (let v = 0; v < length - 0.08 * length; v += step) out.push(v);
  return [...out, length];
}

export interface LolliBuilt {
  option: Record<string, unknown>;
  table: TableModel;
  summary: string;
}

/** The lollipop chart of a gene. `byArm`: KVR-3318 up, control down (with patients of both). */
export function lolliBuild(run: LolliRun, ctx: Ctx, tg: T, byArm: boolean): LolliBuilt {
  const f = ctx.labels.fmt;
  const p = ctx.palette;
  const armName = (key: string) => ctx.labels.value('ADSL.TRT01P', key);
  const split = byArm && run.arms.length === 2;
  const [up, down] = run.arms.map((a) => a.key);
  const tops = labelled(run, ctx.narrow ? LABEL_APART_NARROW : LABEL_APART);
  const most = Math.max(
    1,
    ...run.positions.map((x) => (split ? Math.max(x.arms[up!]!, x.arms[down!]!) : x.n)),
  );
  const axis = countAxis(most);
  const className = (c: AltClass) => tg(`class.${c}`);
  const ticks = lengthTicks(run.length, ctx.narrow ? 3 : 6);
  const tip = (x: LolliPos) =>
    `<div style="margin-bottom:4px">${esc(tg('lolli.codon', { pos: x.pos }))}</div>${x.changes
      .map((c) => tipRow(`${c.change} (${className(c.cls)})`, f.int(c.n)))
      .join('')}${run.arms
      .filter((a) => a.n > 0)
      .map((a) => tipRow(armName(a.key), f.int(x.arms[a.key]!)))
      .join('')}`;
  // one item per codon (and per direction by arm)
  const items = run.positions.flatMap((x) =>
    split
      ? [
          { x, v: x.arms[up!]!, dir: 1 },
          { x, v: x.arms[down!]!, dir: -1 },
        ].filter((i) => i.v > 0)
      : [{ x, v: x.n, dir: 1 }],
  );
  const labelOn = (i: (typeof items)[number]) =>
    tops.has(i.x.pos) && (!split || (i.dir === 1 ? i.v >= i.x.arms[down!]! : i.v > i.x.arms[up!]!));
  const option = {
    animation: false,
    grid: { left: 48, right: 24, top: 28, bottom: 44 },
    tooltip: {
      trigger: 'item',
      formatter: (q: { dataIndex: number }) => tip(items[q.dataIndex]!.x),
    },
    xAxis: {
      type: 'value',
      min: 0,
      max: run.length,
      name: tg('lolli.x', { len: f.int(run.length) }),
      nameLocation: 'middle',
      nameGap: 28,
      splitLine: { show: false },
      axisLine: { onZero: true },
      // whole steps and the protein's length, without a step crowding the end
      axisTick: { show: true, customValues: ticks },
      axisLabel: { customValues: ticks, formatter: (v: number) => f.int(v), hideOverlap: true },
    },
    yAxis: {
      type: 'value',
      min: split ? -axis.max : 0,
      max: axis.max,
      interval: axis.interval,
      name: split ? '' : tg('lolli.y'),
      nameTextStyle: { align: 'left' },
      axisLabel: { formatter: (v: number) => f.int(Math.abs(v)) },
    },
    series: [
      ...(split
        ? [
            {
              type: 'line',
              data: [],
              silent: true,
              markLine: {
                symbol: 'none',
                silent: true,
                label: { show: false },
                data: [{ yAxis: 0, lineStyle: { color: p['line-axis'], width: 1, type: 'solid' } }],
              },
            },
          ]
        : []),
      {
        type: 'custom',
        name: 'lollipop',
        data: items.map((i) => ({ value: [i.x.pos, i.v * i.dir] })),
        encode: { x: 0, y: 1, tooltip: [0, 1] },
        renderItem: (
          params: { dataIndex: number },
          api: { coord: (v: [number, number]) => [number, number] },
        ) => {
          const i = items[params.dataIndex]!;
          const [x, y0] = api.coord([i.x.pos, 0]);
          const [, y] = api.coord([i.x.pos, i.v * i.dir]);
          const cls = i.x.classes[0]!;
          const color = p[CLASS_TOKEN[cls]];
          const r = 5;
          const head =
            CLASS_SYMBOL[cls] === 'diamond'
              ? {
                  type: 'polygon',
                  shape: {
                    points: [
                      [x, y - r - 1],
                      [x + r + 1, y],
                      [x, y + r + 1],
                      [x - r - 1, y],
                    ],
                  },
                  style: { fill: color, stroke: p['surface-panel'], lineWidth: 1 },
                }
              : {
                  type: 'circle',
                  shape: { cx: x, cy: y, r },
                  style: { fill: color, stroke: p['surface-panel'], lineWidth: 1 },
                };
          return {
            type: 'group',
            $mergeChildren: false,
            children: [
              {
                type: 'line',
                shape: { x1: x, y1: y0, x2: x, y2: y },
                style: { stroke: p['ink-3'], lineWidth: 1.5 },
              },
              head,
              ...(labelOn(i)
                ? [
                    {
                      type: 'text',
                      style: {
                        text: i.x.label,
                        x,
                        y: i.dir === 1 ? y - r - 4 : y + r + 4,
                        align: 'center',
                        verticalAlign: i.dir === 1 ? 'bottom' : 'top',
                        fill: p['ink-1'],
                        fontSize: 12,
                        fontFamily: p.font,
                      },
                    },
                  ]
                : []),
            ],
          };
        },
        z: 3,
      },
    ],
  };
  return { option, table: lolliTable(run, ctx, tg), summary: lolliSummary(run, ctx, tg) };
}

/** The table view: every change of the gene, in protein order, with its class and its patients
 * per arm (and in total with two arms). */
export function lolliTable(run: LolliRun, ctx: Ctx, tg: T): TableModel {
  const f = ctx.labels.fmt;
  const armName = (key: string) => ctx.labels.value('ADSL.TRT01P', key);
  const two = run.arms.length > 1;
  return {
    columns: [
      { label: tg('lolli.colChange'), numeric: false },
      { label: tg('lolli.colPos'), numeric: true },
      { label: tg('lolli.colKind'), numeric: false },
      ...run.arms.map((a) => ({
        label: tg('lolli.colArm', { arm: armName(a.key) }),
        numeric: true,
      })),
      ...(two ? [{ label: tg('total'), numeric: true }] : []),
    ],
    rows: run.changes.map((c) => ({
      head: c.change,
      cells: [
        cell(f.int(c.pos), c.pos),
        cell(tg(`class.${c.cls}`)),
        ...run.arms.map((a) => cell(f.int(c.arms[a.key]!), c.arms[a.key]!)),
        ...(two ? [cell(f.int(c.n), c.n)] : []),
      ],
    })),
  };
}

/** The lollipop in one sentence: the gene, its patients with a change, the codons most often
 * changed. */
export function lolliSummary(run: LolliRun, ctx: Ctx, tg: T): string {
  const f = ctx.labels.fmt;
  const order = [...run.positions].sort((a, b) => b.n - a.n || a.pos - b.pos).slice(0, 3);
  return tg('lolli.summary', {
    gene: run.gene,
    altered: run.altered,
    n: run.n,
    pct: f.pct(share(run.altered, run.n)),
    top: joinList(
      order.map((x) => tg('lolli.summaryPos', { label: x.label, n: x.n })),
      ctx,
    ),
  });
}
