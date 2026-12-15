// The interactive header: sorting and menu clicks, column resize and drag and drop, floating filters, check-all boxes and
// summaries. The names, sort marks and widths draw with the first body, from the first load. This is its own download.
import './locale-late.js';
export { createHeaderView, startColumnResize, watchSpacing } from '@cobalt-grid/dom/header';
export { headerFeatures, HEADER_FEATURE_CSS } from '@cobalt-grid/dom/header-features';
import { installCompoundText } from '@cobalt-grid/core/internal/filter-compound';
export { filterToText, parseFloatingFilter } from './filters.js';

// A floating filter box takes `>10 AND <20` and `red OR blue`, and shows such a filter as the text that made it
installCompoundText();
export { extrasNeeded, slotsNeeded } from './extras-needs.js';
