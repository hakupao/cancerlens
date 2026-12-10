'use client';

/**
 * A dashboard tile that shows a fixed view (`builder/dashboard.ts`), drawn for the current group
 * with its page's own requests, computation and rules, with its page's title, caption and method:
 *
 * - the Charts page's examples: the age histogram and the randomizations per month;
 * - the Analysis page: the KM curves by planned arm (PFS or OS), the comparison of the arms
 *   (stratified), the subgroup forest plot (empty levels hidden), best overall response, the
 *   response bar (unconfirmed or confirmed), subsequent therapy, the adverse event butterfly plot
 *   (any grade or grade 3 or higher, every event, the common terms) in the safety population of
 *   the current group (D41 ①), competing risks (progression or death of one cause), the ORV-BM1
 *   cut-point at one percentile, the OncoPrint and the lollipop plot of one gene. The last four
 *   are the Analysis page's own components (`CompetingSection`, `GenomicsSection`), one tile each.
 *
 * In plain words off, but for the forest plot's note, which points to the Analysis page for the
 * stratified comparison (there is no curve above it here, D53 ②). Left out on the dashboard: the
 * KM crosshair and risk-table mark, the confidence band of the KM curves, curves by another field,
 * the forest rows that pick a subgroup, the "every level" and "every term" switches,
 * treatment-related events only, the competing-risk and gene switches, the cut-point's slider and
 * the lollipop's split by arm; the link to the view's page opens it with all of them. The
 * Dashboard page only.
 */
import { useTranslations } from 'next-intl';
import { useMemo, type ReactNode } from 'react';
import { run, type AggregateResult } from '../../engine/aggregate/index.ts';
import type { ViewRef } from '../builder/dashboard.ts';
import { CompetingSection } from '../analysis/CompetingSection';
import { GenomicsSection } from '../analysis/GenomicsSection';
import { aeChoice } from '../charts/build/ae';
import { useGroup } from '../data/group';
import { useData } from '../data/store';
import { compose, type Body } from '../views/registry';
import { ViewTile, type Reserve } from '../views/ViewTile';
import { ANY_TERMS, viewBody, viewScope } from './views';

/** The title of a fixed view, as its page writes it. */
export function useViewTitle() {
  const t = useTranslations('views');
  const ta = useTranslations('analysis');
  const tco = useTranslations('competing');
  const tgn = useTranslations('genomics');
  return (tile: ViewRef): string => {
    switch (tile.view) {
      case 'age':
        return t('age.title');
      case 'enrolment':
        return t('enrolment.title');
      case 'km':
        return t(`km.${tile.params.ep === 'PFS' ? 'pfs' : 'os'}.title`);
      case 'tte':
        return t(`tte.${tile.params.ep === 'PFS' ? 'pfs' : 'os'}.title`);
      case 'forest':
        return t('forest.title', { param: ta(`ep.${tile.params.ep}`) });
      case 'response':
        return t('response.title');
      case 'borbar':
        return ta(`borbar.title.${tile.params.cbor ? 'cbor' : 'bor'}`);
      case 'flow':
        return t('flow.title');
      case 'aebutterfly':
        return ta(`ae.bfly.title.${tile.params.g3 ? 'allG3' : 'all'}`);
      case 'cif':
        return tco(`cif.title.${tile.params.cif}`);
      case 'cutpoint':
        return tco('cut.title');
      case 'oncoprint':
        return tgn('onco.title');
      case 'lollipop':
        return tgn('lolli.title', { gene: tile.params.gene });
    }
  };
}

/** The bin width of the first dimension of a request, or null. */
function binWidth(b: Body): number | null {
  const d = Array.isArray(b['by']) ? (b['by'] as { bins?: { width?: unknown } }[])[0] : undefined;
  return typeof d?.bins?.width === 'number' ? d.bins.width : null;
}

export function FixedTile({
  tile,
  height,
  actions,
  reserve,
}: {
  tile: ViewRef;
  /** The chart's height (the views drawn at their own height ignore it). */
  height: number;
  actions: ReactNode;
  /** The page's reserved height (the one column of a narrow page); none in a grid cell. */
  reserve?: Reserve;
}) {
  const t = useTranslations('views');
  const tc = useTranslations('chart');
  const ta = useTranslations('analysis');
  const title = useViewTitle()(tile);
  const body = useMemo(() => viewBody(tile), [tile]);
  const current = useGroup((s) => s.group);
  const prepared = useData((s) => s.prepared);
  // the butterfly plot: the safety population of the current group, and the common terms of the
  // any-grade table (as on the analysis page)
  const scope = useMemo(() => viewScope(tile, current), [tile, current]);
  const safety = scope?.group ?? current;
  const terms = useMemo(() => {
    if (tile.view !== 'aebutterfly' || !prepared) return null;
    const r = run(prepared, compose(ANY_TERMS, safety));
    if (!r.ok || r.type !== 'aggregate') return null;
    const c = aeChoice(r as AggregateResult);
    return { keys: c.common, of: c.all.length, every: false };
  }, [tile.view, prepared, safety]);
  const draw = useMemo(
    () =>
      tile.view === 'forest'
        ? { hideEmpty: true }
        : tile.view === 'aebutterfly'
          ? { terms }
          : tile.view === 'age'
            ? { form: 'histogram' as const }
            : tile.view === 'enrolment'
              ? { form: 'line' as const }
              : undefined,
    [tile.view, terms],
  );
  const related = useMemo(
    () => (tile.view === 'aebutterfly' && tile.params.g3 ? [ANY_TERMS] : undefined),
    [tile],
  );
  const id = `dash-${tile.id}`;
  const board = { id, reserve };
  switch (tile.view) {
    case 'cif':
      return (
        <CompetingSection
          only="cif"
          cif={tile.params.cif}
          cut={50}
          actions={{ cif: actions }}
          board={board}
        />
      );
    case 'cutpoint':
      return (
        <CompetingSection
          only="cutpoint"
          cif="pfs"
          cut={tile.params.cut}
          actions={{ cutpoint: actions }}
          board={board}
        />
      );
    case 'oncoprint':
      return (
        <GenomicsSection
          only="oncoprint"
          gene="KRAS"
          actions={{ oncoprint: actions }}
          board={board}
        />
      );
    case 'lollipop':
      return (
        <GenomicsSection
          only="lollipop"
          gene={tile.params.gene}
          actions={{ lollipop: actions }}
          board={board}
        />
      );
  }
  const common = {
    id,
    page: 'dashboard' as const,
    dest: 'dashboard' as const,
    original: body!,
    actions,
    title,
    reserve,
  };
  switch (tile.view) {
    case 'age':
      return (
        <ViewTile
          {...common}
          kind="aggregate"
          caption={(b) => {
            const w = binWidth(b);
            return w === null ? t('age.captionAny') : t('age.caption', { width: w });
          }}
          method={t('age.method')}
          draw={draw}
          height={height}
        />
      );
    case 'enrolment':
      return (
        <ViewTile
          {...common}
          kind="aggregate"
          caption={t('enrolment.caption')}
          method={t('enrolment.method')}
          draw={draw}
          height={height}
        />
      );
    case 'km': {
      const ep = tile.params.ep === 'PFS' ? 'pfs' : 'os';
      return (
        <ViewTile
          {...common}
          kind="km"
          caption={t(`km.${ep}.caption`)}
          method={t(`km.${ep}.method`)}
          height={height}
          limitText={ta('km.tooMany')}
        />
      );
    }
    case 'tte': {
      const ep = tile.params.ep === 'PFS' ? 'pfs' : 'os';
      return (
        <ViewTile
          {...common}
          kind="tte"
          caption={t(`tte.${ep}.caption`)}
          method={tc('twoSentences', { a: t(`tte.${ep}.method`), b: tc('stratified') })}
          height={300}
        />
      );
    }
    case 'forest': {
      const ep = tile.params.ep;
      return (
        <ViewTile
          {...common}
          kind="forest"
          caption={tc('twoSentences', {
            a: t(`forest.caption.${ep === 'PFS' ? 'pfs' : 'os'}`),
            b: t('forest.unstratifiedBoard', { param: ta(`ep.${ep}`) }),
          })}
          method={(b) =>
            t('forest.method', {
              n: Array.isArray(b['subgroups']) ? b['subgroups'].length : 0,
              param: ep,
            })
          }
          draw={draw}
        />
      );
    }
    case 'response':
      return (
        <ViewTile
          {...common}
          kind="response"
          caption={t('response.caption')}
          method={t('response.method')}
          height={140}
        />
      );
    case 'borbar': {
      const k = tile.params.cbor ? 'cbor' : 'bor';
      return (
        <ViewTile
          {...common}
          kind="borbar"
          caption={ta('borbar.caption')}
          method={ta(`orr.method.${k}`)}
          // in a grid cell the bar fills the cell (P2-3); in the one column, the page's height
          height={reserve ? 140 : height}
          draw={reserve ? undefined : { fill: true }}
        />
      );
    }
    case 'flow':
      return (
        <ViewTile
          {...common}
          kind="flow"
          caption={t('flow.caption')}
          method={t('flow.method')}
          height={reserve ? 420 : Math.max(420, height)}
        />
      );
    case 'aebutterfly':
      return (
        <ViewTile
          {...common}
          kind="aebutterfly"
          caption={ta('ae.bfly.caption')}
          method={tc('twoSentences', { a: ta('ae.bfly.method'), b: ta('ae.allMethod') })}
          scope={scope}
          related={related}
          draw={draw}
        />
      );
  }
}
