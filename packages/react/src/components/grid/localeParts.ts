/** Loads a part along with the strings that only the parts show, in English and in the language of each grid. */
export const withLocaleText = <M>(load: () => Promise<M>) => async (): Promise<M> =>
  (await Promise.all([load(), import('./localeWith.js').then((m) => m.loadLocaleText())]))[0];
