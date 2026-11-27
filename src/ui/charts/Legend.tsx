import type { LegendItem } from './build/types';
import { OUTLINED } from './tokens';

/** Legend in HTML: 12 × 12 swatches, line samples for curves, the NE hatch. */
export function Legend({ items }: { items: LegendItem[] }) {
  if (items.length < 2) return null;
  return (
    <ul className="cl-legend" aria-hidden="true">
      {items.map((it, i) => (
        <li key={i}>
          {it.line ? (
            <svg className="cl-legend__line" viewBox="0 0 22 10">
              <line
                x1="1"
                y1="5"
                x2="21"
                y2="5"
                style={{ stroke: `var(--cl-${it.token})` }}
                strokeDasharray={it.dash ? it.dash.join(' ') : undefined}
              />
            </svg>
          ) : (
            <i
              className={[
                'cl-legend__sw',
                it.hatch ? 'cl-legend__sw--hatch' : '',
                it.pattern ? `cl-legend__sw--p${it.pattern}` : '',
                it.ghost ? 'cl-legend__sw--ghost' : '',
                OUTLINED.has(it.token) && !it.ghost ? 'cl-legend__sw--outline' : '',
              ]
                .filter(Boolean)
                .join(' ')}
              style={{ ['--sw' as string]: `var(--cl-${it.token})` }}
            />
          )}
          {it.label}
        </li>
      ))}
    </ul>
  );
}
