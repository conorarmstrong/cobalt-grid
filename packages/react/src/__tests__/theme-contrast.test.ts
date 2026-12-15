import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * WCAG 2 contrast checks for the seven built-in themes.
 *
 * The stylesheet is parsed from disk. Each theme is the base `.cg-vars` block
 * with the theme block laid over it, so inherited variables fall back to
 * obsidian exactly as they do in the browser. Translucent colours are
 * composited over the surface they sit on.
 *
 * Liquid glass text pairs are only checked where both colours are opaque
 * (the primary button text). Its surfaces are translucent and sit on a backdrop
 * blur of whatever is behind the grid, so a text-on-surface ratio depends on the
 * page and cannot be measured honestly from the stylesheet. Its non-text pairs
 * (WCAG 1.4.11) are measured over one reference backdrop, the dark slate
 * #0f172a the theme is designed for. A mid grey or light page behind the grid is
 * not covered: the sky blue accent drops to about 2 to 1 on its own tints there.
 *
 * Non-text pairs (3 to 1, WCAG 1.4.11): the borders that identify inputs,
 * selects, the search box and buttons, the fills of checked boxes and primary
 * buttons, icons that carry meaning, the state marks, the fill handle, the
 * selection range edge, the active cell outline, the resize handle in its hover
 * state and the chart series colours.
 *
 * Exempt from 1.4.11, and so not measured:
 * - Disabled controls (opacity 0.38 on `.cg-btn:disabled` and inputs).
 * - Row, cell, toolbar, panel and header dividers (`--cg-border`). They separate
 *   regions and do not identify a control.
 * - The resting resize handle. It has no visible state and the cursor is the
 *   cue. Its hover state is measured.
 * - Ghost buttons and the header menu button at rest. They have no border and
 *   are identified by their icon, which is measured.
 * - The selected row hatch. It repeats the selection bar, which is measured.
 * - The unchecked border of native checkboxes and radios. The browser draws it,
 *   not a theme token. The checked fill (`accent-color`) is measured.
 * - Toggle tracks. The grid has no custom track. Switches are native checkboxes.
 * - Grid lines and gridlines in charts, which are decoration beside the data.
 */

const css = readFileSync(resolve(__dirname, '../styles/cobalt-grid.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

const THEMES = ['obsidian', 'alpine', 'midnight', 'paper', 'liquid-glass', 'compact-terminal', 'high-contrast'] as const;
type Theme = (typeof THEMES)[number];

function parseBlock(selector: string): Record<string, string> {
  const escaped = selector.replace(/[.-]/g, '\\$&');
  const match = new RegExp(`(?:^|\\n)${escaped}\\s*\\{([^}]*)\\}`).exec(css);
  if (!match) throw new Error(`No block for ${selector}`);
  const vars: Record<string, string> = {};
  for (const m of match[1]!.matchAll(/(--cg-[\w-]+)\s*:\s*([^;]+);/g)) vars[m[1]!] = m[2]!.trim();
  return vars;
}

const base = parseBlock('.cg-vars');

function themeVars(theme: Theme): Record<string, string> {
  return theme === 'obsidian' ? base : { ...base, ...parseBlock(`.cg-theme-${theme}`) };
}

type Rgba = { r: number; g: number; b: number; a: number };

function parseColour(value: string): Rgba {
  const v = value.trim().toLowerCase();
  if (v === 'transparent') return { r: 0, g: 0, b: 0, a: 0 };
  const hex = /^#([0-9a-f]{6})$/.exec(v);
  if (hex) {
    const n = parseInt(hex[1]!, 16);
    return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255, a: 1 };
  }
  const rgba = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+)\s*)?\)$/.exec(v);
  if (rgba) return { r: +rgba[1]!, g: +rgba[2]!, b: +rgba[3]!, a: rgba[4] === undefined ? 1 : +rgba[4] };
  throw new Error(`Cannot parse colour: ${value}`);
}

function resolveVar(vars: Record<string, string>, name: string): Rgba {
  let value = vars[name];
  for (let i = 0; i < 5 && value !== undefined; i++) {
    const ref = /^var\((--cg-[\w-]+)\)$/.exec(value);
    if (!ref) return parseColour(value);
    value = vars[ref[1]!];
  }
  throw new Error(`Cannot resolve ${name}`);
}

function over(top: Rgba, under: Rgba): Rgba {
  const a = top.a + under.a * (1 - top.a);
  const mix = (t: number, u: number): number => (t * top.a + u * under.a * (1 - top.a)) / a;
  return { r: mix(top.r, under.r), g: mix(top.g, under.g), b: mix(top.b, under.b), a };
}

function luminance(c: Rgba): number {
  const lin = (v: number): number => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b);
}

function ratio(fg: Rgba, bg: Rgba): number {
  const a = luminance(fg);
  const b = luminance(bg);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

interface Pair {
  name: string;
  fg: string;
  bg: string;
  /** Required ratio: 4.5 for text, 3 for the focus ring. */
  min: number;
  /** Variable the background sits on when it is translucent. */
  under?: string;
  /** Also measured for liquid glass, over the reference backdrops. */
  glass?: boolean;
}

const TEXT = 4.5;
const NON_TEXT = 3;

const PAIRS: Pair[] = [
  { name: 'body text on rows', fg: '--cg-text', bg: '--cg-bg', min: TEXT },
  { name: 'body text on striped rows', fg: '--cg-text', bg: '--cg-row-stripe', min: TEXT, under: '--cg-bg' },
  { name: 'body text on hovered rows', fg: '--cg-text', bg: '--cg-row-hover', min: TEXT, under: '--cg-bg' },
  { name: 'body text on group rows', fg: '--cg-text', bg: '--cg-group-bg', min: TEXT, under: '--cg-bg' },
  { name: 'body text on pinned columns', fg: '--cg-text', bg: '--cg-pinned-bg', min: TEXT, under: '--cg-bg' },
  { name: 'body text on surface', fg: '--cg-text', bg: '--cg-surface', min: TEXT, under: '--cg-bg' },
  { name: 'body text on elevated surface', fg: '--cg-text', bg: '--cg-surface-elevated', min: TEXT, under: '--cg-bg' },
  { name: 'muted text on rows', fg: '--cg-text-muted', bg: '--cg-bg', min: TEXT },
  { name: 'muted text on surface', fg: '--cg-text-muted', bg: '--cg-surface', min: TEXT, under: '--cg-bg' },
  { name: 'body text on the hovered column', fg: '--cg-text', bg: '--cg-col-hover', min: TEXT, under: '--cg-bg' },
  { name: 'muted text on hovered rows', fg: '--cg-text-muted', bg: '--cg-row-hover', min: TEXT, under: '--cg-bg' },
  { name: 'header text on header', fg: '--cg-text-muted', bg: '--cg-header-bg', min: TEXT, under: '--cg-bg' },
  { name: 'selected row text', fg: '--cg-text', bg: '--cg-row-selected', min: TEXT, under: '--cg-bg' },
  { name: 'muted text on selected row', fg: '--cg-text-muted', bg: '--cg-row-selected', min: TEXT, under: '--cg-bg' },
  { name: 'accent text on rows', fg: '--cg-accent', bg: '--cg-bg', min: TEXT },
  { name: 'accent text on selected row', fg: '--cg-accent', bg: '--cg-row-selected', min: TEXT, under: '--cg-bg' },
  { name: 'success text on rows', fg: '--cg-success', bg: '--cg-bg', min: TEXT },
  { name: 'warning line on rows', fg: '--cg-warning', bg: '--cg-bg', min: NON_TEXT },
  { name: 'danger line on selected row', fg: '--cg-danger', bg: '--cg-row-selected', min: NON_TEXT, under: '--cg-bg' },
  { name: 'danger text on rows', fg: '--cg-danger', bg: '--cg-bg', min: TEXT },
  { name: 'text on the accent chip', fg: '--cg-text', bg: '--cg-accent-soft', min: TEXT, under: '--cg-surface' },
  { name: 'primary button text', fg: '--cg-accent-contrast', bg: '--cg-accent', min: TEXT },
  { name: 'focus ring on rows', fg: '--cg-accent', bg: '--cg-bg', min: NON_TEXT },
  { name: 'focus ring on surface', fg: '--cg-accent', bg: '--cg-surface', min: NON_TEXT, under: '--cg-bg' },
];

const UI = NON_TEXT;
const CONTROL = '--cg-border-control';

/** A pair on each background a control can sit on. */
function onBackgrounds(name: string, fg: string, glass = true): Pair[] {
  return [
    { name: `${name} on rows`, fg, bg: '--cg-bg', min: UI, glass },
    { name: `${name} on surface`, fg, bg: '--cg-surface', min: UI, under: '--cg-bg', glass },
    { name: `${name} on elevated surface`, fg, bg: '--cg-surface-elevated', min: UI, under: '--cg-bg', glass },
    { name: `${name} on header`, fg, bg: '--cg-header-bg', min: UI, under: '--cg-bg', glass },
  ];
}

const NON_TEXT_PAIRS: Pair[] = [
  // Inputs, selects, the search box, the filter menu inputs, the floating filter and buttons: the border identifies them.
  ...onBackgrounds('control border', CONTROL),
  // Checked checkboxes, radios and switches are native controls filled with accent-color. Primary buttons are filled with the accent.
  ...onBackgrounds('accent fill', '--cg-accent'),
  // Icons and marks that carry meaning.
  { name: 'sort arrow on header', fg: '--cg-accent', bg: '--cg-header-bg', min: UI, under: '--cg-bg', glass: true },
  { name: 'menu button and filter icon on header', fg: '--cg-text-muted', bg: '--cg-header-bg', min: UI, under: '--cg-bg', glass: true },
  { name: 'expand chevron on group rows', fg: '--cg-text', bg: '--cg-group-bg', min: UI, under: '--cg-bg', glass: true },
  { name: 'expand chevron on rows', fg: '--cg-text', bg: '--cg-bg', min: UI, glass: true },
  { name: 'resize handle on hover', fg: '--cg-accent', bg: '--cg-header-bg', min: UI, under: '--cg-bg', glass: true },
  // stateMarks: the selection bar, the dashed range edge, the warning line and the danger line.
  { name: 'state mark selection bar', fg: '--cg-text', bg: '--cg-row-selected', min: UI, under: '--cg-bg', glass: true },
  { name: 'state mark range edge', fg: '--cg-text', bg: '--cg-range-bg', min: UI, under: '--cg-bg', glass: true },
  { name: 'state mark warning line', fg: '--cg-warning', bg: '--cg-bg', min: UI, glass: true },
  { name: 'state mark error line', fg: '--cg-danger', bg: '--cg-bg', min: UI, glass: true },
  // The fill handle, the range edge and the active cell outline, on each cell background.
  { name: 'fill handle on rows', fg: '--cg-accent', bg: '--cg-bg', min: UI, glass: true },
  { name: 'fill handle on selected row', fg: '--cg-accent', bg: '--cg-row-selected', min: UI, under: '--cg-bg', glass: true },
  { name: 'fill handle on range', fg: '--cg-accent', bg: '--cg-range-bg', min: UI, under: '--cg-bg', glass: true },
  { name: 'range edge on rows', fg: '--cg-accent', bg: '--cg-bg', min: UI, glass: true },
  { name: 'range edge on range fill', fg: '--cg-accent', bg: '--cg-range-bg', min: UI, under: '--cg-bg', glass: true },
  { name: 'active cell on hovered row', fg: '--cg-accent', bg: '--cg-row-hover', min: UI, under: '--cg-bg', glass: true },
  { name: 'active cell on striped row', fg: '--cg-accent', bg: '--cg-row-stripe', min: UI, under: '--cg-bg', glass: true },
  { name: 'active cell on selected row', fg: '--cg-accent', bg: '--cg-row-selected', min: UI, under: '--cg-bg', glass: true },
  // Chart series against the chart background. Series 1 is the accent.
  ...[1, 2, 3, 4, 5, 6, 7, 8].map((n): Pair => ({ name: `chart series ${n}`, fg: `--cg-chart-${n}`, bg: '--cg-chart-bg', min: UI, under: '--cg-bg', glass: true })),
  { name: 'chart positive colour', fg: '--cg-chart-positive', bg: '--cg-chart-bg', min: UI, under: '--cg-bg', glass: true },
  { name: 'chart negative colour', fg: '--cg-chart-negative', bg: '--cg-chart-bg', min: UI, under: '--cg-bg', glass: true },
];

/** Reference backdrop behind liquid glass: a dark page. */
const GLASS_BACKDROPS = ['#0f172a'];

/** Liquid glass text pairs that stay opaque. Every other one depends on the backdrop. */
const LIQUID_GLASS_CHECKED = new Set(['primary button text']);

/**
 * Pairs that fail today. The value is the measured ratio rounded down to two
 * decimals, and it is a floor: the suite fails if a pair drops below it.
 * Every pair passes, so this is empty and should stay empty.
 */
const KNOWN_FAILURES: Record<string, number> = {};

function measure(theme: Theme, pair: Pair, backdrop = '#000000'): number {
  const vars = themeVars(theme);
  const page = parseColour(backdrop);
  const under = over(pair.under ? resolveVar(vars, pair.under) : { r: 0, g: 0, b: 0, a: 1 }, page);
  const bg = over(resolveVar(vars, pair.bg), under);
  const fg = over(resolveVar(vars, pair.fg), bg);
  return ratio(fg, bg);
}

const floor2 = (n: number): number => Math.floor(n * 100) / 100;

describe('theme contrast (WCAG 2 AA)', () => {
  it('finds all seven themes in the stylesheet', () => {
    for (const theme of THEMES) expect(Object.keys(themeVars(theme)).length).toBeGreaterThan(20);
  });

  it('composites translucent colours and computes ratios', () => {
    const c = over({ r: 255, g: 255, b: 255, a: 0.5 }, { r: 0, g: 0, b: 0, a: 1 });
    expect(Math.round(c.r)).toBe(128);
    expect(ratio({ r: 0, g: 0, b: 0, a: 1 }, { r: 255, g: 255, b: 255, a: 1 })).toBeCloseTo(21, 5);
  });

  for (const theme of THEMES) {
    describe(theme, () => {
      for (const pair of PAIRS) {
        if (theme === 'liquid-glass' && !LIQUID_GLASS_CHECKED.has(pair.name)) continue;
        const key = `${theme}: ${pair.name}`;
        const known = KNOWN_FAILURES[key];
        it(`${pair.name}${known === undefined ? '' : ' (known failure, must not get worse)'}`, () => {
          const got = measure(theme, pair);
          if (known === undefined) {
            expect(got, `${key} measured ${got.toFixed(2)}`).toBeGreaterThanOrEqual(pair.min);
          } else {
            expect(got, `${key} measured ${got.toFixed(2)}, floor ${known}`).toBeGreaterThanOrEqual(known);
            expect(floor2(got), `${key} now passes at ${got.toFixed(2)}: remove it from KNOWN_FAILURES`).toBeLessThan(pair.min);
          }
        });
      }
    });
  }

  it('draws the borders of inputs, selects, the search box and buttons with the control border token', () => {
    const controls = ['.cg-btn', '.cg-input', '.cg-search', '.cg-formula-input', '.cg-floating-filter-input', '.cg-pivot-select', '.cg-pivot-input', '.cg-segmented', '.cg-chat-input'];
    for (const selector of controls) {
      const escaped = selector.replace(/[.-]/g, '\\$&');
      const match = new RegExp(`(?:^|\\n)${escaped}\\s*\\{([^}]*)\\}`).exec(css);
      expect(match, `no rule for ${selector}`).not.toBeNull();
      expect(match![1], selector).toMatch(/border:\s*1px solid var\(--cg-border-control\)/);
    }
  });

  for (const theme of THEMES) {
    describe(`${theme} non-text (WCAG 1.4.11)`, () => {
      for (const pair of NON_TEXT_PAIRS) {
        const backdrops = theme === 'liquid-glass' ? (pair.glass ? GLASS_BACKDROPS : []) : [undefined];
        for (const backdrop of backdrops) {
          const key = `${theme}: ${pair.name}`;
          it(`${pair.name}${backdrop ? ` over ${backdrop}` : ''}`, () => {
            const got = measure(theme, pair, backdrop);
            expect(got, `${key} measured ${got.toFixed(2)}`).toBeGreaterThanOrEqual(pair.min);
          });
        }
      }
    });
  }
});
