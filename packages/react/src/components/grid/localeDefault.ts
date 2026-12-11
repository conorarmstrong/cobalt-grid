import { CORE_LOCALE_TEXT } from './localeCore.js';
import { LAZY_LOCALE_TEXT } from './localeLazy.js';

/**
 * Every string, which is what `localeText` and the language packs are written against. It is marked
 * pure, so a page that never reads it does not download the strings of the parts.
 */
export const DEFAULT_LOCALE_TEXT = /* @__PURE__ */ Object.assign({}, CORE_LOCALE_TEXT, LAZY_LOCALE_TEXT);
