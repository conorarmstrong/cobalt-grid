import { type BuiltInThemeName, type CobaltTheme, type IconSetName } from '@cobalt-grid/dom/theme';

// Themes in code, for the custom element. `createTheme`, the built-in tokens and the design token files are the code the React grid uses, from
// `@cobalt-grid/dom/theme`. `applyTheme` puts a theme on an element. This is a subpath, so a page that does not import it does not download it.

export {
  createTheme,
  builtInThemes,
  builtInTokens,
  ICON_SET_NAMES,
  TOKEN_PART,
  THEME_TOKEN_NAMES,
  BUILT_IN_THEME_NAMES,
  THEME_TITLES,
  themeToDtcg,
  themesToDtcg,
  builtInThemesToDtcg,
  themesToTokensStudio,
  builtInThemesToTokensStudio,
  themeFromTokens,
  type CreateThemeOptions,
  type CobaltTheme,
  type ThemeGridProps,
  type ThemeDensity,
  type ThemePart,
  type IconSetName,
  type ThemeTokenName,
  type ThemeTokens,
  type BuiltInThemeName,
  type TokenFile,
  type TokenExportOptions,
  type ThemeFromTokensOptions,
} from '@cobalt-grid/dom/theme';

/** The look of the icon sets, as the variables the grid's icons read. The built-in set sets none. */
const ICON_VARS: Record<IconSetName, Record<string, string>> = {
  cobalt: {},
  bold: { '--cg-icon-stroke': '2.2', '--cg-icon-cap': 'square', '--cg-icon-join': 'miter' },
  duotone: { '--cg-icon-stroke': '1.4', '--cg-icon-cap': 'round', '--cg-icon-join': 'round', '--cg-icon-closed-fill': 'currentColor', '--cg-icon-closed-opacity': '0.22' },
};

/** The CSS variables an icon set sets on the element. Empty for the built-in set. */
export function iconSetVars(name: IconSetName): Record<string, string> {
  if (!Object.prototype.hasOwnProperty.call(ICON_VARS, name)) throw new Error(`Unknown icon set "${String(name)}".`);
  return { ...ICON_VARS[name] };
}

/**
 * Puts a theme on a `<cobalt-grid>`: the `theme` attribute, the tokens that differ from it as inline variables, `row-height` when the theme
 * sets one, and the icon set. Icons you drew yourself (a map of components) are React only and are left out. Returns a function that takes the
 * theme off again and puts back what the element had.
 */
export function applyTheme(el: HTMLElement, theme: Pick<CobaltTheme, 'base' | 'style' | 'rowHeight' | 'iconSet'>): () => void {
  const vars: Record<string, string> = {};
  for (const [key, value] of Object.entries(theme.style as Record<string, string>)) vars[key === 'colorScheme' ? 'color-scheme' : key] = value;
  if (theme.iconSet) Object.assign(vars, iconSetVars(theme.iconSet));
  const before = { theme: el.getAttribute('theme'), rowHeight: el.getAttribute('row-height'), vars: new Map<string, string>() };
  el.setAttribute('theme', theme.base satisfies BuiltInThemeName);
  if (theme.rowHeight !== undefined) el.setAttribute('row-height', String(theme.rowHeight));
  for (const [name, value] of Object.entries(vars)) {
    before.vars.set(name, el.style.getPropertyValue(name));
    el.style.setProperty(name, value);
  }
  return () => {
    const put = (name: string, value: string | null) => (value === null ? el.removeAttribute(name) : el.setAttribute(name, value));
    put('theme', before.theme);
    put('row-height', before.rowHeight);
    for (const [name, value] of before.vars) {
      if (value) el.style.setProperty(name, value);
      else el.style.removeProperty(name);
    }
  };
}
