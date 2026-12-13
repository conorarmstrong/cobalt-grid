import { addLocaleText, wanted, type LazyPackLoader } from './locale.js';
import { LAZY_LOCALE_TEXT } from './localeLazy.js';

/** Loads the lazy half of a pack. A half that does not load leaves English in its place. */
export function loadPackLazy(loader: LazyPackLoader): Promise<void> {
  return loader.half
    ? Promise.resolve()
    : loader().then(
        (half) => void (loader.half = half),
        () => undefined
      );
}

/** Adds the strings of the parts in English, once the lazy half of each language pack a grid uses has loaded too. */
export const loadLocaleText = async (): Promise<void> => {
  await Promise.all([...wanted].map(loadPackLazy));
  addLocaleText(LAZY_LOCALE_TEXT);
};
