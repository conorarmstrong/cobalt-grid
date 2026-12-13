import React, { createContext, memo, useContext, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { drawnScale } from '@cobalt-grid/core/internal';
import { formatCellValue, getCellValue, type CellRange, type ColumnDef, type GridEngine, type GridRow, type GridState, type GridVirtualizer, type RowId } from '@cobalt-grid/core';
import type {
  BodySlotHost,
  CellModel,
  CellParams,
  CellSlot,
  DomEventType,
  GridView,
  RowModel,
  SelectionMark,
  SlotRow,
  ViewOptions,
  ViewportSnapshot,
} from '@cobalt-grid/dom/internal';
import { createGridView } from '@cobalt-grid/dom/view';
import { expandMark, rowFeatures, staticHooks as rowStaticHooks } from '@cobalt-grid/dom/row-features';
import { fillHandleGesture, rangeDragGesture, rowDragGesture, rowResizeGesture } from '@cobalt-grid/dom/gestures';
import { selectionMarks } from '@cobalt-grid/dom/selection-marks';
// The body draws at once, so it holds every part of the view in its own part, and none of them loads later
import '@cobalt-grid/dom/late-all';
import { buildRowModel, createModelEnv } from '@cobalt-grid/dom/models';
import { computeCenterColumnRange, computeRowScale, type ColumnLayout } from '@cobalt-grid/dom/layout';
import { useIsomorphicLayoutEffect } from '../../hooks/useIsomorphicLayoutEffect.js';
import { attrProps, CellShell, renderWrap, styleProps, VNodeView } from './CellShell.js';
import { renderCellEditor, type CellRendererParams, type CobaltGridColumn, type RowContext } from './GridRow.js';
import type { CobaltGridProps } from '../CobaltGrid.js';
import type { UseCobaltGridResult } from '../../hooks/useCobaltGrid.js';
import { visibleColumnRange, type ScrollEventHandlers, type ScrollPosition } from './scrollEvents.js';
import { headerSizeStyle } from './headerSizing.js';
import { ContentCell } from './ContentCell.js';
import type { FindHighlight } from './findHighlight.js';
import type { RemoteCursor } from './remoteCursors.js';
import { rowColumn } from './editOptions.js';
import { FORMULA_LOADING } from '../../hooks/useCobaltGrid.js';
import { bodyFeatures, frameworkContent, isInPlaceColumn, staticHooks } from './dom-features/index.js';
import { InPlaceCell } from './InPlaceCell.js';
import { UtilContent, UtilLayer, utilMarkOf } from './UtilSlots.js';

// The body of the grid drawn by the shared renderer, while it is opt-in through the internal `__renderer` option. It loads as its own
// part when a grid asks for it. Rows are drawn by the view in the viewport. React draws only what the app brings: custom cells, editors.

const noopSubscribe = () => () => undefined;

// ==================== the plan: whether the shared body draws a grid, and with which options ====================

/** What a grid keeps between its renders for the plan: functions whose identity must not change, and the scroll events' memory */
export interface DomMemo {
  change?: unknown;
  rowVersion?: unknown;
  rowDraggable?: unknown;
  cellButtons?: unknown;
  spans?: { map: unknown; value: NonNullable<ViewOptions<never>['spans']> };
  sheetCells?: { note: unknown; format: unknown; value: unknown };
  find?: { from: unknown; value: unknown };
  remote?: { from: unknown; value: unknown };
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
  marks?: readonly SelectionMark[];
  touch: boolean;
  /** The number of each row, with the row numbers column on */
  rowNums?: (ri: number) => number | undefined;
  /** The extras part, once it has loaded: it works out the sticky group rows */
  extras?: { stickyOf: (...args: never[]) => unknown } | null;
  /** The row a row drag is over, and where a drop would land */
  dragOver?: RowId | null;
  dropMark?: { id: RowId; position: 'before' | 'after' | 'inside' } | null;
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

/** The cursors of other users as the view reads them. The same list while the prop is the same. */
function remoteOption<T>(memo: DomMemo, cursors: readonly RemoteCursor[] | undefined): ViewOptions<T>['remoteCursors'] {
  if (!cursors || cursors.length === 0) return undefined;
  if (memo.remote?.from !== cursors) {
    memo.remote = { from: cursors, value: cursors.map((c) => ({ id: c.userName, name: c.userName, color: c.color, cell: { rowId: c.rowKey, colKey: c.columnKey } })) };
  }
  return memo.remote.value as ViewOptions<T>['remoteCursors'];
}

/** The find as the view reads it. The same object while the find has not changed, so the view does not draw again for it. */
function findOption<T>(memo: DomMemo, highlight: FindHighlight | undefined): ViewOptions<T>['find'] {
  if (!highlight) return undefined;
  if (memo.find?.from !== highlight) memo.find = { from: highlight, value: { re: highlight.re, current: highlight.current } };
  return memo.find.value as ViewOptions<T>['find'];
}

/** Makes the options the shared body draws the grid with */
export function plan<T>(memo: DomMemo, i: DomPlanInput<T>): { options: ViewOptions<T> } {
  const { props, engine, state, layout, rowCtx, hook } = i;
  // The marks of changes a server has not accepted. Without any, the view has none to ask about, and a grid with none draws the quick way.
  const pc = state.pendingChanges;
  const hasChanges = Object.keys(pc.cells).length > 0 || Object.keys(pc.rows).length > 0 || Object.keys(pc.rejections).length > 0 || Object.keys(pc.elsewhere).length > 0;
  const m = memo as { hook: UseCobaltGridResult<T>; rowCtx: RowContext<T>; change?: NonNullable<ViewOptions<T>['change']>; rowVersion?: NonNullable<ViewOptions<T>['rowVersion']>; rowDraggable?: NonNullable<ViewOptions<T>['rowDraggable']>; cellButtons?: NonNullable<ViewOptions<T>['cellButtons']>; spans?: DomMemo['spans']; sheetCells?: DomMemo['sheetCells']; rowEdit?: NonNullable<ViewOptions<T>['rowEdit']>; formulaLoading?: NonNullable<ViewOptions<T>['formulaLoading']>; toggleExpand?: NonNullable<ViewOptions<T>['toggleExpand']>; toggleDetail?: NonNullable<ViewOptions<T>['toggleDetail']>; stickyOf?: ViewOptions<T>['stickyOf']; sticky?: { props: unknown; engine: unknown; extras: unknown }; caption?: ViewOptions<T>['caption']; isFullWidthRow?: NonNullable<ViewOptions<T>['isFullWidthRow']> };
  m.hook = hook;
  m.rowCtx = rowCtx;
  // These keep their identity for the life of the grid and read the latest hook and context when asked
  m.change ??= (row, col) => m.rowCtx.getChange(row, col);
  m.rowDraggable ??= (row) => m.rowCtx.rowDraggable?.(row) ?? true;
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
  m.rowEdit ??= (row, col) => m.rowCtx.rowEditCell?.(row, col) === true;
  m.rowVersion ??= (row) => (m.hook.formulaSeen.current ? m.hook.rowDataTick(row) : 0);
  m.formulaLoading ??= (ri, ci, value) => m.rowCtx.formulasLoading === true && value === FORMULA_LOADING && String(m.rowCtx.getEditValue(ri, ci)).startsWith('=');
  m.cellButtons ??= { copy: (ri, ci) => m.rowCtx.copyCell?.(ri, ci), read: (ri, ci, anchor) => m.rowCtx.openReader?.(ri, ci, anchor) };
  // The spans change with the rows, and the wrapper changes with them so the view draws again
  const spanMap = i.spans as Map<string, { colSpan: number; rowSpan: number; covered: boolean }> | null;
  if (spanMap && m.spans?.map !== spanMap) {
    let widest = 1;
    for (const v of spanMap.values()) if (v.colSpan > widest) widest = v.colSpan;
    m.spans = { map: spanMap, value: { get: (ri, ci) => spanMap.get(`${ri}:${ci}`), maxColSpan: widest } };
  }
  // The notes and conditional formats come from the sheet tools, whose functions change when the notes or the rules do
  const hasSheetCells = i.sheet.notes.length > 0 || i.sheet.formats.length > 0 || Boolean(props.colourScales?.length);
  if (hasSheetCells && (m.sheetCells?.note !== rowCtx.getNote || m.sheetCells?.format !== rowCtx.getCellFormat)) {
    const { getNote, getCellFormat } = rowCtx;
    m.sheetCells = {
      note: getNote,
      format: getCellFormat,
      value: { note: (row: GridRow<T>, col: ColumnDef<T>) => getNote?.(row, col), format: (row: GridRow<T>, col: ColumnDef<T>) => getCellFormat?.(row, col) as Record<string, string | number> | undefined },
    };
  }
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
      rowSelectSlot: Boolean(props.rowSelectColumn?.render),
      rowDragSlot: Boolean(props.rowDragColumn?.render),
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
      formulaLoading: rowCtx.formulasLoading ? m.formulaLoading : undefined,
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
      marks: i.marks,
      rowDraggable: layout.hasRowDrag ? m.rowDraggable : undefined,
      dragWholeRow: Boolean(props.rowDragEntireRow),
      dragOverRowId: i.dragOver ?? null,
      dropMark: i.dropMark ?? null,
      rowResize: Boolean(props.enableRowResize),
      cellButtons: rowCtx.copyCell || rowCtx.openReader ? m.cellButtons : undefined,
      getRowClass: props.getRowClass as ViewOptions<T>['getRowClass'],
      getRowStyle: props.getRowStyle as ViewOptions<T>['getRowStyle'],
      rowGap: engine.getRowSpacing(),
      remoteCursors: remoteOption(memo, props.remoteCursors),
      find: findOption(memo, i.find.highlight as FindHighlight | undefined),
      flash: i.flash as ViewOptions<T>['flash'],
      sheetCells: hasSheetCells ? (m.sheetCells!.value as ViewOptions<T>['sheetCells']) : undefined,
      spans: spanMap ? (m.spans!.value as ViewOptions<T>['spans']) : undefined,
      rowEdit: props.editMode === 'row' ? m.rowEdit : undefined,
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
  /** The engine, for the app's checkbox cells in the static markup */
  engine?: GridEngine<T>;
  renderCell?: (params: CellRendererParams<T>) => React.ReactNode;
  /** Counts up when a renderer the cells run changed identity, so they run again */
  rev: number;
  /** Counts up when an editor has to draw again */
  editTick: number;
}
const BridgeContext = createContext<BodyBridge<never> | null>(null);
const StoreContext = createContext<BodySlotStore<never> | null>(null);

/** Which whole-row content, and which marks and cells in rows, the app draws */
function wantsRowOf<T>(c: RowContext<T>, kind: 'groupRow' | 'detail' | 'fullWidth' | 'caption' | 'expandIcon' | 'loadingCell'): boolean {
  switch (kind) {
    case 'caption':
      return Boolean(c.caption);
    case 'groupRow':
      return Boolean(c.renderGroupRow);
    case 'detail':
      return Boolean(c.renderDetailRow);
    case 'expandIcon':
      return Boolean(c.renderExpandIcon);
    case 'loadingCell':
      return Boolean(c.renderLoadingCell);
    default:
      return Boolean(c.renderFullWidthRow || c.renderGroupRowFull);
  }
}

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

  wantsCell = (kind: 'cell' | 'groupCell' | 'loadingCell', col: ColumnDef<T>): boolean => (kind === 'cell' ? this.wantCell(col) : kind === 'groupCell' ? Boolean((col as CobaltGridColumn<T>).groupCellRenderer) : this.wantRow('loadingCell'));
  /** Which whole-row content the grid draws itself, set by the adapter */
  wantRow: (kind: 'groupRow' | 'detail' | 'fullWidth' | 'caption' | 'expandIcon' | 'loadingCell') => boolean = () => false;
  wantsRow = (kind: 'groupRow' | 'detail' | 'fullWidth' | 'caption' | 'expandIcon' | 'loadingCell'): boolean => this.wantRow(kind);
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
function userContent<T>(params: CellParams<T>, renderCell: BodyBridge<T>['renderCell'], rowCtx?: RowContext<T>, group = false, interactive = true): React.ReactNode {
  const col = params.column as CobaltGridColumn<T>;
  const p = params as CellRendererParams<T>;
  if (group) return col.groupCellRenderer?.(p);
  if (col.cellRenderer) return col.cellRenderer(p);
  if (renderCell) return renderCell(p);
  return rowCtx ? builtinContent(params, rowCtx, interactive) : null;
}

/** The built-in content the framework draws: link, button, actions, sparkline and markdown cells, from the code the React body has */
function builtinContent<T>(params: CellParams<T>, rowCtx: RowContext<T>, interactive = true): React.ReactNode {
  const col = rowColumn(params.column, params.row);
  const type = col.dataType;
  if (isInPlaceColumn(col)) return <InPlaceCell params={params} rowCtx={rowCtx} interactive={interactive} />;
  return <ContentCell col={col} value={params.value} formatted={type === 'sparkline' || type === 'actions' ? '' : params.formattedValue} row={params.row} t={rowCtx.t} openMenu={rowCtx.openActionMenu} />;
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
  return <>{userContent(params, renderCell, undefined, group)}</>;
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
  /** The app's mark for the expand button in this cell's wrap */
  icon?: React.ReactNode;
}

/** What a cell of a row still loading draws: what `renderLoadingCell` gives, or the grey bar */
function loadingContent<T>(params: CellParams<T>, rowCtx: RowContext<T>): React.ReactNode {
  const { rowIndex, colIndex, column, context } = params;
  return rowCtx.renderLoadingCell?.({ rowIndex, colIndex, column, context }) ?? <span className="cg-skeleton" style={{ width: `${35 + ((rowIndex * 7 + colIndex * 13) % 50)}%` }} />;
}

/** One cell the framework draws: its element from the model, and its content from the user's renderer or editor. */
const CellSlotView = memo(function CellSlotView<T>({ slot, rowCtx, renderCell, bridgeRev, tick, icon }: CellViewProps<T>) {
  const builtin = slot.kind === 'cell' && !(slot.params.column as CobaltGridColumn<T>).cellRenderer && !renderCell;
  const content =
    slot.kind === 'editor' ? (
      <EditorBody params={slot.params} rowCtx={rowCtx} tick={tick} />
    ) : slot.kind === 'loadingCell' ? (
      loadingContent(slot.params, rowCtx)
    ) : builtin ? (
      builtinContent(slot.params, rowCtx, slot.model.attrs['data-ci'] !== undefined)
    ) : (
      <UserCell params={slot.params} renderCell={renderCell} rev={slot.paramsRev} bridgeRev={bridgeRev} group={slot.kind === 'groupCell'} />
    );
  return (
    <CellShell model={slot.model} icon={icon}>
      {content}
    </CellShell>
  );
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
  // A tree or detail mark goes in the button of the first cell. When the app draws that cell, React draws the button too, so the mark goes in it here, where the app's renderer cannot overwrite it.
  const inCell = sr.icon !== undefined && (sr.icon.params as { kind: string }).kind !== 'group' && [...sr.cells.values()].some((c) => c.model.ci === 0 && c.model.wrap !== undefined);
  for (const s of sr.cells.values()) {
    const node = (
      <CellSlotView<Record<string, unknown>>
        key={s.key}
        slot={s}
        rowCtx={bridge.rowCtx}
        renderCell={bridge.renderCell}
        mrev={s.modelRev}
        prev={s.paramsRev}
        bridgeRev={bridge.rev}
        tick={s.kind === 'editor' ? bridge.editTick : 0}
        icon={inCell && s.model.ci === 0 && sr.icon ? <ExpandIcon icon={sr.icon} rowCtx={bridge.rowCtx} /> : undefined}
      />
    );
    (s.model.zone === 'center' ? centre : pinned).push(node);
  }
  return (
    <>
      {createPortal(centre, sr.host)}
      {sr.pinnedHost ? createPortal(pinned, sr.pinnedHost) : null}
      {sr.icon && sr.iconHost && !inCell ? createPortal(<ExpandIcon icon={sr.icon} rowCtx={bridge.rowCtx} />, sr.iconHost) : null}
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

/** The mark the app draws in the button that opens a group, a tree node or a detail row. It runs in this component's render, so hooks in it work. */
function ExpandIcon<T>({ icon, rowCtx }: { icon: NonNullable<SlotRow<T>['icon']>; rowCtx: RowContext<T> }) {
  const { row, rowIndex, kind, expanded } = icon.params as { row: GridRow<T>; rowIndex: number; kind: 'group' | 'tree' | 'detail'; expanded: boolean };
  const defaultNode = <VNodeView node={expandMark(row, expanded)} />;
  return <>{rowCtx.renderExpandIcon?.({ row, rowIndex, kind, expanded, loading: row.loadingChildren === true, failed: row.childrenError === true, defaultNode })}</>;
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
  /** A page with no layout engine (a test in jsdom) draws the first rows at once. A page with one draws them in the next frame, before the browser paints. */
  syncFirstPaint?: boolean;
  options: ViewOptions<T>;
  /** The header, drawn into the container the view makes for it */
  header: React.ReactNode;
  /** Drawn inside the body after the rows: the outlines of the cells a formula names */
  bodyExtras?: React.ReactNode;
  /** The column footers, drawn below the pinned bottom rows */
  footer?: React.ReactNode;
  /** What the extras part draws around the rows: in the header after the pinned rows, in the body after the rows, after the body, and above the footers */
  pieces?: { header?: React.ReactNode; body?: React.ReactNode; after?: React.ReactNode; bottom?: React.ReactNode };
  /** Drawn in the viewport after the rows, such as the overlays anchored to cells. They measure the cells, so they follow the frames. */
  viewportExtras?: React.ReactNode;
  rowCtx: RowContext<T>;
  editTick: number;
  viewportRef: React.MutableRefObject<HTMLDivElement | null>;
  headerRef: React.MutableRefObject<HTMLDivElement | null>;
  bottomRef: React.MutableRefObject<HTMLDivElement | null>;
  /** Tells the grid about the live view, so it can scroll and read it */
  onView: (view: GridView<T> | null) => void;
  /** Called with the snapshot after every frame that moved or resized anything */
  onFrame: (v: ViewportSnapshot) => void;
  /** What the gestures hand back to the grid: row drag with its rules, a fill, a set row height */
  gestures?: {
    rowDrag?: {
      canDrag(row: GridRow<T>): boolean;
      start(row: GridRow<T>, e: React.DragEvent): void;
      over(e: React.DragEvent): void;
      drop(e: React.DragEvent): void;
      end(e?: React.DragEvent): void;
    };
    onFill?: (source: CellRange, target: CellRange, revert: () => void) => void;
    onRowResized?: (p: { rowId: RowId; height: number | null }) => void;
  };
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
  store.wantCell = (col) => Boolean((col as CobaltGridColumn<T>).cellRenderer) || Boolean(latest.current.rowCtx.renderCell) || frameworkContent(col);
  store.wantRow = (kind) => wantsRowOf(latest.current.rowCtx, kind);

  useIsomorphicLayoutEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const cur = latest.current;
    const v = createGridView<T>(host, {
      engine: cur.engine,
      options: cur.options,
      slots: store,
      listen: false,
      deferFirstPaint: !p.syncFirstPaint,
      callbacks: {
        editDeps: () => ({}) as never,
        clipboard: () => ({}) as never,
        onFill: (source, target, revert) => latest.current.gestures?.onFill?.(source, target, revert),
        onRowResized: (r) => latest.current.gestures?.onRowResized?.(r),
        rowDrag: {
          canDrag: (row) => latest.current.gestures?.rowDrag?.canDrag(row) ?? false,
          start: (row, e) => latest.current.gestures?.rowDrag?.start(row, e as unknown as React.DragEvent),
          over: (e) => latest.current.gestures?.rowDrag?.over(e as unknown as React.DragEvent),
          drop: (e) => latest.current.gestures?.rowDrag?.drop(e as unknown as React.DragEvent),
          end: (e) => latest.current.gestures?.rowDrag?.end(e as unknown as React.DragEvent),
        },
      },
      features: [selectionMarks<T>(), ...(bodyFeatures as never[]), ...rowFeatures<T>()] as never,
      editors: [],
      // React selects the pressed cell in its own mouse handlers, so the range drag only follows the pointer
      gestures: [rangeDragGesture<T>({ press: false }), fillHandleGesture<T>(), rowResizeGesture<T>(), rowDragGesture<T>()],
      keyHandlers: [],
      adoptCss: () => undefined,
    });
    viewRef.current = v;
    cur.viewportRef.current = host;
    cur.headerRef.current = v.dom.header as HTMLDivElement;
    cur.bottomRef.current = v.dom.bottom as HTMLDivElement;
    const off = v.subscribeViewport((snap: ViewportSnapshot) => latest.current.onFrame(snap));
    // A view that drew its rows reports them now. One that defers them reports them when it draws, through the subscription.
    if (cur.syncFirstPaint) cur.onFrame(v.viewport());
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

  // A press a gesture took is the gesture's, so the grid's own mouse handlers stand down for it until the pointer is released
  const taken = useRef(false);
  useEffect(() => {
    const release = () => {
      taken.current = false;
    };
    window.addEventListener('pointerup', release, true);
    window.addEventListener('pointercancel', release, true);
    return () => {
      window.removeEventListener('pointerup', release, true);
      window.removeEventListener('pointercancel', release, true);
    };
  }, []);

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
    const part = markOf(e)?.getAttribute('data-cg-part');
    if ((part === 'rowSelect' || part === 'copyButton' || part === 'readMoreButton') && inBody(e)) return;
    if (onAction(e)) return;
    // The row's resize edge is a gesture's. A press a gesture took, such as a fill, is too.
    if (part === 'rowResizeEdge' || taken.current) return;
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
    // The view runs the buttons of a cell, and a click on one is not a click on the cell
    const markPart = mark?.getAttribute('data-cg-part');
    if ((markPart === 'copyButton' || markPart === 'readMoreButton') && inBody(e)) return;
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
    // Twice on a row's resize edge sets the height back
    if (markOf(e)?.getAttribute('data-cg-part') === 'rowResizeEdge' && inBody(e)) {
      const ri = Number(markOf(e)?.closest<HTMLElement>('[data-ri]')?.dataset.ri ?? -1);
      const row = latest.current.engine.getState().visibleRows[ri];
      if (row) p.rowCtx.rowResizeClear?.(row);
      return;
    }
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
      onPointerDown={(e) => {
        if (inBody(e) && viewRef.current?.dispatch('pointerdown', e.nativeEvent)) taken.current = true;
      }}
      onMouseDown={fwd('mousedown', onMouseDown)}
      onDragStart={fwd('dragstart')}
      onDragOver={fwd('dragover')}
      onDrop={fwd('drop')}
      onMouseOver={fwd('mouseover', body(h.onMouseOver))}
      onClick={fwd('click', onClick)}
      onDoubleClick={fwd('dblclick', onDoubleClick)}
      onContextMenu={fwd('contextmenu', (e) => (inPinned(e) ? h.onPinnedContextMenu?.(e as React.MouseEvent) : body(h.onContextMenu)(e)))}
    >
      <SlotLayer store={store} bridge={bridge} />
      {view && (p.options.rowSelectSlot || p.options.rowDragSlot) ? <UtilLayer<T> view={view} engine={p.engine} rowCtx={p.rowCtx} /> : null}
      {view && p.header ? createPortal(p.header, view.dom.headerHost) : null}
      {view && p.bodyExtras ? createPortal(p.bodyExtras, view.dom.body) : null}
      {view && p.pieces?.bottom ? createPortal(p.pieces.bottom, view.dom.bottomHost) : null}
      {view && p.footer ? createPortal(p.footer, view.dom.bottomHost) : null}
      {view && p.pieces?.header ? createPortal(p.pieces.header, view.dom.headerExtraHost) : null}
      {view && p.pieces?.body ? createPortal(p.pieces.body, view.dom.body) : null}
      {view && p.pieces?.after ? createPortal(p.pieces.after, view.dom.afterHost) : null}
      {view && p.viewportExtras ? createPortal(p.viewportExtras, view.dom.viewport) : null}
    </div>
  );
}

// ==================== static markup, for the server and the first client render ====================

/** The model of a row as React elements, in the order the DOM writer writes it */
function StaticRow<T>({ m, row, bridge, paramsOf }: { m: RowModel; row: GridRow<T>; bridge: BodyBridge<T>; paramsOf: (ci: number) => CellParams<T> }) {
  const cell = (c: CellModel, key: string) => {
    // The app's checkbox or handle cell: the mark holds the app's content, as the live view draws it
    const util = c.utility ? utilMarkOf(c) : null;
    if (util) {
      const mark = c.content.kind === 'nodes' ? c.content.nodes[0] : undefined;
      const ri = Number(m.attrs['data-ri'] ?? -1);
      return (
        <CellShell key={key} model={{ ...c, content: { kind: 'dom', render: () => null } }}>
          <span className="cg-util-slot" style={{ display: 'contents' }} {...attrProps(mark?.attrs)}>
            <UtilContent<T> kind={util.kind} row={row} rowIndex={util.pinned ? -1 : ri} pinned={util.pinned} engine={bridge.engine!} rowCtx={bridge.rowCtx} />
          </span>
        </CellShell>
      );
    }
    const framework = c.content.kind === 'slot';
    return (
      <CellShell key={key} model={c}>
        {framework ? userContent(paramsOf(c.ci), bridge.renderCell, bridge.rowCtx, c.content.kind === 'slot' && c.content.slotKind === 'groupCell', c.attrs['data-ci'] !== undefined) : null}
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
      {m.anchor && <VNodeView node={m.anchor} />}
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
  const bridge: BodyBridge<T> = { rowCtx: p.rowCtx, renderCell, rev: 0, editTick: 0, engine };
  // The first draw is the one the React body makes before it has measured: the starting size, at the top, with the header's starting height
  const width = options.initialSize?.width ?? 960;
  const body = Math.max(0, (options.initialSize?.height ?? 420) - (options.hideHeader ? 0 : 40));
  const virt = engine.getVirtualizer();
  const total = state.visibleRows.length === 0 ? 0 : virt.getRowOffset(state.visibleRows.length - 1) + virt.getRowHeight(state.visibleRows.length - 1);
  const scale = computeRowScale(total, body, 0, options.zoom);
  const items = virt.computeViewport(scale.virtualTop, 0, body || 1, width).rowRange.items;
  const [colStart, colEnd] = computeCenterColumnRange(layout, 0, width, options.columnOverscan);
  // The static body draws the default mark and the default grey bar. The live body draws the app's, when it takes over.
  const wantsRow = (kind: 'groupRow' | 'detail' | 'fullWidth' | 'caption' | 'expandIcon' | 'loadingCell') => kind !== 'expandIcon' && kind !== 'loadingCell' && wantsRowOf(p.rowCtx, kind);
  const slotsWant = {
    wantsCell: (kind: 'cell' | 'groupCell' | 'loadingCell', col: ColumnDef<T>) => (kind === 'cell' && (Boolean((col as CobaltGridColumn<T>).cellRenderer) || Boolean(renderCell) || frameworkContent(col))) || (kind === 'groupCell' && Boolean((col as CobaltGridColumn<T>).groupCellRenderer)),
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
    hooks: [...staticHooks(engine, options, layout), ...rowStaticHooks(engine, options, layout, wantsRow)],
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
