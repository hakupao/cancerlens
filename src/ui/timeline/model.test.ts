import { describe, expect, it } from 'vitest';
import { isoToDays } from '../../pipeline/sdtm/dates.ts';
import {
  firstProgression,
  laneDomain,
  panelDomain,
  PANEL_MIN_DAY,
  responseMarks,
  sortLanes,
  staggerRows,
  swimLane,
  visitTicks,
  LaneError,
  type Row,
} from './model.ts';

const d = (iso: string) => isoToDays(iso)!;
const subject = (over: Record<string, unknown> = {}): Row => ({
  USUBJID: 'S-1',
  RANDDT: d('2023-01-10'),
  TRTSDT: d('2023-01-12'),
  TRTEDT: d('2023-03-01'),
  EOTSTT: 'DISCONTINUED',
  TRT01P: 'ARM A',
  DTHDT: null,
  DTHCAUS: null,
  LSTALVDT: d('2023-06-30'),
  SUBL2C: null,
  SUBL2SDT: null,
  SUBL2EDT: null,
  SUBL3C: null,
  SUBL3SDT: null,
  SUBL3EDT: null,
  ...over,
});
const ovr = (iso: string, avalc: string, visit = 'V'): Row => ({
  PARAMCD: 'OVR',
  ADT: d(iso),
  AVALC: avalc,
  AVISIT: visit,
});

describe('a lane', () => {
  it('not randomized: no lane', () => {
    expect(swimLane(subject({ RANDDT: null, TRTSDT: null, TRTEDT: null }), [])).toBeNull();
  });
  it('day 1 is RANDDT; the treatment bar from TRTSDT to TRTEDT, closed', () => {
    const l = swimLane(subject(), [])!;
    expect(l.bars).toEqual([
      {
        kind: 'trt',
        start: d('2023-01-12'),
        end: d('2023-03-01'),
        startDay: 3,
        endDay: 51,
        startIso: '2023-01-12',
        endIso: '2023-03-01',
        open: false,
        value: 'ARM A',
      },
    ]);
    expect(l.treatmentDays).toBe(49);
    expect(l.marks).toEqual([
      { kind: 'alive', date: d('2023-06-30'), day: 172, iso: '2023-06-30', value: null },
    ]);
    expect(l.endDay).toBe(172);
    expect(l.lastDay).toBe(172);
  });
  it('still on treatment: the bar is open and ends on TRTEDT', () => {
    const b = swimLane(subject({ EOTSTT: 'ONGOING' }), [])!.bars[0]!;
    expect(b).toMatchObject({ open: true, endIso: '2023-03-01' });
  });
  it('never treated: no treatment bar, 0 days of treatment', () => {
    const l = swimLane(subject({ TRTSDT: null, TRTEDT: null, EOTSTT: null }), [])!;
    expect(l.bars).toEqual([]);
    expect(l.treatmentDays).toBe(0);
  });
  it('death ends the lane, with its cause', () => {
    const l = swimLane(
      subject({ DTHDT: d('2023-05-01'), LSTALVDT: d('2023-05-01'), DTHCAUS: 'OTHER' }),
      [],
    )!;
    expect(l.marks).toEqual([
      { kind: 'death', date: d('2023-05-01'), day: 112, iso: '2023-05-01', value: 'OTHER' },
    ]);
  });
  it('lines 2 and 3 with their class; an open line runs to the lane end', () => {
    const l = swimLane(
      subject({
        SUBL2C: 'CLASS A',
        SUBL2SDT: d('2023-03-10'),
        SUBL2EDT: d('2023-04-10'),
        SUBL3C: 'CLASS B',
        SUBL3SDT: d('2023-05-01'),
      }),
      [],
    )!;
    expect(l.bars.map((b) => [b.kind, b.startIso, b.endIso, b.open, b.value])).toEqual([
      ['trt', '2023-01-12', '2023-03-01', false, 'ARM A'],
      ['line2', '2023-03-10', '2023-04-10', false, 'CLASS A'],
      ['line3', '2023-05-01', '2023-06-30', true, 'CLASS B'],
    ]);
  });
  it('an open line that starts after the lane end ends on its first day; the lane reaches it', () => {
    const l = swimLane(subject({ SUBL2C: 'X', SUBL2SDT: d('2023-07-05') }), [])!;
    expect(l.bars[1]).toMatchObject({ startIso: '2023-07-05', endIso: '2023-07-05', open: true });
    expect(l.endDay).toBe(172);
    expect(l.lastDay).toBe(177);
  });
  it('a closed line past the lane end keeps its recorded end', () => {
    const l = swimLane(
      subject({ SUBL2C: 'X', SUBL2SDT: d('2023-06-01'), SUBL2EDT: d('2023-07-20') }),
      [],
    )!;
    expect(l.bars[1]).toMatchObject({ endIso: '2023-07-20', open: false });
    expect(l.lastDay).toBe(192);
  });
  it('the first progression: the earliest OVR = PD, whatever the order of the records', () => {
    const rs = [
      ovr('2023-03-01', 'SD'),
      ovr('2023-05-01', 'PD', 'LATE'),
      ovr('2023-04-01', 'PD', 'EARLY'),
      { PARAMCD: 'BOR', ADT: d('2023-02-01'), AVALC: 'PD' },
    ];
    expect(firstProgression(rs)?.['AVISIT']).toBe('EARLY');
    const l = swimLane(subject(), rs)!;
    expect(l.marks[0]).toEqual({
      kind: 'pd',
      date: d('2023-04-01'),
      day: 82,
      iso: '2023-04-01',
      value: 'EARLY',
    });
    expect(swimLane(subject(), [ovr('2023-03-01', 'SD')])!.marks.map((m) => m.kind)).toEqual([
      'alive',
    ]);
  });
  it('randomized without an end date is an error, never a lane drawn to nowhere', () => {
    expect(() => swimLane(subject({ LSTALVDT: null }), [])).toThrow(LaneError);
    expect(() => swimLane(subject({ TRTEDT: null }), [])).toThrow(LaneError);
  });
});

describe('lanes together', () => {
  const a = swimLane(subject({ USUBJID: 'S-2' }), [])!;
  const b = swimLane(subject({ USUBJID: 'S-1', TRTEDT: d('2023-04-01') }), [])!;
  const c = swimLane(subject({ USUBJID: 'S-3', LSTALVDT: d('2023-09-01') }), [])!;
  it('the domain is day 1 to the last day of any lane, a bar past its end mark included', () => {
    expect(laneDomain([a, b, c])).toEqual([1, c.lastDay]);
    expect(laneDomain([])).toEqual([1, 1]);
    const past = swimLane(
      subject({
        USUBJID: 'S-4',
        SUBL2C: 'X',
        SUBL2SDT: d('2023-08-01'),
        SUBL2EDT: d('2023-12-01'),
      }),
      [],
    )!;
    expect(past.lastDay).toBeGreaterThan(c.endDay);
    expect(laneDomain([a, past, c])).toEqual([1, past.lastDay]);
  });
  it('sorts with ties by id (code point order)', () => {
    const ids = (k: 'id' | 'treatment' | 'followup') =>
      sortLanes([a, b, c], k).map((l) => l.usubjid);
    expect(ids('id')).toEqual(['S-1', 'S-2', 'S-3']);
    expect(ids('treatment')).toEqual(['S-1', 'S-2', 'S-3']);
    expect(ids('followup')).toEqual(['S-3', 'S-1', 'S-2']);
  });
});

describe('panel lanes', () => {
  it('responses: every OVR with a date, in date order', () => {
    const rs = responseMarks(
      [ovr('2023-03-01', 'SD'), ovr('2023-02-01', 'PR'), { PARAMCD: 'OVR', ADT: null }],
      d('2023-01-10'),
    );
    expect(rs.map((r) => [r.iso, r.day, r.value])).toEqual([
      ['2023-02-01', 23, 'PR'],
      ['2023-03-01', 51, 'SD'],
    ]);
  });
  it('visits: day from RANDDT by SVSTDTC; not held or without a date: no tick', () => {
    const vs = visitTicks(
      [
        { VISIT: 'B', VISITNUM: 20, SVOCCUR: 'Y', SVSTDTC: '2023-01-12', SVSTDY: 1 },
        { VISIT: 'A', VISITNUM: 10, SVOCCUR: 'Y', SVSTDTC: '2023-01-01', SVSTDY: -11 },
        { VISIT: 'C', VISITNUM: 30, SVOCCUR: 'N', SVSTDTC: null },
        { VISIT: 'D', VISITNUM: 40, SVOCCUR: 'Y', SVSTDTC: '2023-02' },
      ],
      d('2023-01-10'),
    );
    expect(vs.map((v) => [v.visit, v.day, v.iso])).toEqual([
      ['A', -8, '2023-01-01'],
      ['B', 3, '2023-01-12'],
    ]);
  });
  it('the panel domain: from day 1 or the first visit, to at least day 92', () => {
    const short = swimLane(
      subject({ TRTSDT: null, TRTEDT: null, EOTSTT: null, LSTALVDT: d('2023-01-11') }),
      [],
    )!;
    expect(short.endDay).toBe(2);
    expect(PANEL_MIN_DAY).toBe(92);
    const screening = visitTicks(
      [{ VISIT: 'S', VISITNUM: 10, SVOCCUR: 'Y', SVSTDTC: '2023-01-05' }],
      short.randdt,
    );
    expect(panelDomain(short, [], [])).toEqual([1, 92]);
    expect(panelDomain(short, screening, [])).toEqual([-4, 92]);
    const long = swimLane(subject(), [])!;
    expect(panelDomain(long, [], [])).toEqual([1, 172]);
    const late = responseMarks([ovr('2023-08-01', 'SD')], long.randdt);
    expect(panelDomain(long, [], late)).toEqual([1, late[0]!.day]);
  });
  it('stagger: a label goes in the first row with room, else in a new row', () => {
    expect(staggerRows([], 2)).toEqual([]);
    // 20 px wide labels, 2 px apart at least
    expect(
      staggerRows(
        [10, 40, 50, 62, 90].map((x) => ({ x, width: 20 })),
        2,
      ),
    ).toEqual([0, 0, 1, 0, 0]);
    expect(
      staggerRows(
        [10, 12, 14].map((x) => ({ x, width: 20 })),
        2,
      ),
    ).toEqual([0, 1, 2]);
    // exactly the gap fits
    expect(
      staggerRows(
        [10, 32].map((x) => ({ x, width: 20 })),
        2,
      ),
    ).toEqual([0, 0]);
    expect(
      staggerRows(
        [10, 31.9].map((x) => ({ x, width: 20 })),
        2,
      ),
    ).toEqual([0, 1]);
  });
});
