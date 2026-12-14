import { contrastRatio, parseColour, toHex, withAlpha } from './colour.js';
import { TOKEN_PART } from './parts.js';
import { safeThemeValue } from './safeValue.js';

/** The names of the icon sets that ship. */
export const ICON_SET_NAMES = ['cobalt', 'bold', 'duotone'] as const;
export type IconSetName = (typeof ICON_SET_NAMES)[number];

/** Makes the icons of a set, in the form the framework takes them. The React grid passes its own; the custom element keeps the name. */
export type IconSets<I> = (name: IconSetName) => I;
import {
  BASE_THEME_NAME,
  BASE_TOKENS,
  BUILT_IN_THEME_NAMES,
  THEME_TOKEN_NAMES,
  THEME_TOKEN_OVERRIDES,
  type BuiltInThemeName,
  type ThemeTokenName,
  type ThemeTokens,
} from './tokens.generated.js';

/** How tight the rows are. `'default'` keeps what the base theme has. */
export type ThemeDensity = 'compact' | 'default' | 'comfortable';

/** What `createTheme` takes. Every field is optional. */
export interface CreateThemeOptions<I = never> {
  /** A name for the theme. It makes the class `cg-custom-<name>`. Default `'custom'`. */
  name?: string;
  /** The built-in theme to start from. It also gives the `theme` prop of the grid. Default `'obsidian'`. */
  base?: BuiltInThemeName;
  /** Take the colours, charts, shadows and `color-scheme` of this theme. */
  colours?: BuiltInThemeName;
  /** Take the control shape (`--cg-radius` and `--cg-radius-sm`) of this theme. */
  inputs?: BuiltInThemeName;
  /** An icon set by name, or your own icon map. Default is the built-in icons. */
  icons?: IconSetName | I;
  /** Row height, font size, header height and cell padding. */
  density?: ThemeDensity;
  /** A row height in pixels. It wins over `density`. */
  rowHeight?: number;
  /** The accent colour. The soft and range tints and the text colour on the accent follow it. */
  accent?: string;
  /** `--cg-font-family`. */
  fontFamily?: string;
  /** `--cg-font-mono`. */
  fontMono?: string;
  /** `--cg-font-size`, as a CSS length or a number of pixels. */
  fontSize?: string | number;
  /** `--cg-radius`, as a CSS length or a number of pixels. `--cg-radius-sm` follows at 60 percent. */
  radius?: string | number;
  /** Any token, set last. Wins over every other field. */
  tokens?: Partial<ThemeTokens>;
}

/** The props of `CobaltGrid` that a theme sets. Spread them on the grid. */
export interface ThemeGridProps<I = never, S = Record<string, string>> {
  theme: BuiltInThemeName;
  style: S;
  icons?: I;
  rowHeight?: number;
}

/** A theme made by `createTheme`. */
export interface CobaltTheme<I = never, S = Record<string, string>> {
  readonly name: string;
  readonly base: BuiltInThemeName;
  /** `cg-custom-<name>`. The class that `css()` writes its variables under. */
  readonly className: string;
  /** A value for every token. */
  readonly tokens: Readonly<ThemeTokens>;
  /** Only the tokens that differ from the base theme, as an inline style for the grid. */
  readonly style: S;
  readonly icons: I | undefined;
  /** The name of the icon set, when the icons came from one. */
  readonly iconSet: IconSetName | undefined;
  readonly density: ThemeDensity;
  /** Pixels, or undefined to leave the grid's own height for the theme. */
  readonly rowHeight: number | undefined;
  /** The options this theme was made from, with `base` and `name` filled in. */
  readonly options: Readonly<CreateThemeOptions<I>>;
  /** `theme`, `style`, `icons` and `rowHeight` for `<CobaltGrid {...theme.props} />`. */
  readonly props: ThemeGridProps<I, S>;
  /** A CSS rule with every token. Default selector is `.cg-vars.<className>`. */
  css(selector?: string): string;
}

const DENSITY: Record<Exclude<ThemeDensity, 'default'>, { rowHeight: number; tokens: Partial<ThemeTokens> }> = {
  compact: { rowHeight: 28, tokens: { '--cg-font-size': '12px', '--cg-header-height': '32px', '--cg-cell-padding': '8px' } },
  comfortable: { rowHeight: 44, tokens: { '--cg-font-size': '14px', '--cg-header-height': '44px', '--cg-cell-padding': '16px' } },
};

const has = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);

/** Every token of a built-in theme. */
export function builtInTokens(name: BuiltInThemeName): ThemeTokens {
  if (!has(THEME_TOKEN_OVERRIDES, name)) throw new Error(`Unknown theme "${String(name)}". Use one of ${BUILT_IN_THEME_NAMES.join(', ')}.`);
  return { ...BASE_TOKENS, ...THEME_TOKEN_OVERRIDES[name] };
}

const px = (v: string | number) => (typeof v === 'number' ? `${v}px` : v);

/** A value for a token, or an error when it could break out of its declaration or fetch something. */
function checked(token: ThemeTokenName, value: string): string {
  const safe = safeThemeValue(token, value);
  if (safe === null) throw new Error(`The value of ${token} is not allowed: ${JSON.stringify(value.length > 60 ? `${value.slice(0, 57)}...` : value)}.`);
  return safe;
}

function accentTokens(accent: string): Partial<ThemeTokens> {
  const rgba = parseColour(accent);
  if (!rgba) return { '--cg-accent': checked('--cg-accent', accent) };
  const dark = '#0b0d12';
  const light = '#ffffff';
  const onAccent = contrastRatio(parseColour(dark)!, rgba) >= contrastRatio(parseColour(light)!, rgba) ? dark : light;
  return {
    '--cg-accent': toHex(rgba),
    '--cg-accent-contrast': onAccent,
    '--cg-accent-soft': withAlpha(rgba, 0.16),
    '--cg-range-bg': withAlpha(rgba, 0.12),
  };
}

const styleKey = (token: string) => (token === 'color-scheme' ? 'colorScheme' : token);

/**
 * Builds a theme from typed settings. Start from a built-in theme, take parts of others
 * (colours, control shape, icons, density), then change single settings.
 * Later steps win: base, then the parts, then `accent`, fonts and radius, then `tokens`.
 */
export function createTheme<I = never, S = Record<string, string>>(options: CreateThemeOptions<I> = {}, makeIcons?: IconSets<I>): CobaltTheme<I, S> {
  const base = options.base ?? BASE_THEME_NAME;
  const baseTokens = builtInTokens(base);
  const tokens: ThemeTokens = { ...baseTokens };

  const take = (from: BuiltInThemeName | undefined, part: 'colours' | 'inputs') => {
    if (!from) return;
    const source = builtInTokens(from);
    for (const t of THEME_TOKEN_NAMES) if (TOKEN_PART[t] === part) tokens[t] = source[t];
  };
  take(options.colours, 'colours');
  take(options.inputs, 'inputs');

  const density = options.density ?? 'default';
  if (density !== 'default') {
    if (!has(DENSITY, density)) throw new Error(`Unknown density "${String(density)}". Use compact, default or comfortable.`);
    Object.assign(tokens, DENSITY[density].tokens);
  }
  let rowHeight = density === 'default' ? undefined : DENSITY[density].rowHeight;
  if (options.rowHeight !== undefined) {
    if (!Number.isFinite(options.rowHeight) || options.rowHeight <= 0) throw new Error('rowHeight must be a positive number.');
    rowHeight = Math.round(options.rowHeight);
  }

  if (options.accent) Object.assign(tokens, accentTokens(options.accent));
  if (options.fontFamily) tokens['--cg-font-family'] = checked('--cg-font-family', options.fontFamily);
  if (options.fontMono) tokens['--cg-font-mono'] = checked('--cg-font-mono', options.fontMono);
  if (options.fontSize !== undefined) tokens['--cg-font-size'] = checked('--cg-font-size', px(options.fontSize));
  if (options.radius !== undefined) {
    tokens['--cg-radius'] = checked('--cg-radius', px(options.radius));
    tokens['--cg-radius-sm'] = typeof options.radius === 'number' ? `${Math.round(options.radius * 0.6)}px` : tokens['--cg-radius-sm'];
  }
  for (const [k, v] of Object.entries(options.tokens ?? {})) {
    if (!has(TOKEN_PART, k)) throw new Error(`Unknown theme token "${k}".`);
    if (typeof v === 'string') tokens[k as ThemeTokenName] = checked(k as ThemeTokenName, v);
  }

  let icons: I | undefined;
  let setName: IconSetName | undefined;
  const named = options.icons as unknown;
  if (typeof named === 'string') {
    if (!ICON_SET_NAMES.includes(named as IconSetName)) throw new Error(`Unknown icon set "${named}". Use one of ${ICON_SET_NAMES.join(', ')}.`);
    setName = named as IconSetName;
    icons = makeIcons?.(setName);
  } else if (options.icons) icons = options.icons as I;

  const name = options.name ?? 'custom';
  const className = `cg-custom-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'theme'}`;

  const style: Record<string, string> = {};
  for (const t of THEME_TOKEN_NAMES) if (tokens[t] !== baseTokens[t]) style[styleKey(t)] = tokens[t];

  const props: ThemeGridProps<I, S> = { theme: base, style: style as S };
  if (icons && Object.keys(icons).length > 0) props.icons = icons;
  if (rowHeight !== undefined) props.rowHeight = rowHeight;

  return {
    name,
    base,
    className,
    tokens,
    style: props.style,
    icons,
    iconSet: setName,
    density,
    rowHeight,
    options: { ...options, name, base },
    props,
    css(selector = `.cg-vars.${className}`) {
      return `${selector} {\n${THEME_TOKEN_NAMES.map((t) => `  ${t}: ${tokens[t]};`).join('\n')}\n}\n`;
    },
  };
}

/** Every built-in theme as a `CobaltTheme`, by name. */
export function builtInThemes<I = never, S = Record<string, string>>(makeIcons?: IconSets<I>): Record<BuiltInThemeName, CobaltTheme<I, S>> {
  return Object.fromEntries(BUILT_IN_THEME_NAMES.map((n) => [n, createTheme<I, S>({ name: n, base: n }, makeIcons)])) as Record<BuiltInThemeName, CobaltTheme<I, S>>;
}
