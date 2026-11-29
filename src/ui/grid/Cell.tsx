'use client';

/**
 * The content of one data cell, by render kind. The text is always `cellText` (the same as the
 * copy and the CSV); colour chips, arm markers, bars and status glyphs are added beside it and
 * hidden from screen readers, so nothing is said by colour alone. A missing value is a grey dash,
 * read out as "missing".
 */
import type { ArmStyle } from '../charts/tokens';
import type { ColumnMeta, Value } from './columns';
import type { Colours } from './dataset';
import { bar, cellText, type Scale } from './model';

export interface CellText {
  missing: string;
  event: string;
  censored: string;
}

/** The arm marker: the same shapes as the charts (square: KVR-3318 arm, triangle: control). */
export function ArmMarker({ style: s }: { style: ArmStyle | undefined }) {
  if (!s) return null;
  return (
    <svg
      className="cl-cell__mark"
      viewBox="0 0 10 10"
      aria-hidden="true"
      style={{ fill: `var(--cl-${s.token})` }}
    >
      {s.symbol === 'rect' ? (
        <rect x="1" y="1" width="8" height="8" />
      ) : (
        <path d="M5 1 9.2 9H.8z" />
      )}
    </svg>
  );
}

/** The fill of a value in a distribution: its fixed colour (arms, response, ...) when the column
 * has fixed colours, the neutral grey otherwise. */
export function valueFill(col: ColumnMeta, key: Value, k: Colours): string {
  if (col.coloured && key !== null) {
    const arm = k.armStyle[String(key)];
    if (arm) return `var(--cl-${arm.token})`;
    const token = k.fixed(col.id, key);
    if (token) return `var(--cl-${token})`;
  }
  return 'var(--cl-data-3)';
}

export function CellContent({
  col,
  value,
  scale,
  colours: k,
  t,
}: {
  col: ColumnMeta;
  value: Value | undefined;
  scale: Scale | undefined;
  colours: Colours;
  t: CellText;
}) {
  if (value === null || value === undefined)
    return (
      <span className="cl-cell__na">
        <span aria-hidden="true">—</span>
        <span className="cl-sr-only">{t.missing}</span>
      </span>
    );
  const text = cellText(col, value);
  if (col.render === 'quantity' && typeof value === 'number' && scale) {
    const b = bar(value, scale);
    return (
      <>
        <span className="cl-cell__bar" aria-hidden="true">
          <span style={{ left: `${b.left * 100}%`, width: `${b.width * 100}%` }} />
        </span>
        <span className="cl-cell__num">{text}</span>
      </>
    );
  }
  if (col.coloured) {
    const arm = col.armCodes ? (col.armCodes[String(value)] ?? k.arms[String(value)]) : null;
    if (arm || k.armStyle[String(value)]) {
      return (
        <span className="cl-cell__cat">
          <ArmMarker style={k.armStyle[arm ?? String(value)]} />
          <span>{text}</span>
        </span>
      );
    }
    const token = k.fixed(col.id, value);
    if (token)
      return (
        <span className="cl-cell__cat">
          <span
            className={`cl-cell__chip${k.outlined.has(token) ? ' cl-cell__chip--outline' : ''}${k.hatched.has(token) ? ' cl-cell__chip--hatch' : ''}`}
            aria-hidden="true"
            style={{ ['--sw' as string]: `var(--cl-${token})` }}
          />
          <span>{text}</span>
        </span>
      );
  }
  if (col.render === 'flag' || col.name === 'CNSR') {
    // a filled glyph for Y (or an event, CNSR = 0), a hollow one otherwise
    const on = col.name === 'CNSR' ? value === 0 : value === 'Y';
    const title = col.name === 'CNSR' ? (value === 0 ? t.event : t.censored) : undefined;
    return (
      <span className="cl-cell__flag" title={title}>
        <span className={on ? 'cl-glyph cl-glyph--on' : 'cl-glyph'} aria-hidden="true" />
        <span>{text}</span>
        {title ? <span className="cl-sr-only"> ({title})</span> : null}
      </span>
    );
  }
  return <>{text}</>;
}
