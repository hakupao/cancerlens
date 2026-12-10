/**
 * Entry checks of the statistics functions. Bad input here is a programming error (requests are
 * validated before they reach the numeric core), so it throws a StatsInputError with a stable
 * code instead of returning NaN or looping.
 */
export type StatsErrorCode =
  | 'NOT_ARRAY'
  | 'LENGTH'
  | 'TOO_LARGE'
  | 'TIME'
  | 'EVENT'
  | 'LABEL'
  | 'VALUE'
  | 'COUNT'
  | 'TABLE'
  | 'LEVEL'
  | 'OPTION';

export class StatsInputError extends Error {
  readonly code: StatsErrorCode;
  constructor(code: StatsErrorCode, message: string) {
    super(`${code}: ${message}`);
    this.name = 'StatsInputError';
    this.code = code;
  }
}

/** A group or stratum label: strings, or finite numbers, never mixed. */
export type Label = string | number;

/** Inputs longer than this are refused, so every loop has a known bound. */
export const MAX_LENGTH = 1_000_000;

const fail = (code: StatsErrorCode, message: string): never => {
  throw new StatsInputError(code, message);
};

/** A plain array or a typed array, read into a fresh array (its length is read once). */
export function list(x: unknown, name: string): unknown[] {
  if (!Array.isArray(x) && !(ArrayBuffer.isView(x) && !(x instanceof DataView)))
    fail('NOT_ARRAY', `${name} is not an array`);
  const a = x as ArrayLike<unknown>;
  const n = a.length;
  if (!(n <= MAX_LENGTH)) fail('TOO_LARGE', `${name} has more than ${MAX_LENGTH} entries`);
  const out = new Array<unknown>(n);
  for (let i = 0; i < n; i++) out[i] = a[i];
  return out;
}

export function sameLength(n: number, other: readonly unknown[], name: string) {
  if (other.length !== n) fail('LENGTH', `${name} has ${other.length} entries, expected ${n}`);
}

/** Times: finite numbers >= 0. */
export function times(x: unknown, name = 'time'): number[] {
  const a = list(x, name);
  for (let i = 0; i < a.length; i++) {
    const v = a[i];
    if (typeof v !== 'number' || !Number.isFinite(v) || v < 0)
      fail('TIME', `${name}[${i}] is not a finite number >= 0`);
  }
  return a as number[];
}

/** Event indicators: exactly 0 or 1. */
export function events(x: unknown, n: number, name = 'event'): (0 | 1)[] {
  const a = list(x, name);
  sameLength(n, a, name);
  for (let i = 0; i < a.length; i++)
    if (a[i] !== 0 && a[i] !== 1) fail('EVENT', `${name}[${i}] is not 0 or 1`);
  return a as (0 | 1)[];
}

/** Competing-risk status codes: 0 (censored) or a positive integer (the cause). */
export function causes(x: unknown, n: number, name = 'status'): number[] {
  const a = list(x, name);
  sameLength(n, a, name);
  for (let i = 0; i < a.length; i++) {
    const v = a[i];
    if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < 0)
      fail('EVENT', `${name}[${i}] is not 0 or a positive integer`);
  }
  return a as number[];
}

/** The cause of interest: a positive integer. */
export function cause(x: unknown): number {
  if (typeof x !== 'number' || !Number.isSafeInteger(x) || x < 1)
    fail('OPTION', 'cause is a positive integer');
  return x as number;
}

/** Finite numbers. */
export function values(x: unknown, name: string, n?: number): number[] {
  const a = list(x, name);
  if (n !== undefined) sameLength(n, a, name);
  for (let i = 0; i < a.length; i++) {
    const v = a[i];
    if (typeof v !== 'number' || !Number.isFinite(v))
      fail('VALUE', `${name}[${i}] is not a finite number`);
  }
  return a as number[];
}

/** Labels: all strings or all finite numbers. */
export function labels(x: unknown, n: number, name: string): Label[] {
  const a = list(x, name);
  sameLength(n, a, name);
  let kind: string | null = null;
  for (let i = 0; i < a.length; i++) {
    const v = a[i];
    const k = typeof v;
    if (!(k === 'string' || (k === 'number' && Number.isFinite(v))))
      fail('LABEL', `${name}[${i}] is not a string or a finite number`);
    if (kind === null) kind = k;
    else if (k !== kind) fail('LABEL', `${name} mixes strings and numbers`);
  }
  return a as Label[];
}

/** A count: a non-negative safe integer. */
export function count(x: unknown, name: string): number {
  if (typeof x !== 'number' || !Number.isSafeInteger(x) || x < 0)
    fail('COUNT', `${name} is not a non-negative integer`);
  return x as number;
}

/** A confidence level strictly between 0 and 1. */
export function level(x: unknown): number {
  if (typeof x !== 'number' || !(x > 0 && x < 1)) fail('LEVEL', 'level is a number in (0, 1)');
  return x as number;
}

/** A total order on labels: numbers numerically, strings by UTF-16 code unit. */
export const compareLabels = (a: Label, b: Label): number => (a < b ? -1 : a > b ? 1 : 0);

/** The distinct labels, sorted, and the index of each entry. */
export function levelsOf(a: readonly Label[]): { levels: Label[]; index: Int32Array } {
  const levels = [...new Set(a)].sort(compareLabels);
  const at = new Map<Label, number>();
  levels.forEach((l, i) => at.set(l, i));
  const index = new Int32Array(a.length);
  for (let i = 0; i < a.length; i++) index[i] = at.get(a[i]!)!;
  return { levels, index };
}
