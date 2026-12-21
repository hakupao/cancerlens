'use client';

/**
 * The overview: the study at a glance for the current group. The key results (numbers, no chart
 * code), then the Kaplan–Meier curves (PFS or OS), best overall response, subsequent therapy,
 * the most common adverse events (safety population) and the baseline characteristics, each
 * with one link that opens its module with the tile's state (`links.ts`); the dataset
 * fingerprints close the page.
 *
 * D45 ①: the page's first paint is its head, the key results (skeletons while the data is
 * generated) and every chart tile as a frame of its final size: title, caption, controls and the
 * reserved height. The chart code (the same `ViewTile` and ECharts code as the Analysis page) is
 * asked for only after the browser reports that first contentful paint (`HomeCharts.tsx`,
 * `CHARTS_MARK`), and each frame becomes its tile; for the default group, on whose views the
 * reserved heights are measured, nothing moves. A load that fails says so in every frame, with a
 * retry.
 */
import { useTranslations } from 'next-intl';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { DestLink } from '../components/DestLink';
import { IconButton } from '../components/IconButton';
import { InfoIcon, InspectorIcon } from '../components/icons';
import { Pending } from '../components/Skeleton';
import { useData } from '../data/store';
import { HashPanel } from './HashPanel';
import { PageHead } from '../pages/PageHead';
import { loader, useCode, type Code } from '../timeline/load';
import { reserveStyle, type Reserve } from '../views/reserve';
import { DEST, homeHref, type HomeEndpoint, type HomeTile, type TileText } from './links';
import { Readout } from './Readout';
import { HOME_RESERVE } from './reserve';

/** The performance mark set just before the chart code is asked for (the end-to-end weight test
 * counts the scripts fetched before it as the page's first paint). */
export const CHARTS_MARK = 'cl-home-charts';

const chartsCode = loader(() => import('./HomeCharts'));
type Charts = typeof import('./HomeCharts');

/** The longest the chart code waits for the first contentful paint to be reported (a browser
 * without paint timing). */
const PAINT_WAIT_MS = 2_000;

/** True once the page has had its first contentful paint (the browser's paint timing; on a
 * later visit in the same page load it has had it already). */
function useAfterFirstPaint(): boolean {
  const [painted, setPainted] = useState(false);
  useEffect(() => {
    let done = false;
    let observer: PerformanceObserver | null = null;
    const go = () => {
      if (done) return;
      done = true;
      observer?.disconnect();
      performance.mark(CHARTS_MARK);
      setPainted(true);
    };
    const fcp = () => performance.getEntriesByName('first-contentful-paint').length > 0;
    // a task after the paint was reported, so the mark always follows it
    const later = () => window.setTimeout(go, 0);
    const fallback = window.setTimeout(go, PAINT_WAIT_MS);
    if (fcp()) later();
    else if (PerformanceObserver.supportedEntryTypes?.includes('paint')) {
      observer = new PerformanceObserver(() => {
        if (fcp()) later();
      });
      observer.observe({ type: 'paint', buffered: true });
    }
    return () => {
      done = true;
      observer?.disconnect();
      window.clearTimeout(fallback);
    };
  }, []);
  return painted;
}

export function HomePage({ entry }: { entry?: ReactNode }) {
  const t = useTranslations('views');
  const ta = useTranslations('analysis.ep');
  const tc = useTranslations('chart');
  const th = useTranslations('home');
  const [ep, setEp] = useState<HomeEndpoint>('PFS');
  const code = useCode(chartsCode, useAfterFirstPaint());
  // the focus in a frame (a PFS / OS button, the link, "Try again") stays in that tile when the
  // tile replaces the frame: the same element when the tile has it, else the tile's first control
  const focused = useRef<{ view: string; tag: string; text: string } | null>(null);
  useEffect(() => {
    const on = (e: FocusEvent) => {
      const el = e.target as HTMLElement;
      const frame = el.closest<HTMLElement>('[data-frame=true]');
      focused.current = frame
        ? { view: frame.dataset['view']!, tag: el.tagName, text: el.textContent ?? '' }
        : null;
    };
    document.addEventListener('focusin', on);
    return () => document.removeEventListener('focusin', on);
  }, []);
  useLayoutEffect(() => {
    const f = focused.current;
    if (code.state !== 'ready' || !f) return;
    focused.current = null;
    if (document.activeElement && document.activeElement !== document.body) return;
    const tile = document.querySelector(`[data-view="${f.view}"]`);
    const all = [...(tile?.querySelectorAll<HTMLElement>('a[href], button:not([disabled])') ?? [])];
    (all.find((e) => e.tagName === f.tag && e.textContent === f.text) ?? all[0])?.focus();
  }, [code.state]);
  const e = ep === 'PFS' ? 'pfs' : 'os';
  const text: Record<Exclude<HomeTile, 'readout'>, TileText> = {
    km: { title: t(`km.${e}.title`), caption: t(`km.${e}.caption`), method: t(`km.${e}.method`) },
    response: {
      title: t('response.title'),
      caption: t('response.caption'),
      method: t('response.method'),
    },
    flow: { title: t('flow.title'), caption: t('flow.caption'), method: t('flow.method') },
    ae: { title: th('ae.title'), caption: th('ae.caption'), method: th('ae.method') },
    baseline: {
      title: th('baseline.title'),
      caption: th('baseline.caption'),
      method: th('baseline.method'),
    },
  };
  // the AE and baseline tiles draw bars: "Chart | Table", as the other chart tiles
  const tableNames = { chart: tc('asChart'), table: tc('asTable') };

  const endpoint = (
    <div className="cl-seg" role="group" aria-label={tc('endpoint')} data-testid="endpoint">
      {(['PFS', 'OS'] as const).map((p) => (
        <button
          key={p}
          type="button"
          aria-pressed={ep === p}
          title={t(`km.${p === 'PFS' ? 'pfs' : 'os'}.title`)}
          onClick={() => setEp(p)}
        >
          {ta(p)}
        </button>
      ))}
    </div>
  );

  /** A tile: drawn once the chart code is there, its frame until then. */
  const tile = (
    id: Exclude<HomeTile, 'readout'>,
    draw: (m: Charts) => ReactNode,
    extra?: { controls?: ReactNode; viewAs?: { chart: string; table: string } },
  ) =>
    code.state === 'ready' ? (
      draw(code.mod)
    ) : (
      <Frame
        id={`home-${id}`}
        text={text[id]}
        dest={id}
        href={homeHref(id, ep)}
        reserve={HOME_RESERVE[id]}
        code={code}
        controls={extra?.controls}
        viewAs={extra?.viewAs}
      />
    );

  return (
    <>
      <PageHead pageKey="home" aside={entry} />
      <div className="cl-home">
        {/* two columns from 1280 px, bottoms lined up (the shorter column's last tile grows):
            the key results and best overall response at the side, the curves, subsequent
            therapy and adverse events in the main column; one column below, in this order */}
        <div className="cl-home__cols">
          <div className="cl-home__side">
            <Readout />
            {tile('response', (m) => (
              <m.HomeResponse text={text.response} href={homeHref('response')} />
            ))}
          </div>
          <div className="cl-home__main">
            {tile(
              'km',
              (m) => (
                <m.HomeKm ep={ep} text={text.km} href={homeHref('km', ep)} controls={endpoint} />
              ),
              { controls: endpoint },
            )}
            {tile('flow', (m) => (
              <m.HomeFlow text={text.flow} href={homeHref('flow')} />
            ))}
            {tile(
              'ae',
              (m) => (
                <m.HomeAe text={text.ae} href={homeHref('ae')} viewAs={tableNames} />
              ),
              { viewAs: tableNames },
            )}
          </div>
        </div>
        {tile(
          'baseline',
          (m) => (
            <m.HomeBaseline text={text.baseline} href={homeHref('baseline')} viewAs={tableNames} />
          ),
          { viewAs: tableNames },
        )}
        <div className="cl-home__foot">
          <HashPanel />
        </div>
      </div>
    </>
  );
}

/**
 * A chart tile before its code is there: the same parts and classes as `ViewTile` (title, the ⓘ
 * and Inspector buttons, the destination link, the caption, the controls, the view switch and
 * the reserved height), so the drawn tile takes its place at the same size (the default group's
 * views; `reserve.ts`). The buttons that need
 * the chart code wait for it (disabled); the link and the controls work.
 */
function Frame({
  id,
  text,
  dest,
  href,
  reserve,
  code,
  controls,
  viewAs,
}: {
  id: string;
  text: TileText;
  dest: HomeTile;
  href: string;
  reserve: Reserve;
  code: Code<Charts>;
  controls?: ReactNode;
  viewAs?: { chart: string; table: string };
}) {
  const t = useTranslations('chart');
  const th = useTranslations('home.code');
  const dataFailed = useData((s) => s.status === 'error');
  const failed = code.state === 'failed' ? code : null;
  // as ViewTile: the reserved height while loading; a failure takes the height of its text
  const reserved = !dataFailed && !failed;
  return (
    <section
      className="cl-panel cl-tile"
      aria-labelledby={`${id}-title`}
      data-view={id}
      data-testid={`view-${id}`}
      data-frame="true"
      aria-busy={reserved || undefined}
    >
      <header className="cl-panel__head">
        <div className="cl-tile__title">
          <h2 className="cl-panel__title" id={`${id}-title`}>
            {text.title}
          </h2>
          <IconButton
            label={t('methodFor', { title: text.title })}
            title={t('method')}
            data-testid="tile-method"
            disabled
          >
            <InfoIcon />
          </IconButton>
        </div>
        <div className="cl-tile__tools">
          <IconButton label={t('inspect')} className="cl-icon-btn cl-tile__inspect" disabled>
            <InspectorIcon />
          </IconButton>
          <DestLink dest={DEST[dest]} href={href} />
        </div>
      </header>
      <p className="cl-panel__cap">{text.caption}</p>
      <div className="cl-tile__bar">
        {controls}
        <div className="cl-seg" role="group" aria-label={t('viewAs')}>
          <button type="button" aria-pressed="true" disabled>
            {viewAs?.chart ?? t('asChart')}
          </button>
          <button type="button" aria-pressed="false" disabled>
            {viewAs?.table ?? t('asTable')}
          </button>
        </div>
      </div>
      <div
        className={reserved ? 'cl-tile__main cl-tile__main--reserve' : 'cl-tile__main'}
        data-testid="tile-main"
        data-reserve={reserved ? 'true' : undefined}
        style={reserved ? reserveStyle(reserve) : undefined}
      >
        {failed ? (
          <div className="cl-tile__note" role="alert" data-testid="home-code-failed">
            <p>{th(failed.timedOut ? 'timedOut' : 'failed')}</p>
            <button
              type="button"
              className="cl-button"
              onClick={failed.timedOut ? () => window.location.reload() : failed.retry}
              data-testid={failed.timedOut ? 'home-code-reload' : 'home-code-retry'}
            >
              {th(failed.timedOut ? 'reload' : 'retry')}
            </button>
          </div>
        ) : dataFailed ? (
          <p className="cl-tile__note">
            <Pending failed />
          </p>
        ) : (
          <div className="cl-tile__skeleton" aria-hidden="true" />
        )}
      </div>
    </section>
  );
}
