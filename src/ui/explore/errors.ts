/**
 * Where each error of the engine's `validate` is shown on the explore page (pure).
 *
 * An error's path (`where.and[1].value.min`) is split into the longest node path of the draft
 * (`where.and[1]`) and the rest (`.value.min`), which names the input: the field, the value, one
 * end of a range, the count of an `exists`. Errors the builder can cause go to their input; the
 * others can only come from a stored group or a hand-made one, and are listed once, above the
 * builder (`top`). The two lists, by code, are `PLACE`.
 */
import type { ErrorCode, QueryError } from '../../engine/query/index.ts';
import type { DNode, PathIndex } from './draft.ts';

/** The inputs of a node that can carry an error. */
export type Slot = 'field' | 'value' | 'min' | 'max' | 'atLeast';

/**
 * - `input`: the builder can cause it (a condition not finished yet, a number or a date typed
 *   wrong, a range the wrong way round, a count out of range); shown at its input.
 * - `top`: the builder never offers what causes it (an unknown field or operator, a value outside
 *   the field's list, a field in the wrong place, a nested `exists`, a group past the limits, a
 *   broken shape); shown above the builder.
 */
export const PLACE: Readonly<Record<ErrorCode, 'input' | 'top'>> = {
  UNREADABLE: 'top',
  VERSION: 'top',
  POPULATION: 'top',
  UNKNOWN_KEY: 'top',
  MISSING_KEY: 'input',
  NODE_SHAPE: 'input',
  UNKNOWN_FIELD: 'top',
  UNKNOWN_OP: 'top',
  OP_KIND: 'top',
  VALUE_TYPE: 'input',
  VALUE_NOT_ALLOWED: 'top',
  EMPTY: 'input',
  DATE_INVALID: 'input',
  RANGE_REVERSED: 'input',
  EXISTS_DATASET: 'top',
  EXISTS_NESTED: 'top',
  FIELD_DATASET: 'top',
  RECORD_FIELD: 'top',
  AT_LEAST: 'input',
  TOO_DEEP: 'top',
  TOO_LARGE: 'input',
};

/** One error at an input: the code and the dictionary key of its text (`explore.error.*`). */
export interface InputError {
  code: ErrorCode;
  text: string;
}

export interface Placed {
  /** Errors by node key, then by input. */
  at: Map<string, Map<Slot, InputError>>;
  /** Errors shown above the builder, with their code. */
  top: QueryError[];
}

/** The node path an error path starts with, and the rest. */
function split(ix: PathIndex, path: string): { key: string; rest: string } | null {
  let p = path;
  for (;;) {
    const key = ix.keyOf.get(p);
    if (key !== undefined) return { key, rest: path.slice(p.length) };
    // drop the last step: `.name` or `[i]`
    const cut = Math.max(p.lastIndexOf('.'), p.lastIndexOf('['));
    if (cut <= 0) return null;
    p = p.slice(0, cut);
  }
}

/** The input of a leaf or an `exists` an error belongs to, and its text; null: not an input. */
function slotOf(
  n: DNode,
  code: ErrorCode,
  rest: string,
  kind: string | null,
): (InputError & { slot: Slot }) | null {
  if (n.t === 'leaf') {
    if (code === 'NODE_SHAPE' && rest === '' && n.field === null)
      return { slot: 'field', code, text: 'chooseField' };
    if (code === 'MISSING_KEY' && rest === '.value')
      return { slot: 'value', code, text: 'enterValue' };
    if (code === 'EMPTY' && rest === '.value')
      return { slot: 'value', code, text: n.op === 'between' ? 'emptyRange' : 'emptyList' };
    if (code === 'TOO_LARGE' && rest === '.value') return { slot: 'value', code, text: 'tooMany' };
    if (code === 'RANGE_REVERSED' && rest === '.value')
      return { slot: 'value', code, text: 'reversed' };
    if (code === 'DATE_INVALID' && (rest === '.value.min' || rest === '.value.max'))
      return { slot: rest === '.value.min' ? 'min' : 'max', code, text: 'date' };
    if (code === 'VALUE_TYPE') {
      const text = kind === 'date' ? 'date' : 'number';
      if (rest === '.value.min' || rest === '.value.max')
        return { slot: rest === '.value.min' ? 'min' : 'max', code, text };
      if (rest === '.value' && (n.op === 'lt' || n.op === 'gt'))
        return { slot: 'value', code, text };
    }
    return null;
  }
  if (n.t === 'exists' && code === 'AT_LEAST' && rest === '.atLeast')
    return { slot: 'atLeast', code, text: 'atLeast' };
  return null;
}

/**
 * Put every error at its input or above the builder. `kindOf` gives a field's kind (for the
 * text of a wrongly typed value). An input shows its first error only.
 */
export function placeErrors(
  errors: readonly QueryError[],
  ix: PathIndex,
  kindOf: (field: string) => string | null,
): Placed {
  const out: Placed = { at: new Map(), top: [] };
  for (const e of errors) {
    const hit = PLACE[e.code] === 'input' ? split(ix, e.path) : null;
    const n = hit ? ix.node.get(hit.key) : undefined;
    const s =
      hit && n
        ? slotOf(n, e.code, hit.rest, n.t === 'leaf' && n.field !== null ? kindOf(n.field) : null)
        : null;
    if (!hit || !s) {
      out.top.push(e);
      continue;
    }
    let m = out.at.get(hit.key);
    if (!m) out.at.set(hit.key, (m = new Map()));
    if (!m.has(s.slot)) m.set(s.slot, { code: s.code, text: s.text });
  }
  return out;
}
