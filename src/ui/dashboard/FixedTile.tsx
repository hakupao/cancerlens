'use client';

/**
 * A dashboard tile that shows a fixed view of the Analysis page (`kind: "view"` in
 * `builder/dashboard.ts`), drawn for the current group with the analysis page's own requests and
 * rules: the KM curves by planned arm (PFS or OS), the subgroup forest plot (PFS or OS, empty
 * levels hidden), the best overall response bar (unconfirmed or confirmed), and the adverse event
 * butterfly plot (any grade or grade 3 or higher, every event, the common terms) in the safety
 * population of the current group (D41 ①). The same texts as the analysis page, in plain words
 * off, but for the forest plot's note, which points to the Analysis page for the stratified
 * comparison (there is no curve above it here, D53 ②). Left out on the dashboard: the KM crosshair and risk-table mark, the confidence band,
 * curves by another field, the forest rows that pick a subgroup, the "every level" and "every
 * term" switches, treatment-related events only; "Open in Analysis" goes to the view with all of
 * them. The Dashboard page only.
 */
import { useTranslations } from 'next-intl';
import { useMemo, type ReactNode } from 'react';
import { run, type AggregateResult } from '../../engine/aggregate/index.ts';
import type { ViewRef } from '../builder/dashboard.ts';
import { aeChoice } from '../charts/build/ae';
import { useGroup } from '../data/group';
import { useData } from '../data/store';
import { compose } from '../views/registry';
import { ViewTile, type Reserve } from '../views/ViewTile';
import { ANY_TERMS, viewBody, viewScope } from './views';

/** The title of a fixed view, as the analysis page writes it. */
export function useViewTitle() {
  const t = useTranslations('views');
  const ta = useTranslations('analysis');
  return (tile: ViewRef): string => {
    switch (tile.view) {
      case 'km':
        return t(`km.${tile.params.ep === 'PFS' ? 'pfs' : 'os'}.title`);
      case 'forest':
        return t('forest.title', { param: ta(`ep.${tile.params.ep}`) });
      case 'borbar':
        return ta(`borbar.title.${tile.params.cbor ? 'cbor' : 'bor'}`);
      case 'aebutterfly':
        return ta(`ae.bfly.title.${tile.params.g3 ? 'allG3' : 'all'}`);
    }
  };
}

export function FixedTile({
  tile,
  height,
  actions,
  reserve,
}: {
  tile: ViewRef;
  /** The KM chart's height (the other views have their own). */
  height: number;
  actions: ReactNode;
  /** The analysis page's reserved height (the one column of a narrow page). */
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
          : undefined,
    [tile.view, terms],
  );
  const related = useMemo(
    () => (tile.view === 'aebutterfly' && tile.params.g3 ? [ANY_TERMS] : undefined),
    [tile],
  );
  const common = {
    id: `dash-${tile.id}`,
    page: 'dashboard' as const,
    dest: 'dashboard' as const,
    original: body,
    actions,
    title,
    reserve,
  };
  switch (tile.view) {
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
    case 'borbar': {
      const k = tile.params.cbor ? 'cbor' : 'bor';
      return (
        <ViewTile
          {...common}
          kind="borbar"
          caption={ta('borbar.caption')}
          method={ta(`orr.method.${k}`)}
          height={140}
        />
      );
    }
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
