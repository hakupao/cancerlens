/**
 * The first line of the Inspector's Result tab (D58 ④): what a run counted, in one sentence by
 * the type of the result. Pure: the words come from the dictionary (`inspector.summary`) through
 * `t`, the population's name through `population`, the numbers through `fmt`.
 *
 * - every type: the population by name and the group's subjects (`of` the population's when the
 *   group is a part of it);
 * - km: the events of all the curves, each curve's in brackets (`289 events (131 | 158)`); the
 *   reverse curves (median follow-up) count censoring as the event, so no events are given;
 * - tte: the same over the two arms, then stratified or not;
 * - forest: the events of the All patients row;
 * - km, tte, forest: dataset ADTTE (the parameter); response: ADRS (BOR / CBOR); table1 and flow:
 *   ADSL; aggregate: its source, with the total count of subjects or records.
 */
import type { RunResult } from '../../engine/aggregate/index.ts';

/** `k`: the number an English plural follows ("1 subject", "2 subjects"); the other values come
 * formatted. */
export type Translate = (key: string, values?: Record<string, string | number>) => string;
type Ok = Exclude<RunResult, { ok: false }>;

export function resultSummary(
  r: Ok,
  t: Translate,
  population: (code: string) => string,
  fmt: (n: number) => string,
): string {
  const g = r.group;
  const pop = population(g.population);
  const parts = [
    g.count === g.base
      ? t('pop', { population: pop, count: fmt(g.count), k: g.count })
      : t('popOf', { population: pop, count: fmt(g.count), base: fmt(g.base), k: g.base }),
  ];
  const events = (each: readonly { events: number }[]) => {
    const k = each.reduce((a, x) => a + x.events, 0);
    const n = fmt(k);
    return each.length > 1
      ? t('events', { n, k, list: each.map((x) => fmt(x.events)).join(' | ') })
      : t('eventsOne', { n, k });
  };
  const adtte = (param: string) => t('datasetParam', { name: 'ADTTE', param });
  switch (r.type) {
    case 'km':
      parts.push(r.reverse ? t('reverse') : events(r.curves), adtte(r.param));
      break;
    case 'tte':
      parts.push(events(r.arms), t(r.stratified ? 'stratified' : 'unstratified'), adtte(r.param));
      break;
    case 'forest':
      if (r.overall) parts.push(events(r.overall.arms));
      parts.push(adtte(r.param));
      break;
    case 'response':
      parts.push(t('datasetParam', { name: 'ADRS', param: r.param }));
      break;
    case 'table1':
    case 'flow':
      parts.push(t('dataset', { name: 'ADSL' }));
      break;
    case 'aggregate': {
      const v = r.total.value;
      if (typeof v === 'number' && 'count' in r.metric)
        parts.push(
          t(r.metric.count === 'records' ? 'totalRecords' : 'totalSubjects', {
            value: fmt(v),
            k: v,
          }),
        );
      parts.push(t('dataset', { name: r.source }));
      break;
    }
  }
  return parts.join(' · ');
}
