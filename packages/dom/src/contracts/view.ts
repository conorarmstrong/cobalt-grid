import type { CellRange, ColumnDef, ColumnKey, GridEngine, GridRow, RowId } from '@cobalt-grid/core';
import type { ClipboardKeyHandlers, EditRules, EditSessionDeps, KeyContext as CoreKeyContext, KeyHandler as CoreKeyHandler } from '@cobalt-grid/core/internal';
import type { ColumnLayout, RowScale } from '../layout.js';
import type { EditorRef, EditorSpec } from './editor.js';
import type { CssPartName, FeatureRef, RenderFeature } from './feature.js';
import type { GestureRef, GestureSpec } from './gesture.js';
import type { CellParams } from './model.js';
import type { BodySlotHost } from './slots.js';

/** Dirty bits. One frame clears all of them. */
export const Dirty = {
  /** Cell values changed (`state.dataVersion`) */
  DATA: 1,
  /** visibleRows, pinned rows, row heights, expansion */
  ROWS: 2,
  /** visibleColumns, widths, pins, order */
  COLUMNS: 4,
  /** activeCell, selectionRanges, selectedRowIds */
  SELECTION: 8,
  /** editingCell, validation, pending changes */
  EDIT: 16,
  SCROLL: 32,
  SIZE: 64,
  /** update() changed a view option */
  OPTIONS: 128,
  /** A feature asked for decor to be rebuilt (flash, find, remote cursors) */
  DECOR: 256,
  /** A feature loaded or was dropped */
  FEATURES: 512,
} as const;
export type DirtyMask = number;

export type Dir = 'ltr' | 'rtl';

/** The key handler types of core, with the renderer's view filled in */
export type KeyContext<T> = CoreKeyContext<T, GridView<T>>;
export type KeyHandler<T> = CoreKeyHandler<T, GridView<T>>;

/**
 * View options. Names equal the React prop names, so the adapter maps one to one.
 * Compared key by key with Object.is. A changed function identity counts as a change.
 */
export interface CoreViewOptions {
  gridId: string;
  rowHeight: number;
  rowOverscan: number;
  columnOverscan: number;
  defaultColumnWidth: number;
  zoom: number;
  dir: Dir;
  hideHeader: boolean;
  testIds: boolean;
  /** Locale lookup from the shared catalogue */
  t: (key: string, vars?: Record<string, unknown>) => string;
  /** Utility columns, as `computeColumnLayout` takes them */
  rowDrag: boolean;
  rowDragRight: boolean;
  rowSelect: boolean;
  rowSelectRight: boolean;
  /** The app draws the checkbox cell and the handle cell of each row (`rowSelectColumn.render`, `rowDragColumn.render`). The cell holds a `span[data-cg-util]` mark naming the row, which the adapter draws into. Added in step 8. */
  rowSelectSlot?: boolean;
  rowDragSlot?: boolean;
  pinCaps?: { left?: number; right?: number };
  readOnly: boolean;
  context?: unknown;
}

/**
 * Options that feature modules read. Declared here up front, so the adapters map them before the features exist.
 * Append-only: a stream adds a key through a contract PR.
 */
export interface FeatureViewOptions<T> {
  stripedRows?: boolean;
  rowLines?: boolean;
  columnLines?: boolean;
  getRowClass?: (row: GridRow<T>, index: number) => string | string[] | undefined;
  getRowStyle?: (row: GridRow<T>, index: number) => Record<string, string | number> | undefined;
  density?: 'compact' | 'standard' | 'comfortable';
  wrapText?: boolean;
  autoHeight?: boolean;
  highlightHoveredColumn?: boolean;
  rowNumbers?: boolean | { width?: number };
  frozenRows?: number;
  stickyGroupRows?: boolean;
  stickyTotals?: boolean;
  isFullWidthRow?: (row: GridRow<T>) => boolean;
  autoMergeColumns?: ColumnKey[] | boolean;
  tooltips?: boolean;
  /** The find in progress. `re` is global and case-blind, and is what marks the hits in text the grid draws. */
  find?: { query?: string; re?: RegExp; current?: { rowId: RowId; colKey: ColumnKey } | null } | null;
  remoteCursors?: ReadonlyArray<{ id: string; name: string; color: string; cell?: { rowId: RowId; colKey: ColumnKey } }>;
  cardView?: boolean | Record<string, unknown>;
  /** The handle at the corner of the last range: 'fill' drags a fill, 'range' grows the range. False for none. Drawn by the view, worked by the gestures. */
  fillHandle?: 'fill' | 'range' | false;
  /** The number a row shows in the row numbers column, or undefined for a row without one. Without it rows are numbered from one. Added in step 5. */
  rowNumberAt?: (ri: number) => number | undefined;
  /** The caption of a row: the classes and style the row gets, or null for none. The line itself is the framework's. Added in step 5. */
  caption?: (row: GridRow<T>) => { cls: string; style: Record<string, string> } | null;
  /** The sticky group rows and totals for the view: the rows to hold at the top and at the foot, with their offsets from the start of each block. The adapter works them out, because the rule is its own. Added in step 5. */
  stickyOf?: (top: number, bodyHeight: number, frozenHeight: number) => { top: ReadonlyArray<{ index: number; offset: number; size: number }>; topHeight: number; bottom: ReadonlyArray<{ index: number; offset: number; size: number }>; bottomHeight: number } | null | undefined;
  /** The grid's locale, for the counts a row shows. Without it the browser's is used. Added in step 5. */
  locale?: string;
  /** The app draws the whole of a group row, so the row is a full-width row. Added in step 5. */
  groupRowFull?: boolean;
  /** Opens or closes a group or a tree node. Without it the view's own rule is used. Must keep its identity. Added in step 5. */
  toggleExpand?: (row: GridRow<T>) => void;
  /** Opens or closes the detail row of a master row. Must keep its identity. Added in step 5. */
  toggleDetail?: (row: GridRow<T>) => void;
  /** Row drag, step 7. `rowDraggable` says whether a row may be picked up. `dragWholeRow` makes the row itself the handle. */
  rowDraggable?: (row: GridRow<T>) => boolean;
  dragWholeRow?: boolean;
  /** The row a drag is over, and where a drop would land. Drawn as row classes, set by the adapter's drag logic. */
  dragOverRowId?: RowId | null;
  dropMark?: { id: RowId; position: 'before' | 'after' | 'inside' } | null;
  /** A handle on the bottom edge of each row that sets its height. Worked by the rowResize gesture. */
  rowResize?: boolean;
  /** Boxes drawn over cells: range highlights, the copy outline and paste preview cells. Indexes into the rows and columns on show. */
  marks?: ReadonlyArray<SelectionMark>;
  /** The notes and conditional formats of the sheet tools. `format` gives the style a rule puts on a cell. Absent: none. */
  sheetCells?: {
    note(row: GridRow<T>, col: ColumnDef<T>): string | undefined;
    format(row: GridRow<T>, col: ColumnDef<T>): Record<string, string | number> | undefined;
  };
  /** Flashes asked for by code, by row id and column key. `seq` changes to start a flash again. */
  flash?: ReadonlyMap<RowId, ReadonlyMap<ColumnKey, { seq: number; duration: number; tone: 'up' | 'down' | 'neutral' }>>;
  /** The gap between rows in pixels. Each row is drawn this much shorter than the space it takes. */
  rowGap?: number;
  /** The spans of the cells as the adapter resolves them (column rules, auto merge, sheet merges), by body row and column index. Absent: no spans. */
  spans?: { get(ri: number, ci: number): { colSpan: number; rowSpan: number; covered: boolean } | undefined; maxColSpan: number };
  /** What the copy and read-more buttons of a cell do. Absent: the grid draws no such buttons. */
  cellButtons?: { copy(ri: number, ci: number): void; read(ri: number, ci: number, anchor: HTMLElement): void };
  /** Opens the menu of the `inMenu` actions of a row, from the button that was pressed. Absent: the button opens nothing. */
  actionMenu?: (anchor: HTMLElement, items: ReadonlyArray<ActionMenuItem>) => void;
  /** Anything a feature needs that has no typed key yet. Not for adapters to rely on. */
  extra?: Readonly<Record<string, unknown>>;
}

/**
 * What an adapter hands the host element and the layout. Added in step 4, append-only like the others.
 */
export interface HostViewOptions<T> {
  /** The column layout, when the adapter has computed it already (React does, for its header). The view computes its own otherwise. */
  layout?: ColumnLayout<T>;
  /** The size to draw at until the host is measured, and where it has no layout (a server, jsdom). Default 960 by 420. */
  initialSize?: { width: number; height: number };
  /** Attributes the adapter wants on the host: aria-busy, data-cg-previous, a test id. The view owns every other attribute. */
  hostAttrs?: Readonly<Record<string, string | undefined>>;
  /** aria-activedescendant when something other than the active cell holds it, such as header focus */
  activeDescendant?: string | null;
  /** The value a cell shows, when the adapter evaluates more than the row holds (formulas). It gets the row and column index. */
  cellValue?: (ri: number, ci: number) => unknown;
  /** Whether the cell holds a formula whose engine has not loaded yet. The cell shows a mark and is busy, and no renderer runs for it. Added in step 8. */
  formulaLoading?: (ri: number, ci: number, value: unknown) => boolean;
  /** A number that changes when something the adapter evaluates in the row may have, such as a formula result. The view asks on every update, and draws again the rows whose number changed. */
  rowVersion?: (row: GridRow<T>) => number;
  /** Optimistic changes not yet accepted by a server, and the reasons for rejected ones. Given a row only, it answers for the row. */
  change?: (row: GridRow<T>, col?: ColumnDef<T>) => CellChange | undefined;
  /** The width of the header, the body and the bottom block when it is more than the columns' (an add column button, an end panel). Added in step 5. */
  contentWidth?: number;
  /** The adapter draws something in the header after the pinned top rows, into `dom.headerExtraHost`. Added in step 5. */
  headerExtras?: boolean;
  /** The adapter draws something after the body, into `dom.afterHost`. Added in step 5. */
  afterExtras?: boolean;
  /** The adapter draws something below the pinned bottom rows, into `dom.bottomHost`, so the bottom container stays. Added in step 5. */
  bottomExtras?: boolean;
  /** False: the view draws only the rows of the window, and the active and the edited row go when they scroll out of it. Default true, which keeps them drawn. */
  keepRows?: boolean;
  /** Whether a cell can be edited, when the adapter's rule is more than the column's `editable` (the element's `editable` attribute makes every cell editable). Drawn as the box of a boolean cell being enabled. Must keep its identity. */
  cellEditable?: (row: GridRow<T>, col: ColumnDef<T>) => boolean;
  /** Row edit mode: true for a cell of the editing row that shows an editor, though it is not the editing cell. Asked only while a cell is being edited. */
  rowEdit?: (row: GridRow<T>, col: ColumnDef<T>) => boolean;
  /** Inline custom properties for .cg-header: the header row heights */
  headerStyle?: Readonly<Record<string, string>>;
}

/** An entry of the menu of a row's `inMenu` actions */
export interface ActionMenuItem {
  label: string;
  /** The name of an icon of the grid's set */
  icon?: string;
  disabled?: boolean;
  onSelect(): void;
}

/** What the view draws of a change: the pending marks, a rejection and a change made elsewhere */
export interface CellChange {
  pending: boolean;
  held?: boolean;
  rejection?: { message: string };
  elsewhere?: boolean;
}

/** A box of cells drawn over the rows. `h` is a highlight, `c` the copy outline, `p` a cell a paste would change. */
export interface SelectionMark {
  r0: number;
  r1: number;
  c0: number;
  c1: number;
  kind: 'h' | 'c' | 'p';
  color: string;
  label: string;
}

export type ViewOptions<T> = CoreViewOptions & FeatureViewOptions<T> & HostViewOptions<T>;

export interface GridViewInput<T> {
  engine: GridEngine<T>;
  options: ViewOptions<T>;
  /** Framework content. React: portals. Element: mountCell. */
  slots?: BodySlotHost<T>;
  /** DOM-level renderer, the element's contract: a string, a Node or null. Checked after `slots.wantsCell()`. */
  renderCell?: (p: CellParams<T>) => string | Node | null;
  /** Where popups and dialogs go. document.body by default. The element passes its shadow root. */
  overlayRoot?: Node;
  /** true: the view adds native listeners (element). false: the adapter calls `dispatch` (React). */
  listen: boolean;
  /** true: the first paint runs in the next animation frame, before the browser paints, not before `createGridView` returns. An adapter that measures its host right after creating the view uses it, so the measure does not force a layout of the drawn rows. */
  deferFirstPaint?: boolean;
  callbacks: GridViewCallbacks<T>;
  /** Eager modules or lazy references. The order in the array is the hook order. */
  features: ReadonlyArray<RenderFeature<T> | FeatureRef<T>>;
  /** Editors and gestures register the same way */
  editors: ReadonlyArray<EditorSpec<T> | EditorRef<T>>;
  gestures: ReadonlyArray<GestureSpec<T> | GestureRef<T>>;
  /** Ordered key handlers that run before the view's own (find, sheet tools, chrome shortcuts) */
  keyHandlers: ReadonlyArray<KeyHandler<T>>;
  /** Adopts a CSS part. Element: insert at the parts.json index. React: nothing, the full sheet is global. */
  adoptCss: (part: CssPartName) => void;
  /** Test seam only. Defaults: requestAnimationFrame, ResizeObserver, element.getBoundingClientRect. */
  env?: Partial<ViewEnv>;
}

// `createGridView<T>(host: HTMLElement, input: GridViewInput<T>): GridView<T>` is step 4's. The rules of the contract:
// - The host is `.cg-viewport`. The view writes role, aria-*, tabindex, aria-activedescendant and CSS variables in `style`, and
//   every child except the adapter's own. It never sets `class` on the host. It toggles state classes on `.cg-body`.
// - It paints once, synchronously, before it returns. `destroy()` removes every listener, observer, timer and owned node,
//   detaches every live slot, then calls `flush()` on the slot host, and is idempotent.
// - Engine emit and `update()` paint synchronously. Scroll and resize use one rAF. Inside `dispatch` the view marks only,
//   then flushes once when the outermost `dispatch` returns. A paint never runs inside another paint.
// - React code must not call the view during render.

export interface ViewportSnapshot {
  scrollTop: number;
  /** Normalised: 0 at the start edge in both directions */
  scrollLeft: number;
  width: number;
  height: number;
  bodyHeight: number;
  headerHeight: number;
  /** Height of the pinned bottom rows */
  bottomHeight: number;
  /** Inclusive row range drawn, overscan included */
  rowStart: number;
  rowEnd: number;
  /** Half-open centre column range drawn */
  colStart: number;
  colEnd: number;
  scale: RowScale;
  zoom: number;
  dir: Dir;
  /** Counts up on every frame that changed any field above */
  frame: number;
}

export type HitPart =
  | 'cell' | 'fillHandle' | 'expand' | 'rowDragHandle' | 'rowResizeEdge' | 'rowSelect' | 'rowNumber'
  | 'copyButton' | 'readMoreButton' | 'editor' | 'slotContent' | 'detail' | 'fullWidth' | 'empty' | 'cellCheckbox';

export interface CellHit {
  zone: 'body' | 'pinnedTop' | 'pinnedBottom' | 'band';
  /** Index into visibleRows, or into pinnedTopRows or pinnedBottomRows for those zones */
  ri: number;
  /** Index into visibleColumns. -1 for a utility cell or a full-width row. */
  ci: number;
  rowId: RowId;
  colKey: ColumnKey | null;
  part: HitPart;
  cellEl: HTMLElement | null;
  rowEl: HTMLElement;
}

export interface PointOptions {
  /** Clamp a point outside the body to the nearest edge cell, for drags. Default false. */
  clamp?: boolean;
  /** Include pinned top and bottom rows. Default true. */
  pinnedRows?: boolean;
}

/** The events the view reads. React forwards them from its props, and the element listens for them. */
export type DomEventType =
  | 'keydown' | 'copy' | 'cut' | 'paste' | 'scroll'
  | 'pointerdown' | 'mousedown' | 'mouseover' | 'mouseout' | 'click' | 'dblclick' | 'contextmenu'
  | 'dragstart' | 'dragover' | 'drop' | 'focusin' | 'focusout' | 'wheel';

export interface ViewDom {
  /** The host */
  viewport: HTMLElement;
  /** .cg-header */
  header: HTMLElement;
  /** A host inside .cg-header that takes no box (display: contents), before its pinned rows. An adapter draws the header into it. */
  headerHost: HTMLElement;
  /** A host in .cg-header, after the pinned top rows, that takes no box. In the host only while `headerExtras` is set. */
  headerExtraHost: HTMLElement;
  /** A host after .cg-body that takes no box. In the host only while `afterExtras` is set. */
  afterHost: HTMLElement;
  /** A host in .cg-pinned-rows-bottom, after its rows, that takes no box. An adapter draws the column footers into it. In the host only while `bottomExtras` is set. */
  bottomHost: HTMLElement;
  /** .cg-body */
  body: HTMLElement;
  /** .cg-pinned-rows-bottom. In the host only while the grid has pinned bottom rows. */
  bottom: HTMLElement;
  /** .cg-body-rows */
  rows: HTMLElement;
  /** An absolutely positioned layer over the body that scrolls with it, for range edges, drop marks and handles */
  bodyLayer: HTMLElement;
  /** A fixed layer over the viewport that does not scroll, for overlays and sticky extras */
  viewportLayer: HTMLElement;
  /** Popups and dialogs. Inside overlayRoot. Created on first use. */
  popupLayer(): HTMLElement;
}

export interface GridView<T> {
  update(next: Partial<Omit<GridViewInput<T>, 'env'>>): void;
  /** React mode entry. Returns true when the view handled the event, and has called preventDefault if needed. */
  dispatch(type: DomEventType, e: Event): boolean;
  flush(): void;
  /**
   * Runs `fn` and draws once when it returns, whatever it changed in the engine. A `flush` inside it waits for the end.
   * With `later`, an adapter that is about to call `update` draws then, and the view draws on the next frame if it has not.
   */
  hold<R>(fn: () => R, later?: boolean): R;
  viewport(): ViewportSnapshot;
  subscribeViewport(fn: (v: ViewportSnapshot) => void): () => void;

  /** Hit test from an event target. A pure DOM walk over data-ri, data-ci and data-cg-part. No layout read. */
  cellAt(target: EventTarget | null): CellHit | null;
  /** Hit test from client coordinates, by layout maths. Works for points between cells and outside the body. */
  pointToCell(clientX: number, clientY: number, opts?: PointOptions): CellHit | null;
  /** Client rect of a cell from layout maths. Null when the row is not in the virtual space. */
  cellRect(ri: number, ci: number): DOMRect | null;
  getCellEl(ri: number, ci: number): HTMLElement | null;
  getRowEl(ri: number): HTMLElement | null;

  scrollToCell(ri: number, ci: number, align?: 'nearest' | 'start' | 'center' | 'end'): void;
  /** For auto-scroll. Applies through the scaled scroll space. */
  scrollBy(dx: number, dy: number): void;

  /** Keeps a row drawn while it is out of range. The active and editing rows are kept by the view itself. */
  keepAlive(rowId: RowId, reason: string): () => void;
  /** Marks dirty from outside an engine change (a feature timer, a loaded part) */
  invalidate(mask: DirtyMask, rows?: Iterable<RowId>): void;

  /** Stable containers, for features and gestures that add layers */
  readonly dom: ViewDom;
  destroy(): void;
}

export interface ViewEnv {
  raf: (cb: () => void) => number;
  caf: (id: number) => void;
  observeSize: (el: HTMLElement, cb: (w: number, h: number) => void) => () => void;
  now: () => number;
}

/** What the adapter does with the browser's row drag events */
export interface RowDragHandlers<T> {
  /** False for a row that may not be picked up */
  canDrag(row: GridRow<T>): boolean;
  start(row: GridRow<T>, e: DragEvent): void;
  over(e: DragEvent): void;
  drop(e: DragEvent): void;
  end(e: DragEvent): void;
}

export interface CellEventParams<T> {
  row: GridRow<T>;
  column: ColumnDef<T>;
  rowIndex: number;
  colIndex: number;
  value: unknown;
  event: Event;
}

/** The callbacks of the view. The shape is frozen and keys are append-only. */
export interface GridViewCallbacks<T> {
  onCellClicked?(p: CellEventParams<T>): void;
  onCellDoubleClicked?(p: CellEventParams<T>): void;
  onCellContextMenu?(p: CellEventParams<T>, e: MouseEvent): void;
  onRowClicked?(p: { row: GridRow<T>; rowIndex: number; event: MouseEvent }): void;
  onBodyScroll?(v: ViewportSnapshot): void;
  onViewportChanged?(v: ViewportSnapshot): void;
  onFirstDataRendered?(): void;
  onRowHeightsMeasured?(changes: ReadonlyArray<{ rowId: RowId; height: number }>): void;
  /** Edit hooks the controller needs as data */
  editDeps(): Omit<EditSessionDeps<T>, 'engine'> & { rules: EditRules };
  /** Clipboard handlers for the controller's `ClipboardKeys` */
  clipboard(): ClipboardKeyHandlers;
  /** A fill handle drag ended on a new range. The adapter runs the fill, which may ask the user first, and calls `revert` if they decline. */
  onFill?(source: CellRange, target: CellRange, revert: () => void): void;
  /** A row's height was set by a drag of its edge. `height` is null when the override was cleared. */
  onRowResized?(p: { rowId: RowId; height: number | null }): void;
  /** Row drag with the adapter's rules (groups, other grids, `canRowDrop`). The gesture forwards the browser's drag events. */
  rowDrag?: RowDragHandlers<T>;
  /** Cell drag and drop, with the adapter's rules */
  cellDnd?: { dragOver(e: DragEvent, hit: CellHit | null): boolean; drop(e: DragEvent, hit: CellHit | null): boolean };
}

