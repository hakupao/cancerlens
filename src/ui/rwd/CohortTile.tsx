'use client';

/**
 * The cohort's views as dashboard tiles (Step 44b, D85): each is its page's own tile
 * (`OverviewTile`, `DistTile`, `FlowTile`, the endpoints' `KmTile` and `CifTile`), with its
 * page's computation, titles, captions and methods, counted for the cohort's current group
 * (`cl-rwd-group`), never the trial's. Left out on the dashboard: the flow's cancer switch (the
 * tile keeps the cancer it was added with, named in its title) and the CIF's event switch (it
 * keeps the event); a split tile says what the split does in the group, as the page's split
 * control does.
 *
 * Loaded on demand by the Dashboard page, and only when the dashboard has a cohort tile: the
 * first one mounted starts the cohort worker (once per page load, `data/rwd-start.ts`) and reads
 * the cohort's group; a dashboard of the trial's tiles alone never loads this module nor starts
 * the worker (F1). `CohortGroupLine` is the cohort's current group in one line, for the page's
 * head.
 */
import { useTranslations } from 'next-intl';
import { useEffect, useMemo, type ReactNode } from 'react';
import type { CohortRef } from '../builder/dashboard';
import { termEntries } from '../components/Term';
import { startRwdGroup } from '../data/rwd-group';
import type { RwdHashes } from '../data/rwd-protocol';
import { useRwdSelection, type RwdSelection } from '../data/rwd-select';
import { startRwd } from '../data/rwd-start';
import { useRwd } from '../data/rwd-state';
import type { DataTileProps } from '../views/DataTile';
import { KM_HEIGHT } from '../charts/layout';
import { CIF_HEIGHT } from './endpointsBuild';
import { AGE_HEIGHT, MARKER_HEIGHT, RATE_HEIGHT, STACK_HEIGHT } from './exploreBuild';
import { useRwdNames } from './fields';
import { GroupLine } from './GroupLine';
import { endpointsOf, exploreOf, overviewOf } from './models';
import { COMPOSITION_HEIGHT, ENROLMENT_HEIGHT, type RwdT } from './overviewBuild';
import {
  CifTile,
  ENDPOINTS_RESERVE,
  KmTile,
  splitLines,
  useEndpointsKit,
  useLevelNames,
} from './endpointsTiles';
import {
  DIST_VIEW,
  DistTile,
  EXPLORE_RESERVE,
  FlowTile,
  useExploreKit,
  type DistName,
} from './exploreTiles';
import {
  OVERVIEW_VIEW,
  OverviewTile,
  RWD_RESERVE,
  useOverviewKit,
  type OverviewName,
} from './overviewTiles';

/** Start the cohort's data and group (once per page load). */
function useCohortData(expected: RwdHashes) {
  useEffect(() => {
    startRwdGroup();
    startRwd(expected);
  }, [expected]);
}

/** The cohort's current group in one line, with the way to change it. */
export function CohortGroupLine({ expected }: { expected: RwdHashes }) {
  useCohortData(expected);
  return <GroupLine selection={useRwdSelection()} link />;
}

const OVERVIEW_OF = Object.fromEntries(
  Object.entries(OVERVIEW_VIEW).map(([k, v]) => [v, k]),
) as Record<string, OverviewName>;
const DIST_OF = Object.fromEntries(Object.entries(DIST_VIEW).map(([k, v]) => [v, k])) as Record<
  string,
  DistName
>;

/** The chart's height on the page (a grid cell gives it more, never less). */
const PAGE_HEIGHT: Record<string, number> = {
  rwSurvival: KM_HEIGHT,
  rwCancers: COMPOSITION_HEIGHT,
  rwYears: ENROLMENT_HEIGHT,
  rwAge: AGE_HEIGHT,
  rwStage: STACK_HEIGHT,
  rwEcog: STACK_HEIGHT,
  rwMarkers: MARKER_HEIGHT,
  rwTesting: RATE_HEIGHT,
  rwKm: KM_HEIGHT,
  rwCif: CIF_HEIGHT,
};

type Common = Omit<
  DataTileProps,
  'id' | 'title' | 'caption' | 'method' | 'fields' | 'rows' | 'body' | 'view' | 'reserve'
>;
interface Shared {
  t: RwdT;
  selection: RwdSelection | null;
  failed: boolean;
  common: Common;
  /** The tile's id, its reserved height (the one column of a narrow page) and chart height. */
  board: { id: string; reserve?: Reserve; height: number };
}
type Reserve = NonNullable<DataTileProps['reserve']>;

export function CohortTile({
  tile,
  expected,
  actions,
  height,
  grid,
}: {
  tile: CohortRef;
  expected: RwdHashes;
  actions: ReactNode;
  /** The room the cell leaves for the chart (a grid cell). */
  height: number;
  /** In a grid cell (false: the one column of a narrow page, with the page's heights). */
  grid: boolean;
}) {
  useCohortData(expected);
  const tr = useTranslations('rwd');
  const t = tr as unknown as RwdT;
  const status = useRwd((s) => s.status);
  const selection = useRwdSelection();
  const failed = status === 'error' || !!selection?.failed;
  const terms = useMemo(() => termEntries({ term: tr.raw('term') }), [tr]);
  const population = selection
    ? selection.all
      ? t('population', { n: selection.base })
      : t('populationGroup', { n: selection.count, all: selection.base })
    : null;
  const common: Common = {
    page: 'dashboard',
    level: 2,
    population,
    group: selection?.group,
    cohort: true,
    terms,
    switchInHead: false,
    legendInBody: true,
    actions,
  };
  const own = PAGE_HEIGHT[tile.view] ?? 0;
  const reserveOf = (r: Reserve) => (grid ? undefined : r);
  const shared = (reserve: Reserve): Shared => ({
    t,
    selection,
    failed,
    common,
    board: {
      id: `dash-${tile.id}`,
      reserve: reserveOf(reserve),
      height: grid ? Math.max(own, height) : own,
    },
  });
  switch (tile.view) {
    case 'rwSurvival':
    case 'rwCancers':
    case 'rwYears':
    case 'rwCompleteness': {
      const name = OVERVIEW_OF[tile.view]!;
      return <Overview name={name} {...shared(RWD_RESERVE[name])} />;
    }
    case 'rwAge':
    case 'rwStage':
    case 'rwEcog':
    case 'rwMarkers':
    case 'rwTesting': {
      const name = DIST_OF[tile.view]!;
      const reserve =
        name === 'stage' || name === 'ecog'
          ? EXPLORE_RESERVE.stack
          : EXPLORE_RESERVE[name as 'age' | 'markers' | 'rate'];
      return <Dist name={name} {...shared(reserve)} />;
    }
    case 'rwFlow':
      return <Flow cancer={tile.params.cancer} {...shared(EXPLORE_RESERVE.flow)} />;
    case 'rwKm':
      return (
        <Endpoint
          kind={tile.params.ep}
          by={tile.params.by}
          cause="nextLine"
          {...shared(ENDPOINTS_RESERVE.km)}
        />
      );
    case 'rwCif':
      return (
        <Endpoint
          kind="cif"
          by={tile.params.by}
          cause={tile.params.cause}
          {...shared(ENDPOINTS_RESERVE.cif)}
        />
      );
  }
}

function Overview({ name, t, selection, failed, common, board }: Shared & { name: OverviewName }) {
  const anl = useRwd((s) => s.anl);
  const model = useMemo(
    () => (anl && selection && !selection.failed ? overviewOf(anl, selection) : null),
    [anl, selection],
  );
  const { ctx, labels } = useOverviewKit(t);
  return (
    <OverviewTile
      name={name}
      t={t}
      model={model}
      ctx={ctx}
      labels={labels}
      failed={failed}
      common={common}
      board={board}
    />
  );
}

function Dist({ name, t, selection, failed, common, board }: Shared & { name: DistName }) {
  const anl = useRwd((s) => s.anl);
  const model = useMemo(
    () => (anl && selection && !selection.failed ? exploreOf(anl, selection) : null),
    [anl, selection],
  );
  const kit = useExploreKit(t);
  const names = useRwdNames();
  return (
    <DistTile
      name={name}
      t={t}
      model={model}
      kit={kit}
      names={names}
      failed={failed}
      common={common}
      board={board}
    />
  );
}

function Flow({
  cancer,
  t,
  selection,
  failed,
  common,
  board,
}: Shared & { cancer: 'NSCLC' | 'BREAST' | 'PROSTATE' | 'RCC' }) {
  const { ctx, make } = useExploreKit(t);
  return (
    <FlowTile
      t={t}
      selection={selection}
      ctx={ctx}
      make={make}
      common={common}
      failed={failed}
      board={{ id: board.id, reserve: board.reserve, cancer }}
    />
  );
}

function Endpoint({
  kind,
  by,
  cause,
  t,
  selection,
  failed,
  common,
  board,
}: Shared & {
  kind: 'rwos' | 'rwttnt' | 'cif';
  by: string | null;
  cause: 'nextLine' | 'death';
}) {
  const anl = useRwd((s) => s.anl);
  const model = useMemo(
    () => (anl && selection && !selection.failed ? endpointsOf(anl, selection, by) : null),
    [anl, selection, by],
  );
  const { ctx: base, labels } = useEndpointsKit(t, []);
  const names = useLevelNames(model, base);
  const { ctx } = useEndpointsKit(t, names);
  // a split says what it does in the group (one line's room before the data, so little moves)
  const lines = by ? splitLines(t, by, model, (f) => labels.field(f, undefined, 'text'), ctx) : [];
  const under = by ? (
    <p className="cl-tile__note cl-dash__split" data-testid="dash-split">
      {lines.length ? lines.join(' ') : ' '}
    </p>
  ) : undefined;
  const props = { t, ctx, model, failed, common, board: { ...board, under } };
  return kind === 'cif' ? <CifTile {...props} cause={cause} /> : <KmTile kind={kind} {...props} />;
}
