'use client';

/**
 * A JSON value as an indented, foldable tree. Lists longer than FOLD_AT and nested objects past
 * the second level start folded; a folded node renders nothing inside it, so a result with
 * thousands of cells stays cheap. `group` and `status` keys are marked.
 */
import { useState } from 'react';

export const FOLD_AT = 20;
const KEY_MARK = new Set(['group', 'status', 'ok', 'errors']);

const preview = (v: unknown) =>
  Array.isArray(v) ? `[ ${v.length} ]` : `{ ${Object.keys(v as object).length} }`;

function Node({ name, value, depth }: { name: string | null; value: unknown; depth: number }) {
  const composite = typeof value === 'object' && value !== null;
  const big = Array.isArray(value) ? value.length > FOLD_AT : false;
  const [open, setOpen] = useState(composite && !big && depth < 3);
  const key =
    name === null ? null : (
      <span className={KEY_MARK.has(name) ? 'cl-json__key cl-json__key--mark' : 'cl-json__key'}>
        {name}:{' '}
      </span>
    );
  if (!composite)
    return (
      <div className="cl-json__row">
        {key}
        <span className={`cl-json__v cl-json__v--${value === null ? 'null' : typeof value}`}>
          {JSON.stringify(value)}
        </span>
      </div>
    );
  const entries = Array.isArray(value)
    ? value.map((v, i) => [String(i), v] as const)
    : Object.entries(value as Record<string, unknown>);
  return (
    <div className="cl-json__row">
      <button
        type="button"
        className="cl-json__toggle"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {open ? '▾' : '▸'} {key}
        {!open ? <span className="cl-json__pre">{preview(value)}</span> : null}
      </button>
      {open ? (
        <div className="cl-json__kids">
          {entries.slice(0, 5000).map(([k, v]) => (
            <Node key={k} name={k} value={v} depth={depth + 1} />
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function JsonTree({ value }: { value: unknown }) {
  return (
    <div className="cl-json" data-testid="result-json">
      <Node name={null} value={value} depth={0} />
    </div>
  );
}
