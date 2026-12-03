/**
 * The groups of the "one population everywhere" check (e2e/consistency.spec.ts) and the counts
 * the engine gives for them on the published seed. On the published data ITT and SAF give the
 * same results for most outputs, so the default group cannot show that a tile used another
 * population: these groups are chosen so that the populations' counts differ (Japan: SCREENED 83,
 * ITT 63, SAF 61), plus a small group and an empty one.
 *
 * Every page counts the current group, with two kinds of denominator besides the group itself:
 * the arms (`ADSL.TRT01P`, patients without an arm are not in an arm column) and the safety
 * tiles, which run the group's conditions in the safety population by actual arm
 * (`ADSL.TRT01A`; src/ui/home/Readout.tsx, HomeCharts.tsx, the analysis page's safety section).
 */
import { run } from '../../src/engine/aggregate/index.ts';
import { evaluate, type Prepared } from '../../src/engine/query/index.ts';

const JAPAN = [{ field: 'ADSL.COUNTRY', op: 'in', value: ['JPN'] }];
const group = (population: string, and: unknown[]) => ({ v: 1, population, where: { and } });

export const GROUPS = [
  { name: 'ITT, Japan', group: group('ITT', JAPAN) },
  { name: 'SAF, Japan', group: group('SAF', JAPAN) },
  { name: 'RSEVAL, Japan', group: group('RSEVAL', JAPAN) },
  { name: 'SCREENED, Japan', group: group('SCREENED', JAPAN) },
  {
    name: 'small: ITT, age 80 or more',
    group: group('ITT', [{ field: 'ADSL.AGE', op: 'between', value: { min: 80 } }]),
  },
  {
    name: 'empty: ITT, age 95 or more',
    group: group('ITT', [{ field: 'ADSL.AGE', op: 'between', value: { min: 95 } }]),
  },
] as const;

/** The two arms in the order of the pages' columns: experimental, then control. */
export const ARM_ORDER = ['KVR-3318 + Chemotherapy + Biologic', 'Chemotherapy + Biologic'] as const;

export interface Expected {
  /** patients in the group */
  n: number;
  /** of them, per planned arm (ARM_ORDER) */
  arms: [number, number];
  /** the group's conditions in the safety population, per actual arm (ARM_ORDER) */
  safArms: [number, number];
  /** the same group in each population */
  byPopulation: Record<string, number>;
}

function perArm(p: Prepared, g: unknown, field: string): [number, number] {
  const r = run(p, {
    v: 1,
    type: 'aggregate',
    source: 'ADSL',
    by: [{ field, missing: false }],
    metric: { count: 'subjects' },
    group: g,
  });
  if (!r.ok || r.type !== 'aggregate') throw new Error(JSON.stringify(r));
  const cells = r.cells as { key: unknown[]; subjects?: number }[];
  const of = (arm: string) => cells.find((c) => c.key[0] === arm)?.subjects ?? 0;
  return [of(ARM_ORDER[0]), of(ARM_ORDER[1])];
}

export function expected(p: Prepared, g: { population: string; where: unknown }): Expected {
  const count = (x: unknown) => {
    const r = evaluate(p, x as never);
    if (!r.ok) throw new Error(JSON.stringify(r));
    return r.count;
  };
  const byPopulation = Object.fromEntries(
    ['SCREENED', 'ITT', 'SAF', 'RSEVAL'].map((pop) => [pop, count({ ...g, population: pop })]),
  );
  return {
    n: count(g),
    arms: perArm(p, g, 'ADSL.TRT01P'),
    safArms: perArm(p, { ...g, population: 'SAF' }, 'ADSL.TRT01A'),
    byPopulation,
  };
}

/**
 * The groups can tell the populations apart: for each group named after a population, the
 * populations whose counts must differ from its own do (SCREENED / ITT / SAF pairwise); the small
 * group has 1-15 patients, the empty one none. ITT and RSEVAL are reported when they cannot be
 * told apart (a note, not a failure: it is a property of the data).
 */
export function groupProblems(rows: readonly { name: string; population: string; e: Expected }[]): {
  problems: string[];
  notes: string[];
} {
  const problems: string[] = [];
  const notes: string[] = [];
  if (rows.length === 0) problems.push('no groups');
  // the population each group really runs in (its `population`), not what its name says
  const kinds = rows.filter((r) => !r.name.startsWith('small') && !r.name.startsWith('empty'));
  const pops = new Set(kinds.map((r) => r.population));
  for (const p of ['ITT', 'SAF', 'RSEVAL', 'SCREENED'])
    if (!pops.has(p)) problems.push(`no group in population ${p}`);
  for (const { name, population, e } of rows) {
    const b = e.byPopulation;
    if (b[population] !== e.n)
      problems.push(
        `${name}: N ${e.n} is not its population's count (${population} ${b[population]})`,
      );
    if (name.startsWith('small') && !(e.n >= 1 && e.n <= 15))
      problems.push(`${name}: N = ${e.n}, not 1-15`);
    if (name.startsWith('empty') && e.n !== 0) problems.push(`${name}: N = ${e.n}, not 0`);
    if (name.startsWith('small') || name.startsWith('empty')) continue;
    const pairs: [string, string][] = [
      ['SCREENED', 'ITT'],
      ['ITT', 'SAF'],
      ['SCREENED', 'SAF'],
    ];
    for (const [a, c] of pairs)
      if (b[a] === b[c])
        problems.push(
          `${name}: ${a} and ${c} both count ${b[a]}: a swap between them would not show`,
        );
    if (b['ITT'] === b['RSEVAL'])
      notes.push(
        `${name}: ITT and RSEVAL both count ${b['ITT']} (every ITT patient is response-evaluable on this seed)`,
      );
  }
  return { problems, notes: [...new Set(notes)] };
}
