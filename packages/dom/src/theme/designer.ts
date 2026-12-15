import { AA_RATIO, CONTRAST_PAIRS, contrastRatio, parseColour } from './colour.js';
import { createTheme, type CobaltTheme, type CreateThemeOptions } from './createTheme.js';
import { TOKEN_PART, type ThemePart } from './parts.js';
import { themeToDtcg, themesToTokensStudio } from './tokenFiles.js';
import { THEME_TOKEN_NAMES, type ThemeTokenName, type ThemeTokens } from './tokens.generated.js';

// The framework-free part of the theme designer. The React designer and the custom element's designer both read their token groups, contrast
// checks, sample rows and export text from here. Only the drawing differs.

/** The `tokens` that differ between a theme made with and without them. */
export function tokenOverrides<I>(options: CreateThemeOptions<I>, tokens: Readonly<ThemeTokens>): Partial<ThemeTokens> {
  const without = createTheme({ ...options, tokens: undefined }).tokens;
  const out: Partial<ThemeTokens> = {};
  for (const k of Object.keys(tokens) as ThemeTokenName[]) if (tokens[k] !== without[k]) out[k] = tokens[k];
  return out;
}

const q = (s: string) => `'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\n/g, '\\n').replace(/\r/g, '\\r').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029')}'`;

/** A `createTheme` call that rebuilds the options, as source text. `from` is the module the function is imported from. */
export function createThemeCode<I>(options: CreateThemeOptions<I>, from = '@cobalt-grid/react/theme'): string {
  const rows: string[] = [];
  const add = (k: string, v: string | number | undefined) => v !== undefined && !(typeof v === 'number' && !Number.isFinite(v)) && rows.push(`  ${k}: ${typeof v === 'number' ? v : q(v)},`);
  add('name', options.name);
  add('base', options.base);
  add('colours', options.colours);
  add('inputs', options.inputs);
  if (typeof options.icons === 'string') add('icons', options.icons);
  add('density', options.density);
  add('rowHeight', options.rowHeight);
  add('accent', options.accent);
  add('fontFamily', options.fontFamily);
  add('fontMono', options.fontMono);
  add('fontSize', options.fontSize);
  add('radius', options.radius);
  const tokens = Object.entries(options.tokens ?? {});
  if (tokens.length) rows.push(`  tokens: {\n${tokens.map(([k, v]) => `    ${q(k)}: ${q(String(v))},`).join('\n')}\n  },`);
  return `import { createTheme } from '${from}';\n\nexport const theme = createTheme({\n${rows.join('\n')}\n});\n`;
}

const GROUP_TITLES: Record<string, string> = { colours: 'Colours', typography: 'Typography', inputs: 'Control shape', density: 'Density' };

/** The tokens the designer edits, in groups by the part of a theme that owns them. */
export const DESIGNER_GROUPS: ReadonlyArray<{ part: ThemePart; title: string; tokens: ThemeTokenName[] }> = (['colours', 'typography', 'inputs', 'density'] as const).map((part) => ({
  part,
  title: GROUP_TITLES[part],
  tokens: THEME_TOKEN_NAMES.filter((t) => TOKEN_PART[t] === part),
}));

/** One checked pair of colours. `ratio` is null when it cannot be measured, and `note` says why. */
export interface ContrastCheck {
  label: string;
  fg: string;
  bg: string;
  ratio: number | null;
  note: string;
}

/** The WCAG contrast of each main text pair of a theme, and how many fall under AA. */
export function contrastChecks(theme: Pick<CobaltTheme, 'tokens'>): { checks: ContrastCheck[]; failing: number } {
  const checks = CONTRAST_PAIRS.map((p): ContrastCheck => {
    const fg = parseColour(theme.tokens[p.fg as ThemeTokenName]);
    const bg = parseColour(theme.tokens[p.bg as ThemeTokenName]);
    if (!fg || !bg) return { ...p, ratio: null, note: 'Not a plain colour' };
    if (bg[3] < 1) return { ...p, ratio: null, note: 'Translucent, depends on what is behind' };
    return { ...p, ratio: contrastRatio(fg, bg), note: '' };
  });
  return { checks, failing: checks.filter((c) => c.ratio !== null && c.ratio < AA_RATIO).length };
}

/** What a contrast ratio is worth: `AAA`, `AA` or `fails AA`. */
export const contrastGrade = (ratio: number): 'AAA' | 'AA' | 'fails AA' => (ratio < AA_RATIO ? 'fails AA' : ratio >= 7 ? 'AAA' : 'AA');

export type DesignerFormat = 'css' | 'code' | 'dtcg' | 'studio';

/** The export formats, with the labels the designer shows. */
export const DESIGNER_FORMATS: ReadonlyArray<{ id: DesignerFormat; label: string }> = [
  { id: 'css', label: 'CSS' },
  { id: 'code', label: 'createTheme code' },
  { id: 'dtcg', label: 'DTCG tokens' },
  { id: 'studio', label: 'Tokens Studio' },
];

/** The text of an export. `from` and `usage` are the import path and the closing comment of the `code` format. */
export function exportDesignerTheme(format: DesignerFormat, theme: CobaltTheme<never, Record<string, string>>, options: CreateThemeOptions<never>, code: { from: string; usage: string }): string {
  if (format === 'css') return theme.css('.my-grid');
  if (format === 'code') return `${createThemeCode(options, code.from)}\n${code.usage}\n`;
  if (format === 'dtcg') return JSON.stringify(themeToDtcg(theme), null, 2);
  return JSON.stringify(themesToTokensStudio([theme]), null, 2);
}

const NAMES = ['Aoife Byrne', 'Marcus Chen', 'Priya Nair', 'Tomas Rivera', 'Hannah Okafor', 'Jonas Lindqvist'];
const TEAMS = ['Billing', 'Checkout', 'Search', 'Platform'];
/** The statuses of the sample rows, with the colour of each */
export const SAMPLE_STATUSES: ReadonlyArray<{ label: string; color: string }> = [
  { label: 'Planned', color: '#94a3b8' },
  { label: 'Building', color: '#38bdf8' },
  { label: 'Testing', color: '#fbbf24' },
  { label: 'Blocked', color: '#f87171' },
  { label: 'Shipped', color: '#34d399' },
];

/** The rows of the designer's preview grid when it is given none */
export const SAMPLE_ROWS: ReadonlyArray<{ id: number; name: string; team: string; status: string; progress: number; budget: number; shipped: boolean }> = Array.from({ length: 30 }, (_, i) => ({
  id: i + 1,
  name: NAMES[i % NAMES.length],
  team: TEAMS[(i * 3) % TEAMS.length],
  status: SAMPLE_STATUSES[(i * 7) % SAMPLE_STATUSES.length].label,
  progress: (i * 37) % 101,
  budget: 12000 + ((i * 7919) % 90000),
  shipped: i % 4 === 0,
}));
