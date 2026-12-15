// Every user-visible string in the grid is in `localeCore.ts`, which the grid shows at once, or in
// `localeLazy.ts`, which loads with the parts. Pass a partial override through the `localeText` prop
// to translate or reword the UI.
import { useEffect, useMemo, useReducer, useRef } from 'react';
import { CORE_LOCALE_TEXT } from './localeCore.js';
import type { DEFAULT_LOCALE_TEXT } from './localeDefault.js';
import type { LocaleCode } from './localePacks.js';

export { DEFAULT_LOCALE_TEXT } from './localeDefault.js';


export type LocaleKey = keyof typeof DEFAULT_LOCALE_TEXT;
export type LocaleText = Record<LocaleKey, string>;
/**
 * The key a language pack uses to point at its lazy half. The value is a function that imports the
 * half. It is a symbol, so `Object.keys` and `JSON.stringify` of a pack show only the strings, and
 * it is enumerable, so `{ ...de, name: 'x' }` keeps it. `Symbol.for` lets the web component read
 * the same key without importing this package.
 */
export const LAZY_PACK: unique symbol = Symbol.for('cobalt-grid.lazy');

/** Loads the strings of a pack that only the lazy parts show. `half` is the result, kept here once it has arrived. */
export type LazyPackLoader = { (): Promise<Readonly<Record<string, string>>>; half?: Readonly<Record<string, string>> };

/** A language pack: its core strings, and a loader for the strings only the lazy parts show. */
export type LocalePack = Partial<LocaleText> & { readonly [LAZY_PACK]?: LazyPackLoader };
export type { LocaleCode };
export type Translate = (key: LocaleKey, vars?: Record<string, string | number>) => string;

// What the parts and the other components show, put here when they load
export const lazyText: Partial<Record<string, string>> = {};

/** Adds the strings of the parts that have loaded. */
export function addLocaleText(text: Partial<Record<string, string>>): void {
  Object.assign(lazyText, text);
}

// The core half of each language pack that has loaded, by code, and the loaders of the packs grids use
export const packCore = new Map<string, LocalePack>();
export const wanted = new Set<LazyPackLoader>();

export function createTranslator(overrides?: Partial<LocaleText>): Translate {
  const own = overrides ? (key: string) => Object.prototype.hasOwnProperty.call(overrides, key) : () => false;
  const loader = (overrides as LocalePack | undefined)?.[LAZY_PACK];
  return (key, vars) => {
    let text: string =
      (own(key) ? overrides![key] : ((loader?.half?.[key]) ?? (CORE_LOCALE_TEXT as Partial<Record<string, string>>)[key] ?? lazyText[key])) ?? key;
    if (vars) {
      // One pass, so a value that holds `{name}` is not filled in again
      text = text.replace(/\{([^{}]+)\}/g, (m, k: string) => (Object.prototype.hasOwnProperty.call(vars, k) ? String(vars[k]) : m));
    }
    return text;
  };
}

/**
 * Turns the `localeText` prop into the object the translator reads. A language code loads that pack
 * on demand and gives English until it arrives. A pack that has a lazy half is noted, so the next
 * lazy part loads the half with itself. Once the English text of the lazy parts is in, which a part
 * or a component other than the grid does, the half loads at once. The object is a new one each time
 * something arrives, so what reads it renders again.
 */
export function useLocaleText(input: LocalePack | LocaleCode | undefined): LocalePack | undefined {
  const [version, bump] = useReducer((n: number) => n + 1, 0);
  const mounted = useRef(true);
  const pack = typeof input === 'string' ? packCore.get(input) : input;
  const loader = pack?.[LAZY_PACK];
  if (loader) wanted.add(loader);
  useEffect(() => {
    if (typeof input === 'string' || loader) void import('./localeLoad.js').then((m) => m.settle(input, () => mounted.current && bump()));
  }, [input, loader, version]);
  // A pack can arrive after the grid unmounts: the update is then dropped.
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  // `version` is not read, it makes a new object when something arrives
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => pack && { ...pack }, [pack, version]);
}
