import { warnOnce } from '@cobalt-grid/core/internal';
import { LAZY_PACK, lazyText, packCore, type LocaleCode, type LocalePack } from './locale.js';
import { LOCALE_LOADERS } from './localePacks.js';
import { loadPackLazy } from './localeWith.js';

/** Loads the core half of a pack by its code. An unknown code warns in development and gives no strings, so English shows. */
export async function loadLocale(code: string): Promise<LocalePack> {
  const have = packCore.get(code);
  if (have) return have;
  if (!Object.prototype.hasOwnProperty.call(LOCALE_LOADERS, code)) {
    warnOnce(`locale:${code}`, `Unknown localeText "${code}". Use one of: ${Object.keys(LOCALE_LOADERS).join(', ')}. English is shown.`);
    return {};
  }
  const pack = await LOCALE_LOADERS[code as LocaleCode]();
  packCore.set(code, pack);
  return pack;
}

/**
 * Brings in what a grid with this `localeText` needs now: the core half of a code, and the lazy half of
 * a pack once the English text of the lazy parts is in. Calls `changed` when something arrived.
 */
export async function settle(input: LocalePack | LocaleCode | undefined, changed: () => void): Promise<void> {
  if (typeof input === 'string' && !packCore.has(input) && Object.keys(await loadLocale(input)).length > 0) changed();
  const loader = (typeof input === 'string' ? packCore.get(input) : input)?.[LAZY_PACK];
  if (loader && !loader.half && Object.keys(lazyText).length > 0) {
    await loadPackLazy(loader);
    if (loader.half) changed();
  }
}

/** Loads both halves of a language pack, so nothing shows English while it loads. */
export async function preloadLocale(code: string): Promise<void> {
  const loader = (await loadLocale(code))[LAZY_PACK];
  if (loader) await loadPackLazy(loader);
}
