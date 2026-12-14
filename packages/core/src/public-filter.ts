// Part of `index.ts`. It is apart from `public-pipeline.ts` because the bundler chunks by file, and the
// grid loads that one at first while this one pulls in the filter and sort code, which is a part of its own.
export { filterRows, regexRefusal, validateFilter } from './filter-apply.js';
export { sortRows } from './sort-rows.js';
