'use client';

/**
 * The overview's chart tiles, loaded after the page's first paint (`HomePage.tsx`): the Analysis
 * page's own requests and `ViewTile`, with the overview's reserved heights and each tile's link
 * with its state. The adverse events run in the safety population of the current group's
 * conditions (D41 ①) and show the 8 most common event terms and grade ≥ 3 (D46). The baseline
 * tile is the Analysis page's Table 1 request, drawn as four small blocks of its total column,
 * with the age histogram of the Charts page's request.
 */
import { useTranslations } from 'next-intl';
import { useLayoutEffect, useMemo, useRef, type ReactNode } from 'react';
import { run, type AggregateResult } from '../../engine/aggregate/index.ts';
import type { Group } from '../../engine/query/index.ts';
import type { Table1CategoryRow, Table1Result } from '../../engine/analysis/index.ts';
import { aeTableModel, type AeExtra, type AeRow } from '../charts/build/ae';
import type { Ctx } from '../charts/build/types';
import { share } from '../charts/format';
import { KM_HEIGHT } from '../charts/layout';
import { ARM_STYLE, fixedToken, OUTLINED, type Token } from '../charts/tokens';
import { ArmMarker } from '../components/ArmMarker';
import { useGroup } from '../data/group';
import { useData } from '../data/store';
import {
  aeBody,
  aeMapBody,
  AGE_BINS,
  kmBody,
  RESPONSE,
  SUBSEQUENT,
  TABLE1,
} from '../pages/requests';
import { compose, useViews, type Body, type ViewDef } from '../views/registry';
import { ViewTile } from '../views/ViewTile';
import type { HomeEndpoint, TileText } from './links';
import { topTerms } from './aeTop';
import { HOME_RESERVE } from './reserve';

interface Props {
  text: TileText;
  href: string;
}

export function HomeKm({
  ep,
  text,
  href,
  controls,
}: Props & { ep: HomeEndpoint; controls: ReactNode }) {
  const body = useMemo(() => kmBody(ep), [ep]);
  const setOriginal = useViews((s) => s.setOriginal);
  const first = useRef(true);
  useLayoutEffect(() => {
    // the registry keeps the first original; the endpoint switch replaces it (and any edit)
    if (first.current) {
      first.current = false;
      return;
    }
    setOriginal('home-km', body);
  }, [body, setOriginal]);
  return (
    <ViewTile
      id="home-km"
      page="home"
      kind="km"
      dest="analysis"
      destHref={href}
      title={text.title}
      caption={text.caption}
      method={text.method}
      original={body}
      height={KM_HEIGHT}
      reserve={HOME_RESERVE.km}
      controls={controls}
    />
  );
}

export function HomeResponse({ text, href }: Props) {
  return (
    <ViewTile
      id="home-response"
      page="home"
      kind="response"
      dest="analysis"
      destHref={href}
      title={text.title}
      caption={text.caption}
      method={text.method}
      original={RESPONSE}
      height={140}
      reserve={HOME_RESERVE.response}
    />
  );
}

export function HomeFlow({ text, href }: Props) {
  return (
    <ViewTile
      id="home-flow"
      page="home"
      kind="flow"
      dest="analysis"
      destHref={href}
      title={text.title}
      caption={text.caption}
      method={text.method}
      original={SUBSEQUENT}
      height={420}
      reserve={HOME_RESERVE.flow}
    />
  );
}

const AE_TERMS = aeBody('term', false, false);
/** The further results of the Analysis page's AE table (`AeExtra`), run in the same group. */
const AE_EXTRA: Record<keyof AeExtra, Body> = {
  termG3: aeBody('term', true, false),
  group: aeBody('group', false, false),
  groupG3: aeBody('group', true, false),
  any: aeBody('any', false, false),
  anyG3: aeBody('any', true, false),
  map: aeMapBody(false),
};
const AE_RELATED = Object.values(AE_EXTRA);

/**
 * The most common adverse events: the Analysis page's AE table request (any grade, every event,
 * by event term and actual arm) in the safety population of the current group's conditions,
 * drawn as the share of each arm's patients for the 8 terms with the most patients in both
 * arms (`aeTop.ts`: the butterfly plot's order, ties in the dictionary's order), and one row of
 * patients with any event of grade 3 or higher. HTML bars: no chart runtime for this tile.
 */
export function HomeAe({
  text,
  href,
  viewAs,
}: Props & { viewAs: { chart: string; table: string } }) {
  const current = useGroup((s) => s.group);
  const prepared = useData((s) => s.prepared);
  const scope = useMemo<ViewDef['scope']>(
    () => ({ group: { ...current, population: 'SAF' } as Group, kind: 'safety' }),
    [current],
  );
  const extra = useMemo(() => {
    if (!prepared || !scope) return null;
    const out: Partial<AeExtra> = {};
    for (const [k, b] of Object.entries(AE_EXTRA)) {
      const r = run(prepared, compose(b, scope.group));
      if (!r.ok || r.type !== 'aggregate') return null;
      out[k as keyof AeExtra] = r as AggregateResult;
    }
    return out as AeExtra;
  }, [prepared, scope]);
  const draw = useMemo(() => ({ ae: extra ? { body: AE_TERMS, extra } : null }), [extra]);
  return (
    <ViewTile
      id="home-ae"
      page="home"
      kind="aetable"
      dest="analysis"
      destHref={href}
      title={text.title}
      caption={text.caption}
      method={text.method}
      original={AE_TERMS}
      scope={scope}
      related={AE_RELATED}
      draw={draw}
      viewAs={viewAs}
      reserve={HOME_RESERVE.ae}
      render={(r, ctx) =>
        r.type === 'aggregate' && extra ? (
          <CommonAe result={r as AggregateResult} extra={extra} ctx={ctx} />
        ) : null
      }
    />
  );
}

/** The top terms as pairs of per-arm share bars, then grade ≥ 3, then the bars' 0–100% scale. */
function CommonAe({ result, extra, ctx }: { result: AggregateResult; extra: AeExtra; ctx: Ctx }) {
  const t = useTranslations('home.ae');
  const f = ctx.labels.fmt;
  const m = aeTableModel(result, extra, ctx);
  const byKey = new Map(m.groups.flatMap((g) => g.terms).map((r) => [r.key, r]));
  const rows = topTerms(result)
    .map((k) => byKey.get(k))
    .filter((r): r is AeRow => !!r);
  const bars = (row: AeRow, g3: boolean) =>
    m.arms.map((a, i) => {
      const c = (g3 ? row.g3 : row.all)[i]!;
      const token = ARM_STYLE[a.key]?.token ?? 'data-2';
      const pct = f.pct(c.share);
      return (
        <span
          key={a.key}
          className="cl-aec__bar"
          data-testid="aec-bar"
          data-arm={a.key}
          data-share={c.share ?? undefined}
          aria-label={t('share', { arm: a.label, pct })}
          role="img"
        >
          <span className="cl-aec__track">
            <span
              className="cl-aec__fill"
              style={{
                width: `${((c.share ?? 0) * 100).toFixed(3)}%`,
                background: `var(--cl-${token})`,
              }}
            />
          </span>
          {/* the arm's shape (square: KVR-3318, triangle: control) beside its value: the arm
              is not told by colour alone */}
          <span className="cl-aec__v" aria-hidden="true" data-testid="aec-mark">
            <ArmMarker style={ARM_STYLE[a.key]} />
            {pct}
          </span>
        </span>
      );
    });
  return (
    <div className="cl-aec" data-testid="ae-common">
      {/* the arms' legend: each arm's shape and colour (also with one arm only) */}
      <ul className="cl-legend" aria-hidden="true" data-testid="aec-legend">
        {m.arms.map((a) => (
          <li key={a.key}>
            <ArmMarker style={ARM_STYLE[a.key]} />
            {a.label}
          </li>
        ))}
      </ul>
      <ul className="cl-aec__list" data-testid="aec-list">
        {rows.map((row) => (
          <li key={row.key} className="cl-aec__row" data-testid="aec-row" data-key={row.key}>
            <span className="cl-aec__name">{row.label}</span>
            <span className="cl-aec__bars">{bars(row, false)}</span>
          </li>
        ))}
      </ul>
      <div className="cl-aec__row cl-aec__row--g3" data-testid="aec-g3">
        <span className="cl-aec__name">{t('g3')}</span>
        <span className="cl-aec__bars">{bars(m.any, true)}</span>
      </div>
      {/* the bars' scale, under the tracks: 0 to 100% of each arm's patients */}
      <div className="cl-aec__row" aria-hidden="true" data-testid="aec-scale">
        <span />
        <span className="cl-aec__bar">
          <span className="cl-aec__scale">
            {[0, 0.25, 0.5, 0.75, 1].map((v) => (
              <span key={v} style={{ left: `${v * 100}%` }}>
                {f.pct0(v)}
              </span>
            ))}
          </span>
        </span>
      </div>
    </div>
  );
}

const AGE_RELATED: Body[] = [AGE_BINS];

export function HomeBaseline({
  text,
  href,
  viewAs,
}: Props & { viewAs: { chart: string; table: string } }) {
  const group = useGroup((s) => s.group);
  const prepared = useData((s) => s.prepared);
  const ages = useMemo(() => {
    if (!prepared) return null;
    const r = run(prepared, compose(AGE_BINS, group));
    return r.ok && r.type === 'aggregate' ? (r as AggregateResult) : null;
  }, [prepared, group]);
  return (
    <ViewTile
      id="home-baseline"
      page="home"
      kind="table1"
      dest="explore"
      destHref={href}
      title={text.title}
      caption={text.caption}
      method={text.method}
      original={TABLE1}
      related={AGE_RELATED}
      viewAs={viewAs}
      reserve={HOME_RESERVE.baseline}
      render={(r, ctx) =>
        r.type === 'table1' ? <Baseline result={r as Table1Result} ages={ages} ctx={ctx} /> : null
      }
    />
  );
}

/** The four blocks of the baseline tile, from Table 1's total column. */
function Baseline({
  result,
  ages,
  ctx,
}: {
  result: Table1Result;
  ages: AggregateResult | null;
  ctx: Ctx;
}) {
  const t = useTranslations('home.baseline');
  const tv = useTranslations('views');
  const rowOf = (field: string) =>
    result.rows.find((r): r is Table1CategoryRow => r.field === field && r.kind !== 'number') ??
    null;
  const block = (title: string, testId: string, children: ReactNode) => (
    <div className="cl-base__cell" data-testid={testId}>
      <h3 className="cl-base__title">{title}</h3>
      {children}
    </div>
  );
  const tc = useTranslations('chart');
  return (
    <div className="cl-base" data-testid="baseline">
      <p
        className="cl-base__n"
        data-testid="base-total"
        data-value={result.group.count}
        data-population={result.group.population}
      >
        {t('n', {
          n: result.group.count,
          pop: tc(`populations.${result.group.population}`),
        })}
      </p>
      {block(
        t('site'),
        'base-site',
        <>
          <Split row={rowOf('ADSL.PRIMSIDE')} ctx={ctx} />
          <Bars row={rowOf('ADSL.PRIMSITE')} ctx={ctx} />
        </>,
      )}
      {block(
        t('markers'),
        'base-markers',
        <>
          <Split row={rowOf('ADSL.RASSTAT')} ctx={ctx} title />
          <Split row={rowOf('ADSL.BRAFSTAT')} ctx={ctx} title />
        </>,
      )}
      {block(
        t('stage'),
        'base-stage',
        <>
          <Split row={rowOf('ADSL.STAGEDX')} ctx={ctx} title />
          <Split row={rowOf('ADSL.ECOGBL')} ctx={ctx} title />
        </>,
      )}
      {block(tv('age.title'), 'base-age', <Hist result={ages} ctx={ctx} axis={t('ageAxis')} />)}
    </div>
  );
}

/** The levels with patients in the group (and the missing level when there are some). */
function levels(row: Table1CategoryRow, ctx: Ctx) {
  const out = row.levels
    .filter((l) => l.total > 0)
    .map((l) => ({
      key: String(l.key),
      label: ctx.labels.value(row.field, l.key),
      n: l.total,
      missing: false,
    }));
  if (row.missing.total > 0)
    out.push({
      key: '',
      label: ctx.labels.value(row.field, null),
      n: row.missing.total,
      missing: true,
    });
  return out;
}

const SHADES = ['data-1', 'data-3', 'data-2', 'data-4'];
/** A level's fill: the ordered ramp of stage and performance status (as in every chart, D71
 * B-1), the neutral shades in turn otherwise. */
const shade = (field: string, key: string, i: number) => {
  const own = key === '' ? null : fixedToken(field, key);
  return own?.startsWith('ord-') ? own : SHADES[i % SHADES.length]!;
};
/** A fill, outlined when it is too close to the panel to stand on its own (as in the charts). */
const fill = (token: string) => ({
  background: `var(--cl-${token})`,
  ...(OUTLINED.has(token as Token) ? { boxShadow: 'inset 0 0 0 1px var(--cl-line-input)' } : {}),
});

/** A 100% bar of a category's levels, and its legend with counts and shares (over the patients
 * with a value, as Table 1). */
function Split({ row, ctx, title }: { row: Table1CategoryRow | null; ctx: Ctx; title?: boolean }) {
  if (!row) return null;
  const f = ctx.labels.fmt;
  const ls = levels(row, ctx);
  const all = ls.reduce((a, l) => a + l.n, 0);
  return (
    <div className="cl-base__split" data-field={row.field}>
      {title ? (
        <p className="cl-base__sub">{ctx.labels.field(row.field, undefined, 'text')}</p>
      ) : null}
      <div className="cl-base__bar" aria-hidden="true">
        {ls.map((l, i) => (
          <span
            key={l.key}
            style={{
              width: `${((l.n / all) * 100).toFixed(3)}%`,
              ...fill(shade(row.field, l.key, i)),
            }}
          />
        ))}
      </div>
      <ul className="cl-base__legend">
        {ls.map((l, i) => (
          <li key={l.key} data-testid="base-level" data-field={row.field} data-key={l.key}>
            <span
              className="cl-base__swatch"
              style={fill(shade(row.field, l.key, i))}
              aria-hidden="true"
            />
            {l.label}{' '}
            <b data-testid="base-n" data-value={l.n}>
              {f.int(l.n)}
            </b>{' '}
            {/* a share is of the patients with a value (as Table 1): none for the missing */}
            {l.missing ? null : (
              <span className="cl-base__pct">({f.pct(share(l.n, row.nTotal))})</span>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** A bar per level, longest first in the dictionary's order. */
function Bars({ row, ctx }: { row: Table1CategoryRow | null; ctx: Ctx }) {
  if (!row) return null;
  const f = ctx.labels.fmt;
  const ls = levels(row, ctx);
  const max = Math.max(1, ...ls.map((l) => l.n));
  return (
    <ul className="cl-base__bars" data-field={row.field}>
      {ls.map((l) => (
        <li key={l.key} data-testid="base-level" data-field={row.field} data-key={l.key}>
          <span className="cl-base__name" title={l.label}>
            {l.label}
          </span>
          <span className="cl-base__track" aria-hidden="true">
            <span style={{ width: `${((l.n / max) * 100).toFixed(3)}%` }} />
          </span>
          <b data-testid="base-n" data-value={l.n}>
            {f.int(l.n)}
          </b>
        </li>
      ))}
    </ul>
  );
}

/** The age histogram: a column per 5-year bin with its count, the bins' lower edges under it. */
function Hist({ result, ctx, axis }: { result: AggregateResult | null; ctx: Ctx; axis: string }) {
  if (!result) return null;
  const f = ctx.labels.fmt;
  const dim = result.dims[0];
  if (!dim) return null;
  const counts = dim.buckets.map((b) => ({ b, n: b.subjects }));
  const max = Math.max(1, ...counts.map((c) => c.n));
  return (
    <figure className="cl-base__hist" data-testid="base-hist">
      <div className="cl-base__cols">
        {counts.map(({ b, n }) => (
          <div
            key={String(b.key)}
            className="cl-base__col"
            data-testid="base-bin"
            data-value={n}
            title={`${ctx.labels.value(dim.field, b.key, b)}: ${f.int(n)}`}
          >
            <span className="cl-base__count">{f.int(n)}</span>
            <span
              className="cl-base__colbar"
              style={{ height: `calc((100% - 16px) * ${(n / max).toFixed(4)})` }}
            />
          </div>
        ))}
      </div>
      <div className="cl-base__edges" aria-hidden="true">
        {counts.map(({ b }) => (
          <span key={String(b.key)}>{typeof b.min === 'number' ? f.edge(b.min) : ''}</span>
        ))}
      </div>
      <figcaption className="cl-base__axis">{axis}</figcaption>
    </figure>
  );
}
