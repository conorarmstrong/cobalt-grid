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
  headerPinLeft: '.pl',
  headerPinCentre: '.pc',
  headerPinRight: '.pr',
  headerRowSelect: '.rs',
  filterBtn: '.on',
  menuBtn: '.hbtn',
  headerLabel: '.lbl',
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

/**
 * The header keys of the React markup. The element draws its header with the shared renderer (roadmap 3.9, step 3), so
 * these hold for it.
 */
export const HEADER_KEYS = [
  'header', 'headerRow', 'headerCell', 'band', 'bandRow', 'filterRow', 'filterCell', 'focused', 'resizer',
  'headerPinLeft', 'headerPinCentre', 'headerPinRight', 'headerRowSelect', 'filterBtn', 'menuBtn', 'headerLabel',
] as const satisfies ReadonlyArray<keyof Markup>;

/**
 * The body keys of the React markup that the element draws with the shared view, for the grids the view can draw: plain rows. The
 * keys of what the view does not draw yet (group, detail and loading rows, the toggle, the skeleton) stay the element's own markup, and
 * a test of those grids reads them through `ELEMENT_MARKUP`. A grid that uses one of those features is drawn by the element's own body
 * wholly, so a test of it takes every body key from `ELEMENT_MARKUP`, `row` and `cell` included.
 */
export const BODY_KEYS = [
  'viewport', 'body', 'row', 'cell', 'pinLeft', 'pinCentre', 'pinRight', 'pinnedBody', 'top', 'bottom',
  'selected', 'active', 'rowSelect', 'cellInput', 'fillHandle',
] as const satisfies ReadonlyArray<keyof Markup>;

/** The markup the element tests and specs target for plain grids. Each region that moves to the shared renderer takes its keys from `REACT_MARKUP`. */
export const S: Markup = { ...ELEMENT_MARKUP, ...Object.fromEntries([...HEADER_KEYS, ...BODY_KEYS].map((k) => [k, REACT_MARKUP[k]])) };

/** The markup of the element's own body, which draws the grids the shared view cannot draw yet */
export const O: Markup = ELEMENT_MARKUP;

/**
 * A selector that finds the element in either body: the shared view's, or the element's own, which draws the grids the view cannot yet.
 * `build` is given a markup and returns a whole selector, so a compound one keeps its meaning in each.
 */
export const either = (build: (m: Markup) => string): string => `${build(S)}, ${build(O)}`;
