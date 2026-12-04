'use client';

/**
 * The inputs of one condition (the field picker is `components/FieldPicker.tsx`), the value
 * inputs of each kind: a checklist of the field's values (categories, ordinals), a typed list
 * for the open identifiers, two ends of a range (ordinal: two lists; number and date: two text
 * boxes), one number (lt / gt), yes / no (flags), the minimum count of an `exists`.
 *
 * A text box keeps what is typed and passes on a value the engine can read: an empty box is no
 * value; a number is passed as a number once it reads as one, otherwise as the text typed, which
 * the engine rejects with its own error (shown under the box).
 */
import { useTranslations } from 'next-intl';
import { useId, useState, type ReactNode } from 'react';
import type { Value } from '../../engine/fields.ts';
import type { PickField } from './fields.ts';

/** The error line of an input (DESIGN §6D): ⚠, what is wrong and how to fix it. */
export function ErrorLine({ id, text, slot }: { id: string; text: string; slot: string }) {
  return (
    <p className="cl-xerr" id={id} data-testid="x-error" data-slot={slot}>
      <span aria-hidden="true">⚠</span> {text}
    </p>
  );
}

/** Props an input takes for its error. */
export interface Err {
  /** id of the error line, when there is one. */
  errId?: string;
}
const invalid = (e: Err) =>
  e.errId ? { 'aria-invalid': true as const, 'aria-describedby': e.errId } : {};

// ---------- values ----------

/** A list of the field's values to tick (registry order). */
export function Checklist({
  field,
  value,
  onChange,
  label,
  errId,
  nameOf = String,
}: {
  field: PickField;
  value: unknown;
  onChange: (v: Value[]) => void;
  label: string;
  /** A value's name as shown (the stored value stays the box's `data-value`). */
  nameOf?: (v: Value) => string;
} & Err) {
  const chosen = Array.isArray(value) ? (value as Value[]) : [];
  const set = new Set(chosen);
  const values = field.values ?? [];
  const toggle = (v: Value) =>
    onChange(
      set.has(v) ? chosen.filter((x) => x !== v) : values.filter((x) => set.has(x) || x === v),
    );
  return (
    <div
      className={values.length > 8 ? 'cl-xcheck cl-xcheck--long' : 'cl-xcheck'}
      role="group"
      aria-label={label}
      data-testid="x-values"
      {...invalid({ errId })}
    >
      {values.map((v) => (
        <label key={String(v)} className="cl-xcheck__opt">
          <input
            type="checkbox"
            checked={set.has(v)}
            onChange={() => toggle(v)}
            data-value={String(v)}
            {...invalid({ errId })}
          />
          <span>{nameOf(v)}</span>
        </label>
      ))}
    </div>
  );
}

/** An open list of identifiers: type a value, Enter adds it; the chosen ones can be removed. */
export function OpenList({
  value,
  onChange,
  suggestions,
  label,
  errId,
}: {
  value: unknown;
  onChange: (v: string[]) => void;
  suggestions: readonly string[];
  label: string;
} & Err) {
  const t = useTranslations('explore.builder');
  const [text, setText] = useState('');
  const chosen = Array.isArray(value) ? (value as unknown[]).map(String) : [];
  const listId = useId();
  const full = chosen.length >= 1000;
  const add = () => {
    const v = text.trim();
    if (!v || full) return;
    if (!chosen.includes(v)) onChange([...chosen, v]);
    setText('');
  };
  return (
    <div className="cl-xopen" data-testid="x-open">
      <div className="cl-xopen__add">
        <input
          type="text"
          className="cl-xin"
          list={listId}
          value={text}
          placeholder={t('openPlaceholder')}
          aria-label={label}
          disabled={full}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              add();
            }
          }}
          data-testid="x-open-input"
          {...invalid({ errId })}
        />
        <button
          type="button"
          className="cl-tbtn"
          onClick={add}
          disabled={full || !text.trim()}
          data-testid="x-open-add"
        >
          {t('openAdd')}
        </button>
        <datalist id={listId}>
          {suggestions.map((s) => (
            <option key={s} value={s} />
          ))}
        </datalist>
      </div>
      <p className="cl-xnote" aria-live="polite">
        {t('openChosen', { n: chosen.length })}
        {full ? ` ${t('openMax')}` : ''}
      </p>
      {chosen.length ? (
        <ul className="cl-xchips" aria-label={label}>
          {chosen.map((v, i) => (
            // a list may hold a value twice (a valid group): the place is the key
            <li key={i} className="cl-xchip" data-testid="x-chip">
              <span>{v}</span>
              <button
                type="button"
                className="cl-xchip__x"
                aria-label={t('removeValue', { value: v })}
                onClick={() => onChange(chosen.filter((_, k) => k !== i))}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

/** A number as typed: empty -> no value; a number -> the number; anything else -> the text (the
 * engine reports it). */
export function readNumber(text: string): unknown {
  const s = text.trim().replace(/^−/, '-');
  if (s === '') return undefined;
  return /^[-+]?(\d+(\.\d*)?|\.\d+)(e[-+]?\d+)?$/i.test(s) ? Number(s) : text;
}

/** A text box for a number or a date. Keeps the text while it stands for the same value. */
export function TextValue({
  value,
  onChange,
  read,
  label,
  placeholder,
  inputMode,
  testId,
  errId,
}: {
  value: unknown;
  onChange: (v: unknown) => void;
  read: (text: string) => unknown;
  label: string;
  placeholder?: string;
  inputMode?: 'decimal' | 'numeric' | 'text';
  testId: string;
} & Err) {
  const show = (v: unknown) => (v === undefined || v === null ? '' : String(v));
  const [text, setText] = useState(() => show(value));
  // the value changed from outside (an undo of the operator, another group loaded): show it
  if (!Object.is(read(text), value) && !(read(text) === undefined && value === undefined)) {
    const next = show(value);
    if (next !== text) setText(next);
  }
  return (
    <input
      type="text"
      className="cl-xin cl-xin--short"
      value={text}
      inputMode={inputMode}
      placeholder={placeholder}
      aria-label={label}
      autoComplete="off"
      spellCheck={false}
      onChange={(e) => {
        setText(e.target.value);
        onChange(read(e.target.value));
      }}
      data-testid={testId}
      {...invalid({ errId })}
    />
  );
}

/** One end of an ordinal range: a list of the values, or no limit. */
export function OrdinalEnd({
  field,
  value,
  onChange,
  label,
  testId,
  errId,
  nameOf = String,
}: {
  field: PickField;
  value: unknown;
  onChange: (v: Value | undefined) => void;
  label: string;
  testId: string;
  nameOf?: (v: Value) => string;
} & Err) {
  const t = useTranslations('explore.builder');
  const values = field.values ?? [];
  const at = values.findIndex((v) => v === value);
  return (
    <select
      className="cl-xin cl-xin--short"
      value={at < 0 ? '' : String(at)}
      aria-label={label}
      onChange={(e) => onChange(e.target.value === '' ? undefined : values[Number(e.target.value)])}
      data-testid={testId}
      {...invalid({ errId })}
    >
      <option value="">{t('noBound')}</option>
      {values.map((v, i) => (
        <option key={String(v)} value={String(i)}>
          {nameOf(v)}
        </option>
      ))}
    </select>
  );
}

/** Yes / no of a flag (aria-pressed toggle buttons). */
export function FlagValue({
  value,
  onChange,
  label,
}: {
  value: unknown;
  onChange: (v: 'Y' | 'N') => void;
  label: string;
}) {
  const t = useTranslations('explore.builder');
  return (
    <div className="cl-seg cl-xflag" role="group" aria-label={label}>
      {(['Y', 'N'] as const).map((v) => (
        <button
          key={v}
          type="button"
          aria-pressed={value === v}
          onClick={() => onChange(v)}
          data-testid={`x-flag-${v}`}
        >
          {v === 'Y' ? t('yes') : t('no')}
        </button>
      ))}
    </div>
  );
}

/** A labelled pair (From / To). */
export function Pair({ children }: { children: ReactNode }) {
  return <div className="cl-xpair">{children}</div>;
}
