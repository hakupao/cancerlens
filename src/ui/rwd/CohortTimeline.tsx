'use client';

/**
 * One patient of the cohort's current group on a time line (Step 44c): the swimmer lane of the
 * data page's timeline (`timeline/`: its model, scale and drawing) with the cohort's parts. Day 1
 * is the advanced diagnosis; the bars are the derived treatment lines (odd lines filled, even
 * lines hatched), the end mark a recorded death or the last record. Under it, a tick per visit
 * (outpatient short, treatment day tall, inpatient a square) and, over each stretch of more than
 * `COHORT_GAP_DAYS` without a visit, a bracket with its length: the irregular follow-up of
 * routine care is what this view shows. Its table view lists the same parts in words.
 */
import { useFormatter } from 'next-intl';
import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { TableModel } from '../charts/build/types';
import { cell } from '../charts/build/types';
import type { RwdAnl } from '../../pipeline/rwd/analysis.ts';
import { visitsOf, type RwdVisits } from '../../pipeline/rwd/visits.ts';
import { PAD_LEFT, PAD_RIGHT } from '../timeline/geometry';
import { LaneSvg, Sample, scaleData, TimeAxis } from '../timeline/Lane';
import {
  cohortDomain,
  cohortGaps,
  cohortLane,
  cohortVisits,
  COHORT_GAP_DAYS,
  COHORT_LEAD_DAYS,
  type CohortGap,
  type CohortVisit,
  type Lane,
  type Row,
} from '../timeline/model';
import { timeScale } from '../timeline/scale';
import type { RwdT } from './overviewBuild';

/** The visit kinds in the order of `pipeline/rwd/visits.ts` VISIT_KINDS. */
export const VISIT_KIND_KEYS = ['outpatient', 'treatment', 'inpatient'] as const;

export const VISITS_H = 22;
export const GAPS_H = 22;
/** The drawn part's height (axis, lane, visits, gaps, the captions): the tile reserves it. */
export const TIMELINE_DRAWN_H = 44 + 32 + VISITS_H + GAPS_H + 3 * 20 + 16;

export interface CohortPatient {
  lane: Lane;
  visits: CohortVisit[];
  gaps: CohortGap[];
  domain: [number, number];
  /** Visits before the domain (a first diagnosis long before), not drawn. */
  before: CohortVisit[];
  cancer: string;
}

/** The patient's lane, visits and gaps, from ADSL row `i` and its ADLOT rows. */
export function cohortPatient(anl: RwdAnl, visits: RwdVisits, i: number): CohortPatient {
  const adsl = anl.datasets.ADSL[i] as Row;
  const id = adsl['USUBJID'];
  const lots = anl.datasets.ADLOT.filter((l) => l['USUBJID'] === id) as Row[];
  const lane = cohortLane(adsl, lots);
  // the patient's visits by its source identifier (ADSL SUBJID = CDM person_source_value)
  const { from, to } = visitsOf(visits, String(adsl['SUBJID']));
  const vs = cohortVisits(visits.days, visits.kinds, from, to, lane.randdt);
  const { domain, before } = cohortDomain(lane, vs);
  return {
    lane,
    visits: vs,
    // gaps inside the drawn domain only (not from a first diagnosis long before)
    gaps: cohortGaps(vs.filter((v) => v.day >= domain[0])),
    domain,
    before,
    cancer: String(adsl['CANCTYPE']),
  };
}

/** The patient a group starts with: the first (ADSL order) with two lines or more and a long
 * gap, else the first with a long gap, else the first. */
export function firstPatient(anl: RwdAnl, visits: RwdVisits, rows: readonly number[]): number {
  const gap = (i: number) => {
    // from the start of the drawn domain (`cohortDomain`): a first diagnosis long before is no gap
    const r = anl.datasets.ADSL[i]!;
    const from = (r['INDEXDT'] as number) - COHORT_LEAD_DAYS;
    const v = visitsOf(visits, String(r['SUBJID']));
    for (let j = v.from + 1; j < v.to; j++)
      if (visits.days[j - 1]! >= from && visits.days[j]! - visits.days[j - 1]! > COHORT_GAP_DAYS)
        return true;
    return false;
  };
  const lines = (i: number) => (anl.datasets.ADSL[i]!['NLOT'] as number) >= 2;
  return rows.find((i) => lines(i) && gap(i)) ?? rows.find(gap) ?? rows[0] ?? -1;
}

/** The patient's parts in words: the table view. */
export function timelineTable(
  p: CohortPatient,
  t: RwdT,
  regimen: (c: string) => string,
): TableModel {
  const items: { date: number; order: number; head: string; day: string; details: string }[] = [];
  for (const b of p.lane.bars)
    items.push({
      date: b.start,
      order: 1,
      head: t('explore.timeline.line', { n: b.line ?? 0 }),
      day: t('explore.timeline.span', { from: b.startDay, to: b.endDay }),
      details: `${t('explore.timeline.dates', { from: b.startIso, to: b.endIso })} · ${b.value ? regimen(b.value) : ''}`,
    });
  for (const v of p.visits)
    items.push({
      date: v.date,
      order: 0,
      head: t(`explore.timeline.visit.${VISIT_KIND_KEYS[v.kind] ?? 'outpatient'}`),
      day: String(v.day),
      details: v.iso,
    });
  for (const g of p.gaps)
    items.push({
      date: g.from.date,
      order: 2,
      head: t('explore.timeline.gap', { days: g.days }),
      day: t('explore.timeline.span', { from: g.from.day, to: g.to.day }),
      details: t('explore.timeline.dates', { from: g.from.iso, to: g.to.iso }),
    });
  const end = p.lane.marks[0]!;
  items.push({
    date: end.date,
    order: 3,
    head: t(end.kind === 'death' ? 'explore.timeline.death' : 'explore.timeline.last'),
    day: String(end.day),
    details: end.iso,
  });
  items.sort((a, b) => a.date - b.date || a.order - b.order);
  return {
    columns: [
      { label: t('explore.timeline.item'), numeric: false },
      { label: t('explore.timeline.day'), numeric: true },
      { label: t('explore.timeline.when'), numeric: false },
    ],
    rows: items.map((x) => ({ head: x.head, cells: [cell(x.day), cell(x.details)] })),
  };
}

export function CohortTimeline({ patient, t }: { patient: CohortPatient; t: RwdT }) {
  const format = useFormatter();
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => setWidth(el.clientWidth);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const id = useId();
  const { lane, visits, gaps, domain } = patient;
  const scale = useMemo(
    () => timeScale(domain[0], domain[1], Math.max(0, width - PAD_LEFT - PAD_RIGHT), PAD_LEFT),
    [domain, width],
  );
  const r = (v: number) => Math.round(v * 100) / 100;
  const shown = visits.filter((v) => v.day >= domain[0]);
  return (
    <div
      className="cl-ptl cl-rwd-tl"
      ref={box}
      data-testid="rwd-timeline"
      data-subject={lane.usubjid}
    >
      {width > 0 ? (
        <>
          <TimeAxis
            scale={scale}
            width={width}
            title={t('explore.timeline.axis')}
            format={(m) => format.number(m)}
          />
          <p className="cl-ptl__cap">{t('explore.timeline.lines')}</p>
          <LaneSvg lane={lane} scale={scale} width={width} armStyle={{}} hatch={`${id}-hatch`} />
          <p className="cl-ptl__cap">{t('explore.timeline.visits', { n: visits.length })}</p>
          <svg
            className="cl-tl__svg"
            width={width}
            height={VISITS_H}
            aria-hidden="true"
            data-testid="rwd-visits"
            {...scaleData(scale)}
          >
            <line
              x1={scale.x0}
              x2={scale.x0 + scale.width}
              y1={VISITS_H / 2}
              y2={VISITS_H / 2}
              className="cl-ptl__visitline"
            />
            {shown.map((v, i) => {
              const x = scale.x(v.day);
              const data = {
                'data-kind': 'visit',
                'data-visit': VISIT_KIND_KEYS[v.kind],
                'data-start': v.iso,
                'data-day-start': v.day,
                'data-x': r(x),
              };
              return v.kind === 2 ? (
                <rect
                  key={i}
                  className="cl-ptl__mark"
                  x={x - 3}
                  y={VISITS_H / 2 - 3}
                  width={6}
                  height={6}
                  {...data}
                />
              ) : (
                <rect
                  key={i}
                  className="cl-ptl__mark"
                  x={x - 1}
                  y={v.kind === 1 ? 2 : VISITS_H / 2 - 4}
                  width={2}
                  height={v.kind === 1 ? VISITS_H - 4 : 8}
                  {...data}
                />
              );
            })}
          </svg>
          <svg
            className="cl-tl__svg"
            width={width}
            height={GAPS_H}
            aria-hidden="true"
            data-testid="rwd-gaps"
            {...scaleData(scale)}
          >
            {gaps.map((g, i) => {
              const a = scale.x(g.from.day);
              const b = scale.x(g.to.day);
              const label = t('explore.timeline.gapShort', { days: g.days });
              return (
                <g
                  key={i}
                  className="cl-rwd-tl__gap"
                  data-kind="gap"
                  data-start={g.from.iso}
                  data-end={g.to.iso}
                  data-days={g.days}
                  data-x={r(a)}
                >
                  <path d={`M${a} 4 V10 H${b} V4`} />
                  {b - a > 64 ? (
                    <text x={(a + b) / 2} y={GAPS_H - 2} textAnchor="middle">
                      {label}
                    </text>
                  ) : null}
                </g>
              );
            })}
          </svg>
          <ul className="cl-legend cl-rwd-tl__legend" aria-hidden="true">
            <li>
              <Sample kind="lot" hatch={`${id}-s1`} />
              {t('explore.timeline.legend.odd')}
            </li>
            <li>
              <Sample kind="lotEven" hatch={`${id}-s2`} />
              {t('explore.timeline.legend.even')}
            </li>
            <li>
              <Sample kind="death" hatch={`${id}-s3`} />
              {t('explore.timeline.death')}
            </li>
            <li>
              <Sample kind="last" hatch={`${id}-s4`} />
              {t('explore.timeline.last')}
            </li>
            <li>
              <Sample kind="visit" hatch={`${id}-s5`} />
              {t('explore.timeline.legend.visits')}
            </li>
            <li>
              <svg className="cl-tl__sample" width="28" height="20" aria-hidden="true">
                <path className="cl-rwd-tl__gapmark" d="M3 6 V12 H25 V6" />
              </svg>
              {t('explore.timeline.legend.gap', { days: COHORT_GAP_DAYS })}
            </li>
          </ul>
        </>
      ) : null}
    </div>
  );
}
