/**
 * The selector map for the body and header of <cobalt-grid>, used by the element tests and the element e2e specs.
 *
 * The element draws its own private markup today (`.row > .pl/.pc/.pr > .cell`). Roadmap item 3.9 replaces it with the
 * React grid's markup. Tests write `${S.row}` and never `.row`, so that switch is one change: point `S` at
 * `REACT_MARKUP`. Chrome selectors (toolbar, popover, pager, status bar) are not part of the map. The renderer does
 * not own them.
 *
 * A key that has no counterpart in the target markup holds an empty string, so a combined selector such as
 * `${S.row} ${S.pinLeft} ${S.cell}` stays valid.
 */
export interface Markup {
  /** The scrolling element */
  viewport: string;
  body: string;
  row: string;
  cell: string;
  /** Wrapper of the pinned-left cells of a row (React lays them flat, so it is empty there) */
  pinLeft: string;
  pinCentre: string;
  pinRight: string;
  /** The container of the pinned top or bottom rows */
  pinnedBody: string;
  top: string;
  bottom: string;
  header: string;
  headerRow: string;
  headerCell: string;
  /** A column group band cell or row */
  band: string;
  bandRow: string;
  filterRow: string;
  filterCell: string;
  focused: string;
  resizer: string;
  /** Modifiers of a body row or cell */
  groupRow: string;
  loading: string;
  detail: string;
  selected: string;
  active: string;
  /** Parts inside rows and cells */
  toggle: string;
  rowSelect: string;
  skeleton: string;
  cellInput: string;
  fillHandle: string;
  groupOverlay: string;
  groupInner: string;
  detailInner: string;
}

/** What `<cobalt-grid>` draws today. */
export const ELEMENT_MARKUP: Markup = {
  viewport: '.viewport',
  body: '.body',
  row: '.row',
  cell: '.cell',
  pinLeft: '.pl',
  pinCentre: '.pc',
  pinRight: '.pr',
  pinnedBody: '.pbody',
  top: '.top',
  bottom: '.bottom',
  header: '.header',
  headerRow: '.hrow',
  headerCell: '.hc',
  band: '.band',
  bandRow: '.brow',
  filterRow: '.frow',
  filterCell: '.fc',
  focused: '.focused',
  resizer: '.rz',
  groupRow: '.group',
  loading: '.loading',
  detail: '.detail',
  selected: '.sel',
  active: '.active',
  toggle: '.tog',
  rowSelect: '.rs',
  skeleton: '.sk',
  cellInput: '.cell-input',
  fillHandle: '.fill',
  groupOverlay: '.gov',
  groupInner: '.gin',
  detailInner: '.di',
};

/**
 * What the React grid draws (`packages/react/src/components/grid`). Entries marked "check" are the nearest class and
 * must be confirmed when the element adopts the shared renderer.
 */
export const REACT_MARKUP: Markup = {
  viewport: '.cg-viewport',
  body: '.cg-body',
  row: '.cg-row',
  cell: '.cg-cell',
  pinLeft: '',
  pinCentre: '.cg-center',
  pinRight: '',
  pinnedBody: '.cg-pinned-rows',
  top: '.cg-pinned-rows-top',
  bottom: '.cg-pinned-rows-bottom',
  header: '.cg-header',
  headerRow: '.cg-header-row',
  headerCell: '.cg-header-cell',
  band: '.cg-header-band',
  bandRow: '.cg-header-row-bands',
  filterRow: '.cg-floating-filter-row',
  filterCell: '.cg-floating-filter-cell',
  focused: '.cg-header-focused',
  resizer: '.cg-resize-handle',
  groupRow: '.cg-row-group',
  loading: '.cg-row-loading',
  detail: '.cg-row-detail',
  selected: '.cg-cell-in-range',
  active: '.cg-cell-active',
  toggle: '.cg-expand-btn',
  rowSelect: '.cg-cell-util', // check
  skeleton: '.cg-skeleton',
  cellInput: '.cg-cell-editor', // check
  fillHandle: '.cg-fill-handle',
  groupOverlay: '.cg-group-overlay',
  groupInner: '.cg-group-overlay-inner',
  detailInner: '.cg-detail-inner',
};

/** The markup the element tests and specs target. Change this one line when the element adopts the shared renderer. */
export const S: Markup = ELEMENT_MARKUP;
