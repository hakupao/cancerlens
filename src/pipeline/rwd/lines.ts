/**
 * Treatment lines derived from component-level administrations (docs/rwd-data-spec.md §8).
 * The source exports do not say which line a dose belongs to; the lines are recovered from the
 * administration dates and components alone, by four rules applied in date order:
 *
 *   R1 start  the first administration starts line 1.
 *   R2 gap    an administration more than GAP_DAYS after the previous one starts a new line,
 *             whatever its components.
 *   R3 add    a component the line has not had starts a new line, unless it comes within
 *             WINDOW_DAYS of the line's start (then it joins the line's regimen).
 *   R4 drop   when some of the line's components stop for good while the rest go on, the rest
 *             form a new line from the first administration without the dropped ones, if that
 *             reduced regimen lasts: at least DROP_MIN_DATES administration dates spanning at
 *             least DROP_MIN_SPAN days, with none of the dropped components coming back before
 *             the line would end anyway (R2 or R3). A single held or reduced dose is not a drop.
 *
 * Precedence: R2, then R3, then R4. R4 is checked only after the regimen window (R3) has closed.
 * A dose reduction never starts a line (quantities are not read).
 */
export const WINDOW_DAYS = 21;
export const GAP_DAYS = 150;
export const DROP_MIN_DATES = 2;
export const DROP_MIN_SPAN = 28;

export interface Administration {
  day: number;
  code: string;
}

export interface DerivedLine {
  number: number;
  /** First administration of the line. */
  start: number;
  /** Last administration of the line. */
  end: number;
  /** Components given in the line, sorted. */
  components: string[];
  /** Distinct administration dates. */
  dates: number;
  /** The rule that started the line. */
  startedBy: 'R1' | 'R2' | 'R3' | 'R4';
}

interface Day {
  day: number;
  codes: Set<string>;
}

const sorted = (s: Iterable<string>) => [...s].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

function byDay(admins: readonly Administration[]): Day[] {
  const m = new Map<number, Set<string>>();
  for (const a of admins) {
    const s = m.get(a.day);
    if (s) s.add(a.code);
    else m.set(a.day, new Set([a.code]));
  }
  return [...m.entries()].sort((a, b) => a[0] - b[0]).map(([day, codes]) => ({ day, codes }));
}

const hasNew = (codes: Set<string>, regimen: Set<string>) => {
  for (const c of codes) if (!regimen.has(c)) return true;
  return false;
};

/**
 * R4 at day i: the days from i on that would stay in the current line under R2 / R3 (the tail)
 * use only a strict subset S of the regimen, the day before i used a component outside S, and
 * the tail lasts. Returns S, or null.
 */
function dropAt(days: readonly Day[], i: number, regimen: Set<string>): Set<string> | null {
  const prev = days[i - 1];
  const first = days[i];
  if (!prev || !first) return null;
  const tail = new Set<string>();
  let last = first.day;
  let count = 0;
  for (let k = i; k < days.length; k += 1) {
    const d = days[k] as Day;
    if (k > i && d.day - (days[k - 1] as Day).day > GAP_DAYS) break;
    if (hasNew(d.codes, regimen)) break;
    for (const c of d.codes) tail.add(c);
    last = d.day;
    count += 1;
  }
  if (tail.size === 0 || tail.size >= regimen.size) return null;
  let dropped = false;
  for (const c of prev.codes) if (!tail.has(c)) dropped = true;
  if (!dropped) return null;
  if (count < DROP_MIN_DATES || last - first.day < DROP_MIN_SPAN) return null;
  return tail;
}

export function deriveLines(admins: readonly Administration[]): DerivedLine[] {
  const days = byDay(admins);
  const lines: DerivedLine[] = [];
  let regimen = new Set<string>();
  let given = new Set<string>();
  let cur: DerivedLine | null = null;
  const open = (d: Day, by: DerivedLine['startedBy'], reg: Set<string>) => {
    if (cur) cur.components = sorted(given);
    cur = {
      number: lines.length + 1,
      start: d.day,
      end: d.day,
      components: [],
      dates: 0,
      startedBy: by,
    };
    lines.push(cur);
    regimen = new Set(reg);
    given = new Set();
  };
  for (let i = 0; i < days.length; i += 1) {
    const d = days[i] as Day;
    const line = cur as DerivedLine | null;
    if (!line) open(d, 'R1', d.codes);
    else if (d.day - line.end > GAP_DAYS) open(d, 'R2', d.codes);
    else if (hasNew(d.codes, regimen)) {
      if (d.day - line.start <= WINDOW_DAYS) for (const c of d.codes) regimen.add(c);
      else open(d, 'R3', d.codes);
    } else if (d.day - line.start > WINDOW_DAYS) {
      const s = dropAt(days, i, regimen);
      if (s) open(d, 'R4', s);
    }
    const now = cur as unknown as DerivedLine;
    now.end = d.day;
    now.dates += 1;
    for (const c of d.codes) given.add(c);
  }
  if (cur) (cur as DerivedLine).components = sorted(given);
  return lines;
}
