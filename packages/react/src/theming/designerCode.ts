import type { CreateThemeOptions } from './createTheme.js';
import { createTheme } from './createTheme.js';
import type { ThemeTokenName, ThemeTokens } from './tokens.generated.js';

/** The grid options the designer toggles. A value is only listed when it differs from the grid's own default. */
export interface DesignerGridOptions {
  showToolbar: boolean;
  showStatusBar: boolean;
  showFormulaBar: boolean;
  showFloatingFilters: boolean;
  showGroupPanel: boolean;
  enableRowSelection: boolean;
  enableColumnTotals: boolean;
  rowNumbers: boolean;
  showRowLines: boolean;
  showColumnLines: boolean;
  /** `undefined` leaves the theme's own stripes. */
  stripedRows: boolean | undefined;
}

/** What each option is when the grid is given nothing. */
export const GRID_DEFAULTS: DesignerGridOptions = {
  showToolbar: true,
  showStatusBar: true,
  showFormulaBar: false,
  showFloatingFilters: false,
  showGroupPanel: false,
  enableRowSelection: false,
  enableColumnTotals: false,
  rowNumbers: false,
  showRowLines: true,
  showColumnLines: true,
  stripedRows: undefined,
};

/** The options that differ from the grid's defaults, as the props to pass. */
export function gridPropsOf(options: DesignerGridOptions): Record<string, boolean> {
  const out: Record<string, boolean> = {};
  for (const k of Object.keys(GRID_DEFAULTS) as Array<keyof DesignerGridOptions>) {
    const v = options[k];
    if (v !== GRID_DEFAULTS[k] && v !== undefined) out[k] = v;
  }
  return out;
}

/** JSX text for the grid with the theme and the changed options. */
export function gridCode(props: Record<string, boolean>, themeVar = 'theme'): string {
  const lines = [`  {...${themeVar}.props}`, '  rows={rows}', '  columns={columns}', ...Object.entries(props).map(([k, v]) => (v ? `  ${k}` : `  ${k}={false}`))];
  return `<CobaltGrid\n${lines.join('\n')}\n/>`;
}

const q = (s: string) => `'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;

/** The `tokens` that differ between a theme made with and without them. */
export function tokenOverrides(options: CreateThemeOptions, tokens: Readonly<ThemeTokens>): Partial<ThemeTokens> {
  const without = createTheme({ ...options, tokens: undefined }).tokens;
  const out: Partial<ThemeTokens> = {};
  for (const k of Object.keys(tokens) as ThemeTokenName[]) if (tokens[k] !== without[k]) out[k] = tokens[k];
  return out;
}

/** A `createTheme` call that rebuilds the options, as source text. */
export function createThemeCode(options: CreateThemeOptions): string {
  const rows: string[] = [];
  const add = (k: string, v: string | number | undefined) => v !== undefined && rows.push(`  ${k}: ${typeof v === 'number' ? v : q(v)},`);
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
  return `import { createTheme } from '@cobalt-grid/react/theme';\n\nexport const theme = createTheme({\n${rows.join('\n')}\n});\n`;
}
