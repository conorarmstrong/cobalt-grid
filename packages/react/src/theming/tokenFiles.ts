import {
  builtInThemesToDtcg,
  builtInThemesToTokensStudio,
  themeFromTokens as readTokens,
  themesToDtcg,
  themesToTokensStudio,
  themeToDtcg,
  type ThemeFromTokensOptions,
  type TokenExportOptions,
  type TokenFile,
} from '@cobalt-grid/dom/theme';
import type { CSSProperties } from 'react';
import type { IconOverrides } from '../components/grid/icons.js';
import type { CobaltTheme } from './createTheme.js';
import { iconSet } from './iconSets.js';

// Design token files. The code is shared with the custom element and lives in `@cobalt-grid/dom/theme`. Reading a file gives a theme with the React icon sets.

export { builtInThemesToDtcg, builtInThemesToTokensStudio, themesToDtcg, themesToTokensStudio, themeToDtcg };
export type { ThemeFromTokensOptions, TokenExportOptions, TokenFile };

/** Turns a token file into a theme. See `@cobalt-grid/dom/theme`. */
export function themeFromTokens(file: string | TokenFile, options: ThemeFromTokensOptions = {}): CobaltTheme {
  return readTokens<IconOverrides, CSSProperties>(file, options, iconSet);
}
