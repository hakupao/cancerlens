'use client';

import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { Popover } from 'radix-ui';
import { Suspense, useId, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { LOCALE_STORAGE_KEY } from '../../i18n/detect';
import { Link, usePathname, useRouter } from '../../i18n/navigation';
import { routing, htmlLang } from '../../i18n/routing';
import { Segmented } from '../components/Segmented';
import { Changed } from '../components/Changed';
import { Pending } from '../components/Skeleton';
import { Tooltip } from '../components/Tooltip';
import { ArrowIcon, InspectorIcon, StatusMark, ToolsIcon } from '../components/icons';
import { useGroupCounts } from '../data/group';
import { useRwd } from '../data/rwd-state';
import { useData } from '../data/store';
import { useTheme } from '../theme/useTheme';
import type { ThemeChoice } from '../theme/decide';
import { useInspector } from './inspector';
import { sectionOf, STUDY_CODE } from './pages';

/** True on the cohort's pages (D78): the strip shows the cohort's code, size and checks. */
const useRwdSection = () => sectionOf(usePathname()) === 'rwd';

/** The cohort's size: every patient, and its current group (counted by the cohort's pages,
 * `data/rwd-select.ts`); null while its data is generated. */
function useRwdCounts(): { all: number; current: number } | null {
  const n = useRwd((s) => s.anl?.datasets.ADSL.length);
  const current = useRwd((s) => s.groupCount);
  return n === undefined || current === null ? null : { all: n, current };
}

/** The group badge on the cohort's pages: the cohort's numbers, a link to the cohort's search
 * page (where its group is built). */
function RwdGroupBadge() {
  const t = useTranslations('shell');
  const counts = useRwdCounts();
  const loading = useRwd((s) => s.status === 'loading' || s.status === 'idle');
  const failed = useRwd((s) => s.status === 'error');
  const all = useRwd((s) => s.anl?.datasets.ADSL.length);
  const format = useFormatter();
  const n = (v: number | undefined) =>
    v !== undefined ? format.number(v) : <Pending failed={failed} />;
  return (
    <Link
      href="/rwd/explore"
      prefetch={false}
      className="cl-badge cl-badge--group"
      title={t('rwdGroupTitle')}
      data-testid="group-badge"
    >
      <span className="cl-badge__k">{t('groupAll')}</span>
      <span className="cl-badge__v" data-testid="group-all">
        {n(all)}
      </span>
      <ArrowIcon />
      <span className="cl-badge__k">{t('groupCurrent')}</span>
      <span className="cl-badge__v cl-badge__v--now" data-testid="group-current">
        <Changed value={counts?.current}>{n(counts?.current)}</Changed>
      </span>
      {!counts && loading ? <span className="cl-sr-only">{t('loading')}</span> : null}
    </Link>
  );
}

/** How many rules each conformance badge counts (`RULES`, `RWD_RULES`; passed in by the layout so
 * that the rules themselves stay out of the page's code). */
export interface RuleCounts {
  trial: number;
  rwd: number;
}

/** The room of the badge's "passed" text, hidden: the badge keeps that width while the data
 * loads and while it is checked, so the strip does not move when the checks finish (Step 55a;
 * the footer's `cl-foot__room` does the same). */
function PassedRoom({ text }: { text: string }) {
  return (
    <span className="cl-badge cl-conformance cl-conformance__room" aria-hidden="true">
      <StatusMark ok className="cl-conformance__mark" />
      <span>{text}</span>
    </span>
  );
}

/** The conformance badge on the cohort's pages: the cohort's own rules (RW-*), run in the
 * browser; not a link (the pipeline page shows the trial's). */
function RwdConformanceBadge({ rules }: { rules: number }) {
  const t = useTranslations('shell');
  const c = useRwd((s) => s.conformance);
  const failed = useRwd((s) => s.status === 'error' || s.verify === 'failed');
  const checking = useRwd((s) => s.status === 'ready');
  const ok = !!c && c.errors === 0 && c.warnings === 0;
  const about = c ? t('rwdConformanceAbout', { n: c.rules }) : t('rwdConformanceTitle');
  // focusable for its hint, as the synthetic-data label; what it counts is also its description
  // for screen readers (as the Inspector button's), since it is not a link
  const aboutId = useId();
  return (
    <>
      <span className="cl-conformance__slot">
        <PassedRoom text={t('conformancePassed', { n: rules })} />
        <Tooltip label={about}>
          <span
            className="cl-badge cl-conformance"
            tabIndex={0}
            role="group"
            aria-describedby={aboutId}
            data-testid="conformance"
          >
            {c ? (
              <StatusMark
                ok={ok}
                className={
                  ok ? 'cl-conformance__mark' : 'cl-conformance__mark cl-conformance__mark--bad'
                }
              />
            ) : null}
            {c ? (
              <span>
                {ok
                  ? t('conformancePassed', { n: c.rules })
                  : t('conformance', { errors: c.errors, warnings: c.warnings })}
              </span>
            ) : failed ? (
              <span>–</span>
            ) : (
              <>
                {/* the cohort's own state only (its failure is the "–" above): the trial's
                    store failing says nothing about the cohort's checks */}
                <Pending width="9ch" failed={false} />
                <span className="cl-sr-only">
                  {t(checking ? 'conformanceChecking' : 'loading')}
                </span>
              </>
            )}
          </span>
        </Tooltip>
      </span>
      <span id={aboutId} className="cl-sr-only">
        {about}
      </span>
    </>
  );
}
const LANGUAGE_NAMES = { en: 'EN', ja: '日本語', zh: '中文' } as const;

function GroupBadge() {
  const t = useTranslations('shell');
  const counts = useGroupCounts();
  const loading = useData((s) => s.status === 'loading');
  const format = useFormatter();
  const n = (v: number | undefined) => (v !== undefined ? format.number(v) : <Pending />);
  return (
    <Link
      href="/explore"
      prefetch={false}
      className="cl-badge cl-badge--group"
      title={t('groupTitle')}
      data-testid="group-badge"
    >
      <span className="cl-badge__k">{t('groupAll')}</span>
      <span className="cl-badge__v" data-testid="group-all">
        {n(counts?.all)}
      </span>
      <ArrowIcon />
      <span className="cl-badge__k">{t('groupCurrent')}</span>
      <span className="cl-badge__v cl-badge__v--now" data-testid="group-current">
        <Changed value={counts?.current}>{n(counts?.current)}</Changed>
      </span>
      {!counts && loading ? <span className="cl-sr-only">{t('loading')}</span> : null}
    </Link>
  );
}

/** The current group's size on the menu button of a phone (D71 B-2): N, or "n / N" when the
 * group is not every patient. Its width is kept from the first paint (the numbers come later). */
function GroupCount({ id }: { id: string }) {
  const t = useTranslations('shell');
  const rwd = useRwdSection();
  const trialCounts = useGroupCounts();
  const rwdCounts = useRwdCounts();
  const counts = rwd ? rwdCounts : trialCounts;
  const rwdFailed = useRwd((s) => s.status === 'error');
  const format = useFormatter();
  const part = counts && counts.current !== counts.all;
  return (
    <span className="cl-tools-count" data-testid="tools-count">
      {/* read as the button's description, in words ("196 of 467"); the button keeps its name */}
      <span className="cl-sr-only" id={id}>
        {counts
          ? part
            ? t('groupCountOf', { n: counts.current, all: counts.all })
            : t('groupCountAll', { n: counts.current })
          : ''}
      </span>
      {counts ? (
        <>
          <span className="cl-tools-count__now" aria-hidden="true">
            <Changed value={counts.current}>{format.number(counts.current)}</Changed>
          </span>
          {part ? (
            <span className="cl-tools-count__all" aria-hidden="true">
              {' '}
              / {format.number(counts.all)}
            </span>
          ) : null}
        </>
      ) : (
        <Pending width="3ch" failed={rwd ? rwdFailed : undefined} />
      )}
    </span>
  );
}

function ConformanceBadge({ rules }: { rules: number }) {
  const t = useTranslations('shell');
  const c = useData((s) => s.conformance);
  const failed = useData((s) => s.status === 'error' || s.verify === 'failed');
  const checking = useData((s) => s.status === 'ready');
  const ok = !!c && c.errors === 0 && c.warnings === 0;
  const router = useRouter();
  // the pipeline page's code is fetched on the reader's intent only, as in the module row
  const intent = () => router.prefetch('/pipeline');
  // what the badge counts, on hover and focus (D58 ⑥); the rules' number once they have run
  const about = c ? t('conformanceAbout', { n: c.rules.length }) : t('conformanceTitle');
  return (
    <span className="cl-conformance__slot">
      <PassedRoom text={t('conformancePassed', { n: rules })} />
      <Tooltip label={about}>
        <Link
          href="/pipeline"
          prefetch={false}
          onPointerEnter={intent}
          onFocus={intent}
          onTouchStart={intent}
          className="cl-badge cl-conformance"
          data-testid="conformance"
        >
          {c ? (
            <StatusMark
              ok={ok}
              className={
                ok ? 'cl-conformance__mark' : 'cl-conformance__mark cl-conformance__mark--bad'
              }
            />
          ) : null}
          {c ? (
            <span>
              {ok
                ? t('conformancePassed', { n: c.rules.length })
                : t('conformance', { errors: c.errors, warnings: c.warnings })}
            </span>
          ) : failed ? (
            <span>–</span>
          ) : (
            <>
              <Pending width="9ch" />
              <span className="cl-sr-only">{t(checking ? 'conformanceChecking' : 'loading')}</span>
            </>
          )}
        </Link>
      </Tooltip>
    </span>
  );
}

/** The language links keep the page's query (the data page's state), so switching language
 * shows the same table. The query is read on the client only: the exported HTML has the plain
 * links, the Suspense fallback. */
function LanguageSwitch() {
  return (
    <Suspense fallback={<LanguageLinks query={null} />}>
      <LanguageWithQuery />
    </Suspense>
  );
}

function LanguageWithQuery() {
  const q = useSearchParams();
  return <LanguageLinks query={q.size ? Object.fromEntries(q.entries()) : null} />;
}

function LanguageLinks({ query }: { query: Record<string, string> | null }) {
  const t = useTranslations('shell');
  const locale = useLocale();
  const pathname = usePathname();
  return (
    <Segmented label={t('language')} as="nav">
      {routing.locales.map((l) => (
        <Link
          key={l}
          href={query ? { pathname, query } : pathname}
          locale={l}
          lang={htmlLang[l]}
          hrefLang={htmlLang[l]}
          aria-current={l === locale ? 'true' : undefined}
          onClick={() => {
            try {
              localStorage.setItem(LOCALE_STORAGE_KEY, l);
            } catch {
              // storage unavailable: the root page falls back to the browser languages
            }
          }}
        >
          {LANGUAGE_NAMES[l]}
        </Link>
      ))}
    </Segmented>
  );
}

function ThemeSwitch() {
  const t = useTranslations('shell');
  const { choice, setChoice } = useTheme();
  const label: Record<ThemeChoice, string> = {
    system: t('themeSystem'),
    light: t('themeLight'),
    dark: t('themeDark'),
  };
  return (
    <Segmented label={t('theme')}>
      {(['system', 'light', 'dark'] as const).map((c) => (
        <button
          key={c}
          type="button"
          aria-pressed={choice === null ? undefined : choice === c}
          data-theme-option={c}
          onClick={() => setChoice(c)}
        >
          {label[c]}
        </button>
      ))}
    </Segmented>
  );
}

/** After the drawer closes, focus returns to the button; its hint must not pop up again. */
const HINT_QUIET_MS = 500;

function InspectorButton() {
  const t = useTranslations('shell');
  const open = useInspector((s) => s.open);
  const toggle = useInspector((s) => s.toggle);
  // The hint belongs to the drawer state it was opened in: opening or closing the drawer hides
  // it, so it never holds the Escape that should close the drawer.
  const [hintFor, setHintFor] = useState<boolean | null>(null);
  const onHint = (show: boolean) => {
    const s = useInspector.getState();
    if (show && performance.now() - s.closedAt < HINT_QUIET_MS) return;
    setHintFor(show ? s.open : null);
  };
  // what the inspector shows, in the hint and as the button's description (U6)
  const aboutId = useId();
  return (
    <>
      <Tooltip
        open={hintFor === open}
        onOpenChange={onHint}
        label={
          <>
            {open ? t('inspectorClose') : t('inspectorOpen')} <kbd>I</kbd>
            {/* the button's description already (aria-describedby): read once */}
            <span className="cl-tooltip__more" aria-hidden="true">
              {t('inspectorAbout')}
            </span>
          </>
        }
      >
        <button
          type="button"
          className="cl-tool-btn"
          aria-expanded={open}
          aria-controls={open ? 'cl-inspector' : undefined}
          aria-keyshortcuts="I"
          aria-describedby={aboutId}
          onClick={(e) => toggle(e.currentTarget)}
          data-testid="inspector-toggle"
        >
          <InspectorIcon />
          <span className="cl-inspector-name">{t('inspector')}</span>
          <kbd aria-hidden="true">I</kbd>
        </button>
      </Tooltip>
      <span id={aboutId} className="cl-sr-only">
        {t('inspectorAbout')}
      </span>
    </>
  );
}

function Tools({ rules }: { rules: RuleCounts }) {
  const rwd = useRwdSection();
  return (
    <>
      {rwd ? <RwdGroupBadge /> : <GroupBadge />}
      {rwd ? <RwdConformanceBadge rules={rules.rwd} /> : <ConformanceBadge rules={rules.trial} />}
      <LanguageSwitch />
      <ThemeSwitch />
      <InspectorButton />
    </>
  );
}

/** The dark tool strip: identity on the left, tools on the right (folded into a menu on
 * narrow screens; the synthetic-data label never folds). */
export function Strip({ rules }: { rules: RuleCounts }) {
  const t = useTranslations();
  const countId = useId();
  const study = STUDY_CODE[useRwdSection() ? 'rwd' : 'trial'];
  const router = useRouter();
  // the overview's code is fetched on the reader's intent only, as in the module row
  const intent = () => router.prefetch('/');
  return (
    <div className="cl-strip">
      <div className="cl-strip__row">
        <div className="cl-strip__id">
          <Link
            href="/"
            className="cl-wordmark"
            prefetch={false}
            onPointerEnter={intent}
            onFocus={intent}
            onTouchStart={intent}
          >
            {t('common.siteName')}
          </Link>
          <Tooltip label={t('common.syntheticNote')}>
            <span className="cl-synthetic" tabIndex={0} data-testid="synthetic-label">
              <span className="cl-hatch" aria-hidden="true" />
              <span className="cl-synthetic__text">{t('common.syntheticData')}</span>
            </span>
          </Tooltip>
          <span className="cl-study">{study}</span>
        </div>
        <div className="cl-strip__tools">
          <Tools rules={rules} />
        </div>
        <Popover.Root>
          <Popover.Trigger asChild>
            <button
              type="button"
              className="cl-tool-btn cl-tools-toggle"
              aria-label={t('shell.tools')}
              aria-describedby={countId}
              data-testid="tools-toggle"
            >
              <GroupCount id={countId} />
              <ToolsIcon />
            </button>
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Content
              className="cl-strip cl-popover"
              align="end"
              sideOffset={8}
              collisionPadding={8}
              aria-label={t('shell.tools')}
            >
              <span className="cl-study">{study}</span>
              <div className="cl-popover__tools">
                <Tools rules={rules} />
              </div>
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>
      </div>
    </div>
  );
}
