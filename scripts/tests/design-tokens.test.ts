import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * Colours are written once, as tokens in src/app/globals.css. Components and other styles use
 * the variables (or the Tailwind utilities mapped from them), never a literal colour.
 */
const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const GLOBALS = 'src/app/globals.css';
const files = (dir: string) =>
  readdirSync(join(ROOT, dir), { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile() && /\.(tsx|ts|css)$/.test(e.name) && !/\.test\.ts$/.test(e.name))
    .map((e) => relative(ROOT, join(e.parentPath, e.name)).split('\\').join('/'));

/** A literal colour: #rgb, #rgba, #rrggbb, #rrggbbaa, or an rgb()/hsl()/oklch() function. */
export const LITERAL_COLOUR =
  /#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})(?![0-9a-z_-])|\b(?:rgba?|hsla?|oklch|oklab|lab|lch)\(/gi;

/** `--cl-name: value;` pairs of one rule block. */
function tokens(css: string, selector: string): Map<string, string> {
  const start = css.indexOf(`${selector} {`);
  const block = css.slice(start, css.indexOf('\n}', start));
  return new Map([...block.matchAll(/(--cl-[a-z0-9-]+):\s*([^;]+);/g)].map((m) => [m[1]!, m[2]!]));
}

describe('no literal colour outside the token file', () => {
  const scanned = [...files('src/ui'), ...files('src/app')].filter((f) => f !== GLOBALS);
  it('scans the components and styles', () => {
    expect(scanned).toContain('src/ui/shell/Strip.tsx');
    expect(scanned).toContain('src/app/[locale]/layout.tsx');
  });
  it.each(scanned)('%s', (f) => {
    const hits = readFileSync(join(ROOT, f), 'utf8').match(LITERAL_COLOUR) ?? [];
    expect(hits).toEqual([]);
  });
  it('the pattern catches the usual spellings and not ids', () => {
    for (const s of ['#fff', '#d06217', '#D06217', '#00000080', 'rgb(0 0 0)', 'rgba(1,2,3,.5)'])
      expect(s.match(LITERAL_COLOUR), s).not.toBeNull();
    for (const s of ['href="#main"', '#cl-inspector', "'#abcdefgh'", 'aria-controls'])
      expect(s.match(LITERAL_COLOUR), s).toBeNull();
  });
});

/** The token file without its three token blocks (light, dark, and the no-JavaScript dark
 * fallback): the only places a literal colour may appear. */
const TOKEN_BLOCKS = [':root {', ":root[data-theme='dark'] {", ':root:not([data-theme]) {'];
function withoutTokenBlocks(css: string): string {
  let out = css;
  for (const open of TOKEN_BLOCKS) {
    const start = out.indexOf(open);
    if (start < 0) throw new Error(`token block missing: ${open}`);
    const end = out.indexOf('}', start);
    out = out.slice(0, start) + out.slice(end + 1);
  }
  return out;
}

describe('the token file', () => {
  const css = readFileSync(join(ROOT, GLOBALS), 'utf8');
  const light = tokens(css, ':root');
  const dark = tokens(css, ":root[data-theme='dark']");
  it('has literal colours only inside the token blocks', () => {
    // comments may mention a colour; rules may not
    const rules = withoutTokenBlocks(css).replace(/\/\*[\s\S]*?\*\//g, '');
    expect(rules.match(LITERAL_COLOUR) ?? []).toEqual([]);
  });
  it('the no-JavaScript dark fallback equals the dark block', () => {
    const fallback = tokens(css, ':root:not([data-theme])');
    expect([...fallback.entries()]).toEqual([...dark.entries()]);
    expect(css).toMatch(
      /@media \(prefers-color-scheme: dark\) \{\s*:root:not\(\[data-theme\]\) \{/,
    );
  });
  it('defines every colour token for both themes', () => {
    const colour = (m: Map<string, string>) =>
      [...m.keys()].filter((k) =>
        /^--cl-(surface|strip|ink|line|arm|data|ord|grd|cat|bor|status)-/.test(k),
      );
    expect(colour(light).length).toBeGreaterThan(30);
    expect(colour(dark).sort()).toEqual(
      colour(light)
        .filter((k) => !['--cl-on-fill-dark', '--cl-on-fill-light'].includes(k))
        .sort(),
    );
  });
  it('maps the tokens to Tailwind utilities, with the default palette removed', () => {
    expect(css).toMatch(/@theme inline \{\s*--color-\*: initial;/);
    for (const m of css.matchAll(/--[a-z-]+: var\((--cl-[a-z0-9-]+)\)/g))
      expect(light.has(m[1]!), m[1]).toBe(true);
  });
  it('the KM curve colours stand at least 3:1 on the panel and the reading box, differ from each other and from the arms, and their washes match them', () => {
    const lum = (hex: string) => {
      const [r, g, b] = [1, 3, 5].map((i) => {
        const c = parseInt(hex.slice(i, i + 2), 16) / 255;
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
    };
    const ratio = (a: string, b: string) =>
      (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
    for (const m of [light, dark]) {
      const cats = [1, 2, 3, 4].map((i) => m.get(`--cl-cat-${i}`)!);
      expect(new Set(cats).size).toBe(4);
      for (const c of cats) {
        expect(c).toMatch(/^#[0-9a-f]{6}$/);
        // the panel (curves, legend, risk table) and the raised reading box of the crosshair
        expect(ratio(c, m.get('--cl-surface-panel')!)).toBeGreaterThanOrEqual(3);
        expect(ratio(c, m.get('--cl-surface-raised')!)).toBeGreaterThanOrEqual(3);
        expect([m.get('--cl-arm-exp'), m.get('--cl-arm-ctl')]).not.toContain(c);
      }
      cats.forEach((c, i) => {
        const rgb = [1, 3, 5].map((k) => parseInt(c.slice(k, k + 2), 16)).join(', ');
        expect(m.get(`--cl-cat-${i + 1}-wash`)).toMatch(new RegExp(`^rgba\\(${rgb}, 0\\.1`));
      });
    }
  });
  it('the cohort completeness matrix: its darkest step keeps the text at least 4.5:1 (Step 44a)', () => {
    const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
    const lum = (c: number[]) => {
      const [r, g, b] = c.map((v) => {
        const x = v / 255;
        return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
    };
    const ratio = (a: number[], b: number[]) =>
      (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
    // color-mix(in srgb, ord-3 p, surface-panel): a straight mix of the sRGB values; the light
    // theme's steps, then the dark theme's (`:root[data-theme='dark'] …`)
    const all = [
      ...css.matchAll(
        /(:root\[data-theme='dark'\] )?:is\(\.cl-rwd-heat, \.cl-rwd-heat__scale\) \[data-level='(\d)'\] \{\s*--heat: (\d+)%;/g,
      ),
    ];
    const steps = {
      light: all.filter((m) => !m[1]).map((m) => Number(m[3])),
      dark: all.filter((m) => m[1]).map((m) => Number(m[3])),
    };
    expect(steps.light).toHaveLength(5);
    expect(steps.dark).toHaveLength(5);
    expect(css).toContain(
      'color-mix(in srgb, var(--cl-ord-3) var(--heat), var(--cl-surface-panel))',
    );
    for (const [mode, m] of [
      ['light', light],
      ['dark', dark],
    ] as const) {
      const hue = rgb(m.get('--cl-ord-3')!);
      const panel = rgb(m.get('--cl-surface-panel')!);
      const mix = (p: number) =>
        hue.map((h, i) => Math.round((h * p + panel[i]! * (100 - p)) / 100));
      for (const p of steps[mode])
        expect(ratio(mix(p), rgb(m.get('--cl-ink-1')!)), `${mode} ${p}%`).toBeGreaterThanOrEqual(
          4.5,
        );
      // neighbouring steps differ by at least 8 points of the hue
      steps[mode].slice(1).forEach((p, i) => expect(p - steps[mode][i]!).toBeGreaterThanOrEqual(8));
    }
  });
  it('the thin response marks (D38) stand at least 3:1 on the panel, the raised box and the inset, and differ', () => {
    const lum = (hex: string) => {
      const [r, g, b] = [1, 3, 5].map((i) => {
        const c = parseInt(hex.slice(i, i + 2), 16) / 255;
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
    };
    const ratio = (a: string, b: string) =>
      (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
    for (const m of [light, dark]) {
      const marks = ['cr', 'pr', 'sd', 'pd', 'ne'].map((k) => m.get(`--cl-bor-${k}-mark`)!);
      expect(new Set(marks).size).toBe(5);
      for (const c of marks) {
        expect(c).toMatch(/^#[0-9a-f]{6}$/);
        for (const s of ['panel', 'raised', 'inset'])
          expect(ratio(c, m.get(`--cl-surface-${s}`)!), `${c} on ${s}`).toBeGreaterThanOrEqual(3);
      }
      // SD stays the neutral midpoint (grey) of the diverging green / grey / brown scheme (D30, D38):
      // the dataviz validator's categorical chroma floor fails for it by design (accepted)
      const sd = m.get('--cl-bor-sd-mark')!;
      expect(sd.slice(1, 3)).toBe(sd.slice(3, 5));
      expect(sd.slice(3, 5)).toBe(sd.slice(5, 7));
      // NE (the hollow outline) is a slate blue, not a grey: a grey outline sits within ΔE 1.5 of
      // CR under deutan and close to SD (fix round 1 of Step 17b; the validator's all-pairs run over
      // the five marks is private/evidence/step_17b_guards/palette/validator_fix1.txt)
      const ne = m.get('--cl-bor-ne-mark')!;
      const [r, g, b] = [1, 3, 5].map((k) => parseInt(ne.slice(k, k + 2), 16));
      expect(b! - Math.max(r!, g!)).toBeGreaterThanOrEqual(40);
      // a mark whose fill is short of 3:1 on the panel stands further from it than the fill
      for (const k of ['pr', 'sd', 'pd', 'ne'])
        if (ratio(m.get(`--cl-bor-${k}`)!, m.get('--cl-surface-panel')!) < 3)
          expect(ratio(m.get(`--cl-bor-${k}-mark`)!, m.get('--cl-surface-panel')!)).toBeGreaterThan(
            ratio(m.get(`--cl-bor-${k}`)!, m.get('--cl-surface-panel')!),
          );
    }
  });
});

describe('the ordered category ramps (D71 B-1)', () => {
  const css = readFileSync(join(ROOT, GLOBALS), 'utf8');
  const lum = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((i) => {
      const c = parseInt(hex.slice(i, i + 2), 16) / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
  };
  const ratio = (a: string, b: string) =>
    (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
  const modes = [
    ['light', tokens(css, ':root')],
    ['dark', tokens(css, ":root[data-theme='dark']")],
  ] as const;
  it.each(modes)(
    '%s: one step per level, darker (light) or brighter (dark) as the level rises, apart from the arms',
    (mode, m) => {
      const panel = m.get('--cl-surface-panel')!;
      for (const [family, n] of [
        ['ord', 4],
        ['grd', 5],
      ] as const) {
        const ramp = Array.from({ length: n }, (_, i) => m.get(`--cl-${family}-${i + 1}`)!);
        for (const c of ramp) expect(c).toMatch(/^#[0-9a-f]{6}$/);
        // monotone: each level stands further from the panel than the one before
        for (let i = 1; i < n; i++)
          expect(ratio(ramp[i]!, panel), `${family}-${i + 1}`).toBeGreaterThan(
            ratio(ramp[i - 1]!, panel) * 1.2,
          );
        // at least 3:1 on the panel, but the light theme's ord-1 (drawn outlined, as SD)
        ramp.forEach((c, i) => {
          if (mode === 'light' && family === 'ord' && i === 0) return;
          expect(ratio(c, panel), `${family}-${i + 1}`).toBeGreaterThanOrEqual(3);
        });
        for (const arm of ['--cl-arm-exp', '--cl-arm-ctl']) expect(ramp).not.toContain(m.get(arm));
      }
    },
  );
});

describe('focus rings without :has()', () => {
  it('a rule that drops a focus ring for one drawn with :has() is inside @supports selector(:has(*))', () => {
    // a browser without :has() (Firefox before 121, inside the supported range) would otherwise
    // show no focus ring at all (WCAG 2.4.7)
    const css = readFileSync(join(ROOT, GLOBALS), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    const supports = css.indexOf('@supports selector(:has(*))');
    expect(supports).toBeGreaterThan(-1);
    const end = css.indexOf('\n  }\n', css.indexOf('}', css.indexOf(':has(', supports)));
    const inside = css.slice(supports, end);
    for (const m of css.matchAll(/([^{}]*:has\([^{}]*:focus-visible[^{}]*)\{/g)) {
      expect(m.index! > supports && m.index! < end, m[1]!.trim()).toBe(true);
      expect(inside).toMatch(/\.cl-flow__tab:focus-visible \{\s*outline: none;/);
    }
    // and nowhere outside it
    const outside = css.slice(0, supports) + css.slice(end);
    expect(outside).not.toMatch(/\.cl-flow__tab:focus-visible \{\s*outline: none;/);
  });
});
