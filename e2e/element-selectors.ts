/**
 * The selector map for the body and header of <cobalt-grid>, used by the element tests and the element e2e specs.
 *
 * The element draws the React grid's markup (the shared renderer), so `S` is that markup. Tests write `${S.row}` and never `.row`.
 * Chrome selectors (toolbar, popover, pager, status bar) are not part of the map. The renderer does not own them.
 *
 * A key that has no counterpart in the markup holds an empty string, so a combined selector such as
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
  /** Header cells: the zones of a header row (React lays pinned cells flat, so its left and right are the pinned cell classes) */
  headerPinLeft: string;
  headerPinCentre: string;
  headerPinRight: string;
  /** The checkbox cell of a header row */
  headerRowSelect: string;
  /** Controls of a header cell */
  filterBtn: string;
  menuBtn: string;
  headerLabel: string;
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

/** What the React grid and the element draw (`packages/dom`, `packages/react/src/components/grid`). Entries marked "check" are the nearest class. */
export const S: Markup = {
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
  headerPinLeft: '.cg-pinned-left',
  headerPinCentre: '.cg-center',
  headerPinRight: '.cg-pinned-right',
  headerRowSelect: '.cg-cell-util',
  filterBtn: '.cg-header-btn-active',
  menuBtn: '.cg-header-menu-btn',
  headerLabel: '.cg-header-label',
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
