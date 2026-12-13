import { DEFAULT_LOCALE } from './localeDefault.js';

export type LocaleKey = keyof typeof DEFAULT_LOCALE;
export type LocaleText = Record<LocaleKey, string>;
export type Translate = (key: LocaleKey, vars?: Record<string, string | number>) => string;

export function createTranslator(overrides?: Partial<Record<string, string>>): Translate {
  return (key, vars) => {
    let text: string = overrides?.[key] ?? DEFAULT_LOCALE[key] ?? key;
    if (vars) for (const k of Object.keys(vars)) text = text.split(`{${k}}`).join(String(vars[k]));
    return text;
  };
}
