/** Small pieces shared by the builders: fills, list joining, registry order. */
import { FIELDS } from '../../../engine/fields.ts';
import type { Key } from '../../../engine/aggregate/index.ts';
import { HATCH_ROTATION } from '../layout.ts';
import { categoryStyle, HATCHED, inkOn, OUTLINED, type Token } from '../tokens.ts';
import type { Ctx } from './types.ts';

const ORDER = new Map<string, readonly unknown[]>();
for (const f of [...FIELDS.fields, ...FIELDS.derived]) if (f.values) ORDER.set(f.id, f.values);

/** Position of a value in the field's registry list (-1 when not listed): colours follow the
 * category, not its position among the buckets that happen to be returned. */
export function registryIndex(field: string, key: Key): number {
  return ORDER.get(field)?.indexOf(key) ?? -1;
}

/** The colour token of a bucket of `field`. */
export function tokenOf(field: string, key: Key, fallbackIndex: number): Token {
  return styleOf(field, key, fallbackIndex).token;
}

/** The colour token and texture of a bucket of `field` (registry position first). */
export function styleOf(field: string, key: Key, fallbackIndex: number) {
  const i = registryIndex(field, key);
  return categoryStyle(field, key, i >= 0 ? i : fallbackIndex);
}

/** Textures laid over a ramp colour from the second round of categories on (pattern 1..4). */
// dots, horizontal lines, a checker, then lines against the NE hatch's direction: none of them
// looks like the 45° hatch of NE (not evaluable)
export const TEXTURES: Record<string, unknown>[] = [
  { symbol: 'circle', symbolSize: 0.8, dashArrayX: [[1, 3]], dashArrayY: [1, 3] },
  { symbol: 'rect', symbolSize: 1, dashArrayX: [1, 0], dashArrayY: [2, 3], rotation: 0 },
  { symbol: 'rect', symbolSize: 1, dashArrayX: [[2, 2]], dashArrayY: [[2, 2]] },
  {
    symbol: 'rect',
    symbolSize: 1,
    dashArrayX: [1, 0],
    dashArrayY: [2, 3],
    rotation: -HATCH_ROTATION,
  },
];

/** An ECharts item style for a fill token: the colour, the 45° hatch for NE, the outline of the
 * fills close to the panel, and a texture for categories past the ramp (`pattern` 1..4). */
export function fillStyle(token: Token, ctx: Ctx, pattern = 0): Record<string, unknown> {
  const style: Record<string, unknown> = { color: ctx.palette[token] };
  if (OUTLINED.has(token)) {
    style['borderColor'] = ctx.palette['line-input'];
    style['borderWidth'] = 1;
  }
  if (pattern > 0)
    style['decal'] = {
      ...TEXTURES[(pattern - 1) % TEXTURES.length],
      color: ctx.palette['surface-panel'],
    };
  if (HATCHED.has(token))
    style['decal'] = {
      symbol: 'rect',
      symbolSize: 1,
      color: ctx.palette['line-axis'],
      dashArrayX: [1, 0],
      dashArrayY: [1, 3],
      rotation: HATCH_ROTATION,
    };
  return style;
}

/** The ink for a label inside a fill. */
export const labelColor = (token: Token, ctx: Ctx) => ctx.palette[inkOn(token, ctx.mode)];

/** Join a list in the language (`a, b, c` / `a、b、c` / `a，b，c`). */
export function joinList(items: string[], ctx: Ctx): string {
  return items.join(ctx.labels.t('listSep'));
}

/** HTML-escape text going into a tooltip formatter (ECharts renders tooltips as HTML). */
export function esc(s: string): string {
  return s.replace(
    new RegExp('[&<>"\']', 'g'),
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  );
}

/** One tooltip line: a label and a right-aligned number. */
export const tipRow = (label: string, value: string) =>
  `<div style="display:flex;justify-content:space-between;gap:16px"><span>${esc(label)}</span><b style="font-weight:500;font-variant-numeric:tabular-nums">${esc(value)}</b></div>`;
