/**
 * The response section against its independent reference (scripts/reference/response_reference.py,
 * statsmodels and plain Python on response-inputs.json): the engine's response rates and their
 * intervals for BOR and CBOR, the page model's waterfall (every bar: subject, value, colour), the
 * subjects without a bar, the spider lines, every swimmer lane and the Sankey counts. Subjects are
 * positions; the SHA-256 of the ids in that order ties the positions to the page's subjects.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { run, type FlowResult } from '../../src/engine/aggregate/index.ts';
import type { ResponseResult } from '../../src/engine/analysis/index.ts';
import { prepare, type Prepared } from '../../src/engine/query/index.ts';
import type { Row } from '../../src/pipeline/adam/types.ts';
import { PUBLISHED_SEED, runPipeline, sha256Text } from '../../src/pipeline/index.ts';
import { responseRows, type ResponseRows } from '../../src/ui/analysis/responseRows.ts';
import { BOR_MARK } from '../../src/ui/charts/tokens.ts';
import { responseBody, SUBSEQUENT } from '../../src/ui/pages/requests.ts';
import { buildResponseInputs } from '../lib/response-reference-inputs.ts';

const DIR = new URL('../reference/', import.meta.url);
const RAW = readFileSync(new URL('response-inputs.json', DIR));
const EX = JSON.parse(readFileSync(new URL('response-expected.json', DIR), 'utf8')) as {
  inputsSha256: string;
  idsSha256: string;
  versions: Record<string, string>;
  orr: Record<
    'BOR' | 'CBOR',
    {
      arms: Record<
        string,
        { n: number; counts: Record<string, number>; x: number; lower: number; upper: number }
      >;
      difference: {
        status: string;
        estimate: number | null;
        lower: number | null;
        upper: number | null;
      };
    }
  >;
  waterfall: {
    bars: { pos: number; pchg: number; bor: string; cbor: string }[];
    noBar: { pos: number; bor: string; cbor: string }[];
  };
  spider: { pos: number; points: number; firstDay: number; last: [number, number]; min: number }[];
  swimmer: Record<
    'BOR' | 'CBOR',
    {
      pos: number;
      end: number;
      death: boolean;
      bars: [string, number, number, boolean][];
      pd: number | null;
      response: number | null;
    }[]
  >;
  sankey: { nodes: Record<string, number>[]; links: [string, string, number][][] };
};
const ITT = { v: 1, population: 'ITT', where: { and: [] } };
const TOL = 9; // decimal places: 1e-9

let P: Prepared;
let ids: string[];
let rows: Record<'BOR' | 'CBOR', ResponseRows>;
let compared = 0;
beforeAll(() => {
  const { adam } = runPipeline(PUBLISHED_SEED);
  const d = adam.datasets as Record<string, Row[]>;
  P = prepare(adam);
  ids = d['ADSL']!.filter((r) => r['ITTFL'] === 'Y').map((r) => String(r['USUBJID']));
  const data = { adsl: d['ADSL']!, adrs: d['ADRS']!, adtr: d['ADTR']!, adtte: d['ADTTE']! };
  rows = { BOR: responseRows(data, ids, 'BOR'), CBOR: responseRows(data, ids, 'CBOR') };
}, 60_000);
const pos = (u: string) => ids.indexOf(u);

describe('the reference files', () => {
  it('response-inputs.json is what the pipeline produces now (rerun make-response-inputs.ts and response_reference.py if not)', async () => {
    expect(JSON.parse(RAW.toString('utf8'))).toEqual(
      JSON.parse(JSON.stringify(await buildResponseInputs())),
    );
  });
  it('response-expected.json was computed from these inputs with the pinned versions', () => {
    expect(EX.inputsSha256).toBe(createHash('sha256').update(RAW).digest('hex'));
    expect(EX.versions).toMatchObject({
      lifelines: '0.30.3',
      statsmodels: '0.15.0',
      scipy: '1.18.1',
      mpmath: '1.3.0',
    });
  });
  it('the positions are the page subjects: the SHA-256 of the ids in ADSL order, which is id order', () => {
    expect(EX.idsSha256).toBe(sha256Text(ids.join('\n')));
    expect([...ids].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))).toEqual(ids);
  });
});

describe('objective response rate (engine) against statsmodels', () => {
  it.each(['BOR', 'CBOR'] as const)('%s', (p) => {
    const r = run(P, { ...responseBody(p), group: ITT }) as ResponseResult;
    const ex = EX.orr[p];
    for (const row of r.rows) {
      const e = ex.arms[String(row.key)]!;
      expect(row.n).toBe(e.n);
      expect(row.counts).toEqual(e.counts);
      expect(row.orr.x).toBe(e.x);
      expect(row.orr.lower).toBeCloseTo(e.lower, TOL);
      expect(row.orr.upper).toBeCloseTo(e.upper, TOL);
      compared += 10;
    }
    expect(r.difference!.status).toBe(ex.difference.status);
    expect(r.difference!.estimate).toBeCloseTo(ex.difference.estimate!, 12);
    expect(r.difference!.lower).toBeCloseTo(ex.difference.lower!, TOL);
    expect(r.difference!.upper).toBeCloseTo(ex.difference.upper!, TOL);
    compared += 3;
  });
});

describe('waterfall: one bar per subject with a measurement in the window, both ways', () => {
  it('the bars: the same subjects in the same order, each value within 1e-9, each colour its BOR / CBOR', () => {
    for (const p of ['BOR', 'CBOR'] as const) {
      const w = rows[p].waterfall;
      expect(w.map((s) => pos(s.usubjid))).toEqual(EX.waterfall.bars.map((b) => b.pos));
      w.forEach((s, i) => {
        const e = EX.waterfall.bars[i]!;
        expect(s.best).toBeCloseTo(e.pchg, TOL);
        expect(s.bor).toBe(p === 'BOR' ? e.bor : e.cbor);
        expect(BOR_MARK[s.bor!]).toBe(`bor-${(p === 'BOR' ? e.bor : e.cbor).toLowerCase()}-mark`);
      });
      compared += w.length * 3;
    }
    expect(rows.BOR.waterfall).toHaveLength(451);
  });
  it('the subjects without a bar, and per category: the stacked bar = bars of that colour + those without one', () => {
    for (const p of ['BOR', 'CBOR'] as const) {
      expect(rows[p].noBar.map((s) => pos(s.usubjid))).toEqual(
        EX.waterfall.noBar.map((b) => b.pos),
      );
      const r = run(P, { ...responseBody(p), group: ITT }) as ResponseResult;
      for (const c of ['CR', 'PR', 'SD', 'PD', 'NE'] as const) {
        const total = r.rows.reduce((a, x) => a + x.counts[c], 0);
        const bars = rows[p].waterfall.filter((s) => s.bor === c).length;
        const none = rows[p].noBar.filter((s) => s.bor === c).length;
        expect(total, `${p} ${c}`).toBe(bars + none);
        compared += 1;
      }
    }
    expect(rows.BOR.noBar).toHaveLength(16);
    expect(rows.BOR.noBar.every((s) => s.bor === 'NE')).toBe(true);
  });
});

describe('spider and swimmer', () => {
  it('every spider line: points, first day, last point and lowest change', () => {
    const s = rows.BOR.spider;
    expect(s.map((l) => pos(l.subject.usubjid)).sort((a, b) => a - b)).toEqual(
      EX.spider.map((x) => x.pos),
    );
    for (const e of EX.spider) {
      const l = s.find((x) => pos(x.subject.usubjid) === e.pos)!;
      const pts = l.points.slice(1);
      expect(l.points).toHaveLength(e.points);
      expect(l.points[0]).toEqual({ day: 0, month: 0, pchg: 0 });
      expect(pts[0]!.day).toBe(e.firstDay);
      expect([pts.at(-1)!.day, pts.at(-1)!.pchg]).toEqual(e.last);
      expect(Math.min(...pts.map((x) => x.pchg))).toBeCloseTo(e.min, TOL);
      compared += 5;
    }
    expect(s).toHaveLength(453);
  });
  it.each(['BOR', 'CBOR'] as const)(
    'every swimmer lane (%s): bars, end, progression, first response',
    (p) => {
      const lanes = rows[p].lanes;
      expect(lanes.map((l) => pos(l.subject.usubjid)).sort((a, b) => a - b)).toEqual(
        EX.swimmer[p].map((x) => x.pos),
      );
      for (const e of EX.swimmer[p]) {
        const l = lanes.find((x) => pos(x.subject.usubjid) === e.pos)!;
        expect(l.lane.endDay).toBe(e.end);
        expect(l.lane.marks.some((m) => m.kind === 'death')).toBe(e.death);
        expect(l.lane.bars.map((b) => [b.kind, b.startDay, b.endDay, b.open])).toEqual(e.bars);
        expect(l.lane.marks.find((m) => m.kind === 'pd')?.day ?? null).toBe(e.pd);
        expect(l.firstResponse?.day ?? null).toBe(e.response);
        compared += 4 + e.bars.length * 4;
      }
    },
  );
});

describe('Sankey (engine flow) against the reference counts', () => {
  it('every node and link', () => {
    const f = run(P, { ...SUBSEQUENT, group: ITT }) as FlowResult;
    const k = (v: unknown) => (v === null ? 'null' : String(v));
    for (const [i, nodes] of EX.sankey.nodes.entries())
      for (const [key, n] of Object.entries(nodes)) {
        expect(f.nodes.find((x) => x.step === i && k(x.key) === key)!.subjects).toBe(n);
        compared += 1;
      }
    for (const [i, links] of EX.sankey.links.entries()) {
      const got = f.links.filter((l) => l.step === i).map((l) => [k(l.from), k(l.to), l.subjects]);
      expect(got.sort()).toEqual([...links].sort());
      compared += links.length;
    }
  });
  it(`compared more than 5000 numbers`, () => {
    console.log(`RESPONSE REFERENCE ${compared} items`);
    expect(compared).toBeGreaterThan(5000);
  });
});
