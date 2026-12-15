import { DEFAULT_LOCALE } from './localeDefault.js';
import type { LATE_LOCALE } from './localeLate.js';

/** The key a split language pack of `@cobalt-grid/react` uses for the loader of its lazy half. */
export const LAZY_LOCALE: unique symbol = Symbol.for('cobalt-grid.lazy');

export type LocaleKey = keyof typeof DEFAULT_LOCALE | keyof typeof LATE_LOCALE;
export type LocaleText = Record<LocaleKey, string>;
export type Translate = (key: LocaleKey, vars?: Record<string, string | number>) => string;

/** The default text. It starts with what the first load shows, and a part that has strings of its own adds them when it loads. */
const DEFAULTS: Partial<Record<LocaleKey, string>> = { ...DEFAULT_LOCALE };

export function addDefaultLocale(more: Readonly<Partial<Record<LocaleKey, string>>>): void {
  Object.assign(DEFAULTS, more);
}

export function createTranslator(overrides?: Partial<Record<string, string>>): Translate {
  return (key, vars) => {
    let text: string = overrides?.[key] ?? DEFAULTS[key] ?? key;
    if (vars) text = text.replace(/\{([^{}]+)\}/g, (m, k: string) => (Object.prototype.hasOwnProperty.call(vars, k) ? String(vars[k]) : m));
    return text;
  };
}
