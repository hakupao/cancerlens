/** Reading request input defensively: error collection and small helpers. */
import type { Value } from '../fields.ts';
import type { Catalog, FieldInfo } from '../query/catalog.ts';
import { LIMITS, type QueryError } from '../query/types.ts';
import type { RequestError, RequestErrorCode } from './types.ts';

export type Obj = Record<string, unknown>;
export const isObj = (x: unknown): x is Obj =>
  typeof x === 'object' && x !== null && !Array.isArray(x);
export const has = (o: Obj, k: string) => Object.prototype.hasOwnProperty.call(o, k);
export const show = (v: unknown) => (typeof v === 'string' ? JSON.stringify(v) : typeof v);
export const join = (path: string, key: string) => (path === '' ? key : `${path}.${key}`);
export const zero = (n: number) => (n === 0 ? 0 : n); // -0 -> 0
export const finite = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);

export class Ctx {
  errors: RequestError[] = [];
  readonly cat: Catalog;
  constructor(cat: Catalog) {
    this.cat = cat;
  }
  err(code: RequestErrorCode, path: string, message: string): null {
    if (this.errors.length < LIMITS.errors) this.errors.push({ code, path, message });
    return null;
  }
  /** Errors of an embedded group or condition, their paths under `prefix`. */
  adopt(errors: readonly QueryError[], prefix: string) {
    for (const e of errors)
      this.err(e.code, e.path === '' ? prefix : join(prefix, e.path), e.message);
  }
  unknownKeys(x: Obj, allowed: ReadonlySet<string>, path: string) {
    for (const k of Object.keys(x))
      if (!allowed.has(k))
        this.err('UNKNOWN_KEY', join(path, k), `unknown key ${JSON.stringify(k)}`);
  }
  /** A field id: a string naming a registry field. */
  field(raw: unknown, path: string): FieldInfo | null {
    if (typeof raw !== 'string') return this.err('VALUE_TYPE', path, 'a field id string');
    const f = this.cat.fields.get(raw);
    return f ?? this.err('UNKNOWN_FIELD', path, `unknown field ${JSON.stringify(raw)}`);
  }
  /** A field readable from units of `source` (null: the subject dataset). Subject-level fields
   * always are; a record-level field only from its own dataset. */
  level(f: FieldInfo, source: string | null, path: string): boolean {
    if (f.table === null || f.table === source) return true;
    if (source === null)
      this.err(
        'RECORD_FIELD',
        path,
        `${f.id} has several records per subject: use source ${f.table}`,
      );
    else this.err('FIELD_DATASET', path, `with source ${source}, ${f.id} cannot be read`);
    return false;
  }
  /** An optional boolean option, default true. */
  flag(x: Obj, k: string, path: string): boolean {
    if (!has(x, k)) return true;
    const v = x[k];
    if (typeof v !== 'boolean') this.err('OPTION', join(path, k), `${k} is true or false`);
    return v !== false;
  }
}

/**
 * Total order on values: numbers numerically, before strings; strings by code point (not UTF-16
 * code unit, so a character outside the BMP sorts after U+FFFF as in Unicode order).
 */
export function compareValues(a: Value, b: Value): number {
  if (typeof a === 'number' && typeof b === 'number') return a < b ? -1 : a > b ? 1 : 0;
  if (typeof a === 'number') return -1;
  if (typeof b === 'number') return 1;
  if (a === null || b === null) return a === b ? 0 : a === null ? 1 : -1;
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n;) {
    const x = a.codePointAt(i)!;
    const y = b.codePointAt(i)!;
    if (x !== y) return x < y ? -1 : 1;
    i += x > 0xffff ? 2 : 1;
  }
  return a.length < b.length ? -1 : a.length > b.length ? 1 : 0;
}
