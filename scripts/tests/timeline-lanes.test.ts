import { describe, expect, it } from 'vitest';
import { PUBLISHED_SEED, runPipeline } from '../../src/pipeline/index.ts';
import { isoToDays } from '../../src/pipeline/sdtm/dates.ts';
import { PAD_LEFT, PAD_RIGHT, PANEL_PAD_LEFT, partExtent } from '../../src/ui/timeline/geometry.ts';
import { timeScale } from '../../src/ui/timeline/scale.ts';
import {
  laneDomain,
  panelDomain,
  responseMarks,
  sortLanes,
  swimLane,
  swimLanes,
  visitTicks,
  type Lane,
  type Row,
} from '../../src/ui/timeline/model.ts';

/**
 * The swimmer plot's lanes on every subject of the published seed. The counts are facts of the
 * data, written down once: when the data changes, these tests say so.
 */
const data = runPipeline(PUBLISHED_SEED);
const adsl = data.adam.datasets.ADSL as unknown as Row[];
const adrs = data.adam.datasets.ADRS as unknown as Row[];
const adtte = data.adam.datasets.ADTTE as unknown as Row[];
const sv = data.sdtm.domains.SV as unknown as Row[];
const DCUT = isoToDays('2024-12-05')!;
const bySubject = (rows: Row[]) => {
  const m = new Map<string, Row[]>();
  for (const r of rows) {
    const k = r['USUBJID'] as string;
    (m.get(k) ?? m.set(k, []).get(k)!).push(r);
  }
  return m;
};
const ovrOf = bySubject(adrs.filter((r) => r['PARAMCD'] === 'OVR'));
const svOf = bySubject(sv);
const pfsOf = new Map(
  adtte.filter((r) => r['PARAMCD'] === 'PFS').map((r) => [r['USUBJID'] as string, r]),
);
const lanes = swimLanes(adsl, (u) => ovrOf.get(u) ?? []);
const row = new Map(adsl.map((r) => [r['USUBJID'] as string, r]));
const bar = (l: Lane, k: string) => l.bars.find((b) => b.kind === k);
const mark = (l: Lane, k: string) => l.marks.find((m) => m.kind === k);
const count = (f: (l: Lane) => boolean) => lanes.filter(f).length;

describe('lanes of the published seed', () => {
  it('one lane per randomized subject; none for the 124 others; no subject throws', () => {
    expect(adsl).toHaveLength(591);
    expect(lanes).toHaveLength(467);
    let none = 0;
    for (const r of adsl) {
      const l = swimLane(r, ovrOf.get(r['USUBJID'] as string) ?? []);
      if (l === null) {
        none++;
        expect(r['RANDFL']).not.toBe('Y');
        // nothing a lane uses but LSTALVDT
        for (const k of ['RANDDT', 'TRTSDT', 'TRTEDT', 'DTHDT', 'SUBL2SDT', 'SUBL3SDT'])
          expect(r[k], `${r['USUBJID']} ${k}`).toBeNull();
      } else expect(r['RANDFL']).toBe('Y');
    }
    expect(none).toBe(124);
  });

  it('every day is ≥ 1, every bar ends on or after its start, ISO text matches the days', () => {
    for (const l of lanes) {
      for (const b of l.bars) {
        expect(b.startDay, l.usubjid).toBeGreaterThanOrEqual(1);
        expect(b.endDay, l.usubjid).toBeGreaterThanOrEqual(b.startDay);
        expect(isoToDays(b.startIso)).toBe(b.start);
        expect(isoToDays(b.endIso)).toBe(b.end);
        expect(b.startDay).toBe(b.start - l.randdt + 1);
      }
      for (const m of l.marks) {
        expect(m.day, l.usubjid).toBeGreaterThanOrEqual(1);
        expect(isoToDays(m.iso)).toBe(m.date);
      }
    }
  });

  it('bars do not overlap: line 2 starts after the study treatment, line 3 after line 2', () => {
    for (const l of lanes) {
      const order = ['trt', 'line2', 'line3'];
      const bs = [...l.bars].sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
      expect(bs.map((b) => b.kind)).toEqual(order.filter((k) => bs.some((b) => b.kind === k)));
      for (let i = 1; i < bs.length; i++)
        expect(bs[i]!.start, `${l.usubjid} ${bs[i]!.kind}`).toBeGreaterThan(bs[i - 1]!.end);
    }
    expect(count((l) => !!bar(l, 'line3') && !bar(l, 'line2'))).toBe(0);
  });

  it('the end mark: 105 deaths on or before the cut-off, the others last known alive', () => {
    expect(count((l) => !!mark(l, 'death'))).toBe(105);
    expect(count((l) => !!mark(l, 'alive'))).toBe(362);
    for (const l of lanes) {
      const ends = l.marks.filter((m) => m.kind !== 'pd');
      expect(ends).toHaveLength(1);
      expect(ends[0]!.day).toBe(l.endDay);
      expect(ends[0]!.date).toBeLessThanOrEqual(DCUT);
      const r = row.get(l.usubjid)!;
      expect(ends[0]!.date).toBe(r['DTHDT'] ?? r['LSTALVDT']);
      if (ends[0]!.kind === 'death') expect(ends[0]!.value).toBe(r['DTHCAUS']);
      for (const b of l.bars) if (b.kind === 'trt') expect(b.end).toBeLessThanOrEqual(DCUT);
    }
  });

  it('the first progression is a record, not the PFS event: 282, 15 of them PFS-censored', () => {
    expect(count((l) => !!mark(l, 'pd'))).toBe(282);
    const censored = lanes.filter((l) => mark(l, 'pd') && pfsOf.get(l.usubjid)?.['CNSR'] === 1);
    expect(censored).toHaveLength(15);
    // 14 started a new anticancer therapy first, 1 missed assessments
    const newTherapy = censored.filter((l) => {
      const n = row.get(l.usubjid)!['NACTDT'];
      return typeof n === 'number' && n <= mark(l, 'pd')!.date;
    });
    expect(newTherapy).toHaveLength(14);
    for (const l of lanes) {
      const pd = mark(l, 'pd');
      const ovr = ovrOf.get(l.usubjid) ?? [];
      if (!pd) {
        expect(ovr.some((r) => r['AVALC'] === 'PD')).toBe(false);
        continue;
      }
      // no OVR record after the first PD; the PD mark is never on the day of death
      expect(ovr.every((r) => (r['ADT'] as number) <= pd.date)).toBe(true);
      expect(pd.date).toBeLessThanOrEqual(DCUT);
      expect(mark(l, 'death')?.date).not.toBe(pd.date);
    }
    expect(Math.max(...lanes.map((l) => (ovrOf.get(l.usubjid) ?? []).length))).toBe(11);
  });

  it('study treatment: 7 never treated, 8 of one day, 113 from day 1, 108 still going on', () => {
    expect(count((l) => !bar(l, 'trt'))).toBe(7);
    for (const l of lanes.filter((x) => !bar(x, 'trt')))
      expect(row.get(l.usubjid)!['EOTSTT']).toBeNull();
    expect(count((l) => bar(l, 'trt')?.start === bar(l, 'trt')?.end && !!bar(l, 'trt'))).toBe(8);
    expect(count((l) => bar(l, 'trt')?.startDay === 1)).toBe(113);
    expect(count((l) => (bar(l, 'trt')?.startDay ?? 1) < 1)).toBe(0);
    const open = lanes.filter((l) => bar(l, 'trt')?.open);
    expect(open).toHaveLength(108);
    for (const l of open) {
      expect(mark(l, 'death')).toBeUndefined();
      expect(mark(l, 'pd')).toBeUndefined();
      expect(l.endDay - bar(l, 'trt')!.endDay).toBeLessThanOrEqual(15);
    }
    expect(
      count((l) => !!bar(l, 'trt') && bar(l, 'trt')!.end === row.get(l.usubjid)!['LSTALVDT']),
    ).toBe(89);
  });

  it('lines 2 and 3: 182 and 66 bars, 54 and 20 open; 14 lines 2 before the first PD, 3 without PD', () => {
    const l2 = lanes.filter((l) => bar(l, 'line2'));
    const l3 = lanes.filter((l) => bar(l, 'line3'));
    expect(l2).toHaveLength(182);
    expect(l3).toHaveLength(66);
    expect(l2.filter((l) => bar(l, 'line2')!.open)).toHaveLength(54);
    expect(l3.filter((l) => bar(l, 'line3')!.open)).toHaveLength(20);
    expect(
      l2.filter((l) => mark(l, 'pd') && bar(l, 'line2')!.start < mark(l, 'pd')!.date),
    ).toHaveLength(14);
    expect(l2.filter((l) => !mark(l, 'pd'))).toHaveLength(3);
    for (const l of [...l2, ...l3])
      for (const b of l.bars.filter((x) => x.kind !== 'trt'))
        expect(row.get(l.usubjid)![`SUBL${b.kind === 'line2' ? 2 : 3}C`]).toBe(b.value);
    // recorded ends (SUBLnEDT) on the day of death
    const endOnDeath = (n: 2 | 3) =>
      count((l) => {
        const e = row.get(l.usubjid)![`SUBL${n}EDT`];
        return typeof e === 'number' && e === mark(l, 'death')?.date;
      });
    expect(endOnDeath(2)).toBe(19);
    expect(endOnDeath(3)).toBe(5);
  });

  it('bars past the last known alive day: LSTALVDT does not use the therapy dates', () => {
    const past = (k: string, f: (b: NonNullable<ReturnType<typeof bar>>, l: Lane) => boolean) =>
      count((l) => {
        const b = bar(l, k);
        return !!b && f(b, l);
      });
    // starts after the end mark (all but one of them with no end date)
    expect(past('line2', (b, l) => b.startDay > l.endDay)).toBe(13);
    expect(past('line3', (b, l) => b.startDay > l.endDay)).toBe(7);
    // an open one that starts after the end mark ends on its own first day
    for (const l of lanes)
      for (const b of l.bars)
        if (b.open && b.kind !== 'trt') expect(b.endDay).toBe(Math.max(b.startDay, l.endDay));
    // recorded ends after the end mark
    expect(past('line2', (b, l) => !b.open && b.endDay > l.endDay)).toBe(13);
    expect(past('line3', (b, l) => !b.open && b.endDay > l.endDay)).toBe(3);
    const subjects = lanes.filter((l) => l.lastDay > l.endDay);
    expect(subjects).toHaveLength(29);
    expect(subjects.every((l) => mark(l, 'alive'))).toBe(true);
  });

  it('same day: the first PD and the last known alive day for 4 subjects', () => {
    expect(
      count((l) => !!mark(l, 'pd') && mark(l, 'pd')!.date === row.get(l.usubjid)!['LSTALVDT']),
    ).toBe(4);
    expect(count((l) => !!mark(l, 'pd') && mark(l, 'pd')!.date === mark(l, 'alive')?.date)).toBe(4);
  });

  it('follow-up from 2 to 797 days; the domain is day 1 to 797', () => {
    expect(Math.max(...lanes.map((l) => l.endDay))).toBe(797);
    expect(Math.min(...lanes.map((l) => l.endDay))).toBe(2);
    expect(laneDomain(lanes)).toEqual([1, 797]);
    expect(Math.max(...lanes.map((l) => l.lastDay))).toBe(797);
  });

  it('sorts: by id, by the longest treatment, by the longest follow-up; ties by id', () => {
    const ids = (ls: Lane[]) => ls.map((l) => l.usubjid);
    const byId = sortLanes(lanes, 'id');
    expect(ids(byId)).toEqual(ids(lanes).sort());
    const t = sortLanes(lanes, 'treatment');
    for (let i = 1; i < t.length; i++) {
      const [a, b] = [t[i - 1]!, t[i]!];
      expect(
        a.treatmentDays > b.treatmentDays ||
          (a.treatmentDays === b.treatmentDays && a.usubjid < b.usubjid),
      ).toBe(true);
    }
    expect(t.slice(-7).every((l) => l.treatmentDays === 0)).toBe(true);
    const f = sortLanes(lanes, 'followup');
    for (let i = 1; i < f.length; i++) {
      const [a, b] = [f[i - 1]!, f[i]!];
      expect(a.endDay > b.endDay || (a.endDay === b.endDay && a.usubjid < b.usubjid)).toBe(true);
    }
  });
});

describe('panel lanes of the published seed', () => {
  it('responses: every OVR record, in date order', () => {
    for (const l of lanes) {
      const ovr = ovrOf.get(l.usubjid) ?? [];
      const rs = responseMarks(ovr, l.randdt);
      expect(rs).toHaveLength(ovr.length);
      for (let i = 1; i < rs.length; i++)
        expect(rs[i]!.date).toBeGreaterThanOrEqual(rs[i - 1]!.date);
      for (const r of rs) {
        expect(['CR', 'PR', 'SD', 'PD', 'NE']).toContain(r.value);
        expect(r.day).toBeGreaterThanOrEqual(1);
        expect(r.day).toBeLessThanOrEqual(l.endDay);
      }
    }
  });

  it('visits: SVOCCUR = Y with a date; days from RANDDT (SVSTDY counts from the first dose)', () => {
    let ticks = 0;
    let undated = 0;
    let minDay = Infinity;
    for (const l of lanes) {
      const rows = svOf.get(l.usubjid) ?? [];
      const vs = visitTicks(rows, l.randdt);
      undated += rows.filter((r) => r['SVOCCUR'] === 'N').length;
      expect(rows.filter((r) => r['SVOCCUR'] === 'N').every((r) => r['SVSTDTC'] === null)).toBe(
        true,
      );
      expect(vs).toHaveLength(rows.filter((r) => r['SVOCCUR'] === 'Y').length);
      const trt = bar(l, 'trt');
      for (const v of vs) {
        expect(v.day).toBe(isoToDays(v.iso)! - l.randdt + 1);
        // SVSTDY has no day 0 and counts from TRTSDT
        const r = rows.find((x) => x['VISITNUM'] === v.visitnum)!;
        if (trt) {
          const dy = v.date >= trt.start ? v.date - trt.start + 1 : v.date - trt.start;
          expect(r['SVSTDY']).toBe(dy);
        } else expect(r['SVSTDY']).toBeNull();
        expect(v.day).toBeLessThanOrEqual(l.lastDay);
        minDay = Math.min(minDay, v.day);
      }
      ticks += vs.length;
    }
    expect(undated).toBe(54);
    expect(minDay).toBe(-20);
    expect(ticks).toBeGreaterThan(0);
  });
});

describe('every part is drawn inside its own SVG (list and panel, every lane)', () => {
  const inside = (w: number, ext: [number, number], what: string) => {
    expect(ext[0], what).toBeGreaterThanOrEqual(0);
    expect(ext[1], what).toBeLessThanOrEqual(w);
  };
  const laneParts = (l: Lane, sc: ReturnType<typeof timeScale>, w: number, where: string) => {
    for (const b of l.bars)
      inside(
        w,
        partExtent(b.kind, sc, b.startDay, b.endDay, b.open),
        `${where} ${l.usubjid} ${b.kind}`,
      );
    for (const m of l.marks)
      inside(w, partExtent(m.kind, sc, m.day), `${where} ${l.usubjid} ${m.kind}`);
  };
  it('list: the domain of ADSL, lane areas of 480, 760 and 1140 px', () => {
    const [d0, d1] = laneDomain(lanes);
    for (const w of [480, 760, 1140]) {
      const sc = timeScale(d0, d1, w - PAD_LEFT - PAD_RIGHT, PAD_LEFT);
      for (const l of lanes) laneParts(l, sc, w, `list ${w}`);
    }
  });
  it("panel: each subject's own domain, 303, 320 and 400 px", () => {
    for (const l of lanes) {
      const vs = visitTicks(svOf.get(l.usubjid) ?? [], l.randdt);
      const rs = responseMarks(ovrOf.get(l.usubjid) ?? [], l.randdt);
      const [d0, d1] = panelDomain(l, vs, rs);
      for (const w of [303, 320, 400]) {
        const sc = timeScale(d0, d1, w - PANEL_PAD_LEFT - PAD_RIGHT, PANEL_PAD_LEFT);
        laneParts(l, sc, w, `panel ${w}`);
        for (const r of rs)
          inside(w, partExtent('response', sc, r.day), `panel ${w} ${l.usubjid} response`);
        for (const v of vs)
          inside(w, partExtent('visit', sc, v.day), `panel ${w} ${l.usubjid} visit`);
      }
    }
  });
});
