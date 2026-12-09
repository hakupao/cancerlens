/**
 * The bridge from the colour tokens of src/app/globals.css to the charts, and the one fixed map
 * from categories to colours. Colours themselves are only read from the CSS variables; this file
 * names tokens, never values.
 */

/** The tokens a chart may use. */
export const CHART_TOKENS = [
  'surface-panel',
  'surface-raised',
  'surface-inset',
  'ink-1',
  'ink-2',
  'ink-3',
  'line-grid',
  'line-axis',
  'line-rule',
  'line-input',
  'arm-exp',
  'arm-ctl',
  'arm-exp-wash',
  'arm-ctl-wash',
  'data-1',
  'data-2',
  'data-3',
  'data-4',
  'data-na',
  'ord-1',
  'ord-2',
  'ord-3',
  'ord-4',
  'grd-1',
  'grd-2',
  'grd-3',
  'grd-4',
  'grd-5',
  'cat-1',
  'cat-2',
  'cat-3',
  'cat-4',
  'cat-1-wash',
  'cat-2-wash',
  'cat-3-wash',
  'cat-4-wash',
  'bor-cr',
  'bor-pr',
  'bor-sd',
  'bor-pd',
  'bor-ne',
  'bor-cr-mark',
  'bor-pr-mark',
  'bor-sd-mark',
  'bor-pd-mark',
  'bor-ne-mark',
  'on-fill-dark',
  'on-fill-light',
] as const;
export type Token = (typeof CHART_TOKENS)[number];

/** Resolved token values (and the font stacks) of one theme. */
export type Palette = Record<Token, string> & { font: string; mono: string };

export type ThemeMode = 'light' | 'dark';

/** Read the tokens of the theme currently on <html>. */
export function readPalette(): Palette {
  const cs = getComputedStyle(document.documentElement);
  const p = {} as Palette;
  for (const t of CHART_TOKENS) p[t] = cs.getPropertyValue(`--cl-${t}`).trim();
  p.font = cs.getPropertyValue('--cl-font-sans').trim();
  p.mono = cs.getPropertyValue('--cl-font-mono').trim();
  return p;
}

const channel = (v: number) => {
  const c = v / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};
const luminance = (hex: string): number | null => {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex.trim());
  if (!m) return null;
  const [r, g, b] = [m[1]!, m[2]!, m[3]!].map((x) => channel(parseInt(x, 16)));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};
/** The WCAG contrast of two `#rrggbb` colours; null when either is not one (a test palette). */
export function contrastRatio(a: string, b: string): number | null {
  const la = luminance(a);
  const lb = luminance(b);
  if (la === null || lb === null) return null;
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}
/** The colour a line of `token` is drawn in on the panel: the token's own, or `ink-2` when the
 * token is under 3:1 against the panel (graphics, WCAG 1.4.11; the light greys, the missing
 * colour). */
export function lineColor(palette: Palette, token: Token): string {
  const c = contrastRatio(palette[token], palette['surface-panel']);
  return c !== null && c < 3 ? palette['ink-2'] : palette[token];
}

/** A palette whose values are the token names themselves: lets tests check which token is used. */
export function namePalette(): Palette {
  const p = {} as Palette;
  for (const t of CHART_TOKENS) p[t] = t;
  p.font = 'sans';
  p.mono = 'mono';
  return p;
}

export const ARM_EXP = 'KVR-3318 + Chemotherapy + Biologic';
export const ARM_CTL = 'Chemotherapy + Biologic';
/** Fields whose values are the two arms: the registered ones and their copies in the other
 * datasets of the data table (ADaM TRTP / TRTA, SDTM DM ARM / ACTARM). */
export const ARM_FIELDS = new Set([
  'ADSL.TRT01P',
  'ADSL.TRT01A',
  'ADSL.ARM',
  'ADSL.ACTARM',
  'ADTTE.TRTP',
  'ADRS.TRTP',
  'ADTR.TRTP',
  'ADAE.TRTA',
  'DM.ARM',
  'DM.ACTARM',
]);
/** Fields whose values are arm codes (KVR, SOC): drawn as the arm the code stands for, through
 * the arm lookup of the SDTM specification. */
export const ARM_CODE_FIELDS = new Set(['DM.ARMCD', 'DM.ACTARMCD', 'F08.ARMCD']);

/** How a treatment arm is drawn everywhere: one colour, one line type, one marker. */
export interface ArmStyle {
  token: Token;
  wash: Token;
  /** Line dash; null for a solid line. */
  dash: number[] | null;
  /** ECharts symbol for points and legend samples. */
  symbol: 'rect' | 'triangle';
}
export const ARM_STYLE: Record<string, ArmStyle> = {
  [ARM_EXP]: { token: 'arm-exp', wash: 'arm-exp-wash', dash: null, symbol: 'rect' },
  [ARM_CTL]: { token: 'arm-ctl', wash: 'arm-ctl-wash', dash: [6, 4], symbol: 'triangle' },
};

/** Colours of the Kaplan-Meier curves by another field than the arm, by the curve's place among
 * the curves drawn (as the line types, `LEVEL_DASH` in build/km.ts), repeating after four: four
 * against five line types gives twenty different pairs. Green, violet, blue and teal, away from
 * the arms' orange and mulberry. Every other chart keeps the neutral ramp for such categories. */
export const KM_LEVEL_STYLE: readonly { token: Token; wash: Token }[] = [
  { token: 'cat-1', wash: 'cat-1-wash' },
  { token: 'cat-2', wash: 'cat-2-wash' },
  { token: 'cat-3', wash: 'cat-3-wash' },
  { token: 'cat-4', wash: 'cat-4-wash' },
];

/** Fixed colours by field and value. A colour follows its category,
 * never its position, so a filtered chart keeps each category's colour. */
const BOR = { CR: 'bor-cr', PR: 'bor-pr', SD: 'bor-sd', PD: 'bor-pd', NE: 'bor-ne' } as const;
const MARKER = { 'WILD-TYPE': 'data-4', MUTANT: 'data-1' } as const;
const RAS_STRATUM = { 'RAS WILD-TYPE': 'data-4', 'RAS MUTANT': 'data-1' } as const;
const SIDE = { LEFT: 'data-2', RIGHT: 'data-4' } as const;
/** Ordered categories (D71 B-1): a light-to-dark ramp of one hue per family, low to high (stage
 * and performance status blue-grey, adverse event grade warm); a missing value stays data-na. */
const STAGE = { I: 'ord-1', II: 'ord-2', III: 'ord-3', IV: 'ord-4' } as const;
// ECOG 4 has no step of its own: it falls back to the neutral ramp (with a texture) until a fifth
// step is needed; no patient of the study has it
const ECOG = { '0': 'ord-1', '1': 'ord-2', '2': 'ord-3', '3': 'ord-4' } as const;
const GRADE = { '1': 'grd-1', '2': 'grd-2', '3': 'grd-3', '4': 'grd-4', '5': 'grd-5' } as const;
export const CATEGORY: Record<string, Record<string, Token>> = {
  'DERIVED.BOR': BOR,
  'DERIVED.CBOR': BOR,
  'ADRS.AVALC': BOR,
  'ADSL.RASSTAT': MARKER,
  'ADSL.BRAFSTAT': MARKER,
  'ADSL.PRIMSIDE': SIDE,
  'ADSL.STRAT2R': SIDE,
  'ADSL.STAGEDX': STAGE,
  'ADSL.ECOGBL': ECOG,
  'ADAE.ATOXGRN': GRADE,
  'DERIVED.AEWORST': GRADE,
  // the same categories where they appear again: the strata used for randomization (ADSL),
  // their copies in ADTTE and the values entered at randomization (F08)
  'ADSL.STRAT1R': RAS_STRATUM,
  'ADSL.STRAT3R': ECOG,
  'ADTTE.STRAT1R': RAS_STRATUM,
  'ADTTE.STRAT2R': SIDE,
  'ADTTE.STRAT3R': ECOG,
  'F08.STRATRAS': RAS_STRATUM,
  'F08.STRATSID': SIDE,
  'F08.STRATECO': ECOG,
};

/** The fixed colour of a value, or null when the field has no fixed map (or the value is not
 * in it, or is missing): such values are shown as plain text. */
export function fixedToken(field: string, key: unknown): Token | null {
  if (key === null || key === undefined) return null;
  if (ARM_FIELDS.has(field)) return ARM_STYLE[String(key)]?.token ?? null;
  return CATEGORY[field]?.[String(key)] ?? null;
}

/** Whether a field's values have fixed colours. */
export const hasFixedColours = (field: string): boolean =>
  ARM_FIELDS.has(field) || ARM_CODE_FIELDS.has(field) || CATEGORY[field] !== undefined;

/** The neutral ramp for every other category, in order (it repeats after four values). */
const RAMP: Token[] = ['data-1', 'data-2', 'data-3', 'data-4'];

/** The colour token of a category value. `index` is the value's position among the field's
 * listed values (used only for fields without a fixed map); a missing value is always data-na. */
export function categoryToken(field: string, key: unknown, index: number): Token {
  if (key === null || key === undefined) return 'data-na';
  if (ARM_FIELDS.has(field)) {
    const s = ARM_STYLE[String(key)];
    if (s) return s.token;
  }
  const fixed = CATEGORY[field]?.[String(key)];
  if (fixed) return fixed;
  return RAMP[((index % RAMP.length) + RAMP.length) % RAMP.length]!;
}

/** The arm style of a key, when the field is an arm field and the key is one of the two arms. */
export function armStyleOf(field: string | null, key: unknown): ArmStyle | null {
  if (!field || !ARM_FIELDS.has(field)) return null;
  return ARM_STYLE[String(key)] ?? null;
}

/** Best overall response as a thin mark (a waterfall bar of 1–3 px, a spider line, a swimmer
 * marker; D38): the same hues as the `bor-*` fills, one step further from the surface, each at
 * least 3:1 on the panel, the raised hover / reading box and the inset; SD stays the neutral
 * midpoint of the diverging scheme. NE is drawn hollow (an outline, a dashed line) in a slate
 * blue: a grey outline is too close to CR and SD under colour-vision deficiency. */
export const BOR_MARK: Readonly<Record<string, Token>> = {
  CR: 'bor-cr-mark',
  PR: 'bor-pr-mark',
  SD: 'bor-sd-mark',
  PD: 'bor-pd-mark',
  NE: 'bor-ne-mark',
};

/** Fills that take a hatch (NE: not evaluable). */
export const HATCHED: ReadonlySet<Token> = new Set<Token>(['bor-ne']);

/** Fills too close to the panel to stand on their own (SD, NE): drawn with a 1px outline in
 * `line-input`, the border token that keeps at least 3:1 against the panel. */
export const OUTLINED: ReadonlySet<Token> = new Set<Token>(['bor-sd', 'bor-ne', 'ord-1']);

/** Number of texture patterns that can be laid over a ramp colour (see build/common.ts). */
export const PATTERNS = 4;

/**
 * The colour and texture of a category value. Fixed categories (arms, response, ...) and the
 * missing value have their own colour and no texture. Any other category takes the neutral
 * ramp by its position in the field's list; past the four ramp colours a texture is laid over
 * it (one per round), so two categories of one chart never look the same.
 */
export function categoryStyle(
  field: string,
  key: unknown,
  index: number,
): { token: Token; pattern: number } {
  const token = categoryToken(field, key, index);
  const fixed =
    key === null ||
    key === undefined ||
    (ARM_FIELDS.has(field) && ARM_STYLE[String(key)] !== undefined) ||
    CATEGORY[field]?.[String(key)] !== undefined;
  if (fixed) return { token, pattern: 0 };
  const round = Math.floor(Math.max(0, index) / RAMP.length);
  return { token, pattern: round === 0 ? 0 : ((round - 1) % PATTERNS) + 1 };
}

/** Which fixed ink sits inside each fill, per mode (all pairs at least 4.5:1). */
const LABEL_INK: Record<ThemeMode, Partial<Record<Token, 'light' | 'dark'>>> = {
  light: {
    'bor-cr': 'light',
    'bor-pr': 'dark',
    'bor-sd': 'dark',
    'bor-pd': 'light',
    'bor-ne': 'dark',
    'data-1': 'light',
    'data-2': 'light',
    'data-3': 'dark',
    'data-4': 'dark',
    'data-na': 'dark',
    'ord-1': 'dark',
    'ord-2': 'dark',
    'ord-3': 'light',
    'ord-4': 'light',
    'grd-1': 'dark',
    'grd-2': 'light',
    'grd-3': 'light',
    'grd-4': 'light',
    'grd-5': 'light',
  },
  dark: {
    'bor-cr': 'dark',
    'bor-pr': 'light',
    'bor-sd': 'light',
    'bor-pd': 'light',
    'bor-ne': 'light',
    'data-1': 'dark',
    'data-2': 'dark',
    'data-3': 'dark',
    'data-4': 'light',
    'data-na': 'light',
    'ord-1': 'dark',
    'ord-2': 'dark',
    'ord-3': 'dark',
    'ord-4': 'dark',
    'grd-1': 'light',
    'grd-2': 'dark',
    'grd-3': 'dark',
    'grd-4': 'dark',
    'grd-5': 'dark',
  },
};
/** The ink token for text inside a fill (arm fills take the light ink). */
export function inkOn(fill: Token, mode: ThemeMode): Token {
  return LABEL_INK[mode][fill] === 'dark' ? 'on-fill-dark' : 'on-fill-light';
}
