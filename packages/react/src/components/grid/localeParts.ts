import { addLocaleText } from './locale.js';

/** Loads a part along with the strings that only the parts show. */
export const withLocaleText = <M>(load: () => Promise<M>) => async (): Promise<M> => {
  const [mod, text] = await Promise.all([load(), import('./localeLazy.js')]);
  addLocaleText(text.LAZY_LOCALE_TEXT);
  return mod;
};
