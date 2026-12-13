import React, { createContext, memo, useContext, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { drawnScale } from '@cobalt-grid/core/internal';
import { formatCellValue, getCellValue, type ColumnDef, type GridEngine, type GridRow, type GridState, type GridVirtualizer, type RowId } from '@cobalt-grid/core';
import type {
  BodySlotHost,
  CellModel,
  CellParams,
  CellSlot,
  DomEventType,
  GridView,
  RowModel,
  SlotRow,
  ViewOptions,
  ViewportSnapshot,
} from '@cobalt-grid/dom/internal';
import { createGridView } from '@cobalt-grid/dom/view';
import { rowFeatures, staticHooks } from '@cobalt-grid/dom/row-features';
import { buildRowModel, createModelEnv } from '@cobalt-grid/dom/models';
import { computeCenterColumnRange, computeRowScale, type ColumnLayout } from '@cobalt-grid/dom/layout';
import { useIsomorphicLayoutEffect } from '../../hooks/useIsomorphicLayoutEffect.js';
import { attrProps, CellShell, renderWrap, styleProps, VNodeView } from './CellShell.js';
import { renderCellEditor, type CellRendererParams, type CobaltGridColumn, type RowContext } from './GridRow.js';
import type { CobaltGridProps } from '../CobaltGrid.js';
import type { UseCobaltGridResult } from '../../hooks/useCobaltGrid.js';
import { visibleColumnRange, type ScrollEventHandlers, type ScrollPosition } from './scrollEvents.js';
import { headerSizeStyle } from './headerSizing.js';

// The body of the grid drawn by the shared renderer, while it is opt-in through the internal `__renderer` option. It loads as its own
// part when a grid asks for it. Rows are drawn by the view in the viewport. React draws only what the app brings: custom cells, editors.

const noopSubscribe = () => () => undefined;

/**
 * Whether the page has a layout engine. The grid measures itself right after the view is made, and a layout forced then would cover every
 * row the view had drawn, so with a layout the rows are drawn in the next frame, before the browser paints. jsdom has none, and tests read
 * the rows at once.
 */
const hasLayout = typeof navigator === 'undefined' || !/jsdom/i.test(navigator.userAgent);

// ==================== what the shared body draws ====================

export interface SupportInput<T> {
  engine: GridEngine<T>;
  state: GridState<T>;
  layout: ColumnLayout<T>;
  rowCtx: RowContext<T>;
  /** Features the grid has loaded or switched on, as the names the old body knows them by */
  facts: Partial<Record<string, unknown>>;
}

/** Columns whose cells need more than the formatted text the shared body draws */
const RICH = new Set(['select', 'badge', 'progress', 'rating', 'sparkline', 'tags', 'link', 'image', 'avatar', 'button', 'markdown', 'actions']);

/**
 * Why the shared body cannot draw this grid yet, or null when it can. Each answer names the step of the renderer plan that ports the
 * feature. The grid falls back to the React body for those, so the option is safe to switch on for any grid.
 */
export function unsupportedBy<T>(i: SupportInput<T>): string | null {
  const reason = unsupported(i);
  probe.report?.(reason);
  return reason;
}

/** A test run sets `report` to learn why grids keep the React body. It is how the list of what the shared body still lacks is made. */
export const probe: { report?: (reason: string | null) => void } = {};

function unsupported<T>(i: SupportInput<T>): string | null {
  const { engine, state, layout, rowCtx } = i;
  const f = i.facts;
  if (rowCtx.renderExpandIcon) return 'grouping: renderExpandIcon (step 5)';
  if (f.spans) return 'spans: cell spans and merges (step 5)';
  if (f.autoHeight) return 'autoHeight: auto row height and the scroll anchor (step 5)';
  if (f.flash) return 'flash: cell flash (step 5)';
  if (f.rowStyling) return 'rowStyling: getRowClass and getRowStyle (step 5)';
  if (f.notes || f.cellFormat) return 'notes: notes and conditional formats (step 5)';
  if (f.find) return 'findHighlight: find marks (step 5)';
  if (f.remote) return 'remoteCursors: remote cursor marks (step 5)';
  if (f.cellMarks) return 'selectionTools: range tools marks (step 7)';
  if (f.overlays) return 'overlays: anchored overlays (step 5)';
  if (f.rowDrag || layout.hasRowDrag) return 'rowDrag: row drag handles (step 7)';
  if (f.rowResize) return 'rowResize: row resize handles (step 7)';
  if (f.fill) return 'fillHandle: the fill and range handle (step 7)';
  if (f.touch) return 'touch: touch handles (step 7)';
  if (f.rowSpacing) return 'rowSpacing: gaps between rows (step 5)';
  if (f.columnFeatures) return 'columnFeatures: responsive columns and pinned area widths (step 5)';
  if (f.customSelect) return 'rowSelect: custom checkbox cells (step 5)';
  if (f.selectable) return 'rowSelect: isRowSelectable (step 5)';
  if (rowCtx.renderLoadingCell) return 'loadingRows: loading cells (step 5)';
  if (state.editingCell && f.rowEditing) return 'rowEditing: row edit mode (step 6)';
  for (const col of layout.columns) {
    const c = col as CobaltGridColumn<T>;
    if (c.cellClass || c.cellStyle) return 'cellDecor: cellClass and cellStyle (step 5)';
    if (c.tooltip) return 'tooltips: cell tooltips (step 5)';
    if (c.copyButton || c.longText) return 'cellButtons: copy and read-more buttons (step 5)';
    if (c.flashOnChange) return 'flash: flashOnChange (step 5)';
    if (c.wrapText ?? c.autoHeight) return 'wrapText: wrapped cells (step 5)';
    if (c.dataType && RICH.has(c.dataType)) return `richContent: ${c.dataType} cells (step 5)`;
    if (c.editorPlacement === 'popup' || c.editorPlacement === 'dialog') return 'editorPlacement: pop-up and dialog editors (step 6)';
    if (c.editInPlace) return 'inPlaceEdit: rating and progress edits (step 7)';
  }
  void engine;
  return null;
}


// ==================== the plan: whether the shared body draws a grid, and with which options ====================

/** What a grid keeps between its renders for the plan: functions whose identity must not change, and the scroll events' memory */
export interface DomMemo {
  change?: unknown;
  rowVersion?: unknown;
  toggleExpand?: unknown;
  toggleDetail?: unknown;
  caption?: unknown;
  sticky?: { props: unknown; engine: unknown; extras: unknown };
  stickyOf?: unknown;
  isFullWidthRow?: unknown;
  hook?: unknown;
  rowCtx?: unknown;
  scroll?: (v: ViewportSnapshot, o: ScrollArgs<never>) => void;
}

export interface DomPlanInput<T> {
  props: CobaltGridProps<T>;
  engine: GridEngine<T>;
  state: GridState<T>;
  layout: ColumnLayout<T>;
  rowCtx: RowContext<T>;
  hook: UseCobaltGridResult<T>;
  gridAttrs: Record<string, unknown>;
  rowHeight: number;
  zoom: number;
  dir: 'ltr' | 'rtl';
  pinCaps: ViewOptions<T>['pinCaps'];
  initialSize: { width: number; height: number };
  activeDescendant: string | null | undefined;
  headerMeasured?: number;
  partsLoading: boolean;
  spans: unknown;
  flash: ReadonlyMap<unknown, unknown>;
  sheet: { notes: unknown[]; formats: unknown[] };
  find: { highlight?: unknown };
  remote: ReadonlyMap<unknown, unknown>;
  marks?: readonly unknown[];
  touch: boolean;
  /** The number of each row, with the row numbers column on */
  rowNums?: (ri: number) => number | undefined;
  /** The extras part, once it has loaded: it works out the sticky group rows */
  extras?: { stickyOf: (...args: never[]) => unknown } | null;
}

/**
 * What the grid draws around its rows beyond the footers: the draft row, the add column button, the end panel, the space past the
 * last column and row, and the load more row. The adapter draws them into hosts the view keeps, and the view sizes its containers.
 */
function pieceFlags<T>(props: CobaltGridProps<T>, state: GridState<T>, engine: GridEngine<T>, layout: ColumnLayout<T>, hideHeader: boolean): Pick<ViewOptions<T>, 'bottomExtras' | 'headerExtras' | 'afterExtras' | 'contentWidth'> {
  const draft = props.draftRow && !state.readOnly && !(state.serverSide.enabled && !engine.serverEditing().add) ? (typeof props.draftRow === 'string' ? props.draftRow : props.draftRow.position) : undefined;
  const panel = props.endPanel ? (props.endPanelWidth ?? 240) : 0;
  const width = layout.totalWidth + Math.max(props.onAddColumn ? 40 : 0, panel) + (props.overscrollX ?? 0);
  return {
    bottomExtras: state.visibleColumns.some((c) => c.footer !== undefined && c.footer !== null) || draft === 'bottom',
    headerExtras: draft === 'top' || Boolean(props.onAddColumn && !hideHeader),
    afterExtras: Boolean(props.overscrollY || (props.onLoadMore && !state.serverSide.enabled)),
    contentWidth: width === layout.totalWidth ? undefined : width,
  };
}

/**
 * Decides whether the shared body draws this grid, and makes the options it draws with. `reason` is null when it can. The options
 * are only worth reading then.
 */
export function plan<T>(memo: DomMemo, i: DomPlanInput<T>): { reason: string | null; options: ViewOptions<T> } {
  const { props, engine, state, layout, rowCtx, hook } = i;
  const reason = unsupportedBy<T>({
    engine,
    state,
    layout,
    rowCtx,
    facts: {
      spans: Boolean(i.spans),
      autoHeight: Boolean((props as { autoHeight?: boolean }).autoHeight),
      footers: state.visibleColumns.some((c) => c.footer !== undefined && c.footer !== null),
      flash: i.flash.size > 0,
      notes: i.sheet.notes.length > 0 || i.sheet.formats.length > 0 || Boolean(props.colourScales?.length),
      find: Boolean(i.find.highlight),
      remote: i.remote.size > 0,
      cellMarks: (i.marks?.length ?? 0) > 0,
      columnFeatures: state.columns.some((c) => c.responsive) || props.pinnedMaxWidth !== undefined || Boolean(props.resizablePinnedAreas),
      viewModes: Boolean(props.pageScroll || props.cardView || props.alignedGrids?.length),
      touch: i.touch,
      rowSpacing: engine.getRowSpacing() > 0,
      frozen: Boolean(props.frozenRows),
      sticky: Boolean(props.stickyGroupRows || props.stickyGroupTotals),
      rowStyling: Boolean(props.getRowClass || props.getRowStyle),
      caption: Boolean(props.rowCaption),
      overlays: Boolean(props.overlays?.length),
      rowDrag: layout.hasRowDrag,
      rowResize: Boolean(props.enableRowResize),
      pinChoosable: Boolean(props.enableRowPinning),
      draft: Boolean(props.draftRow),
      customSelect: Boolean(props.rowSelectColumn?.render || props.rowDragColumn?.render),
      rowEditing: props.editMode === 'row',
      pinnedSelect: layout.hasRowSelect && (state.pinnedTopRows.length > 0 || state.pinnedBottomRows.length > 0),
    },
  });
  // The marks of changes a server has not accepted. Without any, the view has none to ask about, and a grid with none draws the quick way.
  const pc = state.pendingChanges;
  const hasChanges = Object.keys(pc.cells).length > 0 || Object.keys(pc.rows).length > 0 || Object.keys(pc.rejections).length > 0 || Object.keys(pc.elsewhere).length > 0;
  const m = memo as { hook: UseCobaltGridResult<T>; rowCtx: RowContext<T>; change?: NonNullable<ViewOptions<T>['change']>; rowVersion?: NonNullable<ViewOptions<T>['rowVersion']>; toggleExpand?: NonNullable<ViewOptions<T>['toggleExpand']>; toggleDetail?: NonNullable<ViewOptions<T>['toggleDetail']>; stickyOf?: ViewOptions<T>['stickyOf']; sticky?: { props: unknown; engine: unknown; extras: unknown };  caption?: ViewOptions<T>['caption']; isFullWidthRow?: NonNullable<ViewOptions<T>['isFullWidthRow']> };
  m.hook = hook;
  m.rowCtx = rowCtx;
  // These keep their identity for the life of the grid and read the latest hook and context when asked
  m.change ??= (row, col) => m.rowCtx.getChange(row, col);
  m.toggleExpand ??= (row) => m.rowCtx.toggleExpand(row);
  m.toggleDetail ??= (row) => m.rowCtx.toggleMaster(row);
  // The sticky rows read the latest props and state when the view asks, so the function keeps its identity
  m.sticky = { props, engine, extras: i.extras };
  m.stickyOf ??= (top: number, bodyHeight: number, frozenHeight: number) => {
    const s = m.sticky as { props: CobaltGridProps<T>; engine: GridEngine<T>; extras: { stickyOf: (...a: unknown[]) => unknown } | null };
    return s.extras?.stickyOf(s.props, s.engine.getState(), s.engine.getVirtualizer(), top, bodyHeight, frozenHeight) as ReturnType<NonNullable<ViewOptions<T>['stickyOf']>>;
  };
  m.caption ??= (row) => {
    const c = m.rowCtx.caption?.(row);
    return c ? { cls: c.cls.trim(), style: c.style as Record<string, string> } : null;
  };
  m.isFullWidthRow ??= (row) => m.rowCtx.isFullWidthRow?.(row) ?? false;
  // A formula result can change with no change of the engine, such as a new name for a range. The rows the view keeps are asked.
  m.rowVersion ??= (row) => (m.hook.formulaSeen.current ? m.hook.rowDataTick(row) : 0);
  // The numbers of the rows, kept while the rows stay the same
  const attrs: Record<string, string | undefined> = {};
  for (const k of Object.keys(i.gridAttrs)) {
    const v = i.gridAttrs[k];
    if (v !== undefined && v !== null && v !== false && typeof v !== 'function' && typeof v !== 'object') attrs[k] = String(v);
  }
  const busy = Boolean(props.loading) || (state.serverSide.enabled && state.serverSide.initialLoad) || i.partsLoading || Boolean(state.serverSide.showingPrevious);
  if (busy) attrs['aria-busy'] = 'true';
  if (state.serverSide.showingPrevious) attrs['data-cg-previous'] = 'true';
  const hideHeader = Boolean(props.hideHeader);
  return {
    reason,
    options: {
      gridId: rowCtx.gridId,
      rowHeight: i.rowHeight,
      rowOverscan: engine.getRowOverscan(),
      columnOverscan: props.columnOverscan === 'all' ? Infinity : (props.columnOverscan ?? 2),
      defaultColumnWidth: 150,
      zoom: i.zoom,
      dir: i.dir,
      hideHeader,
      testIds: Boolean(rowCtx.testIds),
      t: rowCtx.t as ViewOptions<T>['t'],
      rowDrag: layout.hasRowDrag,
      rowDragRight: layout.dragRight,
      rowSelect: layout.hasRowSelect,
      rowSelectRight: layout.selectRight,
      pinCaps: i.pinCaps,
      readOnly: state.readOnly,
      context: rowCtx.context,
      layout,
      initialSize: i.initialSize,
      hostAttrs: attrs,
      activeDescendant: i.activeDescendant ?? null,
      headerStyle: hideHeader ? undefined : (headerSizeStyle(props, i.headerMeasured) as Record<string, string> | undefined),
      fillHandle: props.rangeHandle ? 'range' : props.enableFillHandle !== false && !state.readOnly ? 'fill' : false,
      cellValue: rowCtx.getValue,
      change: hasChanges ? m.change : undefined,
      rowVersion: m.rowVersion,
      locale: rowCtx.locale,
      ...pieceFlags(props, state, engine, layout, hideHeader),
      rowNumberAt: i.rowNums,
      toggleExpand: m.toggleExpand,
      toggleDetail: m.toggleDetail,
      frozenRows: props.frozenRows,
      stickyOf: (props.stickyGroupRows || props.stickyGroupTotals) && state.grouping.columns.length > 0 && i.extras ? m.stickyOf : undefined,
      caption: rowCtx.caption ? m.caption : undefined,
      isFullWidthRow: rowCtx.renderFullWidthRow ? m.isFullWidthRow : undefined,
      groupRowFull: Boolean(rowCtx.renderGroupRowFull),
    },
  };
}

/**
 * The same three events, for the shared body, which keeps the scroll position in the view and not in state. The returned function
 * takes the view's snapshot after each frame. The first frame only sets the baseline, as `useScrollEvents` reports the first
 * viewport and the first draw itself.
 */
function createDomScrollEvents<T>() {
  let last: ScrollPosition | null = null;
  let lastView = '';
  return (v: ViewportSnapshot, o: ScrollArgs<T>): void => {
    const top = v.scale.virtualTop;
    const left = v.scrollLeft;
    const prev = last;
    last = { top, left };
    if (prev && (prev.top !== top || prev.left !== left)) {
      o.handlers.onBodyScroll?.({
        top,
        left,
        direction: {
          vertical: top === prev.top ? null : top > prev.top ? 'down' : 'up',
          horizontal: left === prev.left ? null : left > prev.left ? 'end' : 'start',
        },
      });
    }
    if (o.rowCount === 0) return;
    const firstRow = o.virtualizer.getRowIndexAtOffset(top);
    const lastRow = Math.max(firstRow, o.virtualizer.getRowIndexAtOffset(top + Math.max(1, v.bodyHeight) - 1));
    const [firstColumn, lastColumn] = visibleColumnRange(o.layout, left, v.width);
    const key = `${firstRow}:${lastRow}:${firstColumn}:${lastColumn}`;
    const first = lastView === '';
    if (key === lastView) return;
    lastView = key;
    if (!first) o.handlers.onViewportChanged?.({ firstRow, lastRow, firstColumn, lastColumn });
  };
}

interface ScrollArgs<T> {
  virtualizer: GridVirtualizer<T>;
  layout: ColumnLayout<T>;
  rowCount: number;
  handlers: ScrollEventHandlers;
}

/** The centre columns the view draws, and with `onLoadMore` the last row too, which the load more row asks about. The same array while they are the same. */
export function cols(prev: [number, number, number] | null, v: ViewportSnapshot, loadMore: unknown): [number, number, number] {
  const end = loadMore ? v.rowEnd + 1 : 0;
  return prev && prev[0] === v.colStart && prev[1] === v.colEnd && prev[2] === end ? prev : [v.colStart, v.colEnd, end];
}

/** The scroll events, from the view's snapshot after each frame. The memory of the last one is kept in the grid's memo. */
export function scrollEvents<T>(memo: DomMemo, v: ViewportSnapshot, o: ScrollArgs<T>): void {
  (memo.scroll ??= createDomScrollEvents<never>() as never)(v, o as never);
}

// ==================== the cell bridge ====================

type Listener = () => void;

/** What the portals draw framework content from. The adapter keeps it up to date on every render. */
export interface BodyBridge<T> {
  rowCtx: RowContext<T>;
  renderCell?: (params: CellRendererParams<T>) => React.ReactNode;
  /** Counts up when a renderer the cells run changed identity, so they run again */
  rev: number;
  /** Counts up when an editor has to draw again */
  editTick: number;
}
const BridgeContext = createContext<BodyBridge<never> | null>(null);
const StoreContext = createContext<BodySlotStore<never> | null>(null);

/** Keeps the framework content of each recycled row the view made, and tells the layer when one changes. */
export class BodySlotStore<T> implements BodySlotHost<T> {
  readonly #rows = new Map<string, SlotRow<T>>();
  readonly #versions = new Map<string, number>();
  readonly #pending = new Set<string>();
  readonly #listeners = new Set<Listener>();
  readonly #rowListeners = new Map<string, Set<Listener>>();
  #ids: string[] = [];
  #idsChanged = false;
  /** What the cells draw, set by the adapter */
  public wantCell: (col: ColumnDef<T>) => boolean = () => false;

  wantsCell = (kind: 'cell' | 'groupCell' | 'loadingCell', col: ColumnDef<T>): boolean => (kind === 'cell' ? this.wantCell(col) : kind === 'groupCell' ? Boolean((col as CobaltGridColumn<T>).groupCellRenderer) : false);
  /** Which whole-row content the grid draws itself, set by the adapter */
  wantRow: (kind: 'groupRow' | 'detail' | 'fullWidth' | 'caption') => boolean = () => false;
  wantsRow = (kind: 'groupRow' | 'detail' | 'fullWidth' | 'caption'): boolean => this.wantRow(kind);
  wantsEditor = (): boolean => true;

  attachRow(row: SlotRow<T>): void {
    this.#rows.set(row.id, row);
    this.#versions.set(row.id, row.version);
    this.#ids = [...this.#rows.keys()];
    this.#idsChanged = true;
  }
  updateRow(row: SlotRow<T>): void {
    this.#pending.add(row.id);
  }
  detachRow(row: SlotRow<T>): void {
    this.#rows.delete(row.id);
    this.#versions.delete(row.id);
    this.#pending.delete(row.id);
    this.#rowListeners.delete(row.id);
    this.#ids = [...this.#rows.keys()];
    this.#idsChanged = true;
  }
  flush(): void {
    if (this.#pending.size > 0) {
      for (const id of this.#pending) {
        const row = this.#rows.get(id);
        if (!row) continue;
        this.#versions.set(id, row.version);
        for (const l of this.#rowListeners.get(id) ?? []) l();
      }
      this.#pending.clear();
    }
    if (this.#idsChanged) {
      this.#idsChanged = false;
      for (const l of this.#listeners) l();
    }
  }
  subscribeIds = (fn: Listener): (() => void) => {
    this.#listeners.add(fn);
    return () => this.#listeners.delete(fn);
  };
  idsSnapshot = (): string[] => this.#ids;
  row = (id: string): SlotRow<T> | undefined => this.#rows.get(id);
  version = (id: string): number => this.#versions.get(id) ?? 0;
  subscribeRow = (id: string, fn: Listener): (() => void) => {
    let set = this.#rowListeners.get(id);
    if (!set) this.#rowListeners.set(id, (set = new Set()));
    set.add(fn);
    return () => set.delete(fn);
  };
}

/** What a column's cell draws when the framework owns it: the column's own renderer, or the grid's `renderCell` */
function userContent<T>(params: CellParams<T>, renderCell: BodyBridge<T>['renderCell'], group = false): React.ReactNode {
  const col = params.column as CobaltGridColumn<T>;
  const p = params as CellRendererParams<T>;
  if (group) return col.groupCellRenderer?.(p);
  if (col.cellRenderer) return col.cellRenderer(p);
  return renderCell ? renderCell(p) : null;
}

interface UserCellProps<T> {
  params: CellParams<T>;
  renderCell: BodyBridge<T>['renderCell'];
  /** Counts up when the params changed. Only these props make the renderer run again, so a selection change does not. */
  rev: number;
  bridgeRev: number;
  /** The cell of a group row, which `groupCellRenderer` draws */
  group?: boolean;
}

/** The user's renderer, run in this component's own render so hooks in it work. It draws again only when its params or renderer change. */
const UserCell = memo(function UserCell<T>({ params, renderCell, group }: UserCellProps<T>) {
  return <>{userContent(params, renderCell, group)}</>;
}) as <T>(p: UserCellProps<T>) => React.ReactElement;

function EditorBody<T>({ params, rowCtx }: { params: CellParams<T>; rowCtx: RowContext<T>; tick: number }) {
  return <>{renderCellEditor(rowCtx, params.row, params.column, params.rowIndex, params.colIndex)}</>;
}

interface CellViewProps<T> {
  slot: CellSlot<T>;
  rowCtx: RowContext<T>;
  renderCell: BodyBridge<T>['renderCell'];
  mrev: number;
  prev: number;
  bridgeRev: number;
  tick: number;
}

/** One cell the framework draws: its element from the model, and its content from the user's renderer or editor. */
const CellSlotView = memo(function CellSlotView<T>({ slot, rowCtx, renderCell, bridgeRev, tick }: CellViewProps<T>) {
  const content = slot.kind === 'editor' ? <EditorBody params={slot.params} rowCtx={rowCtx} tick={tick} /> : <UserCell params={slot.params} renderCell={renderCell} rev={slot.paramsRev} bridgeRev={bridgeRev} group={slot.kind === 'groupCell'} />;
  return <CellShell model={slot.model}>{content}</CellShell>;
}) as <T>(p: CellViewProps<T>) => React.ReactElement;

/** One portal target pair: draws the framework cells of a recycled row, and draws again when its version changes. */
const RowSlot = memo(function RowSlot({ id }: { id: string }) {
  const store = useContext(StoreContext) as unknown as BodySlotStore<Record<string, unknown>>;
  const bridge = useContext(BridgeContext) as unknown as BodyBridge<Record<string, unknown>>;
  useSyncExternalStore(
    (fn) => store.subscribeRow(id, fn),
    () => store.version(id)
  );
  const sr = store.row(id);
  if (!sr || !bridge) return null;
  const centre: React.ReactNode[] = [];
  const pinned: React.ReactNode[] = [];
  for (const s of sr.cells.values()) {
    const node = (
      <CellSlotView<Record<string, unknown>> key={s.key} slot={s} rowCtx={bridge.rowCtx} renderCell={bridge.renderCell} mrev={s.modelRev} prev={s.paramsRev} bridgeRev={bridge.rev} tick={s.kind === 'editor' ? bridge.editTick : 0} />
    );
    (s.model.zone === 'center' ? centre : pinned).push(node);
  }
  return (
    <>
      {createPortal(centre, sr.host)}
      {sr.pinnedHost ? createPortal(pinned, sr.pinnedHost) : null}
      {sr.row && sr.rowHost ? createPortal(<RowContent row={sr.row} rowCtx={bridge.rowCtx} />, sr.rowHost) : null}
    </>
  );
});

/**
 * Wraps a detail panel and reports its height, so the row can be as tall as its content. Its own copy of `DetailMeasure`, because the
 * panel sits in the host of the row's framework content, and the padding to add is the detail row's, one element further up.
 */
function RowMeasure({ onHeight, children }: { onHeight: (height: number) => void; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const report = useRef(onHeight);
  report.current = onHeight;
  useIsomorphicLayoutEffect(() => {
    const el = ref.current;
    const inner = el?.closest('.cg-detail-inner');
    if (!el || !inner) return;
    const measure = () => {
      const view = el.ownerDocument.defaultView;
      const pad = view ? view.getComputedStyle(inner) : null;
      const row = inner.parentElement && view ? view.getComputedStyle(inner.parentElement) : null;
      const extra = (pad ? (parseFloat(pad.paddingTop) || 0) + (parseFloat(pad.paddingBottom) || 0) : 0) + (row ? parseFloat(row.borderBottomWidth) || 0 : 0);
      const h = el.getBoundingClientRect().height / drawnScale(el);
      if (h > 0) report.current(h + extra);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <div ref={ref} className="cg-detail-measure">
      {children}
    </div>
  );
}

/** The whole-row content the app draws: a group label, a full-width row or a detail panel. It runs in this component's render, so hooks in it work. */
function RowContent<T>({ row: slot, rowCtx }: { row: NonNullable<SlotRow<T>['row']>; rowCtx: RowContext<T> }) {
  const { row, rowIndex } = slot.params as { row: GridRow<T>; rowIndex: number };
  if (slot.kind === 'caption') return <>{rowCtx.caption?.(row)?.node}</>;
  if (slot.kind === 'detail') {
    const body = rowCtx.renderDetailRow ? rowCtx.renderDetailRow(row) : null;
    return rowCtx.measureDetail && row.masterRowId !== undefined ? <RowMeasure onHeight={(h) => rowCtx.measureDetail?.(row.masterRowId as RowId, h)}>{body}</RowMeasure> : <>{body}</>;
  }
  if (slot.kind === 'fullWidth' && !(row.kind === 'group' && !row.total)) return <>{rowCtx.renderFullWidthRow?.({ row, rowIndex })}</>;
  const params = {
    row,
    rowIndex,
    value: row.groupValue,
    field: row.groupField,
    title: row.groupField ? rowCtx.getColumnTitle(row.groupField) : '',
    count: row.groupChildCount ?? 0,
    depth: row.depth ?? 0,
    expanded: row.isExpanded ?? true,
    toggle: () => rowCtx.toggleExpand(row),
    aggregates: row.data,
  };
  return <>{slot.kind === 'groupRow' ? rowCtx.renderGroupRow?.(params as never) : rowCtx.renderGroupRowFull?.(params as never)}</>;
}

/** Draws every portal target of a view. It renders no element of its own. */
function SlotLayer<T>({ store, bridge }: { store: BodySlotStore<T>; bridge: BodyBridge<T> }) {
  const ids = useSyncExternalStore(store.subscribeIds, store.idsSnapshot);
  return (
    <StoreContext.Provider value={store as unknown as BodySlotStore<never>}>
      <BridgeContext.Provider value={bridge as unknown as BodyBridge<never>}>
        {ids.map((id) => (
          <RowSlot key={id} id={id} />
        ))}
      </BridgeContext.Provider>
    </StoreContext.Provider>
  );
}

// ==================== the viewport ====================

export interface DomViewportProps<T> {
  engine: GridEngine<T>;
  options: ViewOptions<T>;
  /** The header, drawn into the container the view makes for it */
  header: React.ReactNode;
  /** Drawn inside the body after the rows: the outlines of the cells a formula names */
  bodyExtras?: React.ReactNode;
  /** The column footers, drawn below the pinned bottom rows */
  footer?: React.ReactNode;
  /** What the extras part draws around the rows: in the header after the pinned rows, in the body after the rows, after the body, and above the footers */
  pieces?: { header?: React.ReactNode; body?: React.ReactNode; after?: React.ReactNode; bottom?: React.ReactNode };
  rowCtx: RowContext<T>;
  editTick: number;
  viewportRef: React.MutableRefObject<HTMLDivElement | null>;
  headerRef: React.MutableRefObject<HTMLDivElement | null>;
  bottomRef: React.MutableRefObject<HTMLDivElement | null>;
  /** Tells the grid about the live view, so it can scroll and read it */
  onView: (view: GridView<T> | null) => void;
  /** Called with the snapshot after every frame that moved or resized anything */
  onFrame: (v: ViewportSnapshot) => void;
  handlers: {
    onKeyDown: (e: React.KeyboardEvent<HTMLDivElement>) => void;
    onCopy: (e: React.ClipboardEvent<HTMLDivElement>) => void;
    onCut: (e: React.ClipboardEvent<HTMLDivElement>) => void;
    onPaste: (e: React.ClipboardEvent<HTMLDivElement>) => void;
    onMouseDown: (e: React.MouseEvent) => void;
    onMouseOver: (e: React.MouseEvent) => void;
    onClick?: (e: React.MouseEvent) => void;
    onDoubleClick: (e: React.MouseEvent) => void;
    onContextMenu: (e: React.MouseEvent) => void;
    onPinnedContextMenu?: (e: React.MouseEvent) => void;
  };
}

/** The body of the grid. The server and a hydrating client get the static markup, then the live view takes over. */
export function DomViewport<T>(props: DomViewportProps<T>) {
  const fresh = useSyncExternalStore(noopSubscribe, () => true, () => false);
  return fresh ? <LiveViewport key="live" {...props} /> : <StaticViewport key="static" {...props} />;
}

/** The checkbox of a row, and the other marks the grid draws, answer to a click here. They are not cells. */
function markOf(e: React.MouseEvent): HTMLElement | null {
  return e.target instanceof Element ? e.target.closest<HTMLElement>('[data-cg-part]') : null;
}
/** A button the grid drew with an action (open a group, a tree node, a detail row) works on its own, and starts no selection */
const onAction = (e: React.SyntheticEvent): boolean => e.target instanceof Element && e.target.closest('.cg-body [data-cg-action]') !== null;
/** A pinned row sits in the header or below the body, not in `.cg-body` */
const inPinned = (e: React.SyntheticEvent): boolean => e.target instanceof Element && e.target.closest('.cg-pinned-rows') !== null;
const inBody = (e: React.SyntheticEvent): boolean => e.target instanceof Element && e.target.closest('.cg-body') !== null;

function LiveViewport<T>(p: DomViewportProps<T>) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<GridView<T> | null>(null);
  const [store] = useState(() => new BodySlotStore<T>());
  const latest = useRef(p);
  latest.current = p;
  const [view, setView] = useState<GridView<T> | null>(null);
  const renderCell = p.rowCtx.renderCell;
  const rev = useRef({ fn: renderCell, n: 0 });
  if (rev.current.fn !== renderCell) rev.current = { fn: renderCell, n: rev.current.n + 1 };
  store.wantCell = (col) => Boolean((col as CobaltGridColumn<T>).cellRenderer) || Boolean(latest.current.rowCtx.renderCell);
  store.wantRow = (kind) => {
    if (kind === 'caption') return Boolean(latest.current.rowCtx.caption);
    const c = latest.current.rowCtx;
    return kind === 'groupRow' ? Boolean(c.renderGroupRow) : kind === 'detail' ? Boolean(c.renderDetailRow) : Boolean(c.renderFullWidthRow || c.renderGroupRowFull);
  };

  useIsomorphicLayoutEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const cur = latest.current;
    const v = createGridView<T>(host, {
      engine: cur.engine,
      options: cur.options,
      slots: store,
      listen: false,
      deferFirstPaint: hasLayout,
      callbacks: { editDeps: () => ({}) as never, clipboard: () => ({}) as never },
      features: rowFeatures<T>(),
      editors: [],
      gestures: [],
      keyHandlers: [],
      adoptCss: () => undefined,
    });
    viewRef.current = v;
    cur.viewportRef.current = host;
    cur.headerRef.current = v.dom.header as HTMLDivElement;
    cur.bottomRef.current = v.dom.bottom as HTMLDivElement;
    const off = v.subscribeViewport((snap: ViewportSnapshot) => latest.current.onFrame(snap));
    // A view that drew its rows reports them now. One that defers them reports them when it draws, through the subscription.
    if (!hasLayout) cur.onFrame(v.viewport());
    cur.onView(v);
    setView(v);
    return () => {
      off();
      latest.current.onView(null);
      if (latest.current.viewportRef.current === host) latest.current.viewportRef.current = null;
      latest.current.headerRef.current = null;
      latest.current.bottomRef.current = null;
      viewRef.current = null;
      v.destroy();
    };
  }, [store, p.engine]);

  // After every commit: the view compares its options and draws only when they changed
  useIsomorphicLayoutEffect(() => {
    viewRef.current?.update({ options: p.options });
  });

  const bridge: BodyBridge<T> = { rowCtx: p.rowCtx, renderCell, rev: rev.current.n, editTick: p.editTick };
  const fwd = (type: DomEventType, legacy?: (e: never) => void) => (e: React.SyntheticEvent) => {
    viewRef.current?.dispatch(type, e.nativeEvent);
    legacy?.(e as never);
  };
  const h = p.handlers;
  const body = (fn: (e: never) => void) => (e: React.SyntheticEvent) => {
    if (inBody(e)) fn(e as never);
  };
  const onMouseDown = (e: React.MouseEvent) => {
    // A box the grid drew in a cell works on its own, and starts no selection
    if (markOf(e)?.getAttribute('data-cg-part') === 'rowSelect' && inBody(e)) return;
    if (onAction(e)) return;
    body(h.onMouseDown)(e);
  };
  const onClick = (e: React.MouseEvent) => {
    const mark = markOf(e);
    if (mark?.getAttribute('data-cg-part') === 'rowSelect' && inPinned(e)) {
      const s = latest.current.engine.getState();
      const id = mark.closest<HTMLElement>('[data-pid]')?.dataset.pid;
      const row = [...s.pinnedTopRows, ...s.pinnedBottomRows].find((r) => String(r.id) === id);
      if (row) p.rowCtx.toggleRowSelected(row, -1, false);
      return;
    }
    if (mark?.getAttribute('data-cg-part') === 'rowSelect' && inBody(e)) {
      const rowEl = mark.closest<HTMLElement>('[data-ri]');
      const ri = rowEl ? Number(rowEl.dataset.ri) : -1;
      const row = latest.current.engine.getState().visibleRows[ri];
      if (row) p.rowCtx.toggleRowSelected(row, ri, e.shiftKey);
      return;
    }
    // A box in a boolean cell sets the value, as its change did
    if (mark?.getAttribute('data-cg-part') === 'cellCheckbox' && mark instanceof HTMLInputElement && inBody(e)) {
      const ri = Number(mark.closest<HTMLElement>('[data-ri]')?.dataset.ri ?? -1);
      const ci = Number(mark.closest<HTMLElement>('[data-ci]')?.dataset.ci ?? -1);
      const row = latest.current.engine.getState().visibleRows[ri];
      const col = latest.current.engine.getState().visibleColumns[ci];
      if (row && col) p.rowCtx.setCellValue(row, col, mark.checked);
      return;
    }
    if (onAction(e)) return;
    if (h.onClick) body(h.onClick)(e);
  };
  const onDoubleClick = (e: React.MouseEvent) => {
    if (!onAction(e)) body(h.onDoubleClick)(e);
  };
  return (
    <div
      ref={hostRef}
      className="cg-viewport"
      onScroll={fwd('scroll')}
      onKeyDown={fwd('keydown', h.onKeyDown)}
      onCopy={fwd('copy', h.onCopy)}
      onCut={fwd('cut', h.onCut)}
      onPaste={fwd('paste', h.onPaste)}
      onMouseDown={fwd('mousedown', onMouseDown)}
      onMouseOver={fwd('mouseover', body(h.onMouseOver))}
      onClick={fwd('click', onClick)}
      onDoubleClick={fwd('dblclick', onDoubleClick)}
      onContextMenu={fwd('contextmenu', (e) => (inPinned(e) ? h.onPinnedContextMenu?.(e as React.MouseEvent) : body(h.onContextMenu)(e)))}
    >
      <SlotLayer store={store} bridge={bridge} />
      {view && p.header ? createPortal(p.header, view.dom.headerHost) : null}
      {view && p.bodyExtras ? createPortal(p.bodyExtras, view.dom.body) : null}
      {view && p.pieces?.bottom ? createPortal(p.pieces.bottom, view.dom.bottomHost) : null}
      {view && p.footer ? createPortal(p.footer, view.dom.bottomHost) : null}
      {view && p.pieces?.header ? createPortal(p.pieces.header, view.dom.headerExtraHost) : null}
      {view && p.pieces?.body ? createPortal(p.pieces.body, view.dom.body) : null}
      {view && p.pieces?.after ? createPortal(p.pieces.after, view.dom.afterHost) : null}
    </div>
  );
}

// ==================== static markup, for the server and the first client render ====================

/** The model of a row as React elements, in the order the DOM writer writes it */
function StaticRow<T>({ m, row, bridge, paramsOf }: { m: RowModel; row: GridRow<T>; bridge: BodyBridge<T>; paramsOf: (ci: number) => CellParams<T> }) {
  const cell = (c: CellModel, key: string) => {
    const framework = c.content.kind === 'slot';
    return (
      <CellShell key={key} model={c}>
        {framework ? userContent(paramsOf(c.ci), bridge.renderCell, c.content.kind === 'slot' && c.content.slotKind === 'groupCell') : null}
      </CellShell>
    );
  };
  const of = (zone: 'left' | 'center' | 'right', list: CellModel[]) => list.filter((c) => c.zone === zone).map((c) => cell(c, c.utility ? `u${c.utility}` : `c${c.ci}`));
  const attrs: Record<string, string | undefined> = { role: 'row', 'aria-rowindex': String(m.ariaRowIndex), ...m.attrs };
  if (m.kind === 'pinnedTop' || m.kind === 'pinnedBottom') {
    delete attrs['aria-rowindex'];
    delete attrs['data-ri'];
  }
  const style = styleProps(m.kind === 'pinnedTop' || m.kind === 'pinnedBottom' ? { ...m.style, top: undefined } : m.style);
  void row;
  // The whole-row content the app draws goes where the model says, as the view's host does
  const slot = m.body?.slot;
  const inner = slot ? <RowContent row={{ kind: slot.kind as 'groupRow', params: slot.params, rev: 0 }} rowCtx={bridge.rowCtx} /> : null;
  const lead = (m.lead ?? []).map((n, j) => (slot?.into && slot.into[0] === j ? renderWrap(n, slot.into.slice(1), inner, j) : <VNodeView key={n.key ?? j} node={n} />));
  const after = slot && !slot.into ? inner : null;
  if (m.bare) {
    return (
      <div className={m.cls.join(' ')} {...attrProps(attrs)} style={style}>
        {lead}
      </div>
    );
  }
  return (
    <div className={m.cls.join(' ')} {...attrProps(attrs)} style={style}>
      {lead}
      {of('left', m.utility)}
      {of('left', m.cells)}
      <div className="cg-center" style={{ width: m.centerWidth }}>
        {of('center', m.cells)}
      </div>
      {of('right', m.cells)}
      {of('right', m.utility)}
      {after}
    </div>
  );
}

function StaticViewport<T>(p: DomViewportProps<T>) {
  const { engine, options } = p;
  const state = engine.getState();
  const layout = options.layout as ColumnLayout<T>;
  const renderCell = p.rowCtx.renderCell;
  const bridge: BodyBridge<T> = { rowCtx: p.rowCtx, renderCell, rev: 0, editTick: 0 };
  // The first draw is the one the React body makes before it has measured: the starting size, at the top, with the header's starting height
  const width = options.initialSize?.width ?? 960;
  const body = Math.max(0, (options.initialSize?.height ?? 420) - (options.hideHeader ? 0 : 40));
  const virt = engine.getVirtualizer();
  const total = state.visibleRows.length === 0 ? 0 : virt.getRowOffset(state.visibleRows.length - 1) + virt.getRowHeight(state.visibleRows.length - 1);
  const scale = computeRowScale(total, body, 0, options.zoom);
  const items = virt.computeViewport(scale.virtualTop, 0, body || 1, width).rowRange.items;
  const [colStart, colEnd] = computeCenterColumnRange(layout, 0, width, options.columnOverscan);
  const wantsRow = (kind: 'groupRow' | 'detail' | 'fullWidth' | 'caption') => {
    const c = p.rowCtx;
    return kind === 'caption' ? Boolean(c.caption) : kind === 'groupRow' ? Boolean(c.renderGroupRow) : kind === 'detail' ? Boolean(c.renderDetailRow) : Boolean(c.renderFullWidthRow || c.renderGroupRowFull);
  };
  const slotsWant = {
    wantsCell: (kind: 'cell' | 'groupCell' | 'loadingCell', col: ColumnDef<T>) => (kind === 'cell' && (Boolean((col as CobaltGridColumn<T>).cellRenderer) || Boolean(renderCell))) || (kind === 'groupCell' && Boolean((col as CobaltGridColumn<T>).groupCellRenderer)),
    wantsEditor: () => true,
    wantsRow,
  };
  const env = createModelEnv<T>({
    engine,
    options,
    layout,
    scale,
    colStart,
    colEnd,
    slots: slotsWant,
    hooks: staticHooks(engine, options, layout, wantsRow),
    ariaBase: options.hideHeader ? 1 : layout.bandRows + 2,
  });
  const paramsOf = (row: GridRow<T>, ri: number) => (ci: number): CellParams<T> => {
    const col = layout.columns[ci];
    const value = options.cellValue ? options.cellValue(ri, ci) : getCellValue(row, col);
    return { value, formattedValue: formatCellValue(value, row, col), row, column: col, rowIndex: ri, colIndex: ci, context: options.context };
  };
  const rows = items.map((item) => {
    const row = state.visibleRows[item.index] ?? (state.serverSide.enabled ? ({ id: `loading:${item.index}`, data: {}, kind: 'loading' } as unknown as GridRow<T>) : undefined);
    if (!row) return null;
    const m = buildRowModel(env, row, item.index);
    return <StaticRow key={item.index} m={m} row={row} bridge={bridge} paramsOf={paramsOf(row, item.index)} />;
  });
  const pinned = (list: GridRow<T>[], zone: 'pinnedTop' | 'pinnedBottom') =>
    list.map((row, i) => <StaticRow key={`${zone}${String(row.id)}`} m={buildRowModel(env, row, i, zone)} row={row} bridge={bridge} paramsOf={paramsOf(row, i)} />);
  const w = layout.totalWidth;
  const attrs = { ...(options.hostAttrs ?? {}) };
  return (
    <div
      className="cg-viewport"
      role={state.treeData.enabled || state.masterDetail.enabled || state.grouping.columns.length > 0 ? 'treegrid' : 'grid'}
      tabIndex={0}
      aria-rowcount={state.serverSide.moreRows ? -1 : state.visibleRows.length + (options.hideHeader ? 0 : 1 + layout.bandRows)}
      aria-colcount={layout.columns.length}
      aria-multiselectable={engine.getSelectionMode() !== 'single'}
      {...attrProps(attrs)}
      aria-activedescendant={options.activeDescendant || (state.activeCell && items.some((i) => i.index === state.activeCell!.rowIndex) ? `${options.gridId}-active` : undefined)}
      style={{ '--cg-viewport-width': `${width}px`, ...(options.zoom !== 1 ? { zoom: options.zoom } : null) } as React.CSSProperties}
    >
      {(!options.hideHeader || state.pinnedTopRows.length > 0) && (
        <div className="cg-header" role="rowgroup" style={{ width: w, ...styleProps(options.headerStyle) }}>
          {!options.hideHeader && p.header}
          {state.pinnedTopRows.length > 0 && <div className="cg-pinned-rows cg-pinned-rows-top">{pinned(state.pinnedTopRows, 'pinnedTop')}</div>}
        </div>
      )}
      <div className="cg-body" role="rowgroup" style={{ height: scale.canvasHeight, width: w }}>
        <div className="cg-body-rows" style={scale.shift ? { transform: `translateY(${scale.shift}px)` } : undefined}>
          {rows}
        </div>
      </div>
      {state.pinnedBottomRows.length > 0 && (
        <div className="cg-pinned-rows cg-pinned-rows-bottom" style={{ width: w }}>
          {pinned(state.pinnedBottomRows, 'pinnedBottom')}
        </div>
      )}
    </div>
  );
}
