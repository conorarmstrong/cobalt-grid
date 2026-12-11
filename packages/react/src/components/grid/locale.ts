// Every user-visible string in the grid is in `localeCore.ts`, which the grid shows at once, or in
// `localeLazy.ts`, which loads with the parts. Pass a partial override through the `localeText` prop
// to translate or reword the UI.
import { CORE_LOCALE_TEXT } from './localeCore.js';
import type { DEFAULT_LOCALE_TEXT } from './localeDefault.js';

export { DEFAULT_LOCALE_TEXT } from './localeDefault.js';


/** Every string, which is what `localeText` and the language packs are written against. */

export type LocaleKey = keyof typeof DEFAULT_LOCALE_TEXT;
export type LocaleText = Record<LocaleKey, string>;
export type Translate = (key: LocaleKey, vars?: Record<string, string | number>) => string;

// What the parts and the other components show, put here when they load
let lazyText: Partial<Record<string, string>> = {};

/** Adds the strings of the parts that have loaded. */
export function addLocaleText(text: Partial<Record<string, string>>): void {
  lazyText = { ...lazyText, ...text };
}

export function createTranslator(overrides?: Partial<LocaleText>): Translate {
  const own = overrides ? (key: string) => Object.prototype.hasOwnProperty.call(overrides, key) : () => false;
  return (key, vars) => {
    let text: string = (own(key) ? overrides![key] : ((CORE_LOCALE_TEXT as Partial<Record<string, string>>)[key] ?? lazyText[key])) ?? key;
    if (vars) {
      for (const k of Object.keys(vars)) text = text.split(`{${k}}`).join(String(vars[k]));
    }
    return text;
  };
}
