import type { ElementPart } from './host.js';

// `searchOptions`: how quick search reads its text, from a property of the element. The engine's other filter settings are left as they are.
// Fuzzy matching loads its own code on first use, and until it has the search is exact.
const part: ElementPart = {
  install(cx) {
    const apply = () => {
      const now = cx.engine.getState().filterOptions;
      cx.engine.setFilterOptions({ ignoreAccents: now?.ignoreAccents, externalFilter: now?.external, isBlank: now?.isBlank, searchOptions: cx.prop('searchOptions') });
    };
    apply();
    return { update: apply };
  },
};
export default part;
