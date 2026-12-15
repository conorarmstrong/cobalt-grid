import { useSyncExternalStore } from 'react';
import type { CobaltGridTheme } from './CobaltGrid.js';

/** A light theme and a dark theme. The grid follows `prefers-color-scheme` between them. */
export interface CobaltGridAutoTheme {
  light: CobaltGridTheme;
  dark: CobaltGridTheme;
}

/** A theme name, `'auto'` (alpine in light, obsidian in dark) or a light and dark pair. */
export type CobaltGridThemeSetting = CobaltGridTheme | 'auto' | CobaltGridAutoTheme;

/** What `'auto'` expands to. */
export const AUTO_THEME: CobaltGridAutoTheme = { light: 'alpine', dark: 'obsidian' };

const DARK_QUERY = '(prefers-color-scheme: dark)';

/** The pair for an automatic setting, or `null` for a plain theme name. */
export function toAutoPair(theme: CobaltGridThemeSetting): CobaltGridAutoTheme | null {
  if (theme === 'auto') return AUTO_THEME;
  return typeof theme === 'object' && theme !== null ? theme : null;
}

/**
 * The class that carries the theme variables. A plain name gives `cg-theme-<name>`.
 * A pair gives one class per scheme, and the stylesheet applies the one that matches
 * `prefers-color-scheme`, so the right colours are there on first paint without script.
 */
export function themeClassFor(theme: CobaltGridThemeSetting): string {
  const pair = toAutoPair(theme);
  return pair ? `cg-auto cg-auto-light-${pair.light} cg-auto-dark-${pair.dark}` : `cg-theme-${theme as CobaltGridTheme}`;
}

function subscribe(onChange: () => void): () => void {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return () => {};
  const mql = window.matchMedia(DARK_QUERY);
  if (typeof mql.addEventListener === 'function') {
    mql.addEventListener('change', onChange);
    return () => mql.removeEventListener('change', onChange);
  }
  // Safari before 14 only has the deprecated pair.
  mql.addListener(onChange);
  return () => mql.removeListener(onChange);
}

const noSubscribe = (): (() => void) => () => {};

const getSnapshot = (): boolean =>
  typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(DARK_QUERY).matches;

/**
 * The theme name in effect. The colours do not depend on this, because the stylesheet
 * handles them. It is for the parts that need a name in script, such as the row height.
 * It re-renders when the system setting changes.
 */
export function useResolvedTheme(theme: CobaltGridThemeSetting): CobaltGridTheme {
  const pair = toAutoPair(theme);
  const dark = useSyncExternalStore(pair ? subscribe : noSubscribe, getSnapshot, () => false);
  if (!pair) return theme as CobaltGridTheme;
  return dark ? pair.dark : pair.light;
}

const MORE_CONTRAST = '(prefers-contrast: more)';
const subscribeMore = (onChange: () => void): (() => void) => {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return () => {};
  const mql = window.matchMedia(MORE_CONTRAST);
  mql.addEventListener?.('change', onChange);
  return () => mql.removeEventListener?.('change', onChange);
};
const moreSnapshot = (): boolean => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(MORE_CONTRAST).matches;

/** True while the system asks for more contrast (`prefers-contrast: more`). It re-renders when the setting changes. */
export function usePrefersMoreContrast(): boolean {
  return useSyncExternalStore(subscribeMore, moreSnapshot, () => false);
}
