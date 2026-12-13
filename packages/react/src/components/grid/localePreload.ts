import type { LocaleCode } from './locale.js';

/**
 * Loads a language pack, both halves, before the grid renders, so it shows that language from its first
 * paint. Use it for server rendering and where English must not flash. A code that is not a pack warns in
 * development. The promise does not reject.
 */
export const preloadLocale = (code: LocaleCode): Promise<void> =>
  import('./localeLoad.js').then((m) => m.preloadLocale(code)).catch(() => undefined);
