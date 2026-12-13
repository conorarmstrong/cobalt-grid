// The header of the grid. It is its own download, so the first load holds the rows and the toolbar and the names of the
// columns come with the next request. The bundle builds put it in the same file.
export { createHeaderView, headerCellId, startColumnResize } from '@cobalt-grid/dom/header';
export { headerFeatures, HEADER_FEATURE_CSS } from '@cobalt-grid/dom/header-features';
export { HEADER_CSS } from '@cobalt-grid/dom/header-css';

/** The header reads the pinned shadows and the drop marks in the direction of the grid. */
export const HEADER_DIR_CSS = '.wrap[dir=rtl]{--cg-dir-sign:-1}';
