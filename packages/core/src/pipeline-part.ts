// The filter and sort code of the grid: compiled filters, quick search, sorting and the facet counts.
// A grid with no filter, no quick search and no sort never loads it. Part of the first load otherwise.
export { applyFilters, validateFilter } from './filter-apply.js';
export { sortRows } from './sort-rows.js';
export { computeFacets } from './filter-facets.js';
