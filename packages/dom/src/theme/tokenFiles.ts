import { createTheme, builtInThemes, ICON_SET_NAMES, type CobaltTheme, type CreateThemeOptions, type IconSetName, type IconSets } from './createTheme.js';
import { parseColour, toHex, type Rgba } from './colour.js';
import { TOKEN_PART } from './parts.js';
import { FONT_TOKENS, LENGTH_TOKENS, safeThemeValue } from './safeValue.js';
import { BUILT_IN_THEME_NAMES, THEME_TOKEN_NAMES, type BuiltInThemeName, type ThemeTokenName, type ThemeTokens } from './tokens.generated.js';

/** What a token file keeps of a theme. Any `CobaltTheme` has it, whatever its icons and style types are. */
export type ThemeData = Pick<CobaltTheme, 'name' | 'base' | 'tokens' | 'density' | 'rowHeight' | 'iconSet'>;

/** A token file as a plain object. Design Tokens Community Group files and Tokens Studio files both fit. */
export type TokenFile = { [key: string]: unknown };

export interface TokenExportOptions {
  /**
   * `'string'` writes colours and sizes as CSS text, such as `"#0b0d12"` and `"13px"`. Tokens Studio and most tools read this.
   * `'object'` writes them as the objects of the 2025.10 DTCG draft: `{ colorSpace, components, alpha, hex }` and `{ value, unit }`.
   * Default `'string'`.
   */
  valueFormat?: 'string' | 'object';
}

const EXT = 'cobalt-grid';
const VERSION = 1;
const PLAIN_COLOUR = new Set<ThemeTokenName>(['--cg-shadow', '--cg-pin-shadow', '--cg-backdrop', 'color-scheme']);

const group = (t: ThemeTokenName) => (TOKEN_PART[t] === 'inputs' ? 'shape' : TOKEN_PART[t]);
const leafName = (t: ThemeTokenName) => t.replace(/^--cg-/, '');

const round = (n: number) => Math.round(n * 1000) / 1000;

function colourObject([r, g, b, a]: Rgba) {
  return { colorSpace: 'srgb', components: [round(r / 255), round(g / 255), round(b / 255)], ...(a < 1 ? { alpha: round(a) } : {}), hex: toHex([r, g, b, 1]) };
}

function dtcgType(t: ThemeTokenName, v: string): string {
  if (FONT_TOKENS.has(t)) return 'fontFamily';
  if (LENGTH_TOKENS.has(t)) return 'dimension';
  if (!PLAIN_COLOUR.has(t) && TOKEN_PART[t] === 'colours' && parseColour(v)) return 'color';
  return 'string';
}

function dtcgValue(v: string, type: string, format: 'string' | 'object'): unknown {
  if (format === 'string') return v;
  if (type === 'color') return colourObject(parseColour(v)!);
  const m = /^(-?[\d.]+)(px|rem)$/.exec(v);
  if (type === 'dimension' && m) return { value: Number(m[1]), unit: m[2] };
  return v;
}

function extension(theme: ThemeData) {
  const o: Record<string, unknown> = { version: VERSION, name: theme.name, base: theme.base, density: theme.density };
  if (theme.rowHeight !== undefined) o.rowHeight = theme.rowHeight;
  if (theme.iconSet) o.iconSet = theme.iconSet;
  return { [EXT]: o };
}

/**
 * A theme as a Design Tokens Community Group file. Tokens sit in groups named after the part they belong to:
 * `colours`, `typography`, `shape` and `density`. Each token keeps its CSS name in `$extensions`, so
 * `themeFromTokens` reads it back exactly. Icons are code, so only the name of a built-in icon set is kept.
 */
export function themeToDtcg(theme: ThemeData, options: TokenExportOptions = {}): TokenFile {
  const format = options.valueFormat ?? 'string';
  const root: Record<string, unknown> = { $description: `Cobalt Grid theme ${theme.name}`, $extensions: extension(theme) };
  for (const t of THEME_TOKEN_NAMES) {
    const v = theme.tokens[t];
    const type = dtcgType(t, v);
    const g = (root[group(t)] ??= {}) as Record<string, unknown>;
    g[leafName(t)] = { $type: type, $value: dtcgValue(v, type, format), $extensions: { [EXT]: { token: t } } };
  }
  return root;
}

/** Several themes in one DTCG file, one top-level group per theme. Give `themeFromTokens` the name to read one. */
export function themesToDtcg(themes: ThemeData[], options: TokenExportOptions = {}): TokenFile {
  return Object.fromEntries(themes.map((t) => [t.name, themeToDtcg(t, options)]));
}

/** The built-in themes in one DTCG file. */
export function builtInThemesToDtcg(options: TokenExportOptions = {}): TokenFile {
  return themesToDtcg(Object.values(builtInThemes()), options);
}

function studioType(t: ThemeTokenName, v: string): string {
  if (FONT_TOKENS.has(t)) return 'fontFamilies';
  if (t === '--cg-font-size') return 'fontSizes';
  if (t === '--cg-radius' || t === '--cg-radius-sm') return 'borderRadius';
  if (t === '--cg-cell-padding') return 'spacing';
  if (t === '--cg-header-height') return 'sizing';
  return dtcgType(t, v) === 'color' ? 'color' : 'other';
}

/**
 * Themes as a Tokens Studio for Figma file: one token set per theme, a `$themes` list that turns each set on,
 * and `$metadata` with the set order. Import it in Tokens Studio, or read one set back with `themeFromTokens`.
 */
export function themesToTokensStudio(themes: ThemeData[]): TokenFile {
  const out: Record<string, unknown> = {};
  for (const theme of themes) {
    const set: Record<string, unknown> = {};
    for (const t of THEME_TOKEN_NAMES) {
      const v = theme.tokens[t];
      const g = (set[group(t)] ??= {}) as Record<string, unknown>;
      g[leafName(t)] = { value: v, type: studioType(t, v), $extensions: { [EXT]: { token: t } } };
    }
    set.$extensions = extension(theme);
    out[theme.name] = set;
  }
  out.$themes = themes.map((t) => ({ id: t.name, name: t.name, selectedTokenSets: { [t.name]: 'enabled' } }));
  out.$metadata = { tokenSetOrder: themes.map((t) => t.name) };
  return out;
}

/** The built-in themes as a Tokens Studio file. */
export function builtInThemesToTokensStudio(): TokenFile {
  return themesToTokensStudio(Object.values(builtInThemes()));
}

export interface ThemeFromTokensOptions {
  /** The theme to read from a file that holds several: the top-level group (DTCG) or token set (Tokens Studio). Default the first. */
  theme?: string;
  /** The built-in theme to start from. Default the one in the file, then `'obsidian'`. Tokens the file lacks come from it. */
  base?: BuiltInThemeName;
  /** The name of the new theme. Default the one in the file, then the group or set name. */
  name?: string;
  /** Your own token names: a dotted token path, such as `Colors.Brand.Primary`, to a theme token. Matched without case. */
  map?: Record<string, ThemeTokenName>;
  /** Called for each token the importer could not use, with its path and why. */
  onSkip?: (path: string, reason: string) => void;
}

interface Leaf {
  path: string[];
  value: unknown;
  token?: string;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const extOf = (node: Record<string, unknown>): Record<string, unknown> | undefined => {
  const e = node.$extensions;
  return isObject(e) && isObject(e[EXT]) ? e[EXT] : undefined;
};

function collect(node: unknown, path: string[], out: Leaf[]): void {
  if (!isObject(node)) return;
  if ('$value' in node || ('value' in node && ('type' in node || !isObject(node.value)))) {
    const token = extOf(node)?.token;
    out.push({ path, value: '$value' in node ? node.$value : node.value, token: typeof token === 'string' ? token : undefined });
    return;
  }
  for (const [k, v] of Object.entries(node)) if (!k.startsWith('$')) collect(v, [...path, k], out);
}

const kebab = (s: string) =>
  s
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/[\s_./]+/g, '-')
    .toLowerCase();

const TOKEN_SET = new Set<string>(THEME_TOKEN_NAMES);

function tokenFor(leaf: Leaf, map: Map<string, ThemeTokenName>): ThemeTokenName | null {
  if (leaf.token && TOKEN_SET.has(leaf.token)) return leaf.token as ThemeTokenName;
  const mapped = map.get(leaf.path.join('.').toLowerCase());
  if (mapped) return mapped;
  const parts = leaf.path.map(kebab);
  for (const n of [1, 2]) {
    if (parts.length < n) break;
    const name = parts.slice(-n).join('-');
    for (const cand of [`--cg-${name}`, name]) if (TOKEN_SET.has(cand)) return cand as ThemeTokenName;
  }
  return null;
}

function colourText(o: Record<string, unknown>): string | null {
  const alpha = typeof o.alpha === 'number' ? o.alpha : 1;
  const fromHex = typeof o.hex === 'string' ? parseColour(o.hex) : null;
  if (fromHex) return toHex([fromHex[0], fromHex[1], fromHex[2], fromHex[3] < 1 ? fromHex[3] : alpha]);
  const c = o.components;
  if ((o.colorSpace === 'srgb' || o.colorSpace === undefined) && Array.isArray(c) && c.length >= 3 && c.slice(0, 3).every((n) => typeof n === 'number')) {
    return toHex([c[0] * 255, c[1] * 255, c[2] * 255, alpha]);
  }
  return null;
}

const quoteFont = (f: string) => (/^[\w-]+$/.test(f) || /^['"]/.test(f) ? f : `'${f}'`);

function cssValue(raw: unknown, token: ThemeTokenName): string | null {
  if (typeof raw === 'number') return LENGTH_TOKENS.has(token) ? `${raw}px` : String(raw);
  if (typeof raw === 'string') return LENGTH_TOKENS.has(token) && /^-?[\d.]+$/.test(raw.trim()) ? `${raw.trim()}px` : raw;
  if (Array.isArray(raw) && raw.every((f) => typeof f === 'string')) return raw.map(quoteFont).join(', ');
  if (isObject(raw)) {
    if (typeof raw.value === 'number' && typeof raw.unit === 'string') return `${raw.value}${raw.unit}`;
    return colourText(raw);
  }
  return null;
}

const REF = /\{([^{}]+)\}/g;
/** The longest text a token may be once its references are put in */
const MAX_VALUE = 2000;

/**
 * Turns a token file into a theme. It reads DTCG files, including ones that Figma variables export, and Tokens Studio files.
 * A token is matched to a theme token by the CSS name in `$extensions` (files this package wrote), by `options.map`,
 * or by its last path segments: `colours.row-hover`, `Colour/Row hover` and `rowHover` all mean `--cg-row-hover`.
 * `{group.token}` references are resolved. Tokens it does not know or cannot use go to `onSkip` and are left out,
 * and the theme keeps the base theme's value in their place.
 * It does not read icons, and the file is data only: nothing in it is run.
 */
export function themeFromTokens<I = never, S = Record<string, string>>(file: string | TokenFile, options: ThemeFromTokensOptions = {}, makeIcons?: IconSets<I>): CobaltTheme<I, S> {
  const json: unknown = typeof file === 'string' ? JSON.parse(file) : file;
  if (!isObject(json)) throw new Error('A token file must be a JSON object.');
  const skip = options.onSkip ?? (() => {});

  // Find the part of the file that holds the theme
  const groups = Object.entries(json).filter(([k, v]) => !k.startsWith('$') && isObject(v)) as Array<[string, Record<string, unknown>]>;
  const single = extOf(json) !== undefined;
  const named = options.theme ? groups.find(([k]) => k === options.theme) : undefined;
  if (options.theme && !named) throw new Error(`The token file has no theme "${options.theme}".`);
  const multi = single ? undefined : (groups.find(([, v]) => extOf(v)) ?? (Array.isArray(json.$themes) ? groups[0] : undefined));
  const pick = named ?? multi;
  const root = pick ? pick[1] : json;
  const ext = extOf(root) ?? {};

  const leaves: Leaf[] = [];
  collect(root, [], leaves);
  // Every token of the file, for references. The chosen part wins.
  const lookup = new Map<string, unknown>(leaves.map((l) => [l.path.join('.'), l.value]));
  if (pick) {
    const others: Leaf[] = [];
    for (const [k, v] of groups) if (k !== pick[0]) collect(v, [k], others);
    for (const l of others) if (!lookup.has(l.path.join('.'))) lookup.set(l.path.join('.'), l.value);
  }
  // Each reference is worked out once, and none may grow past MAX_VALUE, so a file of references that refer to many
  // others cannot grow without end. A reference back to itself has no value.
  const done = new Map<string, unknown>();
  const reference = (path: string): unknown => {
    if (!lookup.has(path)) return null;
    if (done.has(path)) return done.get(path);
    done.set(path, null);
    const value = resolve(lookup.get(path));
    done.set(path, value);
    return value;
  };
  const resolve = (value: unknown): unknown => {
    if (typeof value !== 'string' || !value.includes('{')) return value;
    const whole = /^\{([^{}]+)\}$/.exec(value.trim());
    if (whole) return reference(whole[1]);
    let broken = false;
    const text = value.replace(REF, (_, p: string) => {
      if (broken) return '';
      const r = reference(p);
      if (typeof r !== 'string' && typeof r !== 'number') broken = true;
      return String(r);
    });
    return broken || text.length > MAX_VALUE ? null : text;
  };

  const map = new Map(Object.entries(options.map ?? {}).map(([k, v]) => [k.toLowerCase(), v]));
  const tokens: Partial<ThemeTokens> = {};
  for (const leaf of leaves) {
    const where = leaf.path.join('.');
    const token = tokenFor(leaf, map);
    if (!token) {
      skip(where, 'not a Cobalt Grid token');
      continue;
    }
    const text = cssValue(resolve(leaf.value), token);
    if (text === null || text === '') {
      skip(where, 'value cannot be used');
      continue;
    }
    const safe = safeThemeValue(token, text);
    if (safe === null) {
      skip(where, 'value is not allowed');
      continue;
    }
    tokens[token] = safe;
  }

  const base = options.base ?? (BUILT_IN_THEME_NAMES.includes(ext.base as BuiltInThemeName) ? (ext.base as BuiltInThemeName) : undefined);
  const create: CreateThemeOptions<I> = { name: options.name ?? (typeof ext.name === 'string' ? ext.name : (pick?.[0] ?? 'imported')), base, tokens };
  if (ext.density === 'compact' || ext.density === 'comfortable') create.density = ext.density;
  if (typeof ext.rowHeight === 'number') create.rowHeight = ext.rowHeight;
  if (ICON_SET_NAMES.includes(ext.iconSet as IconSetName)) create.icons = ext.iconSet as IconSetName;
  return createTheme<I, S>(create, makeIcons);
}
