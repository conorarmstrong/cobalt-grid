import type { CSSProperties } from 'react';
import {
  builtInThemes as makeBuiltInThemes,
  builtInTokens,
  createTheme as makeTheme,
  type BuiltInThemeName,
  type CobaltTheme as Theme,
  type CreateThemeOptions as Options,
  type ThemeDensity,
  type ThemeGridProps as GridProps,
} from '@cobalt-grid/dom/theme';
import type { IconOverrides } from '../components/grid/icons.js';
import { iconSet } from './iconSets.js';

// Themes from typed settings. The code is shared with the custom element and lives in `@cobalt-grid/dom/theme`. This adds the React icon sets.

export type { ThemeDensity };
export { builtInTokens };

/** What `createTheme` takes. Every field is optional. */
export type CreateThemeOptions = Options<IconOverrides>;

/** The props of `CobaltGrid` that a theme sets. Spread them on the grid. */
export type ThemeGridProps = GridProps<IconOverrides, CSSProperties>;

/** A theme made by `createTheme`. */
export type CobaltTheme = Theme<IconOverrides, CSSProperties>;

/**
 * Builds a theme from typed settings. Start from a built-in theme, take parts of others
 * (colours, control shape, icons, density), then change single settings.
 * Later steps win: base, then the parts, then `accent`, fonts and radius, then `tokens`.
 */
export function createTheme(options: CreateThemeOptions = {}): CobaltTheme {
  return makeTheme<IconOverrides, CSSProperties>(options, iconSet);
}

/** Every built-in theme as a `CobaltTheme`, by name. */
export function builtInThemes(): Record<BuiltInThemeName, CobaltTheme> {
  return makeBuiltInThemes<IconOverrides, CSSProperties>(iconSet);
}
