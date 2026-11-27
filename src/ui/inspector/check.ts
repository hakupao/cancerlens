/**
 * The Inspector's Run: parse the editor's text and check it with the engine against the current
 * group, before anything runs. Bounded: text longer than MAX_REQUEST_TEXT is refused without
 * parsing, so any paste answers at once. Never throws.
 */
import { validateRequest } from '../../engine/aggregate/index.ts';
import type { Group } from '../../engine/query/index.ts';
import { compose, stripGroup } from '../views/registry';

/** Longest text the editor parses (characters of JSON); anything longer is refused at once. */
export const MAX_REQUEST_TEXT = 100_000;
/** A run slower than this (all stages together, ms) is marked in the Performance tab. */
export const SLOW_RUN_MS = 200;
export const totalMs = (t: {
  validate: number;
  compute: number;
  convert: number | null;
  draw: number | null;
}) => t.validate + t.compute + (t.convert ?? 0) + (t.draw ?? 0);
export const isSlow = (t: Parameters<typeof totalMs>[0]) => totalMs(t) > SLOW_RUN_MS;

export type Problem =
  | { kind: 'engine'; errors: { code: string; path: string; message: string }[] }
  | { kind: 'parse'; message: string }
  | { kind: 'tooLarge'; size: number }
  | { kind: 'notObject' };

/** Key names that would reach object prototypes: refused wherever they appear. */
const FORBIDDEN = new Set(['__proto__', 'constructor', 'prototype']);

/** The path of the first forbidden key in a parsed value, or null (bounded walk). */
function forbiddenKey(value: unknown): string | null {
  const stack: [unknown, string][] = [[value, '']];
  let seen = 0;
  while (stack.length && seen < 100_000) {
    const [v, path] = stack.pop()!;
    seen += 1;
    if (typeof v !== 'object' || v === null) continue;
    if (Array.isArray(v)) {
      v.forEach((x, i) => stack.push([x, `${path}[${i}]`]));
      continue;
    }
    for (const k of Object.keys(v)) {
      const p = path ? `${path}.${k}` : k;
      if (FORBIDDEN.has(k)) return p;
      stack.push([(v as Record<string, unknown>)[k], p]);
    }
  }
  return null;
}

/** Parse and check the editor's text against the current group. Never throws. */
export function checkText(
  text: string,
  group: Group,
):
  { ok: true; body: Record<string, unknown>; hadGroup: boolean } | { ok: false; problem: Problem } {
  if (text.length > MAX_REQUEST_TEXT)
    return { ok: false, problem: { kind: 'tooLarge', size: text.length } };
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (e) {
    return {
      ok: false,
      problem: { kind: 'parse', message: e instanceof Error ? e.message : String(e) },
    };
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed))
    return { ok: false, problem: { kind: 'notObject' } };
  const forbidden = forbiddenKey(parsed);
  if (forbidden !== null)
    return {
      ok: false,
      problem: {
        kind: 'engine',
        errors: [
          {
            code: 'UNKNOWN_KEY',
            path: forbidden,
            message: 'this key name is not allowed in a request',
          },
        ],
      },
    };
  const { body, hadGroup } = stripGroup(parsed as Record<string, unknown>);
  const errors = validateRequest(compose(body, group));
  if (errors.length) return { ok: false, problem: { kind: 'engine', errors } };
  return { ok: true, body, hadGroup };
}
