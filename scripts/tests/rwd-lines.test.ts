import { describe, expect, it } from 'vitest';
import {
  DROP_MIN_DATES,
  DROP_MIN_SPAN,
  GAP_DAYS,
  WINDOW_DAYS,
  deriveLines,
  type Administration,
} from '../../src/pipeline/rwd/lines.ts';
import {
  CANCERS,
  FIRST_LINE_CHOICE,
  LATER_LINE_CHOICE,
  RWD_SPEC,
  regimen,
  type Cancer,
} from '../../src/pipeline/rwd/design.ts';
import { RWD_PUBLISHED_SEED } from '../../src/pipeline/rwd/index.ts';
import { simulate } from '../../src/pipeline/rwd/generate.ts';

/** Cycles of one regimen: `n` administration days `every` days apart from `from`. */
function cycles(codes: readonly string[], from: number, n: number, every: number) {
  const out: Administration[] = [];
  for (let k = 0; k < n; k += 1)
    for (const code of codes) out.push({ day: from + k * every, code });
  return out;
}
const summary = (a: Administration[]) =>
  deriveLines(a).map((l) => `${l.startedBy} ${l.components.join('+')} ${l.start}-${l.end}`);

describe('line rules R1-R4 (docs/rwd-data-spec.md §8)', () => {
  it('R1: the first administration starts line 1; one regimen stays one line', () => {
    expect(summary(cycles(['X', 'Y'], 0, 5, 21))).toEqual(['R1 X+Y 0-84']);
    expect(deriveLines([])).toEqual([]);
  });

  it('R2: a gap of more than 150 days starts a new line, even with the same components', () => {
    const a = [...cycles(['X'], 0, 3, 28), ...cycles(['X'], 56 + GAP_DAYS + 1, 2, 28)];
    expect(summary(a)).toEqual(['R1 X 0-56', `R2 X ${207}-${235}`]);
    const b = [...cycles(['X'], 0, 3, 28), ...cycles(['X'], 56 + GAP_DAYS, 2, 28)];
    expect(summary(b)).toEqual(['R1 X 0-234']);
  });

  it('R3: a new component within 21 days of the start joins the line; later it starts a new one', () => {
    const joined = [
      { day: 0, code: 'X' },
      { day: WINDOW_DAYS, code: 'Y' },
      ...cycles(['X', 'Y'], 42, 3, 21),
    ];
    expect(summary(joined)).toEqual(['R1 X+Y 0-84']);
    const added = [...cycles(['X'], 0, 2, 21), { day: WINDOW_DAYS + 1, code: 'Y' }];
    expect(summary(added)).toEqual(['R1 X 0-21', 'R3 Y 22-22']);
  });

  it('R4: a lasting drop of components starts a new line at the first reduced administration', () => {
    const a = [...cycles(['B01', 'B02'], 0, 4, 28), ...cycles(['B02'], 130, 3, 28)];
    expect(summary(a)).toEqual(['R1 B01+B02 0-84', 'R4 B02 130-186']);
  });

  it('R4 threshold: at least 2 administration dates spanning at least 28 days', () => {
    const base = cycles(['A', 'B'], 0, 4, 21);
    expect(DROP_MIN_DATES).toBe(2);
    // two dates exactly DROP_MIN_SPAN apart: a new line
    expect(
      summary([...base, { day: 100, code: 'A' }, { day: 100 + DROP_MIN_SPAN, code: 'A' }]),
    ).toEqual(['R1 A+B 0-63', 'R4 A 100-128']);
    // one day short, or only one date: the same line
    expect(
      summary([...base, { day: 100, code: 'A' }, { day: 99 + DROP_MIN_SPAN, code: 'A' }]),
    ).toEqual(['R1 A+B 0-127']);
    expect(summary([...base, { day: 100, code: 'A' }])).toEqual(['R1 A+B 0-100']);
  });

  it('R4: a held component that comes back is not a drop', () => {
    const a = [
      ...cycles(['A', 'B'], 0, 3, 21),
      ...cycles(['A'], 63, 3, 21), // B held for three cycles
      ...cycles(['A', 'B'], 126, 2, 21),
    ];
    expect(summary(a)).toEqual(['R1 A+B 0-147']);
  });

  it('R4 steps down more than once (three components, then two, then one)', () => {
    const a = [
      ...cycles(['A', 'B', 'C'], 0, 3, 21),
      ...cycles(['A', 'B'], 63, 3, 21),
      ...cycles(['A'], 126, 3, 21),
    ];
    expect(summary(a)).toEqual(['R1 A+B+C 0-42', 'R4 A+B 63-105', 'R4 A 126-168']);
  });

  it('R4 is not checked inside the regimen window', () => {
    // components that start a few days apart are one regimen, not a drop
    const a = [
      { day: 0, code: 'A' },
      { day: 0, code: 'B' },
      { day: 7, code: 'A' },
      ...cycles(['A', 'B'], 21, 4, 21),
    ];
    expect(summary(a)).toEqual(['R1 A+B 0-84']);
  });

  it('a drop that starts inside the 21-day window never starts a line (the day before must still have the dropped component)', () => {
    // A+B on day 0, then A alone from day 7 on, for months: R4 is not checked on day 7 (inside
    // the window), and on the first day after the window the day before already lacked B
    const a = [...cycles(['A', 'B'], 0, 1, 21), ...cycles(['A'], 7, 8, 21)];
    expect(summary(a)).toEqual(['R1 A+B 0-154']);
    // the same with the drop on day 14
    const b = [...cycles(['A', 'B'], 0, 1, 21), ...cycles(['A'], 14, 8, 21)];
    expect(summary(b)).toEqual(['R1 A+B 0-161']);
  });

  it('the R4 tail stops at a gap over 150 days: a single reduced dose before the gap is not a drop', () => {
    const a = [
      ...cycles(['A', 'B'], 0, 3, 21),
      { day: 100, code: 'A' },
      ...cycles(['A'], 100 + GAP_DAYS + 50, 3, 21),
    ];
    expect(summary(a)).toEqual(['R1 A+B 0-100', 'R2 A 300-342']);
  });

  it('precedence: a gap over 150 days wins over a new component and a drop', () => {
    const a = [...cycles(['A', 'B'], 0, 2, 21), ...cycles(['C'], 21 + GAP_DAYS + 5, 2, 21)];
    expect(deriveLines(a).map((l) => l.startedBy)).toEqual(['R1', 'R2']);
    const b = [...cycles(['A', 'B'], 0, 2, 21), ...cycles(['A'], 21 + GAP_DAYS + 5, 3, 21)];
    expect(deriveLines(b).map((l) => l.startedBy)).toEqual(['R1', 'R2']);
  });

  it('a dose reduction is not read (administrations carry no quantity)', () => {
    const a = cycles(['A'], 0, 6, 28);
    expect(deriveLines(a)).toHaveLength(1);
  });

  it('counts administration dates and keeps the components sorted', () => {
    const [l] = deriveLines([...cycles(['Z', 'A'], 0, 3, 21)]);
    expect(l).toMatchObject({ number: 1, dates: 3, components: ['A', 'Z'] });
  });
});

/** Every line n -> n+1 the generator can produce: first-line classes and later-pool classes,
 * followed by a later-pool class not used before. */
function transitions(): { cancer: Cancer; from: string; to: string }[] {
  const out: { cancer: Cancer; from: string; to: string }[] = [];
  const seen = new Set<string>();
  for (const cancer of CANCERS) {
    const firsts = Object.values(FIRST_LINE_CHOICE[cancer]).flatMap((w) => w.map(([c]) => c));
    const laterPools = Object.values(LATER_LINE_CHOICE[cancer]).map((w) => w.map(([c]) => c));
    const from = new Set([...firsts, ...laterPools.flat()]);
    for (const a of from)
      for (const pool of laterPools)
        for (const b of pool) {
          const k = `${cancer}:${a}>${b}`;
          if (a === b || seen.has(k)) continue;
          seen.add(k);
          out.push({ cancer, from: a, to: b });
        }
  }
  return out;
}

describe('every reachable line transition is split as the rules say', () => {
  const all = transitions();
  it('enumerates the transitions, including the subset ones', () => {
    const subset = all.filter((t) => {
      const a = regimen(t.cancer, t.from).components;
      return regimen(t.cancer, t.to).components.every((c) => a.includes(c));
    });
    expect(all.length).toBeGreaterThan(50);
    // the reduced-regimen switches the generator can make (spec/rwd.json)
    expect(subset.map((t) => `${t.cancer} ${t.from}>${t.to}`).sort()).toEqual([
      'BREAST CDK_ENDO>ENDO',
      'BREAST CHEMO_IO>CHEMO',
      'BREAST HER2_CHEMO>CHEMO',
      'NSCLC CHEMO_IO>PLAT_DOUBLET',
      'PROSTATE ADT_ARPI>ARPI',
      'PROSTATE ADT_CHEMO>TAXANE',
    ]);
  });

  it.each(all.map((t) => [`${t.cancer} ${t.from} > ${t.to}`, t] as const))('%s', (_, t) => {
    const a = regimen(t.cancer, t.from);
    const b = regimen(t.cancer, t.to);
    // line 1: 4 cycles; 30 days after its last cycle, line 2: 3 cycles
    const second = 3 * a.cycleDays + a.cycleDays + 30;
    const admins = [
      ...cycles(a.components, 0, 4, a.cycleDays),
      ...cycles(b.components, second, 3, b.cycleDays),
    ];
    const lines = deriveLines(admins);
    const isSubset = b.components.every((c) => a.components.includes(c));
    expect(lines.map((l) => l.components)).toEqual([
      [...a.components].sort(),
      [...b.components].sort(),
    ]);
    expect(lines[1]).toMatchObject({ start: second, startedBy: isSubset ? 'R4' : 'R3' });
  });
});

describe('reconciliation with the generator on the published seed', () => {
  it('derived lines equal the latent lines, except in named, documented cases', () => {
    // judged administration by administration: each administration carries the number of the
    // planned line it was given in; a derived line matches when it holds exactly the
    // administrations of one planned line
    const cats: Record<string, number> = {};
    for (const p of simulate(RWD_PUBLISHED_SEED)) {
      const derived = deriveLines(p.admins.map((a) => ({ day: a.day, code: a.code })));
      const lineOf = (day: number) => derived.find((d) => day >= d.start && day <= d.end)!;
      const noAdmin = p.lines.some((l) => !p.admins.some((a) => a.line === l.number));
      let split = false;
      let merged = false;
      let unexplained = false;
      for (const l of p.lines) {
        const ds = new Set(p.admins.filter((a) => a.line === l.number).map((a) => lineOf(a.day)));
        if (ds.size > 1) {
          split = true;
          // every extra piece must have been started by the gap rule
          const pieces = [...ds].sort((x, y) => x.start - y.start).slice(1);
          if (pieces.some((d) => d.startedBy !== 'R2')) unexplained = true;
        }
      }
      for (const d of derived) {
        const ls = [...new Set(p.admins.filter((a) => lineOf(a.day) === d).map((a) => a.line))];
        if (ls.length > 1) {
          merged = true;
          // only a reduced regimen (a subset of the line before) may be merged into it
          for (let k = 1; k < ls.length; k += 1) {
            const before = regimen(p.cancer, p.lines[ls[k - 1]! - 1]!.cls).components;
            const after = regimen(p.cancer, p.lines[ls[k]! - 1]!.cls).components;
            if (!after.every((c) => before.includes(c))) unexplained = true;
          }
        }
      }
      const cat = unexplained
        ? 'unexplained'
        : noAdmin
          ? 'line with no recorded administration'
          : split && merged
            ? 'split and merged'
            : split
              ? 'split by a record gap over 150 days'
              : merged
                ? 'reduced regimen too short for R4'
                : 'match';
      cats[cat] = (cats[cat] ?? 0) + 1;
    }
    expect(cats).toEqual({
      match: 2487,
      'line with no recorded administration': 19,
      'split by a record gap over 150 days': 78,
      'reduced regimen too short for R4': 15,
      'split and merged': 1,
    });
  });

  it('every regimen class of the spec has a concept, and components belong to the cancer', () => {
    for (const cancer of CANCERS) {
      const codes = new Set(RWD_SPEC.cancers[cancer].components.map((c) => c.code));
      for (const r of RWD_SPEC.cancers[cancer].regimens)
        for (const c of r.components) expect(codes.has(c), `${cancer} ${r.class} ${c}`).toBe(true);
    }
  });
});
