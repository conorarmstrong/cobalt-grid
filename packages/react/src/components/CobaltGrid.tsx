'use client';

import React, { useCallback, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
  colIndexToLetter,
  columnsInGroup,
  computeAutoMergeSpans,
  computeSelectionStats,
  cellCopyText,
  coercePastedValue,
  isRichType,
  type ServerFetchResult,
  exportPart,
  textPart,
  formulasPart,
  formatCellValue,
  getCellValue,
  enterprisePart,
  parseClipboardMatrix,
  isCellEditable,
  labelTotalRows,
  resolveCellSpans,
  normalizeNumberText,
  toISODate,
  validationCellKey,
  changeKey,
  type AutoSizeOptions,
  type CellAddress,
  type CellMutation,
  type CellRange,
  type CobaltGridPlugin,
  type ColumnDef,
  type CalculatedColumn,
  type ColumnResetPart,
  type ColumnDefaults,
  type InferTypesOptions,
  type ColumnTypes,
  type GridOptions,
  type GridRow,
  type GridState,
  type LazyStatus,
  type ColumnKey,
  type RowId,
  type RowsChangedEvent,
} from '@cobalt-grid/core';
import { useCobaltGrid, type PasteResult, type UseCobaltGridOptions, type UseCobaltGridResult } from '../hooks/useCobaltGrid.js';
import { useIsomorphicLayoutEffect } from '../hooks/useIsomorphicLayoutEffect.js';
import { useControlledGridState, type CobaltGridControlledProps } from '../hooks/useControlledGridState.js';
import { useAutoRowHeight, type RowMeasurer } from '../hooks/useAutoRowHeight.js';
import { useRowOptions } from '../hooks/useRowOptions.js';
import { useDirection } from '../hooks/useDirection.js';
import { useResolvedColumns } from '../hooks/useColumnSettings.js';
import { useInferredColumns } from '../hooks/useInferredColumns.js';
import { useCalculatedColumns, type AddCalculatedColumnResult } from '../hooks/useCalculatedColumns.js';
import type { ChartDatum, ChartSeries, ChartType } from './IntegratedChart.js';
import { chartPart, fillPart, findPart, remoteCursorsPart, menusPart, panelsPart, touchPart, expressionPart } from './lazyParts.js';
import type { EditFlowOptions } from '../hooks/editFlow.js';
import { heldBarPart } from './grid/heldBarPart.js';
import { useRecordForm } from './grid/useRecordForm.js';
import { useFind } from './grid/useFind.js';
import { jsonToMatrix, rangeToJson } from './grid/clipboardJson.js';
import {
  GridRowView,
  type CellRendererParams,
  type GroupRowRendererParams,
  type CobaltGridColumn,
  type EditMove,
  type RowContext,
} from './grid/GridRow.js';
import { focusRowActions } from './grid/cellControls.js';
import { hasCellControls } from './grid/cellControls.js';
import { unreadableKey } from './grid/richColumns.js';
import { columnsToToggle } from './grid/groupCollapse.js';
import { COLUMN_DRAG_MIME, Header, type HeaderContext } from './grid/Header.js';
import { useHeaderFocus } from './grid/headerFocus.js';
import { formulaBarText, percentToRatio } from '@cobalt-grid/core/internal';
import { useSheetTools, type SheetToolProps } from '../hooks/useSheetTools.js';
import { SheetDialogHost } from './grid/sheetDialogHost.js';
import { FormulaRefsHost, createFormulaDraft, type FormulaAssistContext, type FormulaPointHost } from './grid/formulaPoint.js';
import { useClipboardKeys } from './grid/clipboardKeys.js';
import { selectedRowRanges, selectedRowsText } from './grid/copyRows.js';
import { fillDownExtent, fillFromEdge } from './grid/fillRules.js';
import { writeClipboardText } from '@cobalt-grid/core/internal';
import type {
  CopyBeforeParams,
  DeleteBeforeParams,
  PasteBeforeParams,
} from './grid/clipboardHooks.js';
import { chooseExport, type ExportEventParams, type ExportOptions } from './grid/exportSelection.js';
import { Notice, useNotice, type NoticeAction } from './grid/notice.js';
import type { MenuEntry } from './grid/Menus.js';
import { Icon } from './grid/icons.js';
import {
  maxCanvasHeight,
  SCALE_REBASE_STEP,
  columnStepForKey,
  computeCenterColumnRange,
  computeColumnLayout,
  isNumericColumn,
  normalizeRect,
  rowRangeKey,
  scrollOffsetToReveal,
  toLogicalScrollLeft,
  toNativeScrollLeft,
  type GridDirectionProp,
} from './grid/layout.js';
import { useScrollAnchor } from './grid/useScrollAnchor.js';
import { useCellEditing, type CellEditing, type CobaltGridEditingProps } from './grid/editing.js';
import { isImeKey, remapMove } from './grid/editOptions.js';
import { createTranslator, type LocaleText } from './grid/locale.js';
import { themeClassFor, toAutoPair, useResolvedTheme, type CobaltGridThemeSetting } from './autoTheme.js';
import { canGroupColumn, widestCell, ZOOM_MAX, ZOOM_MIN, clampZoom, drawnScale, wheelZoom } from '@cobalt-grid/core/internal';
import { useRemoteCursors, type RemoteCursor } from './grid/remoteCursors.js';
import { useRowStyling } from './grid/rowStyling.js';
import { useRowDrag, type CobaltGridRowDragProps } from './grid/rowDrag.js';
import { densityRowHeight, useDensity, type CobaltGridDensityProps } from './grid/density.js';
import { useDetailRows, type CobaltGridDetailRowProps } from './grid/detailRows.js';
import { useRowOverscan } from './grid/rowOverscan.js';
import { useRowPinning, type CobaltGridRowPinningProps } from './grid/rowPinning.js';
import { useRowResize, type CobaltGridRowResizeProps } from './grid/rowResize.js';
import { useRowSelection } from './grid/rowSelection.js';
import { headerSizeStyle, useAutoHeaderHeight } from './grid/headerSizing.js';
import { resetGroupShow, toggleGroupShow, useColumnDragActions, useColumnSelect, useGroupShowStart } from './grid/useColumnParts.js';
import { buildRowNumber, rowNumberColumnWidth, useRowNumbers, type RowNumbersOption } from './grid/rowNumbers.js';
import { AUTO_HEIGHT_MAX_ROWS, useAutoGridHeight } from './grid/autoGridHeight.js';
import { useGridEvents, type GridEventHandlers } from './grid/gridEvents.js';
import { cellBox, cellIndexAt, type CellFrame, type CellLocation } from './grid/cellGeometry.js';
import { useColumnEvents, type ColumnEventHandlers } from '../hooks/useColumnEvents.js';
import { useFilterGroupEvents, type FilterGroupEventHandlers } from '../hooks/useFilterGroupEvents.js';
import { usePagerSize } from '../hooks/usePagerSize.js';
import { useCellFlash, type FlashCellRef, type FlashOptions } from './grid/useCellFlash.js';
import { FooterSlot } from './grid/FooterSlot.js';
import { Pager, type PageSizeOption, type PagerParams } from './grid/Pager.js';
import { splitPassThrough, type PassThroughProps } from './grid/passThrough.js';
import { useTouchInput } from './grid/useTouchInput.js';
import { focusCellControl, inBodyCell } from './grid/cellControls.js';
import { guardEngine, type BeforeActionHandler, type BeforeActionParams } from './grid/beforeAction.js';
import { askNavigate, type NavigateParams, type NavigateResult } from './grid/navigateCallback.js';
import { createShortcutMatcher, type KeyboardShortcuts, type ShortcutAction } from './grid/shortcuts.js';
import { useAnnounceChanges } from './grid/announceChanges.js';
import { useScrollEvents, type ScrollEventHandlers, type ScrollPosition } from './grid/scrollEvents.js';
import { Toolbar, defaultToolbarItems, DEFAULT_STATUS_BAR_ITEMS, type StatusBarItem, type StatusBarKey } from './grid/Toolbar.js';
import { useFullScreen } from './grid/fullScreen.js';
import { useSideBar } from './grid/useSideBar.js';
import { IconOverridesContext } from './grid/icons.js';
import type { PanelApi, PanelProps } from './grid/panelTypes.js';

export type CobaltGridTheme =
  | 'obsidian'
  | 'alpine'
  | 'liquid-glass'
  | 'compact-terminal'
  | 'high-contrast'
  | 'midnight'
  | 'paper';

export type ExportFormat = 'csv' | 'xlsx' | 'json' | 'pdf';

/** Imperative handle passed to `onGridReady` and `apiRef`. Always reads live state. */
export interface CobaltGridApi<T = Record<string, unknown>> extends UseCobaltGridResult<T>, PanelApi {
  scrollToCell: (rowIndex: number, colIndex: number) => void;
  /** Scroll a row into view. `start` (default) puts it at the top; `nearest` moves the minimum distance. */
  scrollToRow: (rowIndex: number, align?: 'start' | 'nearest') => void;
  /** Where the sheet is scrolled to, in pixels of the sheet. Works in a scaled grid of very many rows. */
  getScrollPosition: () => ScrollPosition;
  /** Scrolls to a pixel position of the sheet. Leave out `top` or `left` to keep that axis. Clamped to the sheet. */
  scrollTo: (position: Partial<ScrollPosition>) => void;
  /** Fit columns to their content. Omit `colKeys` to fit every visible column. */
  autoSizeColumns: (colKeys?: string[], options?: AutoSizeOptions<T>) => void;
  /**
   * Puts the column layout back as the column definitions give it. Name `parts` to reset only
   * those. Resetting visibility also opens every collapsed group header. Sorting, filters and
   * grouping stay.
   */
  resetColumns: (parts?: ColumnResetPart[]) => void;
  /**
   * Fits the columns once. `'width'` scales the columns that can be resized to fill the grid.
   * `'content'` fits them to what they hold. Without `mode`, the grid's `fitColumns`, else `'width'`.
   * Columns the user resized are left alone.
   */
  fitColumns: (mode?: 'width' | 'content') => void;
  /**
   * Downloads the grid as a file. Resolves once the file has been handed to the browser. The second argument is
   * a file name, or `ExportOptions` to choose the rows and columns.
   */
  exportAs: (format: ExportFormat, filenameOrOptions?: string | ExportOptions) => Promise<void>;
  /** Opens the editor of a cell. False when the cell cannot be edited or `onCellEditStart` refused. */
  startEditing: (rowIndex: number, colIndex: number) => boolean;
  /**
   * Ends the open edit. With `cancel` the value is dropped, otherwise it is saved. False when the
   * edit stays open, as when `invalidEdits="block"` refused the value. True when none was open.
   */
  stopEditing: (cancel?: boolean) => boolean;
  /** The cell being edited, or null. In row editing it is the cell with focus. */
  getEditingCell: () => { rowIndex: number; colIndex: number; rowId: RowId; colKey: string } | null;
  /**
   * Opens a form for one record, with a field for each column. Saving writes the changed fields as one
   * undo step through `onBeforeCellChange`, `checkEdits` and the column validators, which always block
   * here. Fields that cannot be edited are shown and not changed.
   */
  editRecord: (rowId: RowId) => void;
  /**
   * Opens a form for a new record. It is checked in the same way, then added as one undo step. `defaults`
   * is what the record starts from. A grid of server-side rows needs a data source with `addRows`.
   */
  addRecord: (defaults?: Partial<T>) => void;
  /** Sets how large the sheet is drawn, from `0.5` to `2`. With a `zoom` prop it only fires `onZoomChange`. */
  setZoom: (zoom: number) => void;
  focus: () => void;
  /**
   * Opens the find bar and searches the text cells show, in every filtered row and visible column.
   * Needs `enableFind`. It resolves with the number of matching cells once the search ends. The
   * first match becomes the active cell. At most 10,000 matches are kept.
   */
  find: (text: string) => Promise<number>;
  /** Move to the next match, wrapping round. */
  findNext: () => void;
  /** Move to the previous match, wrapping round. */
  findPrevious: () => void;
  /** Close the find bar and clear the highlights. */
  closeFind: () => void;
  /**
   * Flashes cells for a while, by row id and column key. Cells that are not in view flash when
   * they are scrolled to, until the time is up. Unknown cells are ignored. At most 5000 cells a call.
   * Nothing is drawn when the user prefers reduced motion.
   */
  flashCells: (cells: FlashCellRef[], options?: FlashOptions) => void;
  /**
   * Adds a column worked out from an expression, such as `{price} * {qty}`. Resolves with
   * `{ ok: true }`, or `{ ok: false, problem }` when the key is taken, the expression cannot be read,
   * or it reads itself. Loads the expression reader on first use.
   */
  addCalculatedColumn: (column: CalculatedColumn) => Promise<AddCalculatedColumnResult>;
  /** Removes a column added by `addCalculatedColumn` or the form. Columns from the `columns` prop are not removed. */
  removeCalculatedColumn: (key: string) => void;
  /** The columns added by the user or `api.addCalculatedColumn`, and those in `defaultCalculatedColumns`. */
  getCalculatedColumns: () => CalculatedColumn[];
  /** The grid's `context` prop, as it is now. For callbacks that are given `api` but not `context`. */
  getContext: () => unknown;
  /**
   * Copies the selected rows to the clipboard as tab-separated text, in view order, with the visible
   * columns. Selected rows on other pages, and group rows, are left out. `onBeforeCopy` can stop it.
   * Resolves with true when the text reached the clipboard.
   */
  copySelectedRows: (options?: { headers?: boolean }) => Promise<boolean>;
  /**
   * The cell under a point on the screen, or `null` over the header, the scroll bars, a gap between rows or past
   * the last row. It works for any row on show, whether or not it is drawn.
   */
  getCellAtPoint: (clientX: number, clientY: number) => CellLocation | null;
  /**
   * The box of a cell on the screen, from a row id or a row index and a column key. It is `null` for a row or
   * column that is not shown. The box can lie outside the grid when the cell is scrolled out of sight.
   */
  getCellRect: (cell: { colKey: ColumnKey } & ({ rowId: RowId } | { rowIndex: number })) => DOMRect | null;
}

export interface ContextMenuParams<T = Record<string, unknown>> {
  row: GridRow<T> | undefined;
  column: ColumnDef<T> | undefined;
  rowIndex: number;
  colIndex: number;
  api: CobaltGridApi<T>;
}

/** What `onPivotDrillDown` is told about the cell whose records were asked for */
export interface PivotDrillParams<T = Record<string, unknown>> {
  /** The pivot row, which may be a subtotal or the grand total */
  row: GridRow<T>;
  /** The column the pivot made, or a row group column for the whole row */
  column: ColumnDef<T>;
  /** The records the cell was made from, in the order the pivot read them */
  records: GridRow<T>[];
  api: CobaltGridApi<T>;
}

/** What `columnMenuItems` is told about the column whose menu is opening */
export interface ColumnMenuParams<T = Record<string, unknown>> {
  column: ColumnDef<T>;
  colIndex: number;
  api: CobaltGridApi<T>;
}

/** The messages that sit over the rows */
/** What a `render` prop for a part of the grid receives */
export interface GridPartParams<T = Record<string, unknown>> {
  api: CobaltGridApi<T>;
  /** The part as the grid draws it. Return it to keep it, or wrap it. */
  defaultNode: React.ReactNode;
}

function replacePart<T>(render: ((params: GridPartParams<T>) => React.ReactNode) | undefined, api: CobaltGridApi<T>, defaultNode: React.ReactNode): React.ReactNode {
  return render ? render({ api, defaultNode }) : defaultNode;
}

export type OverlayKind = 'loading' | 'empty' | 'noMatches' | 'error';

export interface LoadingCellParams<T = Record<string, unknown>> {
  rowIndex: number;
  colIndex: number;
  column: ColumnDef<T>;
  /** The grid's `context` prop */
  context?: unknown;
}

export interface CobaltGridProps<T = Record<string, unknown>>
  extends Omit<GridOptions<T>, 'columns'>,
    CobaltGridControlledProps,
    PassThroughProps,
    CobaltGridEditingProps<T>,
    EditFlowOptions<T> {
  columns: CobaltGridColumn<T>[];
  /**
   * Settings every column starts from. A column's own settings, and those of its `type`, win over these.
   * Merged once per change, so an inline object is fine.
   */
  defaultColumn?: ColumnDefaults<CobaltGridColumn<T>>;
  /**
   * Named sets of column settings. A column picks them with `type: 'name'` or `type: ['a', 'b']`; a
   * later name wins over an earlier one, and the column's own settings win over all.
   */
  columnTypes?: ColumnTypes<CobaltGridColumn<T>>;
  /** An engine you own, such as a workbook sheet's. See `useCobaltGrid`. */
  engine?: UseCobaltGridOptions<T>['engine'];
  /** A formula sheet you own, such as a workbook sheet's. See `useCobaltGrid`. */
  formulaSheet?: UseCobaltGridOptions<T>['formulaSheet'];
  /** Wrap the formula provider, for example to reach other sheets */
  extendFormulaProvider?: UseCobaltGridOptions<T>['extendFormulaProvider'];
  /** A theme name, `'auto'`, or `{ light, dark }` to follow the system setting */
  theme?: CobaltGridThemeSetting;
  /**
   * A number of pixels, a CSS length, or `'auto'` to be as tall as the rows. An automatic height
   * stops at `maxHeight`, and without a number of pixels there it stops at 100 rows. Past that the
   * grid scrolls and draws only the rows in view. Default 540.
   */
  height?: number | string;
  /** The least height of the grid, in pixels or as a CSS length. Useful with `height="auto"`. */
  minHeight?: number | string;
  /** The most height of the grid, in pixels or as a CSS length. Useful with `height="auto"`. */
  maxHeight?: number | string;
  className?: string;
  /**
   * Layout direction. `rtl` mirrors the grid: column order, pinning, scrolling, keyboard movement and menus.
   * `auto` follows the `dir` attribute of the document. Default `ltr`.
   */
  dir?: GridDirectionProp;
  /** Inline style for the root; a good place for `--cg-*` variable overrides */
  style?: React.CSSProperties;
  showToolbar?: boolean;
  showFormulaBar?: boolean;
  showFloatingFilters?: boolean;
  showStatusBar?: boolean;
  /** Bar above the header where columns can be dropped to group rows */
  showGroupPanel?: boolean;
  enableContextMenu?: boolean;
  enableColumnMenu?: boolean;
  /** Adds a Total entry to the column menu, to choose the total a column shows on group rows and in totals rows */
  enableColumnTotals?: boolean;
  enableCharts?: boolean;
  enableRowSelection?: boolean;
  enableRowDrag?: boolean;
  enableFillHandle?: boolean;
  /** Ctrl or Cmd+F opens a find bar over the grid, and `api.find` works. It highlights matches and hides no rows. */
  enableFind?: boolean;
  /**
   * Tint the cells and header of the column under the pointer, with `--cg-col-hover`. It adds a
   * class to the DOM and does not draw any row again.
   */
  highlightHoveredColumn?: boolean;
  /** Row height in px. Defaults follow the theme (28 for compact-terminal, 36 otherwise). */
  rowHeight?: number;
  /** How large the sheet is drawn, from `0.5` to `2`. `1` is full size. Toolbars and menus keep their size. */
  zoom?: number;
  /** The zoom to start with, when you do not set `zoom`. Default `1`. */
  defaultZoom?: number;
  /** Lets the user zoom, with Ctrl and the mouse wheel and a slider in the status bar. Default `false`. */
  enableZoom?: boolean;
  /** Fired when the user or `api.setZoom` asks for another zoom */
  onZoomChange?: (zoom: number) => void;
  /** Replace the DOM measurer used by automatic row height. For tests, where there is no layout. */
  measureRow?: RowMeasurer<T>;
  autoMergeColumns?: string[];
  /** Show a loading overlay (for data you are fetching yourself) */
  loading?: boolean;
  localeText?: Partial<LocaleText>;
  /** Other users' active cells. Each gets an outline and a name label. Rows are matched by id. */
  remoteCursors?: RemoteCursor[];
  /** Extra controls rendered at the end of the toolbar */
  toolbarExtras?: React.ReactNode;
  renderCell?: (params: CellRendererParams<T>) => React.ReactNode;
  /** Draws the label of a group row, or of a tree parent that is a group, in place of the field, value and count. The chevron stays. Called once for the row, not per column. Use a column's `groupCellRenderer` for the aggregate cells. */
  groupRowRenderer?: (params: GroupRowRendererParams<T>) => React.ReactNode;
  renderDetailRow?: (row: GridRow<T>) => React.ReactNode;
  /** Append custom entries to the cell context menu */
  getContextMenuItems?: (params: ContextMenuParams<T>) => MenuEntry[];
  onGridReady?: (api: CobaltGridApi<T>) => void;
  apiRef?: React.MutableRefObject<CobaltGridApi<T> | null>;
  onCellValueChanged?: (changes: CellMutation[], source: string) => void;
  onRowClicked?: (row: GridRow<T>, rowIndex: number) => void;
  onRowDoubleClicked?: (row: GridRow<T>, rowIndex: number) => void;
  /** Fired after a row is dragged to a new position (`enableRowDrag`) */
  onRowMoved?: (movedRowId: RowId, targetRowId: RowId) => void;
  /**
   * Fired after rows are added, removed, moved or re-keyed, whatever caused it: the
   * engine API, a transaction or a row drag. Cell edits go to `onCellValueChanged`.
   */
  onRowsChanged?: (event: RowsChangedEvent<T>) => void;
  /**
   * Fired after a paste, with counts of cells applied, skipped and kept as text because a number or
   * date column could not read them. The grid also shows a short notice when any were skipped or kept.
   */
  onPasteResult?: (result: PasteResult) => void;
  /**
   * A class name for a row, from the row. It runs for body, group and pinned rows. A row is drawn
   * again only when the class it returns changes.
   */
  getRowClass?: (row: GridRow<T>) => string | undefined | null | false;
  /**
   * An inline style for a row, from the row. It runs for body, group and pinned rows. The grid keeps
   * the row's position, height and width. A row is drawn again only when the style's content changes.
   */
  getRowStyle?: (row: GridRow<T>) => React.CSSProperties | undefined | null;
  /** Select a row by clicking it. Shift selects a range and Ctrl or Cmd toggles, in multiple mode. No checkbox column is added. */
  selectRowOnClick?: boolean;
  /**
   * A column at the start edge that numbers the rows in view order, continuing across pages.
   * Click a number to select the row's cells, drag or Shift-click for more, and use the corner for all.
   * Pass `{ width }` to set the width. The numbers are not exported or copied.
   */
  rowNumbers?: RowNumbersOption;
  /**
   * Put `data-row-id` on each row and `data-col-key` on each cell, so tests can find them, with the
   * helpers `getGridRow`, `getGridCell`, `getGridCellText`, `getGridHeaderCell` and `getRenderedRowIds`.
   * Off by default. Read when a row is drawn.
   */
  testIds?: boolean;
  /** Runs before a copy reaches the clipboard, from the keyboard, the context menu or a clipboard event. Return `false` to stop it. */
  onBeforeCopy?: (params: CopyBeforeParams) => boolean | void;
  /** As `onBeforeCopy`, for a cut. Return `false` to stop the copy and the clearing. */
  onBeforeCut?: (params: CopyBeforeParams) => boolean | void;
  /**
   * Runs before a paste is applied. Return `false` to stop it, or a matrix of text to paste in place of
   * `rows`. A single value still fills a larger selection.
   */
  onBeforePaste?: (params: PasteBeforeParams) => boolean | string[][] | void;
  /** Runs before the Delete key or Clear cells blanks cells. Return `false` to stop it. */
  onBeforeDelete?: (params: DeleteBeforeParams) => boolean | void;
  /** Changes each cell as it is copied or cut. See `UseCobaltGridOptions`. */
  processCopyValue?: UseCobaltGridOptions<T>['processCopyValue'];
  /** Changes each cell's text as it is pasted. See `UseCobaltGridOptions`. */
  processPasteValue?: UseCobaltGridOptions<T>['processPasteValue'];
  /** Let a paste past the last row add rows. See `UseCobaltGridOptions`. */
  pasteAddsRows?: UseCobaltGridOptions<T>['pasteAddsRows'];
  /** Your own fill rule. See `UseCobaltGridOptions`. */
  fillOperation?: UseCobaltGridOptions<T>['fillOperation'];
}

// Declared apart so these props do not touch the list above
export interface CobaltGridProps<T = Record<string, unknown>> extends GridEventHandlers<T>, ColumnEventHandlers, ScrollEventHandlers, PanelProps<T>, FilterGroupEventHandlers {
  /** Change or switch off the grid's own keys, such as undo, find and the cell menu. See `KeyboardShortcuts`. */
  keyboardShortcuts?: KeyboardShortcuts;
  /**
   * Runs before the user sorts, filters, moves, resizes, pins or hides a column, or drags a row. Return `false`
   * to stop it. Calls made through the API are not asked.
   */
  onBeforeAction?: (params: BeforeActionParams) => boolean | void;
  /**
   * Enter on a cell that holds a link, button or input drawn by `renderCell` moves focus to the first one,
   * and Escape in it gives focus back to the grid. A cell you can edit still opens its editor.
   */
  focusCellControls?: boolean;
  /** Decide where an arrow key, Home, End, Page Up, Page Down or Tab moves. Return a cell, or `false` to stay. */
  navigateToNextCell?: (params: NavigateParams<T>) => NavigateResult;
  /** Change the cell menu. Gets the built-in entries, each with a `key`, and returns the whole list. */
  contextMenuItems?: (params: ContextMenuParams<T>, defaults: MenuEntry[]) => MenuEntry[];
  /** Change the general tab of the column menu. Gets the built-in entries and returns the whole list. */
  columnMenuItems?: (params: ColumnMenuParams<T>, defaults: MenuEntry[]) => MenuEntry[];
  /** Replace what shows over the rows. Gets the built-in content, and may return it unchanged. Return `null` to show nothing. */
  renderOverlay?: (kind: OverlayKind, defaultNode: React.ReactNode) => React.ReactNode;
  /** Replace the grey bar shown in a cell while its row loads from the server */
  renderLoadingCell?: (params: LoadingCellParams<T>) => React.ReactNode;
  /** The sizes in the page size list. `'all'` puts every row on one page. */
  pageSizes?: PageSizeOption[];
  /** Pick the page size from the rows that fit in the grid, and keep it up to date as the grid is resized */
  autoPageSize?: boolean;
  /** Show numbered page buttons, with gaps, in place of "Page x of y" */
  pageButtons?: boolean;
  /**
   * Copy as a JSON array of records keyed by column key, and paste a JSON array of records. Text
   * that is not one still pastes as a table. The paste fills the run of columns from the active one
   * whose keys the records have.
   */
  clipboardJson?: boolean;
  /** Replace the pager in the status bar */
  renderPager?: (params: PagerParams) => React.ReactNode;
  /** Plugins for this grid, each with an optional pipeline hook and state listener. See `CobaltGridPlugin`. */
  plugins?: readonly CobaltGridPlugin<T>[];
  /** Replace the toolbar. Gets the grid's own toolbar as `defaultNode`. Return `null` to show nothing. */
  renderToolbar?: (params: GridPartParams<T>) => React.ReactNode;
  /** Replace the formula bar, which shows only with `showFormulaBar`. */
  renderFormulaBar?: (params: GridPartParams<T>) => React.ReactNode;
  /** Replace the status bar, which shows only with `showStatusBar`. `renderPager` is the finer choice. */
  renderStatusBar?: (params: GridPartParams<T>) => React.ReactNode;
  /** In a server-side grid, make every export fetch all the rows from the server first. See `ExportOptions.allFromServer`. */
  exportAllFromServer?: boolean;
  /** Called before an export writes its file, with the rows and columns it will hold. Return `false` to cancel it. */
  onBeforeExport?: (params: ExportEventParams) => boolean | void;
  /** Called after an export has written its file. */
  onAfterExport?: (params: ExportEventParams) => void;
  /** Show a toolbar button that switches between the pivot and the normal view. It shows once the pivot has a value column. */
  enablePivotSwitch?: boolean;
  /** Adds "Show records" to the menu of a pivot cell. Gets the records the cell was made from. */
  onPivotDrillDown?: (params: PivotDrillParams<T>) => void;
}

// Notes, merged cells and conditional formats
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface CobaltGridProps<T = Record<string, unknown>> extends SheetToolProps<T> {}

// Declared apart so these props do not touch the lists above
export interface CobaltGridProps<T = Record<string, unknown>> {
  /**
   * Your own data, given back as `context` to the renderers, editors, footers and loading cells, and by
   * `api.getContext()` to every callback that gets `api`. The grid never reads it and never draws again because of it.
   */
  context?: unknown;
  /**
   * Gives a data type to each column that has none, from its first 200 rows: all booleans, all
   * numbers, all dates, all arrays of text, all objects. Mixed columns stay text. Pass an object to
   * set `sample` or your own `infer` rule. It reads the `rows` prop, once per column, when rows
   * with values arrive. Off by default.
   */
  inferColumnTypes?: boolean | InferTypesOptions<T>;
  /** Adds a toolbar button that opens a form to add a column from an expression. Needs `showToolbar`. */
  enableCalculatedColumns?: boolean;
  /** The calculated columns to start with. Not read again. See `onCalculatedColumnsChange`. */
  defaultCalculatedColumns?: CalculatedColumn[];
  /** Fired with the whole list after the user or `api.addCalculatedColumn` adds a column, or one is removed. Keep it to restore the columns later. */
  onCalculatedColumnsChange?: (columns: CalculatedColumn[]) => void;
  /**
   * A header click selects the cells of the column. Shift selects the columns from the active cell's,
   * Ctrl or Cmd adds one, and Ctrl+Space selects the active cell's column. A header click then no
   * longer sorts. Sort with Enter on a header, or from the column menu.
   */
  selectColumnOnHeaderClick?: boolean;
  /**
   * The height of the column name row in pixels. Without it the theme's `--cg-header-height`.
   * `'auto'` grows the row to fit columns with `wrapHeader` or a vertical `headerOrientation`, and never below the theme's height.
   */
  headerHeight?: number | 'auto';
  /** The height of each row of group headers in pixels. Default 28. */
  groupHeaderHeight?: number;
  /** The height of the floating filter row in pixels. Default 32. */
  floatingFilterHeight?: number;
  /**
   * How the column menu, a double click on a resize handle, `fitColumns="content"` and `api.autoSizeColumns`
   * fit columns to content. See `AutoSizeOptions`.
   */
  autoSizeOptions?: AutoSizeOptions<T>;
  /**
   * Drag a column header to the start or end edge of the grid and drop it to pin it there. A pinned
   * column dropped on an unpinned one is unpinned. Columns with `lockPinned` or `pinnable: false` are left alone.
   * Mouse and pen only. The column menu does the same from the keyboard.
   */
  dragToPin?: boolean;
  /** Drag a column header out of the grid and drop it to hide it. Mouse and pen only. The column menu does the same from the keyboard. */
  dragToHide?: boolean;
}

// Row drag and row resize props are declared in `grid/rowDrag.ts` and `grid/rowResize.ts`
export interface CobaltGridProps<T = Record<string, unknown>> extends CobaltGridRowDragProps<T>, CobaltGridRowResizeProps, CobaltGridDensityProps, CobaltGridRowPinningProps, CobaltGridDetailRowProps {
  /** Rows this returns `true` for are drawn by `renderFullWidthRow` as one panel across the grid, in place of their cells. They stay in the data. */
  isFullWidthRow?: (row: GridRow<T>) => boolean;
  /** Draws a full-width row. Needs `isFullWidthRow`. */
  renderFullWidthRow?: (params: { row: GridRow<T>; rowIndex: number }) => React.ReactNode;
  /** Columns drawn beyond the visible ones, each side. Defaults to 2. `'all'` draws every column, so keep it for few columns. */
  columnOverscan?: number | 'all';
  /** `true` stripes every other row, even in a theme that has no stripe. `false` takes the stripes away. Unset keeps the theme's. */
  stripedRows?: boolean;
  /** `false` hides the line under each row. Defaults to `true`. */
  showRowLines?: boolean;
  /** `false` hides the lines between columns, in the header and the body. Defaults to `true`. */
  showColumnLines?: boolean;
}

const THEME_ROW_HEIGHT: Partial<Record<CobaltGridTheme, number>> = { 'compact-terminal': 28 };
const MAX_STATS_CELLS = 250_000;
const MAX_VIEWPORT_PX = 8192;

/** An XLSX export with more rows than this is written in chunks, when it asks for nothing the chunked writer leaves out. */
const STREAM_XLSX_ROWS = 50_000;
/** True when `options` asks for something that only the one-piece XLSX writer honours. */
function needsOnePieceXlsx(options: ExportOptions): boolean {
  const on = (v: unknown) => v === true || typeof v === 'function';
  const some = (v: unknown) => Array.isArray(v) && v.length > 0;
  return (
    on(options.mergeCells) ||
    on(options.hyperlinks) ||
    on(options.images) ||
    on(options.groupHeaders) ||
    on(options.columnOutline) ||
    (typeof options.freezeColumns === 'number' && options.freezeColumns > 0) ||
    some(options.prependRows) ||
    some(options.appendRows)
  );
}

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function isFormField(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || tag === 'BUTTON' || target.isContentEditable;
}

/** A table as Markdown. The writer loads with the text part, which the export menu asks for when it opens. */
function markdownOf<T>(rows: GridRow<T>[], columns: ColumnDef<T>[]): Promise<string> {
  return textPart.load().then((m) => m.exportToMarkdown(rows, columns));
}

/** The CSV and JSON writers, once `textPart` has loaded */
function texts() {
  return textPart.get() as NonNullable<ReturnType<typeof textPart.get>>;
}

/** The Excel and PDF writers, once `exportPart` has loaded */
function writers() {
  return exportPart.get() as NonNullable<ReturnType<typeof exportPart.get>>;
}

/** Root classes for the stripe and line switches. Nothing is added while a prop is unset. */
function lineClasses(p: { stripedRows?: boolean; showRowLines?: boolean; showColumnLines?: boolean }): string {
  return `${p.stripedRows === true ? ' cg-stripes' : p.stripedRows === false ? ' cg-no-stripes' : ''}${p.showRowLines === false ? ' cg-no-row-lines' : ''}${p.showColumnLines === false ? ' cg-no-column-lines' : ''}`;
}

const densityKey = (d: 'compact' | 'standard' | 'comfortable') =>
  d === 'compact' ? 'densityCompact' : d === 'comfortable' ? 'densityComfortable' : 'densityStandard';

function holdsFormula<T>(state: GridState<T>): boolean {
  return state.processedRows.some(
    (row) =>
      row?.data != null &&
      state.visibleColumns.some((col) => {
        const v = row.formulas?.[col.key] ?? getCellValue(row, col);
        return typeof v === 'string' && v.startsWith('=');
      })
  );
}

const loadStatus = (): LazyStatus => 'idle';

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

type PopoverState<T> =
  | { kind: 'column'; x: number; y: number; column: ColumnDef<T>; tab: 'general' | 'filter' }
  | { kind: 'context'; x: number; y: number; rowIndex: number; colIndex: number }
  | { kind: 'export'; x: number; y: number; opener?: HTMLElement }
  | { kind: 'columns'; x: number; y: number; opener?: HTMLElement }
  | { kind: 'calc'; x: number; y: number; opener?: HTMLElement }
  | { kind: 'actions'; x: number; y: number; items: MenuEntry[]; opener: HTMLElement }
  | null;

export function CobaltGrid<T = Record<string, unknown>>(props: CobaltGridProps<T>) {
  const {
    theme = 'obsidian',
    height = 540,
    className = '',
    dir: dirProp = 'ltr',
    style,
    showToolbar = true,
    showFormulaBar = false,
    showFloatingFilters = false,
    showStatusBar = true,
    showGroupPanel = false,
    enableContextMenu = true,
    enableColumnMenu = true,
    enableColumnTotals = false,
    enableCharts = true,
    enableRowSelection = false,
    enableRowDrag = false,
    enableFillHandle = true,
    clipboardJson,
    enableFind = false,
    highlightHoveredColumn = false,
    rowHeight,
    zoom: zoomProp,
    defaultZoom = 1,
    enableZoom = false,
    onZoomChange,
    measureRow,
    autoMergeColumns,
    loading = false,
    localeText,
    remoteCursors,
    toolbarExtras,
    renderToolbar,
    renderFormulaBar,
    renderStatusBar,
    renderCell,
    groupRowRenderer,
    renderDetailRow,
    getContextMenuItems,
    onGridReady,
    apiRef,
    onCellValueChanged,
    onRowClicked,
    onRowDoubleClicked,
    onRowMoved,
    onRowsChanged,
    onPasteResult,
    minHeight,
    maxHeight,
    getRowClass,
    getRowStyle,
    selectRowOnClick = false,
    rowNumbers,
    testIds,
    contextMenuItems,
    columnMenuItems,
    renderOverlay,
    renderLoadingCell,
    pageSizes,
    autoPageSize,
    pageButtons,
    renderPager,
    enablePivotSwitch = false,
    onPivotDrillDown,
    defaultColumn,
    columnTypes,
    onBodyScroll,
    onViewportChanged,
    onFirstDataRendered,
    keyboardShortcuts,
    navigateToNextCell,
    onBeforeAction,
    focusCellControls = false,
    exportAllFromServer,
    icons,
    toolbarItems,
    statusBarItems,
    tooltips,
    persistState,
    enableFullScreen = false,
    onFullScreenChange,
    sideBar,
    context,
    inferColumnTypes,
    enableCalculatedColumns,
    defaultCalculatedColumns,
    onCalculatedColumnsChange,
    selectColumnOnHeaderClick = false,
    headerHeight,
    groupHeaderHeight,
    floatingFilterHeight,
    autoSizeOptions,
    dragToPin = false,
    dragToHide = false,
    ...restProps
  } = props;
  const { options: gridOptions, root: rootAttrs, grid: gridAttrs } = splitPassThrough(restProps);
  const rootProps = props.rootProps;
  const inferredColumns = useInferredColumns(
    useResolvedColumns(gridOptions.columns, defaultColumn, columnTypes),
    gridOptions.rows,
    inferColumnTypes
  );
  const calculated = useCalculatedColumns<T, CobaltGridColumn<T>>(inferredColumns, { initial: defaultCalculatedColumns, onChange: onCalculatedColumnsChange });
  const resolvedColumns = calculated.columns;

  const resolvedTheme = useResolvedTheme(theme);
  const densityState = useDensity(props);
  const effectiveRowHeight = densityRowHeight(
    rowHeight ?? gridOptions.defaultRowHeight ?? THEME_ROW_HEIGHT[resolvedTheme] ?? 36,
    densityState.density
  );

  const t = useMemo(() => createTranslator(localeText), [localeText]);
  const groupLabels = useMemo(() => {
    return {
      blank: t('groupBlank'),
      all: t('pivotAll'),
      total: (name: string) => t('pivotTotal', { name }),
      grandTotal: t('pivotGrandTotal'),
    };
  }, [t]);

  const announceChangesRef = useRef<((changes: CellMutation[], source: string) => void) | null>(null);
  const hook = useCobaltGrid<T>({
    ...(gridOptions as GridOptions<T>),
    columns: resolvedColumns,
    labels: groupLabels,
    defaultRowHeight: effectiveRowHeight,
    onCellValueChanged: (changes, source) => {
      announceChangesRef.current?.(changes, source);
      onCellValueChanged?.(changes, source);
    },
    onRowsChanged,
    unreadableMessage: (col) => t(unreadableKey(col)),
  });
  const {
    engine,
    state,
    getEvaluatedValue,
    getRawFormulaOrValue,
    prepareRowsForExport,
    valuesForExport,
    commitCellEdit,
    commitCellEdits,
    applySmartFill,
    copyRangeToTSV,
    pasteMatrixAt,
    clearRanges,
    insertRow,
    deleteRows,
    undo,
    redo,
    formulaSeen,
    rowDataTick,
  } = hook;

  useControlledGridState(engine, props);
  const columnEvents = useColumnEvents(engine, props);
  const filterGroupEvents = useFilterGroupEvents(engine, props);

  const direction = useDirection(dirProp);
  const rtl = direction === 'rtl';
  const gridId = useId();
  const remoteByRow = useRemoteCursors(remoteCursors);
  // The outline, labels and announcements are a part that loads when the grid is first given cursors
  const cursorsFromEmpty = useRef(!remoteCursors?.length);
  if (remoteCursors?.length) remoteCursorsPart.request();
  useSyncExternalStore(remoteCursorsPart.subscribe, remoteCursorsPart.status, loadStatus);
  const RemoteCursorAnnouncer = remoteCursorsPart.get()?.RemoteCursorAnnouncer;
  const themeClass = themeClassFor(theme);

  const rootRef = useRef<HTMLDivElement | null>(null);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const headerRef = useRef<HTMLDivElement | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const [scroll, setScroll] = useState({ top: 0, left: 0 });
  const [viewport, setViewport] = useState({ width: 960, height: 420 });
  const [chrome, setChrome] = useState({ header: 40, bottom: 0 });
  const [popover, setPopover] = useState<PopoverState<T>>(null);
  useEffect(() => {
    if (popover?.kind === 'export') textPart.request();
  }, [popover?.kind]);
  const [chartState, setChartState] = useState<{ open: boolean; type: ChartType }>({ open: false, type: 'bar' });
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  useGroupShowStart(engine, resolvedColumns, collapsedGroups);
  const [dragOverRowId, setDragOverRowId] = useState<RowId | null>(null);
  const [groupPanelOver, setGroupPanelOver] = useState(false);
  const [formulaBarValue, setFormulaBarValue] = useState('');
  const [searchText, setSearchText] = useState(state.quickSearch);
  const [announcement, setAnnouncement] = useState('');
  const notice = useNotice();
  const showNoticeText = notice.show;
  const dismissNotice = notice.dismiss;
  const noticeCount = useRef(0);
  // Shows the notice and says it aloud. The mark makes the same text announce again.
  const showNotice = useCallback((text: string, action?: NoticeAction) => {
    showNoticeText(text, action);
    noticeCount.current++;
    setAnnouncement(text + (noticeCount.current % 2 ? '' : '\u200b'));
  }, [showNoticeText]);

  const stateRef = useRef(state);
  stateRef.current = state;
  announceChangesRef.current = useAnnounceChanges<T>({
    say: setAnnouncement,
    t,
    columns: () => stateRef.current.columns,
    ranges: state.selectionRanges,
  });

  const sheet = useSheetTools<T>({
    props,
    stateRef,
    t,
    gridId,
    rtl,
    fallbackAnchor: () => rootRef.current?.getBoundingClientRect(),
  });

  // ---------- Parts that load when first used ----------
  useSyncExternalStore(menusPart.subscribe, menusPart.status, loadStatus);
  useSyncExternalStore(chartPart.subscribe, chartPart.status, loadStatus);
  const menus = menusPart.get();
  const IntegratedChart = chartPart.get()?.IntegratedChart;
  // Touch input has loaded by the time `touch` is true, and brings the handles with it
  const TouchHandles = touchPart.get()?.TouchHandles;
  const formulaStatus = hook.formulaStatus;
  // Menus are fetched once the page is quiet, so the first one opens at once. The hook has already asked for the fill part.
  useEffect(() => {
    if (menusPart.status() !== 'idle') return;
    if (typeof requestIdleCallback === 'function') {
      const id = requestIdleCallback(() => menusPart.request(), { timeout: 3000 });
      return () => cancelIdleCallback(id);
    }
    const id = setTimeout(() => menusPart.request(), 500);
    return () => clearTimeout(id);
  }, []);
  const tRef = useRef(t);
  tRef.current = t;
  const menuOpen = popover !== null;
  useEffect(() => {
    if (!menuOpen || menusPart.get()) return;
    menusPart.load().catch(() => {
      setPopover(null);
      showNotice(tRef.current('loadFailed'));
    });
  }, [menuOpen, showNotice]);
  const chartOpen = chartState.open;
  useEffect(() => {
    if (!chartOpen || chartPart.get()) return;
    chartPart.load().catch(() => {
      setChartState((c) => ({ ...c, open: false }));
      showNotice(tRef.current('loadFailed'));
    });
  }, [chartOpen, showNotice]);
  const formulaFailed = formulaStatus === 'failed' && formulaSeen.current;
  useEffect(() => {
    if (!formulaFailed) return;
    showNotice(tRef.current('loadFailed'), {
      label: tRef.current('retry'),
      run: () => void formulasPart.load().catch(() => undefined),
    });
  }, [formulaFailed, showNotice]);

  // ---------- Row height follows theme / prop changes ----------
  useEffect(() => {
    engine.setDefaultRowHeight(effectiveRowHeight);
  }, [engine, effectiveRowHeight]);

  // ---------- Zoom ----------
  const [ownZoom, setOwnZoom] = useState(() => clampZoom(defaultZoom));
  const zoom = zoomProp === undefined ? ownZoom : clampZoom(zoomProp);
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  const zoomPropRef = useRef(zoomProp);
  zoomPropRef.current = zoomProp;
  const onZoomChangeRef = useRef(onZoomChange);
  onZoomChangeRef.current = onZoomChange;
  const setZoom = useCallback((value: number) => {
    const next = clampZoom(value);
    if (next === zoomRef.current) return;
    if (zoomPropRef.current === undefined) {
      // The wheel can turn again before the grid draws
      zoomRef.current = next;
      setOwnZoom(next);
    }
    onZoomChangeRef.current?.(next);
  }, []);
  useEffect(() => {
    const el = viewportRef.current;
    if (!el || !enableZoom) return;
    // React's own wheel listener is passive, so it could not stop the browser zooming the page
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      setZoom(wheelZoom(zoomRef.current, e));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [enableZoom, setZoom]);

  const hasFooters = state.visibleColumns.some((c) => c.footer !== undefined && c.footer !== null);

  // ---------- Measure viewport and sticky chrome ----------
  useIsomorphicLayoutEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const measure = () => {
      // Capped so a grid with no height limit (for example, a missing stylesheet)
      // can never try to render every row at once.
      const width = Math.min(el.clientWidth || 960, MAX_VIEWPORT_PX);
      const heightPx = Math.min(el.clientHeight || 420, MAX_VIEWPORT_PX);
      setViewport((prev) => (prev.width === width && prev.height === heightPx ? prev : { width, height: heightPx }));
      const header = headerRef.current?.offsetHeight ?? 40;
      const bottom = bottomRef.current?.offsetHeight ?? 0;
      setChrome((prev) => (prev.header === header && prev.bottom === bottom ? prev : { header, bottom }));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    if (headerRef.current) ro.observe(headerRef.current);
    if (bottomRef.current) ro.observe(bottomRef.current);
    return () => ro.disconnect();
    // The boolean is the intended trigger, so the expression stays inline.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.pinnedBottomRows.length > 0, hasFooters]);

  // ---------- Layout ----------
  const defaultColW = gridOptions.defaultColumnWidth ?? 150;
  const rowNums = useMemo(
    () => (rowNumbers ? buildRowNumber({ visibleRows: state.visibleRows, processedRows: state.processedRows, pagination: state.pagination }) : null),
    [rowNumbers, state.visibleRows, state.processedRows, state.pagination]
  );
  const rowNumberWidth = rowNumberColumnWidth(rowNumbers, rowNums?.last ?? 0);
  const selectsRows = enableRowSelection || selectRowOnClick;
  const layout = useMemo(
    () => computeColumnLayout(state, defaultColW, enableRowDrag, enableRowSelection, rowNumberWidth, selectsRows),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [state.visibleColumns, state.resolvedWidths, state.columnWidths, state.pinnedColumns, defaultColW, enableRowDrag, enableRowSelection, rowNumberWidth, selectsRows]
  );

  useEffect(() => {
    engine.setViewportWidth(viewport.width - layout.leading);
  }, [engine, viewport.width, layout.leading]);

  const { applyMerges: applySheetMerges, merges: sheetMerges } = sheet;
  const spanMap = useMemo(() => {
    const merge = autoMergeColumns && autoMergeColumns.length > 0 ? autoMergeColumns : null;
    const hasSpanDefs = state.visibleColumns.some((c) => c.colSpan || c.rowSpan);
    if (!merge && !hasSpanDefs && sheetMerges.length === 0) return null;
    const rows = state.serverSide.enabled ? [] : state.visibleRows;
    const base = resolveCellSpans(rows, state.visibleColumns);
    applySheetMerges(base, rows, state.visibleColumns);
    if (merge) {
      const auto = computeAutoMergeSpans(rows, state.visibleColumns, merge);
      for (const [k, v] of auto.entries()) {
        if (!base.has(k)) base.set(k, { colSpan: 1, rowSpan: v.rowSpan, covered: v.covered });
      }
    }
    return base;
  }, [autoMergeColumns, state.visibleRows, state.visibleColumns, state.serverSide.enabled, sheetMerges, applySheetMerges]);

  const [colStart, colEnd] = useMemo(
    () =>
      spanMap
        ? [layout.leftCount, layout.centerEnd]
        : computeCenterColumnRange(layout, scroll.left, viewport.width, props.columnOverscan === 'all' ? Infinity : props.columnOverscan),
    [layout, scroll.left, viewport.width, spanMap, props.columnOverscan]
  );

  // ---------- Vertical virtualization (with scaling for very tall grids) ----------
  const virtualizer = engine.getVirtualizer();
  const bodyViewHeight = Math.max(0, viewport.height - chrome.header - chrome.bottom);
  const rowCount = state.visibleRows.length;
  const bodyHeightRef = useRef(0);
  bodyHeightRef.current = bodyViewHeight;
  usePagerSize(engine, state, autoPageSize, bodyViewHeight, effectiveRowHeight);
  const autoRowHeight = useAutoRowHeight<T>({
    engine,
    rows: state.visibleRows,
    columns: layout.columns,
    widths: layout.widths,
    gridAutoHeight: gridOptions.autoHeight ?? false,
    defaultRowHeight: effectiveRowHeight,
    viewportRef,
    measure: measureRow,
    maxCanvas: maxCanvasHeight(zoom),
    getBodyHeight: () => bodyHeightRef.current,
    onScrollTop: (top) => setScroll((prev) => (prev.top === top ? prev : { ...prev, top })),
  });
  useRowOptions<T>({
    engine,
    viewportRef,
    getRowHeight: gridOptions.getRowHeight,
    rowSpacing: gridOptions.rowSpacing,
    selectionMode: gridOptions.selectionMode,
    isRowSelectable: gridOptions.isRowSelectable,
    selectAllScope: gridOptions.selectAllScope,
    groupSelectsChildren: gridOptions.groupSelectsChildren,
    maxCanvas: maxCanvasHeight(zoom),
    getBodyHeight: () => bodyHeightRef.current,
    onScrollTop: (top) => setScroll((prev) => (prev.top === top ? prev : { ...prev, top })),
  });
  const rowResize = useRowResize<T>({
    engine,
    stateRef,
    props,
    setAnnouncement,
    announce: (h) => (h === null ? t('announceRowHeightCleared') : t('announceRowHeight', { n: h })),
  });

  useRowPinning(engine, props);
  useRowOverscan(engine, props.rowOverscan);
  const overscan = engine.getRowOverscan();
  const detailRows = useDetailRows(engine, props);
  const rowGap = engine.getRowSpacing();
  const rowHeightFn = engine.getRowHeightFn();
  const totalRowsHeight = useMemo(
    () => (rowCount === 0 ? 0 : virtualizer.getRowOffset(rowCount - 1) + virtualizer.getRowHeight(rowCount - 1)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [virtualizer, rowCount, state.visibleRows, effectiveRowHeight, autoRowHeight.version, rowResize.version, rowGap, rowHeightFn]
  );
  const autoHeightStyle = useAutoGridHeight({
    auto: height === 'auto',
    maxHeight,
    rowCount,
    rowHeight: effectiveRowHeight + rowGap,
    totalRowsHeight,
    capRowsHeight: rowCount === 0 ? 0 : virtualizer.getRowOffset(Math.min(rowCount, AUTO_HEIGHT_MAX_ROWS) - 1) + virtualizer.getRowHeight(Math.min(rowCount, AUTO_HEIGHT_MAX_ROWS) - 1),
    header: chrome.header,
    bottom: chrome.bottom,
    zoom,
    viewportRef,
  });
  const maxCanvas = maxCanvasHeight(zoom);
  const scaled = totalRowsHeight > maxCanvas;
  const canvasHeight = scaled ? maxCanvas : totalRowsHeight;
  const maxScrollTop = Math.max(1, canvasHeight - bodyViewHeight);
  const scaleRatio = scaled ? (totalRowsHeight - bodyViewHeight) / maxScrollTop : 1;
  const virtualTop = scaled ? Math.min(scroll.top, maxScrollTop) * scaleRatio : scroll.top;
  const rebase = scaled ? Math.floor(virtualTop / SCALE_REBASE_STEP) * SCALE_REBASE_STEP : 0;
  const canvasShift = scaled ? rebase - virtualTop + Math.min(scroll.top, maxScrollTop) : 0;

  const rowRange = useMemo(
    () => virtualizer.computeViewport(virtualTop, 0, bodyViewHeight || 1, viewport.width).rowRange,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [virtualizer, virtualTop, bodyViewHeight, viewport.width, state.visibleRows, effectiveRowHeight, autoRowHeight.version, rowResize.version, rowGap, rowHeightFn, overscan]
  );
  autoRowHeight.windowKeyRef.current = `${rowRange.startIndex}-${rowRange.endIndex}-${rebase}`;

  useScrollAnchor(viewportRef, virtualizer, state, scaled);
  // Grouping, tree, pivot or master-detail still loading its code: no rows to show yet, and a loading overlay
  const partsLoading = engine.isLoadingParts();
  useScrollEvents<T>({
    virtualizer,
    layout,
    top: virtualTop,
    left: scroll.left,
    bodyHeight: bodyViewHeight,
    viewportWidth: viewport.width,
    rowCount,
    loading: loading || (state.serverSide.enabled && state.serverSide.initialLoad) || partsLoading,
    onBodyScroll,
    onViewportChanged,
    onFirstDataRendered,
  });

  const scaleRef = useRef({ scaled, scaleRatio, bodyViewHeight, virtualTop });
  scaleRef.current = { scaled, scaleRatio, bodyViewHeight, virtualTop };
  const layoutRef = useRef(layout);
  layoutRef.current = layout;
  const autoHeaderHeight = useAutoHeaderHeight(headerHeight === 'auto', headerRef, layout.columns as CobaltGridColumn<T>[], layout.widths);
  const chromeRef = useRef(chrome);
  chromeRef.current = chrome;

  // Zooming can change how the scroll bar maps onto the rows, so the rows are put back where they were
  const lastVirtualTop = useRef(0);
  const zoomSeen = useRef(zoom);
  useIsomorphicLayoutEffect(() => {
    const el = viewportRef.current;
    if (el && zoomSeen.current !== zoom) {
      zoomSeen.current = zoom;
      // The window on the rows has changed size too, and has not been measured yet
      const body = Math.max(0, el.clientHeight - chrome.header - chrome.bottom);
      el.scrollTop = scaled ? (lastVirtualTop.current * (canvasHeight - body)) / (totalRowsHeight - body) : lastVirtualTop.current;
      const top = el.scrollTop;
      setScroll((prev) => (prev.top === top ? prev : { ...prev, top }));
    } else {
      lastVirtualTop.current = virtualTop;
    }
  }, [zoom, chrome.header, chrome.bottom, scaled, canvasHeight, totalRowsHeight, virtualTop]);

  // Server-side: request the blocks under the viewport (debounced while flinging)
  const serverSide = state.serverSide.enabled;
  useEffect(() => {
    if (!serverSide) return;
    const handle = setTimeout(
      () => engine.ensureRowsLoaded(rowRange.startIndex, Math.max(rowRange.startIndex, rowRange.endIndex)),
      50
    );
    return () => clearTimeout(handle);
  }, [engine, serverSide, rowRange.startIndex, rowRange.endIndex, state.sortModel, state.filters, state.compoundFilter, state.quickSearch]);

  // ---------- Scroll ----------
  const scrollFrame = useRef(0);
  const onScroll = useCallback((e: React.UIEvent<HTMLDivElement>) => {
    const el = e.currentTarget;
    if (scrollFrame.current) return;
    scrollFrame.current = requestAnimationFrame(() => {
      scrollFrame.current = 0;
      const left = toLogicalScrollLeft(el.scrollLeft, rtl, el);
      setScroll((prev) => (prev.top === el.scrollTop && prev.left === left ? prev : { top: el.scrollTop, left }));
    });
  }, [rtl]);
  useEffect(() => () => cancelAnimationFrame(scrollFrame.current), []);

  const scrollToCell = useCallback(
    (rowIndex: number, colIndex: number) => {
      const el = viewportRef.current;
      if (!el) return;
      const virt = engine.getVirtualizer();
      const s = scaleRef.current;
      const lay = layoutRef.current;
      const count = stateRef.current.visibleRows.length;
      if (rowIndex >= 0 && rowIndex < count) {
        const offset = virt.getRowOffset(rowIndex);
        const size = virt.getRowHeight(rowIndex);
        const currentTop = s.scaled ? s.virtualTop : el.scrollTop;
        let target: number | null = null;
        if (offset < currentTop) target = offset;
        else if (offset + size > currentTop + s.bodyViewHeight) target = offset + size - s.bodyViewHeight;
        if (target !== null) el.scrollTop = s.scaled ? target / s.scaleRatio : target;
      }
      if (colIndex >= lay.leftCount && colIndex < lay.centerEnd) {
        const x0 = lay.centerOffsets[colIndex];
        const x1 = x0 + lay.widths[colIndex];
        const visible = Math.max(0, el.clientWidth - lay.leading - lay.leftWidth - lay.rightWidth);
        const current = toLogicalScrollLeft(el.scrollLeft, rtl, el);
        const next = scrollOffsetToReveal(x0, x1, current, visible);
        if (next !== null) el.scrollLeft = toNativeScrollLeft(next, rtl, el);
      }
    },
    [engine, rtl]
  );

  const focusGrid = useCallback(() => {
    viewportRef.current?.focus({ preventScroll: true });
  }, []);

  // ---------- Selection helpers ----------
  const ranges = state.selectionRanges;
  const currentRange = ranges.length > 0 ? ranges[ranges.length - 1] : null;
  const rects = useMemo(() => ranges.map(normalizeRect), [ranges]);
  const currentRect = currentRange ? normalizeRect(currentRange) : null;

  const selectCell = useCallback(
    (rowIndex: number, colIndex: number, mode: 'replace' | 'extend' | 'add' = 'replace') => {
      const s = stateRef.current;
      const rCount = s.visibleRows.length;
      const cCount = s.visibleColumns.length;
      if (rCount === 0 || cCount === 0) return;
      const r = Math.max(0, Math.min(rCount - 1, rowIndex));
      const c = Math.max(0, Math.min(cCount - 1, colIndex));
      const addr: CellAddress = { rowIndex: r, colIndex: c, rowId: s.visibleRows[r]?.id, colKey: s.visibleColumns[c]?.key };
      if (mode === 'extend' && s.activeCell) {
        const prior = s.selectionRanges.slice(0, -1);
        engine.setSelectionRanges([...prior, { start: s.activeCell, end: addr }]);
      } else if (mode === 'add') {
        const prior = s.selectionRanges;
        engine.batch(() => {
          engine.setActiveCell(addr);
          engine.setSelectionRanges([...prior, { start: addr, end: addr }]);
        });
      } else {
        engine.setActiveCell(addr);
      }
      scrollToCell(r, c);
    },
    [engine, scrollToCell]
  );

  // ---------- Find ----------
  useSyncExternalStore(findPart.subscribe, findPart.status, loadStatus);
  const FindBar = findPart.get()?.FindBar;
  const findVersion = useMemo(
    () => ({}),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [state.processedRows, state.visibleColumns, state.dataVersion, hook.formulaEngine, state.pagination.pageIndex]
  );
  const find = useFind<T>({
    enabled: enableFind,
    engine,
    stateRef,
    getValue: getEvaluatedValue,
    scrollToCell,
    focus: focusGrid,
    version: findVersion,
    onLoadFailed: () => showNotice(tRef.current('loadFailed')),
  });
  const findRef = useRef(find);
  findRef.current = find;
  const findOpen = find.open;
  useEffect(() => {
    if (!findOpen || findPart.get()) return;
    findPart.load().catch(() => {
      findRef.current.closeFind();
      showNotice(tRef.current('loadFailed'));
    });
  }, [findOpen, showNotice]);

  // ---------- Held edits ----------
  useSyncExternalStore(heldBarPart.subscribe, heldBarPart.status, loadStatus);
  const HeldBar = heldBarPart.get()?.HeldBar;
  const holding = hook.heldEdits.count > 0;
  useEffect(() => {
    if (holding) heldBarPart.request();
  }, [holding]);

  // ---------- Editing ----------
  const editInitialText = useRef<string | null>(null);
  const editingRef = useRef<CellEditing<T> | null>(null);

  const startEditing = useCallback(
    (rowIndex: number, colIndex: number, initialText?: string) => {
      const s = stateRef.current;
      const row = s.visibleRows[rowIndex];
      const col = s.visibleColumns[colIndex];
      if (!row || !col || row.kind === 'group' || row.kind === 'detail') return false;
      if (col.dataType === 'boolean' || col.dataType === 'sparkline') return false;
      // Server-side rows are owned by the server; only a data source with updateRows takes edits
      if (s.serverSide.enabled && !s.serverSide.editable) return false;
      const editable = isCellEditable(col, row, stateRef.current.treeData, stateRef.current.readOnly);
      if (!editable) return false;
      if (editingRef.current?.begin(rowIndex, colIndex, initialText) === 'refused') return false;
      editInitialText.current = initialText ?? null;
      scrollToCell(rowIndex, colIndex);
      engine.setEditingCell({ rowIndex, colIndex, rowId: row.id, colKey: col.key });
      return true;
    },
    [engine, scrollToCell]
  );

  const coerceInput = useCallback((col: ColumnDef<T>, value: unknown): unknown => {
    if (typeof value !== 'string') return value;
    const text = value;
    if (text.startsWith('=')) return text;
    if (isNumericColumn(col) || col.dataType === 'rating' || col.dataType === 'progress') {
      const trimmed = text.trim();
      if (trimmed === '') return null;
      // Strip currency symbols, thousands separators, spaces and a trailing percent sign
      const cleaned = normalizeNumberText(trimmed.replace(/[\s$\u20ac\u00a3\u00a5]/g, '').replace(/%$/, ''), col.locale).replace(/,/g, '');
      const num = cleaned === '' ? NaN : Number(cleaned);
      if (Number.isNaN(num)) return text; // not a number: keep what was typed
      return col.dataType === 'percent' ? percentToRatio(cleaned, trimmed.endsWith('%')) : num;
    }
    if (col.dataType === 'boolean') return /^(true|1|yes|y)$/i.test(text.trim());
    if (isRichType(col.dataType)) return coercePastedValue(text, col);
    return text;
  }, []);

  const moveAfterEdit = useCallback(
    (rowIndex: number, colIndex: number, move: EditMove) => {
      move = remapMove(move, props.editEnterMoves, props.editTabMoves);
      if (!move) return;
      const dr = move === 'down' ? 1 : move === 'up' ? -1 : 0;
      const dc = move === 'right' ? 1 : move === 'left' ? -1 : 0;
      selectCell(rowIndex + dr, colIndex + dc);
    },
    [props.editEnterMoves, props.editTabMoves, selectCell]
  );

  const cellEditing = useCellEditing<T>({
    props,
    engine,
    stateRef,
    hook,
    coerce: coerceInput,
    enableFormulas: props.enableFormulas !== false,
    selectCell,
    moveAfterEdit,
    scrollToCell,
    focusGrid,
    showNotice,
    t,
  });
  editingRef.current = cellEditing;
  const { commitEdit, cancelEdit, reportFill } = cellEditing;

  // ---------- Record form ----------
  const recordForm = useRecordForm<T>({
    hook,
    coerce: coerceInput,
    enableFormulas: props.enableFormulas !== false,
    beforeChange: props.onBeforeCellChange,
    unreadable: (col) => t(unreadableKey(col)),
    showNotice,
    t,
  });
  const openRecord = recordForm.open;

  // ---------- Clipboard ----------
  // The clipboard hooks are read when they run, so a new function each render does not remake the callbacks
  const propsRef = useRef(props);
  propsRef.current = props;
  const rangeToHtml = useCallback(
    (range: CellRange): string => {
      const r = normalizeRect(range);
      let html = '<table>';
      for (let ri = r.r0; ri <= r.r1; ri++) {
        html += '<tr>';
        for (let ci = r.c0; ci <= r.c1; ci++) {
          const sourceRow = stateRef.current.visibleRows[ri];
          const sourceCol = stateRef.current.visibleColumns[ci];
          let v =
            sourceRow?.total && ci === Math.max(0, stateRef.current.visibleColumns.findIndex((c) => c.aggFunc === undefined))
              ? sourceRow.groupValue
              : getEvaluatedValue(ri, ci);
          const process = propsRef.current.processCopyValue;
          if (process && sourceRow && sourceCol) v = process({ value: v, row: sourceRow, column: sourceCol, rowIndex: ri, colIndex: ci });
          const text =
            (sourceCol ? cellCopyText(v, sourceCol) : undefined) ??
            (v === null || v === undefined ? '' : v instanceof Date ? (toISODate(v) ?? '') : String(v));
          // Tells Excel that this is text, so a cell that only looks like a formula does not run
          const asText = typeof v === 'string' && /^[=+\-@]/.test(v) ? ' style="mso-number-format:\'\\@\'"' : '';
          html += `<td${asText}>${escapeHtml(text)}</td>`;
        }
        html += '</tr>';
      }
      return `${html}</table>`;
    },
    [getEvaluatedValue]
  );

  const pasteText = useCallback(
    (text: string) => {
      const s = stateRef.current;
      const target = s.selectionRanges[s.selectionRanges.length - 1];
      if (!text || !target || s.readOnly) return;
      const rect = normalizeRect(target);
      let matrix = (clipboardJson && jsonToMatrix(text, s.visibleColumns, rect.c0)) || parseClipboardMatrix(text);
      const before = propsRef.current.onBeforePaste?.({ text, rows: matrix, startRow: rect.r0, startColumn: rect.c0 });
      if (before === false) return;
      if (Array.isArray(before)) matrix = before;
      const single = matrix.length === 1 && matrix[0].length === 1;
      if (single && (rect.r1 > rect.r0 || rect.c1 > rect.c0)) {
        // One copied value fills the whole target range
        const line = new Array(rect.c1 - rect.c0 + 1).fill(matrix[0][0]);
        matrix = new Array(Math.min(rect.r1 - rect.r0 + 1, 50_000)).fill(line);
      }
      const result = pasteMatrixAt(rect.r0, rect.c0, matrix);
      onPasteResult?.(result);
      if (result.refused) showNotice(t('pasteRowsRefused', { reason: result.refused }));
      else if (result.skipped > 0 || result.unparsed > 0) showNotice(t('pasteNotice', result as unknown as Record<string, number>));
    },
    [clipboardJson, onPasteResult, pasteMatrixAt, showNotice, t]
  );

  // ---------- Autosize ----------
  const measureCanvas = useRef<HTMLCanvasElement | null>(null);
  const autoSizeRef = useRef(autoSizeOptions);
  autoSizeRef.current = autoSizeOptions;
  const autoSizeColumns = useCallback(
    (colKeys?: string[], fit = false, override?: AutoSizeOptions<T>) => {
      const sizing = { ...autoSizeRef.current, ...override };
      const root = rootRef.current;
      if (!root || typeof document === 'undefined') return;
      const canvas = measureCanvas.current ?? (measureCanvas.current = document.createElement('canvas'));
      let ctx2d: CanvasRenderingContext2D | null = null;
      try {
        ctx2d = canvas.getContext('2d');
      } catch {
        ctx2d = null;
      }
      if (!ctx2d) return;
      const cs = getComputedStyle(root);
      const family = cs.fontFamily || 'sans-serif';
      const size = cs.fontSize || '13px';
      const s = stateRef.current;
      const keys = colKeys ?? s.visibleColumns.map((c) => c.key);
      const sample: GridRow<T>[] = [];
      for (let i = 0; i < s.visibleRows.length && sample.length < 300; i++) {
        const row = s.visibleRows[i];
        if (row && row.kind !== 'detail') sample.push(row);
      }
      for (const row of s.pinnedTopRows) sample.push(row);
      for (const row of s.pinnedBottomRows) sample.push(row);

      engine.batch(() => {
        for (const key of keys) {
          const ci = s.visibleColumns.findIndex((c) => c.key === key);
          const col = s.visibleColumns[ci];
          if (!col) continue;
          if (col.dataType === 'sparkline' || col.dataType === 'progress' || col.dataType === 'actions') continue;
          (ctx2d as CanvasRenderingContext2D).font = `600 ${size} ${family}`;
          let max = sizing.skipHeader ? 0 : (ctx2d as CanvasRenderingContext2D).measureText(col.title).width + 56;
          (ctx2d as CanvasRenderingContext2D).font = `${size} ${family}`;
          if (col.dataType === 'rating') max = Math.max(max, 96);
          else if (col.dataType === 'boolean') max = Math.max(max, 60);
          else {
            const extra = col.dataType === 'badge' ? 40 : 24;
            const widths: number[] = [];
            for (const row of sample) {
              if (row.kind === 'group' && ci !== 0) continue;
              const text =
                row.kind === 'group'
                  ? `${col.title} ${String(row.groupValue ?? '')} 0000`
                  : formatCellValue(getCellValue(row, col), row, col);
              let w = (ctx2d as CanvasRenderingContext2D).measureText(text).width + extra;
              if (ci === 0) w += (row.depth ?? 0) * 18 + (row.hasChildren || row.kind === 'group' ? 24 : 0);
              if (sizing.measureCell) {
                const own = sizing.measureCell({ row, column: col, value: getCellValue(row, col), text, width: w });
                if (typeof own === 'number' && Number.isFinite(own) && own >= 0) w = own;
              }
              widths.push(w);
            }
            max = Math.max(max, widestCell(widths, sizing.ignoreOutliers === true));
          }
          // A fit leaves columns the user sized alone, and does not count as the user's own size
          if (fit) engine.setFittedWidth(key, Math.min(Math.ceil(max) + 2, 640));
          else engine.setColumnWidth(key, Math.min(Math.ceil(max) + 2, 640));
        }
      });
    },
    [engine]
  );

  const hookRef = useRef(hook);
  hookRef.current = hook;

  // fitColumns 'content': fit the columns when data first arrives, once
  const fitContent = gridOptions.fitColumns === 'content';
  const fittedContent = useRef(false);
  const haveRows = state.visibleRows.length > 0;
  useEffect(() => {
    if (!fitContent) fittedContent.current = false;
    if (!fitContent || fittedContent.current || !haveRows) return;
    fittedContent.current = true;
    autoSizeColumns(undefined, true);
  }, [fitContent, haveRows, autoSizeColumns]);

  // ---------- Export ----------
  const formulasRef = useRef(true);
  formulasRef.current = props.enableFormulas !== false;
  const exportStreamingRef = useRef(false);
  const exportNow = useCallback((format: ExportFormat, options: ExportOptions = {}, fetched?: ServerFetchResult<T>) => {
    // A chunked file is still being written, so a second export waits for the user to ask again
    if (exportStreamingRef.current) return;
    const s = stateRef.current;
    const chosen = chooseExport(s, options);
    const rows = fetched ? fetched.rows : chosen.rows;
    let cols = chosen.columns;
    const base = options.filename ?? 'grid-export';
    const cut: string[] = [];
    // The pinned grand total is part of a CSV or XLSX file that holds every row, as the first or last row
    const grand = (options.rows ?? 'all') === 'all' ? s.pinnedTopRows.concat(s.pinnedBottomRows).find((r) => r.total === 'grand') : undefined;
    const grandRow = grand && (format === 'csv' || format === 'xlsx') ? { ...grand, kind: 'group' as const } : undefined;
    // skipRow runs first, so the A1 references in formulas are worked out for the rows that are in the file
    let input = rows;
    let keepGrand = true;
    if (options.skipRow) {
      const all = grandRow ? (grand!.kind === 'pinned-top' ? [grandRow, ...rows] : [...rows, grandRow]) : rows;
      const kept = (exportPart.get() ?? textPart.get())!.shapeExport(all, cols, { skipRow: options.skipRow }, format).rows;
      keepGrand = !grandRow || kept.includes(grandRow);
      input = grandRow ? kept.filter((r) => r !== grandRow) : kept;
    }
    // A CSV holds values, so formulas go out as what they compute. They are read before they become A1 text.
    const body = format === 'csv' ? valuesForExport(input, cols) : prepareRowsForExport(input, cols);
    const withGrand =
      grandRow && keepGrand
        ? grand!.kind === 'pinned-top'
          ? [grandRow, ...body]
          : [...body, grandRow]
        : body;
    let sheetRows = labelTotalRows(withGrand, cols);
    // processCell is given what a formula computes. A cell it leaves as it is stays a formula in XLSX.
    const userCell = options.processCell;
    let shape: { processCell?: ExportOptions['processCell'] } | undefined;
    if (userCell || options.skipRow) {
      const computed = userCell && format !== 'csv' ? new Map(valuesForExport(input, cols).map((r) => [r.id, r])) : undefined;
      shape = {
        processCell: userCell
          ? (p) => {
              const evaluated = computed?.get(p.row.id);
              const shown = evaluated ? getCellValue(evaluated, p.column) : p.value;
              const out = userCell({ ...p, value: shown });
              return Object.is(out, shown) ? p.value : out;
            }
          : undefined,
      };
    }
    const started = (exportPart.get() ?? textPart.get())!.startExport(format, options, sheetRows, cols, base, props, shape);
    if (!started) return;
    sheetRows = started.rows;
    cols = started.columns;
    // Server rows that are not loaded are not in the file
    if (fetched) {
      if (!fetched.complete) cut.push(t('exportCutServer', { n: rows.length.toLocaleString() }));
    } else if (s.serverSide.enabled && (options.rows ?? 'all') === 'all' && (rows.length < s.filteredRowCount || s.serverSide.moreRows)) {
      cut.push(t('exportLoadedOnly', { n: rows.length.toLocaleString(), total: s.filteredRowCount.toLocaleString() + (s.serverSide.moreRows ? '+' : '') }));
    }
    if (format === 'csv') {
      downloadBlob(new Blob([texts().exportToCSV(sheetRows, cols, { formatted: true, bom: true })], { type: 'text/csv;charset=utf-8' }), `${base}.csv`);
    } else if (format === 'json') {
      downloadBlob(new Blob([texts().exportToJSON(sheetRows, cols)], { type: 'application/json' }), `${base}.json`);
    } else if (format === 'xlsx') {
      const xlsxOptions = {
        sheetName: t('exportSheetName'),
        formulas: formulasRef.current ? ('safe' as const) : ('none' as const),
        ...options,
        onTruncate: (info: { rowsDropped: number; cellsTruncated: number }) => {
          if (info.rowsDropped > 0) cut.push(t('exportCutRows', { n: info.rowsDropped.toLocaleString() }));
          if (info.cellsTruncated > 0) cut.push(t('exportCutCells', { n: info.cellsTruncated.toLocaleString() }));
        },
      };
      const xlsxType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
      if (sheetRows.length > STREAM_XLSX_ROWS && !needsOnePieceXlsx(options)) {
        // Past this size the sheet is written in chunks, so it never exists as one string
        let outline = 0;
        for (const r of sheetRows) outline = Math.max(outline, Math.min(7, r.depth ?? 0));
        const chunks: Uint8Array[] = [];
        exportStreamingRef.current = true;
        void (async () => {
          let n = 0;
          for await (const chunk of writers().exportToXlsxStream(sheetRows, cols, { ...xlsxOptions, maxOutlineLevel: outline })) {
            chunks.push(chunk);
            // Let the page draw now and then
            if (++n % 16 === 0) await new Promise((done) => setTimeout(done));
          }
          downloadBlob(new Blob(chunks as BlobPart[], { type: xlsxType }), `${base}.xlsx`);
          started.finish();
          if (cut.length > 0) showNotice(cut.join(' '));
        })()
          .catch((e: unknown) => showNotice(e instanceof Error ? e.message : String(e)))
          .finally(() => {
            exportStreamingRef.current = false;
          });
        return;
      }
      const bytes = writers().exportToXlsxBytes(sheetRows, cols, xlsxOptions);
      downloadBlob(new Blob([bytes.buffer as ArrayBuffer], { type: xlsxType }), `${base}.xlsx`);
    } else {
      const bytes = writers().exportToPdfBytes(sheetRows, cols, t('exportTitle'), {
        pageSize: writers().pdfPageSizeForLocale(engine.getFormat().locale),
        pageLabel: (page, pages) => t('pdfPage', { page, pages }),
        truncatedLabel: (shown, total) => t('pdfTruncated', { shown, total }),
      });
      downloadBlob(new Blob([bytes.buffer as ArrayBuffer], { type: 'application/pdf' }), `${base}.pdf`);
    }
    started.finish();
    if (cut.length > 0) showNotice(cut.join(' '));
  }, [engine, prepareRowsForExport, props, showNotice, t, valuesForExport]);

  const exportAllRef = useRef(exportAllFromServer);
  exportAllRef.current = exportAllFromServer;
  const exportNowRef = useRef(exportNow);
  exportNowRef.current = exportNow;
  const exportFetchingRef = useRef(false);
  const exportAs = useCallback(async (format: ExportFormat, filenameOrOptions?: string | ExportOptions) => {
    const options: ExportOptions = typeof filenameOrOptions === 'string' ? { filename: filenameOrOptions } : filenameOrOptions ?? {};
    if (options.rows === 'selected' && stateRef.current.selectedRowIds.size === 0) {
      showNotice(t('exportNoneSelected'));
      return;
    }
    const loads: Promise<unknown>[] = [];
    if ((format === 'xlsx' || format === 'pdf') && !exportPart.get()) loads.push(exportPart.load());
    if ((format === 'csv' || format === 'json') && !textPart.get()) loads.push(textPart.load());
    // A CSV holds the results of formulas, so it needs them worked out. So does a processCell, which is given them.
    if ((format === 'csv' || options.processCell) && formulasRef.current && !hookRef.current.formulaEngine && holdsFormula(stateRef.current)) {
      loads.push(formulasPart.load());
    }
    if (loads.length > 0) {
      try {
        await Promise.all(loads);
        // The grid has drawn again by now, with its formulas worked out
        await new Promise((done) => setTimeout(done));
      } catch {
        showNotice(t('loadFailed'));
        return;
      }
    }
    let fetched: ServerFetchResult<T> | undefined;
    if (stateRef.current.serverSide.enabled && (options.rows ?? 'all') === 'all' && (options.allFromServer ?? exportAllRef.current)) {
      if (exportFetchingRef.current) return;
      exportFetchingRef.current = true;
      showNotice(t('exportFetching'));
      let failed = false;
      try {
        fetched = await engine.fetchServerRows({ maxRows: options.maxRows, signal: options.signal, onProgress: options.onProgress });
      } catch (err) {
        if (!(err instanceof Error && err.name === 'AbortError')) {
          failed = true;
          showNotice(`${t('loadError')}: ${err instanceof Error ? err.message : String(err)}`);
        }
        return;
      } finally {
        exportFetchingRef.current = false;
        // The fetching notice goes on success and on abort, and an error notice stays
        if (!failed) dismissNotice();
      }
    }
    exportNowRef.current(format, options, fetched);
  }, [engine, showNotice, dismissNotice, t]);

  // ---------- Panels: full screen, side bar, tooltips, saved layout ----------
  const fullScreen = useFullScreen(rootRef, enableFullScreen);
  const sideBarControl = useSideBar<T>(sideBar, () => showNotice(t('loadFailed')));
  const filtersShown = sideBarControl.enabled && sideBarControl.open === 'filters';
  useEffect(() => {
    if (!filtersShown) return;
    const events = filterGroupEvents;
    events.current.onFilterOpened?.({ ui: 'sideBar' });
    // The latest handler is the one to call when the panel closes
    return () => events.current.onFilterClosed?.({ ui: 'sideBar' });
  }, [filtersShown, filterGroupEvents]);
  // Tooltips, full screen and saved layouts run from one small part, loaded only when one is asked for
  const wantsPanels = !!tooltips || enableFullScreen || !!persistState;
  useSyncExternalStore(panelsPart.subscribe, panelsPart.status, loadStatus);
  useEffect(() => {
    if (wantsPanels) panelsPart.request();
  }, [wantsPanels]);
  const panelsRuntime = wantsPanels ? panelsPart.get() : undefined;
  const persistRef = useRef(persistState);
  persistRef.current = persistState;
  const clearSavedState = () => panelsPart.get()?.clearSaved(persistRef.current);
  const toolbarItemList = toolbarItems ?? defaultToolbarItems(enableFullScreen);
  const statusItemList: StatusBarItem<T>[] = statusBarItems ?? DEFAULT_STATUS_BAR_ITEMS;
  const live = useRef({ fullScreen, sideBar: sideBarControl, clearSavedState });
  live.current = { fullScreen, sideBar: sideBarControl, clearSavedState };
  const panelApi = useMemo<PanelApi>(
    () => ({
      setFullScreen: (on: boolean) => live.current.fullScreen.set(on),
      isFullScreen: () => live.current.fullScreen.on,
      openSideBar: (key?: string) => {
        const { sideBar: bar } = live.current;
        const first = bar.options.panels?.[0];
        bar.setOpen(key ?? (typeof first === 'string' ? first : (first?.key ?? 'columns')));
      },
      closeSideBar: () => live.current.sideBar.setOpen(null),
      getSideBarPanel: () => live.current.sideBar.open,
      clearSavedState: () => live.current.clearSavedState(),
    }),
    []
  );

  const { flashRows, flashCells } = useCellFlash();
  const calcRef = useRef(calculated);
  calcRef.current = calculated;
  const contextRef = useRef(context);
  contextRef.current = context;

  // ---------- Cell positions ----------
  const fullWidthRender = props.renderFullWidthRow;
  const fullWidthTest = props.isFullWidthRow;
  const cellFrame = useCallback((): CellFrame<T> | null => {
    const el = viewportRef.current;
    if (!el) return null;
    const box = el.getBoundingClientRect();
    const s = scaleRef.current;
    const virt = engine.getVirtualizer();
    return {
      left: box.left,
      right: box.right,
      top: box.top,
      scale: drawnScale(el),
      rtl,
      clientWidth: el.clientWidth,
      header: chromeRef.current.header,
      bodyHeight: s.bodyViewHeight,
      scrollTop: s.scaled ? s.virtualTop : el.scrollTop,
      scrollLeft: toLogicalScrollLeft(el.scrollLeft, rtl, el),
      layout: layoutRef.current,
      rowCount: stateRef.current.visibleRows.length,
      rowOffset: (i) => virt.getRowOffset(i),
      rowHeight: (i) => virt.getRowHeight(i),
      rowAtOffset: (o) => virt.getRowIndexAtOffset(o),
      rowHasCells: (i) => {
        const row = stateRef.current.visibleRows[i];
        return Boolean(row) && row.kind !== 'detail' && !(row.kind !== 'group' && !row.total && fullWidthRender && fullWidthTest?.(row));
      },
    };
  }, [engine, rtl, fullWidthRender, fullWidthTest]);
  const locate = (rowIndex: number, colIndex: number): CellLocation | null => {
    const s = stateRef.current;
    const row = s.visibleRows[rowIndex];
    const column = s.visibleColumns[colIndex];
    return row && column ? { rowId: row.id, colKey: column.key, rowIndex, colIndex } : null;
  };

  // ---------- Imperative API (stable object, live getters) ----------
  const api = useMemo<CobaltGridApi<T>>(() => {
    const target = {
      scrollToCell,
      getScrollPosition: (): ScrollPosition => {
        const el = viewportRef.current;
        if (!el) return { top: 0, left: 0 };
        const s = scaleRef.current;
        return { top: s.scaled ? el.scrollTop * s.scaleRatio : el.scrollTop, left: toLogicalScrollLeft(el.scrollLeft, rtl, el) };
      },
      scrollTo: ({ top, left }: Partial<ScrollPosition>) => {
        const el = viewportRef.current;
        if (!el) return;
        const s = scaleRef.current;
        if (top !== undefined && Number.isFinite(top)) el.scrollTop = Math.max(0, s.scaled ? top / s.scaleRatio : top);
        if (left !== undefined && Number.isFinite(left)) el.scrollLeft = toNativeScrollLeft(Math.max(0, left), rtl, el);
      },
      scrollToRow: (rowIndex: number, align: 'start' | 'nearest' = 'start') => {
        const el = viewportRef.current;
        const count = stateRef.current.visibleRows.length;
        if (!el || count === 0) return;
        const index = Math.max(0, Math.min(count - 1, rowIndex));
        if (align === 'nearest') {
          scrollToCell(index, -1);
          return;
        }
        const s = scaleRef.current;
        const offset = engine.getVirtualizer().getRowOffset(index);
        el.scrollTop = s.scaled ? offset / s.scaleRatio : offset;
      },
      autoSizeColumns: (colKeys?: string[], options?: AutoSizeOptions<T>) => autoSizeColumns(colKeys, false, options),
      resetColumns: (parts?: ColumnResetPart[]) => {
        engine.batch(() => {
          engine.resetColumns(parts);
          if (!parts || parts.includes('visibility')) resetGroupShow(engine, stateRef.current.columns);
        });
        if (!parts || parts.includes('visibility')) setCollapsedGroups({});
      },
      fitColumns: (mode?: 'width' | 'content') => {
        if ((mode ?? engine.getFitColumns() ?? 'width') === 'width') engine.fitColumnsToWidth();
        else autoSizeColumns(undefined, true);
      },
      exportAs,
      startEditing: (rowIndex: number, colIndex: number) => startEditing(rowIndex, colIndex),
      stopEditing: (cancel?: boolean) => editingRef.current?.stop(cancel === true) ?? true,
      getEditingCell: () => {
        const cell = engine.getState().editingCell;
        return cell ? { rowIndex: cell.rowIndex, colIndex: cell.colIndex, rowId: cell.rowId, colKey: cell.colKey } : null;
      },
      editRecord: (rowId: RowId) => openRecord({ mode: 'edit', rowId }),
      addRecord: (defaults?: Partial<T>) => openRecord({ mode: 'add', defaults }),
      setZoom,
      focus: focusGrid,
      find: (text: string) => findRef.current.find(text),
      findNext: () => findRef.current.findNext(),
      findPrevious: () => findRef.current.findPrevious(),
      closeFind: () => findRef.current.closeFind(),
      ...panelApi,
      getContext: () => contextRef.current,
      flashCells,
      addCalculatedColumn: (column: CalculatedColumn) => calcRef.current.addAsync(column),
      removeCalculatedColumn: (key: string) => calcRef.current.remove(key),
      getCalculatedColumns: () => calcRef.current.specs,
      copySelectedRows: (options?: { headers?: boolean }) => copySelectedRowsRef.current(options?.headers === true),
      getCellAtPoint: (clientX: number, clientY: number): CellLocation | null => {
        const f = cellFrame();
        const hit = f && cellIndexAt(f, clientX, clientY);
        return hit ? locate(hit.rowIndex, hit.colIndex) : null;
      },
      getCellRect: (cell: { colKey: ColumnKey } & ({ rowId: RowId } | { rowIndex: number })): DOMRect | null => {
        const f = cellFrame();
        const s = stateRef.current;
        const rowIndex = 'rowIndex' in cell ? cell.rowIndex : s.visibleRows.findIndex((r) => r.id === cell.rowId);
        return f ? cellBox(f, rowIndex, s.visibleColumns.findIndex((c) => c.key === cell.colKey)) : null;
      },
    };
    return new Proxy(target, {
      get(obj, prop: string) {
        if (prop in obj) return obj[prop as keyof typeof obj];
        return hookRef.current[prop as keyof UseCobaltGridResult<T>];
      },
      has(obj, prop: string) {
        return prop in obj || prop in hookRef.current;
      },
    }) as unknown as CobaltGridApi<T>;
  }, [autoSizeColumns, cellFrame, engine, exportAs, flashCells, focusGrid, openRecord, panelApi, rtl, scrollToCell, setZoom, startEditing]);

  const readyFired = useRef(false);
  useEffect(() => {
    if (apiRef) apiRef.current = api;
    // A grid whose row feature is still loading has no rows yet, so it is not ready
    if (!readyFired.current && onGridReady && !partsLoading) {
      readyFired.current = true;
      onGridReady(api);
    }
  }, [api, apiRef, onGridReady, partsLoading]);

  // ---------- Notifications ----------
  const firstAnnounce = useRef(true);
  useEffect(() => {
    if (firstAnnounce.current) {
      firstAnnounce.current = false;
      return;
    }
    const first = state.sortModel[0];
    if (!first) setAnnouncement(t('announceSortCleared'));
    else {
      const col = stateRef.current.columns.find((c) => c.key === first.colKey);
      setAnnouncement(
        t('announceSorted', { col: col?.title ?? first.colKey, dir: t(first.direction === 'asc' ? 'ascending' : 'descending') })
      );
    }
  }, [state.sortModel, t]);
  // A refusal the grid raises itself carries a code, and its text comes from the locale.
  const rejectionText = useCallback(
    (r: { code?: string; message: string }) => (r.code === 'undo_dropped' ? t('undoDropped') : r.message),
    [t]
  );
  const localiseRejection = <R extends { code?: string; message: string }>(r: R | undefined): R | undefined =>
    r && r.code === 'undo_dropped' ? { ...r, message: rejectionText(r) } : r;
  const lastRejectionSeq = useRef(state.pendingChanges.rejectionSeq);
  useEffect(() => {
    const pc = state.pendingChanges;
    if (pc.rejectionSeq === lastRejectionSeq.current) return;
    lastRejectionSeq.current = pc.rejectionSeq;
    const latest = Object.values(pc.rejections).find((r) => r.seq === pc.rejectionSeq);
    if (latest) setAnnouncement(t('announceChangeRejected', { message: rejectionText(latest) }));
  }, [state.pendingChanges, rejectionText, t]);
  const announcedElsewhere = useRef<Record<string, unknown>>({});
  useEffect(() => {
    const now = state.pendingChanges.elsewhere;
    const seen = announcedElsewhere.current;
    for (const [k, e] of Object.entries(now)) {
      if (seen[k] === e) continue;
      const title = state.columns.find((c) => c.key === e.colKey)?.title ?? e.colKey;
      setAnnouncement(t('announceChangedElsewhere', { col: title }));
    }
    announcedElsewhere.current = now;
  }, [state.pendingChanges.elsewhere, state.columns, t]);
  const firstFilterAnnounce = useRef(true);
  const localeRef = useRef(gridOptions.locale);
  localeRef.current = gridOptions.locale;
  useEffect(() => {
    if (firstFilterAnnounce.current) {
      firstFilterAnnounce.current = false;
      return;
    }
    setAnnouncement(t('announceFiltered', { n: state.filteredRowCount.toLocaleString(localeRef.current) }));
  }, [state.filters, state.quickSearch, state.filteredRowCount, t]);

  // Keep the toolbar search box in step with external changes
  useEffect(() => {
    setSearchText(state.quickSearch);
  }, [state.quickSearch]);

  // Formula bar mirrors the active cell
  useEffect(() => {
    if (!showFormulaBar) return;
    if (!state.activeCell) {
      setFormulaBarValue('');
      return;
    }
    const raw = getRawFormulaOrValue(state.activeCell.rowIndex, state.activeCell.colIndex);
    setFormulaBarValue(formulaBarText(raw, state.visibleColumns[state.activeCell.colIndex]));
  }, [showFormulaBar, state.activeCell, state.dataVersion, state.visibleColumns, getRawFormulaOrValue]);

  // ---------- Row + header contexts (stable identity) ----------
  const rowSelect = useRowSelection(engine, stateRef);
  const scrollToRowOnly = useCallback((rowIndex: number) => scrollToCell(rowIndex, -1), [scrollToCell]);
  const scrollToColOnly = useCallback((colIndex: number) => scrollToCell(-1, colIndex), [scrollToCell]);
  const rowNumbersApi = useRowNumbers({ engine, stateRef, enabled: rowNumberWidth > 0, scrollToRow: scrollToRowOnly, focus: focusGrid, settle: (ri) => cellEditing.settle(ri) });
  const columnSelectApi = useColumnSelect({ engine, stateRef, enabled: selectColumnOnHeaderClick, scrollToColumn: scrollToColOnly, focus: focusGrid });
  const rowStyling = useRowStyling(getRowClass, getRowStyle);
  const dragRowId = useRef<RowId | null>(null);
  const rowDrag = useRowDrag<T>({
    engine,
    stateRef,
    gridId,
    props,
    dragRowId,
    setDragOverRowId,
    setAnnouncement,
    t,
    commitEdits: hook.commitCellEdits,
    focusRow: (id) => {
      const idx = stateRef.current.visibleRows.findIndex((r) => r.id === id);
      const col = stateRef.current.activeCell?.colIndex ?? 0;
      if (idx >= 0) selectCell(idx, col);
    },
  });
  const draggingColumn = useRef<string | null>(null);

  const rowCtx = useRef<RowContext<T>>({} as RowContext<T>).current;
  const assistCtx = useRef<FormulaAssistContext>({
    point: { current: null as FormulaPointHost | null },
    draft: createFormulaDraft(),
    functions: () => [],
    names: () => [],
    t,
  }).current;
  rowCtx.gridId = gridId;
  rowCtx.testIds = testIds;
  rowCtx.t = t;
  rowCtx.locale = gridOptions.locale;
  rowCtx.getValue = getEvaluatedValue;
  rowCtx.formulasLoading = !hook.formulaEngine;
  rowCtx.getEditValue = getRawFormulaOrValue;
  rowCtx.getValidation = (row, col) => state.validationErrors[validationCellKey(row.id, col.key)];
  rowCtx.getChange = (row, col) => {
    const pc = state.pendingChanges;
    if (!col) return { pending: String(row.id) in pc.rows, rejection: localiseRejection(pc.rejections[changeKey(row.id)]) };
    const key = changeKey(row.id, col.key);
    return {
      pending: key in pc.cells,
      rejection: localiseRejection(pc.rejections[key]),
      elsewhere: key in pc.elsewhere,
      held: key in pc.cells && hook.isEditHeld(row.id, col.key),
    };
  };
  rowCtx.getSpan = spanMap ? (r, c) => spanMap.get(`${r}:${c}`) : () => undefined;
  rowCtx.getColumnTitle = (key) => state.columns.find((c) => c.key === key)?.title ?? key;
  rowCtx.renderCell = renderCell;
  rowCtx.renderGroupRow = groupRowRenderer;
  rowCtx.renderDetailRow = renderDetailRow;
  rowCtx.renderLoadingCell = renderLoadingCell;
  rowCtx.context = context;
  rowCtx.treeEnabled = state.treeData.enabled;
  rowCtx.treeAggregate = Boolean(state.treeData.aggregate);
  rowCtx.readOnly = state.readOnly;
  rowCtx.masterDetailEnabled = state.masterDetail.enabled;
  rowCtx.editInitialText = editInitialText.current;
  rowCtx.commitEdit = commitEdit;
  rowCtx.cancelEdit = cancelEdit;
  rowCtx.rowEditCell = cellEditing.rowEditCell;
  rowCtx.editorExtras = cellEditing.editorExtras;
  rowCtx.getNote = sheet.getNote;
  rowCtx.getCellFormat = sheet.getCellFormat;
  assistCtx.t = t;
  assistCtx.names = () => Object.keys(props.namedRanges ?? {});
  assistCtx.functions = () => {
    // Typing a formula is reason enough to load them
    formulasPart.request();
    return hook.formulaEngine?.getRegisteredFunctions() ?? Object.keys(formulasPart.get()?.BUILTIN_FORMULA_FUNCTIONS ?? {});
  };
  rowCtx.formulaAssist = props.enableFormulas !== false ? assistCtx : undefined;
  rowCtx.toggleExpand = (row) => {
    // Tree mode also uses `group` rows for path segments with no row of their own;
    // their expansion lives in the tree state, keyed by node id.
    if (state.treeData.enabled) engine.toggleTreeNodeExpanded(String(row.groupKey ?? row.id));
    else if (row.groupKey) engine.toggleGroupExpanded(row.groupKey);
    else engine.toggleTreeNodeExpanded(String(row.id));
  };
  rowCtx.toggleMaster = detailRows.toggle;
  rowCtx.isFullWidthRow = props.isFullWidthRow;
  rowCtx.renderFullWidthRow = props.renderFullWidthRow;
  rowCtx.measureDetail = state.masterDetail.autoDetailHeight ? (id, h) => engine.setDetailHeight(id, h) : undefined;
  rowCtx.toggleRowSelected = rowSelect.toggle;
  rowCtx.copyCell = (rowIndex, colIndex) => {
    const cell = { rowIndex, colIndex };
    const text = clipboardText({ start: cell, end: cell }, 'copy');
    if (text !== null) void copyText(text);
  };
  rowCtx.setCellValue = (row, col, value) => void commitCellEdit(row.id, col.key, value, 'Cell Edit', 'toggle');
  rowCtx.onRowDragStart = rowDrag.start;
  rowCtx.rowDraggable = rowDrag.canDrag;
  rowCtx.rowResizeStart = props.enableRowResize ? rowResize.start : undefined;
  rowCtx.rowResizeClear = rowResize.clear;
  rowCtx.pinnedChoosable = (row) => engine.getRowPin(row.id) !== undefined;
  rowCtx.dragWholeRow = Boolean(props.rowDragEntireRow);
  rowCtx.openActionMenu = (anchor, items) => {
    const r = anchor.getBoundingClientRect();
    setPopover({ kind: 'actions', x: rtl ? r.right : r.left, y: r.bottom + 2, items, opener: anchor });
  };
  rowCtx.onRowDragEnd = rowDrag.end;

  const beforeActionRef = useRef<BeforeActionHandler | undefined>(onBeforeAction);
  beforeActionRef.current = onBeforeAction;
  // The engine as the grid's own controls use it, so `onBeforeAction` can stop what the user does
  const controlEngine = useMemo(() => guardEngine(engine, () => beforeActionRef.current), [engine]);
  useColumnDragActions({ rootRef, engine: controlEngine, dragToPin, dragToHide, rtl });
  // Autosize from a handle or the menu is a resize by the user, so each column is asked first
  const autoSizeAsked = (keys?: string[]) => {
    const all = keys ?? stateRef.current.visibleColumns.map((c) => c.key);
    autoSizeColumns(all.filter((colKey) => beforeActionRef.current?.({ action: 'columnResize', colKey }) !== false));
  };
  const resizeFrame = useRef(0);
  const headerCtx = useRef<HeaderContext<T>>({} as HeaderContext<T>).current;
  headerCtx.engine = controlEngine;
  headerCtx.t = t;
  headerCtx.draggingColumn = draggingColumn;
  headerCtx.rtl = rtl;
  headerCtx.selectAllCells = rowNumbersApi.selectAllCells;
  headerCtx.selectColumn = selectColumnOnHeaderClick ? columnSelectApi.selectColumn : undefined;
  headerCtx.checkAll = (col, checked) => {
    const s = stateRef.current;
    if (beforeActionRef.current?.({ action: 'checkAll', colKey: col.key, checked }) === false) return;
    // A server-side grid takes edits only when its source can
    if (s.serverSide.enabled && !s.serverSide.editable) return;
    const edits = s.processedRows
      .filter((r) => (r.kind ?? 'data') === 'data' && !r.total && isCellEditable(col, r, s.treeData) && Boolean(getCellValue(r, col)) !== checked)
      .map((r) => ({ rowId: r.id, colKey: col.key, value: checked }));
    if (edits.length > 0) commitCellEdits(edits, 'Cell Edit', undefined, 'toggle');
  };
  headerCtx.autoSize = (key) => autoSizeAsked([key]);
  headerCtx.openMenu = (column, anchor, tab) =>
    setPopover({ kind: 'column', x: rtl ? anchor.right : anchor.left, y: anchor.bottom + 4, column, tab });
  headerCtx.groupKeys = (key, level) => {
    // A pivot makes its own columns. Its subtotal column stays when a group closes.
    const made = engine.getPivotColumns();
    if (made.length === 0) return columnsInGroup(stateRef.current.columns, key, level);
    const keys = columnsInGroup(made, key, level);
    const sub = keys.filter((k) => k.startsWith('pivot::TOTAL::') && made.find((c) => c.key === k)?.groupHeader !== undefined);
    return [...sub, ...keys.filter((k) => !sub.includes(k))];
  };
  headerCtx.toggleGroupBand = (name, keys) => {
    const next = collapsedGroups[name] !== true;
    setCollapsedGroups((prev) => ({ ...prev, [name]: next }));
    if (toggleGroupShow(engine, stateRef.current.columns, name, next)) return;
    const made = engine.getPivotColumns();
    engine.setColumnsHidden(columnsToToggle(made.length > 0 ? made : stateRef.current.columns, { ...collapsedGroups, [name]: next }, keys, next), next);
  };
  headerCtx.startResize = (e, colIndex) => {
    e.stopPropagation();
    e.preventDefault();
    const lay = layoutRef.current;
    const col = lay.columns[colIndex];
    if (!col || beforeActionRef.current?.({ action: 'columnResize', colKey: col.key }) === false) return;
    const startX = e.clientX;
    const scale = drawnScale(viewportRef.current);
    const startWidth = lay.widths[colIndex];
    const rightPinned = colIndex >= lay.centerEnd;
    let latest = startWidth;
    rootRef.current?.classList.add('cg-resizing');
    columnEvents.beginResize(col.key);
    const onMove = (ev: MouseEvent) => {
      const delta = ((ev.clientX - startX) / scale) * (rtl ? -1 : 1);
      latest = startWidth + (rightPinned ? -delta : delta);
      if (resizeFrame.current) return;
      resizeFrame.current = requestAnimationFrame(() => {
        resizeFrame.current = 0;
        engine.setColumnWidth(col.key, latest);
      });
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      cancelAnimationFrame(resizeFrame.current);
      resizeFrame.current = 0;
      engine.setColumnWidth(col.key, latest);
      columnEvents.endResize(col.key);
      rootRef.current?.classList.remove('cg-resizing');
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const shortcuts = useMemo(() => createShortcutMatcher(keyboardShortcuts), [keyboardShortcuts]);

  const headerNav = useHeaderFocus<T>({
    ctx: headerCtx,
    gridId,
    layout,
    stateRef,
    showFloatingFilters,
    enableColumnMenu,
    collapsedGroups,
    activeCell: state.activeCell,
    announce: setAnnouncement,
    focusGrid,
    scrollToCell,
    selectCell,
    shortcuts,
  });

  useGridEvents<T>({
    viewportRef,
    headerRef,
    stateRef,
    handlers: props,
    getApi: () => api,
    getValue: getEvaluatedValue,
    headerFocused: () => headerNav.activeId != null,
  });

  const { touch } = useTouchInput<T>({
    viewportRef,
    rootRef,
    engine: controlEngine,
    stateRef,
    layoutRef,
    scaleRef,
    headerCtx,
    rtl,
    dragRowId,
    setDragOverRowId,
    onRowMoved,
    dropRow: rowDrag.dropRow,
  });

  // ---------- Pointer interaction (delegated from the body) ----------
  const dragMode = useRef<'select' | 'fill' | null>(null);
  const fillSource = useRef<CellRange | null>(null);

  const cellFromEvent = (target: EventTarget | null): { ri: number; ci: number; fill: boolean } | null => {
    if (!(target instanceof Element)) return null;
    const cellEl = target.closest<HTMLElement>('[data-ci]');
    const rowEl = target.closest<HTMLElement>('[data-ri]');
    if (!cellEl || !rowEl) return null;
    return {
      ri: Number(rowEl.dataset.ri),
      ci: Number(cellEl.dataset.ci),
      fill: Boolean(target.closest('[data-fill]')),
    };
  };

  /** Runs a fill now when the smart fill has loaded, else once it has, unless the grid has gone. Says so if it cannot load. */
  const fillAlive = useRef(true);
  useEffect(() => {
    fillAlive.current = true;
    return () => { fillAlive.current = false; };
  }, []);
  const whenFillLoaded = useCallback((run: () => void) => {
    if (fillPart.get()) run();
    else fillPart.load().then(
      () => { if (fillAlive.current) run(); },
      () => { if (fillAlive.current) showNotice(t('loadFailed')); }
    );
  }, [showNotice, t]);

  const endDrag = useCallback(() => {
    const mode = dragMode.current;
    dragMode.current = null;
    window.removeEventListener('mouseup', endDrag);
    if (mode === 'fill' && fillSource.current) {
      const s = stateRef.current;
      const target = s.selectionRanges[s.selectionRanges.length - 1];
      const src = normalizeRect(fillSource.current);
      if (target) {
        const dst = normalizeRect(target);
        if (dst.r0 !== src.r0 || dst.r1 !== src.r1 || dst.c0 !== src.c0 || dst.c1 !== src.c1) {
          const source = fillSource.current;
          whenFillLoaded(() => reportFill(applySmartFill(source, target)));
        }
      }
    }
    fillSource.current = null;
  }, [applySmartFill, reportFill, whenFillLoaded]);
  useEffect(() => () => window.removeEventListener('mouseup', endDrag), [endDrag]);

  const onBodyMouseDown = (e: React.MouseEvent) => {
    if (isFormField(e.target)) return;
    if (rowNumbersApi.onMouseDown(e)) return;
    const hit = cellFromEvent(e.target);
    if (!hit) return;
    const s = stateRef.current;

    if (e.button === 2) {
      const inside = s.selectionRanges.some((r) => {
        const n = normalizeRect(r);
        return hit.ri >= n.r0 && hit.ri <= n.r1 && hit.ci >= n.c0 && hit.ci <= n.c1;
      });
      if (!inside) selectCell(hit.ri, hit.ci);
      return;
    }
    if (e.button !== 0) return;

    if (hit.fill && enableFillHandle && !stateRef.current.readOnly) {
      e.preventDefault();
      const cur = s.selectionRanges[s.selectionRanges.length - 1];
      if (!cur) return;
      const n = normalizeRect(cur);
      fillPart.request();
      fillSource.current = {
        start: { rowIndex: n.r0, colIndex: n.c0 },
        end: { rowIndex: n.r1, colIndex: n.c1 },
      };
      dragMode.current = 'fill';
      window.addEventListener('mouseup', endDrag);
      return;
    }

    // While a formula is typed, a click where a cell may go puts the cell in the formula
    if (s.editingCell && assistCtx.point.current?.start(hit.ri, hit.ci)) {
      e.preventDefault();
      return;
    }
    if (s.editingCell) {
      // A blocked entry, or a row that will not save, keeps the editor and the click goes nowhere
      if (cellEditing.settle(hit.ri) === 'stay') {
        e.preventDefault();
        return;
      }
      engine.setEditingCell(null);
    }
    const trigger = props.editTrigger;
    if (trigger === 'click' || trigger === 'secondClick') {
      const only = s.selectionRanges.length <= 1 && s.activeCell?.rowIndex === hit.ri && s.activeCell.colIndex === hit.ci;
      const single = !s.selectionRanges[0] || (s.selectionRanges[0].start.rowIndex === s.selectionRanges[0].end.rowIndex && s.selectionRanges[0].start.colIndex === s.selectionRanges[0].end.colIndex);
      clickEdits.current = trigger === 'click' || (only && single) ? { ri: hit.ri, ci: hit.ci } : null;
    }
    selectCell(hit.ri, hit.ci, e.shiftKey ? 'extend' : e.metaKey || e.ctrlKey ? 'add' : 'replace');
    dragMode.current = 'select';
    window.addEventListener('mouseup', endDrag);
    focusGrid();
    const row = s.visibleRows[hit.ri];
    if (row && selectRowOnClick) rowSelect.click(row, hit.ri, e);
    if (row && onRowClicked) onRowClicked(row, hit.ri);
  };

  const onBodyMouseOver = (e: React.MouseEvent) => {
    if (rowNumbersApi.onMouseOver(e)) return;
    const mode = dragMode.current;
    if (!mode) return;
    const hit = cellFromEvent(e.target);
    if (!hit) return;
    const s = stateRef.current;
    if (mode === 'select') {
      if (!s.activeCell) return;
      const prior = s.selectionRanges.slice(0, -1);
      const last = s.selectionRanges[s.selectionRanges.length - 1];
      if (last && last.end.rowIndex === hit.ri && last.end.colIndex === hit.ci) return;
      engine.setSelectionRanges([...prior, { start: s.activeCell, end: { rowIndex: hit.ri, colIndex: hit.ci } }]);
      return;
    }
    const src = fillSource.current;
    if (!src) return;
    const n = normalizeRect(src);
    // Extend along the dominant axis only, like a spreadsheet fill
    const dRow = hit.ri < n.r0 ? n.r0 - hit.ri : hit.ri > n.r1 ? hit.ri - n.r1 : 0;
    const dCol = hit.ci < n.c0 ? n.c0 - hit.ci : hit.ci > n.c1 ? hit.ci - n.c1 : 0;
    let r0 = n.r0;
    let r1 = n.r1;
    let c0 = n.c0;
    let c1 = n.c1;
    if (dRow >= dCol) {
      r0 = Math.min(n.r0, hit.ri);
      r1 = Math.max(n.r1, hit.ri);
    } else {
      c0 = Math.min(n.c0, hit.ci);
      c1 = Math.max(n.c1, hit.ci);
    }
    engine.setSelectionRanges([{ start: { rowIndex: r0, colIndex: c0 }, end: { rowIndex: r1, colIndex: c1 } }]);
  };

  const onBodyDoubleClick = (e: React.MouseEvent) => {
    if (isFormField(e.target)) return;
    const hit = cellFromEvent(e.target);
    if (!hit) return;
    if (hit.fill && enableFillHandle) {
      // Double-clicking the fill handle fills down as far as the data beside the block goes
      const s = stateRef.current;
      const cur = s.selectionRanges[s.selectionRanges.length - 1];
      const fill = cur && fillDownExtent(normalizeRect(cur), s.visibleColumns.length, (r, c) => {
        const at = s.visibleRows[r];
        const col = s.visibleColumns[c];
        return at && col && at.kind !== 'group' && at.kind !== 'detail' ? getCellValue(at, col) : undefined;
      });
      if (fill) {
        whenFillLoaded(() => cellEditing.reportFill(applySmartFill(fill.source, fill.target)));
        engine.setSelectionRanges([fill.target]);
      }
      return;
    }
    const row = stateRef.current.visibleRows[hit.ri];
    if (row && onRowDoubleClicked) onRowDoubleClicked(row, hit.ri);
    if (row && !row.total && (row.kind === 'group' || (row.hasChildren && hit.ci === 0))) {
      rowCtx.toggleExpand(row);
      return;
    }
    if ((props.editTrigger ?? 'doubleClick') === 'doubleClick') startEditing(hit.ri, hit.ci);
  };

  // `editTrigger="click"` and `"secondClick"`: the click that follows a press on a single cell opens its editor
  const clickEdits = useRef<{ ri: number; ci: number } | null>(null);
  const onBodyClick = (e: React.MouseEvent) => {
    const pending = clickEdits.current;
    clickEdits.current = null;
    if (!pending || e.button !== 0 || e.shiftKey || e.metaKey || e.ctrlKey || e.altKey) return;
    if (isFormField(e.target) || (e.target instanceof HTMLElement && e.target.closest('a'))) return;
    const hit = cellFromEvent(e.target);
    // A drag that ended on another cell is a selection, not a click
    if (!hit || hit.ri !== pending.ri || hit.ci !== pending.ci || stateRef.current.editingCell) return;
    startEditing(hit.ri, hit.ci);
  };

  const onBodyContextMenu = (e: React.MouseEvent) => {
    if (!enableContextMenu || isFormField(e.target)) return;
    const hit = cellFromEvent(e.target);
    if (!hit) return;
    e.preventDefault();
    setPopover({ kind: 'context', x: e.clientX, y: e.clientY, rowIndex: hit.ri, colIndex: hit.ci });
  };

  const onPinnedContextMenu = (e: React.MouseEvent) => {
    if (!props.enableRowPinning || !(e.target instanceof Element)) return;
    const el = e.target.closest<HTMLElement>('[data-pid]');
    const row = [...stateRef.current.pinnedTopRows, ...stateRef.current.pinnedBottomRows].find((r) => String(r.id) === el?.dataset.pid);
    const items = row ? (menusPart.get()?.pinnedRowMenu({ engine, props, t }, row.id) ?? []) : [];
    if (!el || items.length === 0) return;
    e.preventDefault();
    setPopover({ kind: 'actions', x: e.clientX, y: e.clientY, items, opener: el });
  };

  const onBodyDragOver = rowDrag.over;
  const onBodyDrop = rowDrag.drop;

  // ---------- Keyboard ----------
  /** The text to copy or cut, or null when `onBeforeCopy` or `onBeforeCut` stopped it */
  const clipboardText = (range: CellRange, kind: 'copy' | 'cut', withHeaders = false): string | null => {
    const text = clipboardJson
      ? rangeToJson(range, stateRef.current.visibleRows, stateRef.current.visibleColumns, getEvaluatedValue)
      : copyRangeToTSV(range, withHeaders, true);
    // A read-only grid copies but does not cut
    if (kind === 'cut' && stateRef.current.readOnly) return null;
    const hook = kind === 'copy' ? props.onBeforeCopy : props.onBeforeCut;
    return hook?.({ text, range }) === false ? null : text;
  };
  /** Copies the selected rows on show. False when none is on show, `onBeforeCopy` stopped it or the browser refused. */
  const copySelectedRowsRef = useRef<(headers: boolean) => Promise<boolean>>(async () => false);
  copySelectedRowsRef.current = async (headers) => {
    const found = selectedRowsText(stateRef.current, (range, h) => copyRangeToTSV(range, h, true), headers);
    if (!found || props.onBeforeCopy?.({ text: found.text, range: found.range }) === false) return false;
    return copyText(found.text);
  };
  /** Blanks cells unless `onBeforeDelete` stops it */
  const deleteCells = (ranges: CellRange[]) => {
    if (props.onBeforeDelete?.({ ranges }) === false) return;
    clearRanges(ranges);
  };

  const clipboardKeys = useClipboardKeys({
    onFail: () => showNotice(t('clipboardFailed')),
    read: (kind) => {
      const s = stateRef.current;
      const range = s.selectionRanges[s.selectionRanges.length - 1];
      if (!range) return null;
      const text = clipboardText(range, kind === 'x' ? 'cut' : 'copy');
      return text === null ? null : { text, html: rangeToHtml(range) };
    },
    onCut: () => {
      const s = stateRef.current;
      const range = s.selectionRanges[s.selectionRanges.length - 1];
      if (range) clearRanges([range], 'Cut', 'cut');
    },
    onPasteText: pasteText,
  });

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    // The app's own key for an action, else the grid's key, given as `legacy`
    const act = (action: ShortcutAction, legacy: boolean) => (shortcuts.has(action) ? shortcuts.matches(action, e) : legacy);
    // onCellKeyDown has run already. If it called preventDefault, the key is the app's.
    if (props.onCellKeyDown && e.nativeEvent.defaultPrevented) return;
    if (headerNav.onKeyDown(e)) return;
    if (focusCellControls && e.key === 'Escape' && !stateRef.current.editingCell && !e.nativeEvent.defaultPrevented && inBodyCell(e.target, e.currentTarget)) {
      e.preventDefault();
      focusGrid();
      return;
    }
    if (e.target !== e.currentTarget && isFormField(e.target)) return;
    const s = stateRef.current;
    if (s.editingCell) return;
    const mod = e.metaKey || e.ctrlKey;
    const key = e.key;
    const lower = key.toLowerCase();
    const rCount = s.visibleRows.length;
    const cCount = s.visibleColumns.length;

    if (mod && !e.shiftKey && !e.altKey && (lower === 'c' || lower === 'x' || lower === 'v')) {
      // Firefox sends no clipboard event to the grid body, so fall back if none arrives
      clipboardKeys.arm(lower);
      return;
    }
    const findKey = shortcuts.has('find')
      ? shortcuts.matches('find', e) && find.onKeyDown({ key: 'f', ctrlKey: true, metaKey: false, shiftKey: false, altKey: false, preventDefault: () => e.preventDefault() })
      : find.onKeyDown(e);
    if (findKey) return;
    const wantsRedo = act('redo', mod && ((lower === 'z' && e.shiftKey) || lower === 'y'));
    if (wantsRedo || act('undo', mod && lower === 'z' && !e.shiftKey)) {
      e.preventDefault();
      if (wantsRedo) redo();
      else undo();
      return;
    }
    if (rowResize.onKey(e)) return;
    if (enableRowDrag && e.altKey && e.shiftKey && !mod && (key === 'ArrowUp' || key === 'ArrowDown')) {
      // Swallowed even when the row cannot move, so Alt+Shift+Down never opens the column menu
      rowDrag.moveByKey(key === 'ArrowUp' ? -1 : 1);
      e.preventDefault();
      return;
    }
    // Keyboard access to the menus: Alt+Down opens the column menu for the active
    // column, Shift+F10 or the Menu key opens the cell context menu.
    const activeForMenu = s.activeCell;
    const wantsColumnMenu = act('columnMenu', key === 'ArrowDown' && e.altKey && !e.shiftKey);
    if (activeForMenu && (wantsColumnMenu || act('contextMenu', key === 'ContextMenu' || (key === 'F10' && e.shiftKey)))) {
      const cellEl = document.getElementById(`${gridId}-active`);
      const rect = cellEl?.getBoundingClientRect() ?? e.currentTarget.getBoundingClientRect();
      e.preventDefault();
      if (wantsColumnMenu) {
        const menuCol = s.visibleColumns[activeForMenu.colIndex];
        if (menuCol && enableColumnMenu) {
          setPopover({ kind: 'column', x: rtl ? rect.right : rect.left, y: rect.bottom + 2, column: menuCol, tab: 'general' });
        }
      } else if (enableContextMenu) {
        setPopover({
          kind: 'context',
          x: rtl ? rect.right - 12 : rect.left + 12,
          y: rect.bottom,
          rowIndex: activeForMenu.rowIndex,
          colIndex: activeForMenu.colIndex,
        });
      }
      return;
    }
    if (sheet.onKeyDown(e)) return;
    if (act('selectAll', mod && lower === 'a')) {
      if (rCount === 0 || cCount === 0) return;
      e.preventDefault();
      const start: CellAddress = s.activeCell ?? { rowIndex: 0, colIndex: 0 };
      engine.batch(() => {
        if (!s.activeCell) engine.setActiveCell(start);
        engine.setSelectionRanges([
          { start: { rowIndex: 0, colIndex: 0 }, end: { rowIndex: rCount - 1, colIndex: cCount - 1 } },
        ]);
      });
      return;
    }

    const active = s.activeCell;
    if (!active) {
      if (key.startsWith('Arrow') && rCount > 0 && cCount > 0) {
        e.preventDefault();
        selectCell(rowRange.startIndex, 0);
      }
      return;
    }
    if (rCount === 0 || cCount === 0) return;

    const last = s.selectionRanges[s.selectionRanges.length - 1];
    const cursor = e.shiftKey && last ? last.end : active;
    const pageRows = Math.max(1, Math.floor(bodyViewHeight / (effectiveRowHeight + rowGap)) - 1);
    let target: [number, number] | null = null;

    switch (key) {
      case 'ArrowUp':
        target = [mod ? 0 : cursor.rowIndex - 1, cursor.colIndex];
        break;
      case 'ArrowDown':
        target = [mod ? rCount - 1 : cursor.rowIndex + 1, cursor.colIndex];
        break;
      case 'ArrowLeft':
      case 'ArrowRight': {
        const step = columnStepForKey(key, rtl);
        target = [cursor.rowIndex, mod ? (step < 0 ? 0 : cCount - 1) : cursor.colIndex + step];
        break;
      }
      case 'Home':
        target = [mod ? 0 : cursor.rowIndex, 0];
        break;
      case 'End':
        target = [mod ? rCount - 1 : cursor.rowIndex, cCount - 1];
        break;
      case 'PageUp':
        target = [cursor.rowIndex - pageRows, cursor.colIndex];
        break;
      case 'PageDown':
        target = [cursor.rowIndex + pageRows, cursor.colIndex];
        break;
      default:
        break;
    }
    if (target) {
      e.preventDefault();
      const go = askNavigate(navigateToNextCell, {
        key,
        previousCell: cursor,
        nextCell: { rowIndex: Math.max(0, Math.min(rCount - 1, target[0])), colIndex: Math.max(0, Math.min(cCount - 1, target[1])) },
        event: e.nativeEvent,
        api,
      });
      if (go.kind === 'stay') return;
      if (go.kind === 'to') selectCell(go.cell.rowIndex, go.cell.colIndex, e.shiftKey ? 'extend' : 'replace');
      else selectCell(target[0], target[1], e.shiftKey ? 'extend' : 'replace');
      return;
    }

    if (key === 'Tab') {
      const dc = e.shiftKey ? -1 : 1;
      let r = active.rowIndex;
      let c = active.colIndex + dc;
      if (c >= cCount) {
        c = 0;
        r += 1;
      } else if (c < 0) {
        c = cCount - 1;
        r -= 1;
      }
      const leaves = r < 0 || r >= rCount;
      const go = askNavigate(navigateToNextCell, {
        key,
        previousCell: active,
        nextCell: leaves ? null : { rowIndex: r, colIndex: c },
        event: e.nativeEvent,
        api,
      });
      if (go.kind === 'default' && leaves) return; // let focus leave the grid
      e.preventDefault();
      if (go.kind === 'to') selectCell(go.cell.rowIndex, go.cell.colIndex);
      else if (go.kind === 'default') selectCell(r, c);
      return;
    }

    const row = s.visibleRows[active.rowIndex];
    const col = s.visibleColumns[active.colIndex];

    // Enter on a row actions cell moves focus to its first button
    if (key === 'Enter' && !mod && !e.altKey && hasCellControls(col) && focusRowActions(document.getElementById(`${gridId}-active`))) {
      e.preventDefault();
      return;
    }
    if (
      focusCellControls &&
      key === 'Enter' &&
      !mod &&
      !e.altKey &&
      row &&
      row.kind !== 'group' &&
      !(col && isCellEditable(col, row, stateRef.current.treeData, stateRef.current.readOnly)) &&
      focusCellControl(document.getElementById(`${gridId}-active`))
    ) {
      e.preventDefault();
      return;
    }
    if (act('startEdit', key === 'Enter' || key === 'F2')) {
      e.preventDefault();
      if (row && !row.total && (row.kind === 'group' || (row.hasChildren && active.colIndex === 0 && key === 'Enter' && !col?.editable))) {
        rowCtx.toggleExpand(row);
      } else if (!startEditing(active.rowIndex, active.colIndex) && key === 'Enter') {
        selectCell(active.rowIndex + (e.shiftKey ? -1 : 1), active.colIndex);
      }
      return;
    }
    if (act('clearCells', key === 'Backspace' || key === 'Delete')) {
      e.preventDefault();
      deleteCells(s.selectionRanges.length > 0 ? s.selectionRanges : [{ start: active, end: active }]);
      return;
    }
    if (key === 'Escape') {
      if (s.selectionRanges.length > 1 || (last && (last.start.rowIndex !== last.end.rowIndex || last.start.colIndex !== last.end.colIndex))) {
        engine.setActiveCell(active);
      }
      return;
    }
    // Fill right, left and up have no key until the app sets one in `keyboardShortcuts`
    // Keys the app gave to fill up, right or left come first. Ctrl+D, with or without Shift, fills down as it always has.
    const way = shortcuts.matches('fillUp', e)
      ? 'up'
      : shortcuts.matches('fillRight', e)
        ? 'right'
        : shortcuts.matches('fillLeft', e)
          ? 'left'
          : act('fillDown', mod && lower === 'd')
            ? 'down'
            : null;
    if (way && last) {
      // Ctrl+D fills down from the first row. Fill right, left and up work the same from the other edges.
      const fill = fillFromEdge(normalizeRect(last), way);
      if (fill) {
        e.preventDefault();
        whenFillLoaded(() => cellEditing.reportFill(applySmartFill(fill.source, fill.target)));
      }
      return;
    }
    if (columnSelectApi.onKeyDown(e)) return;
    if (!selectsRows && rowNumbersApi.onKeyDown(e)) return;
    if (key === ' ') {
      if (row && col?.dataType === 'boolean') {
        const editable = isCellEditable(col, row, stateRef.current.treeData, stateRef.current.readOnly);
        if (editable) {
          e.preventDefault();
          commitCellEdit(row.id, col.key, !getCellValue(row, col), 'Cell Edit', 'toggle');
          return;
        }
      }
      if (selectsRows && row && (row.kind !== 'group' || engine.getGroupSelection(row) !== null)) {
        e.preventDefault();
        rowCtx.toggleRowSelected(row, active.rowIndex, e.shiftKey);
        return;
      }
      if (row && !row.total && (row.kind === 'group' || row.hasChildren)) {
        e.preventDefault();
        rowCtx.toggleExpand(row);
        return;
      }
    }
    // Typing replaces the cell content, like a spreadsheet
    if (key.length === 1 && !mod && !e.altKey) {
      if (startEditing(active.rowIndex, active.colIndex, key)) e.preventDefault();
    } else if (!mod && !e.altKey && isImeKey({ key, keyCode: e.keyCode, isComposing: e.nativeEvent.isComposing })) {
      // An input method has the key: open the editor empty, so the composition goes on in it
      startEditing(active.rowIndex, active.colIndex, '');
    }
  };

  const onCopy = (e: React.ClipboardEvent, cut = false) => {
    if (e.target !== e.currentTarget && isFormField(e.target)) return;
    const s = stateRef.current;
    const range = s.selectionRanges[s.selectionRanges.length - 1];
    if (!range) return;
    clipboardKeys.disarm(cut ? 'x' : 'c');
    const text = clipboardText(range, cut ? 'cut' : 'copy');
    if (text === null) return;
    e.preventDefault();
    e.clipboardData.setData('text/plain', text);
    e.clipboardData.setData('text/html', rangeToHtml(range));
    if (cut) clearRanges([range], 'Cut', 'cut');
  };

  const onPaste = (e: React.ClipboardEvent) => {
    if (e.target !== e.currentTarget && isFormField(e.target)) return;
    clipboardKeys.disarm('v');
    e.preventDefault();
    pasteText(e.clipboardData.getData('text/plain'));
  };

  // ---------- Derived view data ----------
  const selectionStats = useMemo(() => {
    let cells = 0;
    for (const r of rects) cells += (r.r1 - r.r0 + 1) * (r.c1 - r.c0 + 1);
    if (cells <= 1) return null;
    if (cells > MAX_STATS_CELLS) return { count: cells, numericCount: 0, sum: 0, avg: null, min: null, max: null };
    return computeSelectionStats(ranges, getEvaluatedValue);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rects, ranges, getEvaluatedValue, state.dataVersion]);

  const chartModel = useMemo<{ data: ChartDatum[]; series: ChartSeries[]; format?: ChartFormat }>(() => {
    const empty = { data: [], series: [] };
    if (!chartState.open) return empty;
    const cols = state.visibleColumns;
    let rowFrom = 0;
    let rowTo = Math.min(state.visibleRows.length, 24) - 1;
    let labelIdx = cols.findIndex((c) => !c.dataType || c.dataType === 'text' || c.dataType === 'badge' || c.dataType === 'select');
    let valueIdx = cols.findIndex((c) => isNumericColumn(c));
    let valueIdxs = valueIdx === -1 ? [] : [valueIdx];
    if (currentRect && (currentRect.r1 > currentRect.r0 || currentRect.c1 > currentRect.c0)) {
      rowFrom = currentRect.r0;
      rowTo = Math.min(currentRect.r1, currentRect.r0 + 23);
      valueIdxs = [];
      for (let c = currentRect.c0; c <= currentRect.c1; c++) {
        if (isNumericColumn(cols[c])) valueIdxs.push(c);
      }
      valueIdxs = valueIdxs.slice(0, 8);
      valueIdx = valueIdxs.length ? valueIdxs[0] : -1;
      for (let c = currentRect.c0; c <= currentRect.c1; c++) {
        if (!isNumericColumn(cols[c]) && cols[c].dataType !== 'sparkline') {
          labelIdx = c;
          break;
        }
      }
    }
    if (valueIdx === -1) return empty;
    if (labelIdx === -1) labelIdx = 0;
    const out: ChartDatum[] = [];
    const rowsAt: GridRow<T>[] = [];
    const extra: number[][] = valueIdxs.map(() => []);
    for (let r = rowFrom; r <= rowTo; r++) {
      const row = state.visibleRows[r];
      if (!row || row.kind === 'detail') continue;
      const val = Number(getEvaluatedValue(r, valueIdx));
      const label = row.kind === 'group' ? row.groupValue : getEvaluatedValue(r, labelIdx);
      out.push({ label: String(label ?? t('rowLabel', { n: r + 1 })), value: Number.isNaN(val) ? 0 : val });
      rowsAt.push(row);
      valueIdxs.forEach((vi, k) => {
        const n = Number(getEvaluatedValue(r, vi));
        extra[k].push(Number.isNaN(n) ? 0 : n);
      });
    }
    const series = valueIdxs.length > 1 ? valueIdxs.map((vi, k) => ({ name: cols[vi].title, values: extra[k] })) : [];
    const valueCols = (valueIdxs.length ? valueIdxs : [valueIdx]).map((i) => cols[i]);
    return { data: out, series, format: chartFormat(valueCols, rowsAt) };
  }, [chartState.open, state.visibleRows, state.visibleColumns, getEvaluatedValue, currentRect, t]);

  // ---------- Render rows ----------
  const slotCount = Math.max(8, Math.ceil((rowRange.items.length + 2) / 8) * 8);
  const formulasSeen = formulaSeen.current;
  const editing = state.editingCell;
  const fillRow = enableFillHandle && !state.readOnly && currentRect && !editing ? currentRect.r1 : -1;
  const fillColIndex = currentRect ? currentRect.c1 : -1;

  const bodyRows: React.ReactNode[] = [];
  for (const item of rowRange.items) {
    const row = state.visibleRows[item.index];
    const isDetail = row?.kind === 'detail';
    const groupSel = row ? engine.getGroupSelection(row) : null;
    const styling = row && rowStyling ? rowStyling(row) : null;
    bodyRows.push(
      <GridRowView<T>
        key={item.index % slotCount}
        row={row}
        rowIndex={item.index}
        top={item.offset - rebase}
        height={item.size - rowGap}
        layout={layout}
        colStart={colStart}
        colEnd={colEnd}
        activeCol={state.activeCell && state.activeCell.rowIndex === item.index ? state.activeCell.colIndex : -1}
        editingCol={editing && editing.rowIndex === item.index ? editing.colIndex : -1}
        rangeKey={isDetail ? '' : rowRangeKey(rects, item.index)}
        fillCol={fillRow === item.index ? fillColIndex : -1}
        selected={row ? (groupSel ? groupSel === 'all' : state.selectedRowIds.has(row.id)) : false}
        partial={groupSel ? groupSel === 'some' : undefined}
        dragOver={row ? dragOverRowId === row.id : false}
        dropPosition={row && rowDrag.dropMark && rowDrag.dropMark.id === row.id ? rowDrag.dropMark.position : undefined}
        masterExpanded={row ? state.expandedMasterRows.has(row.id) : false}
        remote={row && RemoteCursorAnnouncer ? remoteByRow.get(String(row.id)) : undefined}
        find={find.highlight}
        dataTick={formulasSeen && row ? rowDataTick(row) : 0}
        errorTick={state.validationErrors}
        editTick={editing && editing.rowIndex === item.index ? cellEditing.tick : 0}
        changeTick={state.pendingChanges}
        sheetTick={sheet.tick}
        spanTick={spanMap}
        ctx={rowCtx}
        extraClass={styling?.className}
        extraStyle={styling?.style}
        selectable={row && layout.selectsRows ? engine.isRowSelectable(row) : undefined}
        rowNumber={rowNums && row ? rowNums.at(item.index) : undefined}
        flashes={row ? flashRows.get(row.id) : undefined}
      />
    );
  }

  const pinnedRow = (row: GridRow<T>, kind: 'top' | 'bottom') => {
    const styling = rowStyling?.(row, kind);
    const own = gridOptions.getRowHeight?.(row);
    return (
      <GridRowView<T>
        key={`${kind}-${String(row.id)}`}
        row={row}
        rowIndex={-1}
        top={0}
        height={own !== undefined && Number.isFinite(own) && own > 0 ? own : effectiveRowHeight}
        layout={layout}
        colStart={colStart}
        colEnd={colEnd}
        activeCol={-1}
        editingCol={-1}
        rangeKey=""
        fillCol={-1}
        selected={state.selectedRowIds.has(row.id)}
        dragOver={false}
        masterExpanded={false}
        dataTick={0}
        errorTick={null}
        spanTick={null}
        pinned={kind}
        ctx={rowCtx}
        extraClass={styling?.className}
        extraStyle={styling?.style}
      />
    );
  };

  // ---------- Popover content ----------
  const closePopover = useCallback(() => setPopover(null), []);

  /** Runs a clipboard action, and says so when the browser refuses or has no clipboard. */
  const withClipboard = async (action: (c: Clipboard) => Promise<unknown>): Promise<void> => {
    try {
      if (!navigator.clipboard) throw new Error('No clipboard');
      await action(navigator.clipboard);
    } catch {
      showNotice(t('clipboardFailed'));
    }
  };

  /** Copies text, with a textarea fallback for pages without the async clipboard. Says so when both fail. */
  const copyText = async (text: string): Promise<boolean> => {
    const ok = await writeClipboardText(text);
    if (!ok) showNotice(t('clipboardFailed'));
    return ok;
  };

  const buildContextItems = (rowIndex: number, colIndex: number): MenuEntry[] => {
    const s = stateRef.current;
    const range: CellRange =
      s.selectionRanges[s.selectionRanges.length - 1] ?? {
        start: { rowIndex, colIndex },
        end: { rowIndex, colIndex },
      };
    const write = (text: string) => {
      void copyText(text);
    };
    const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform ?? '');
    const k = (letter: string) => (isMac ? `⌘${letter}` : `Ctrl+${letter}`);
    const items: MenuEntry[] = [
      {
        key: 'copy',
        label: t('copy'),
        icon: 'copy',
        shortcut: k('C'),
        onSelect: () => {
          const text = clipboardText(range, 'copy');
          if (text !== null) write(text);
        },
      },
      {
        key: 'copyWithHeaders',
        label: t('copyWithHeaders'),
        onSelect: () => {
          const text = clipboardText(range, 'copy', true);
          if (text !== null) write(text);
        },
      },
      ...(selectedRowRanges(s).length > 0
        ? [{ key: 'copyRows', label: t('copyRows'), onSelect: () => void copySelectedRowsRef.current(false) }]
        : []),
      {
        key: 'cut',
        label: t('cut'),
        icon: 'cut',
        shortcut: k('X'),
        onSelect: () => {
          const text = clipboardText(range, 'cut');
          if (text === null) return;
          // Only clear once the clipboard holds the data
          void copyText(text).then((ok) => {
            if (ok) clearRanges([range], 'Cut', 'cut');
          });
        },
      },
      {
        key: 'paste',
        label: t('paste'),
        icon: 'paste',
        shortcut: k('V'),
        onSelect: () => {
          void withClipboard((c) => c.readText().then((text) => pasteText(text)));
        },
      },
      { key: 'clearCells', label: t('clearCells'), icon: 'trash', shortcut: 'Del', onSelect: () => deleteCells(s.selectionRanges) },
    ];
    const menuRow = s.visibleRows[rowIndex];
    const sse = s.serverSide.enabled ? engine.serverEditing() : null;
    if (!s.readOnly && menuRow && menuRow.kind !== 'group' && menuRow.kind !== 'detail' && (!sse || sse.add || sse.remove)) {
      // A flat server-side grid passes the row's place in the result. Grouped, the server decides.
      const rawAt = sse ? (s.grouping.columns.length > 0 ? -1 : rowIndex) : s.rawRows.findIndex((r) => r.id === menuRow.id);
      const doomed = s.selectedRowIds.has(menuRow.id) ? Array.from(s.selectedRowIds) : [menuRow.id];
      items.push({ kind: 'separator', key: 'separatorRows' });
      if (!sse || sse.add) {
        items.push(
          { key: 'insertRowAbove', label: t('insertRowAbove'), onSelect: () => insertRow(rawAt) },
          { key: 'insertRowBelow', label: t('insertRowBelow'), onSelect: () => insertRow(rawAt < 0 ? rawAt : rawAt + 1) }
        );
      }
      if (!sse || sse.remove) items.push({ key: 'deleteRows', label: t('deleteRows'), icon: 'trash', onSelect: () => deleteRows(doomed) });
      const pins = menusPart.get()?.pinMenuItems({ engine, props, t }, menuRow, s.selectedRowIds) ?? [];
      if (pins.length > 0) items.push({ kind: 'separator', key: 'separatorPins' }, ...pins);
    }
    const pivotColumn = s.visibleColumns[colIndex];
    if (onPivotDrillDown && s.pivot.enabled && menuRow && pivotColumn) {
      const records = enterprisePart.get()?.getPivotRecords(menuRow, pivotColumn) ?? [];
      if (records.length > 0) {
        items.push(
          { kind: 'separator', key: 'separatorPivot' },
          { key: 'pivotShowRecords', label: t('pivotShowRecords'), onSelect: () => onPivotDrillDown({ row: menuRow, column: pivotColumn, records, api }) }
        );
      }
    }
    if (enableCharts) {
      items.push({ kind: 'separator', key: 'separatorChart' }, { key: 'chartRange', label: t('chartRange'), icon: 'chart', onSelect: () => setChartState({ open: true, type: 'bar' }) });
    }
    items.push(
      { kind: 'separator', key: 'separatorExport' },
      { key: 'exportXlsx', label: `${t('export')} ${t('exportXlsx')}`, icon: 'download', onSelect: () => exportAs('xlsx') },
      { key: 'exportCsv', label: `${t('export')} ${t('exportCsv')}`, onSelect: () => exportAs('csv') }
    );
    items.push(...sheet.contextItems(rowIndex, colIndex));
    if (getContextMenuItems) {
      const extra = getContextMenuItems({
        row: s.visibleRows[rowIndex],
        column: s.visibleColumns[colIndex],
        rowIndex,
        colIndex,
        api,
      });
      if (extra.length > 0) items.push({ kind: 'separator', key: 'separatorCustom' }, ...extra);
    }
    if (contextMenuItems) {
      return contextMenuItems(
        { row: s.visibleRows[rowIndex], column: s.visibleColumns[colIndex], rowIndex, colIndex, api },
        items
      );
    }
    return items;
  };

  // The hovered column is marked in the DOM, so a pointer move draws no row again
  useEffect(() => {
    const root = rootRef.current;
    if (!highlightHoveredColumn || !root) return;
    let col = '';
    const mark = (next: string) => {
      if (next === col) return;
      for (const el of Array.from(root.querySelectorAll('.cg-col-hover'))) el.classList.remove('cg-col-hover');
      col = next;
      if (!col) return;
      for (const el of Array.from(root.querySelectorAll(`.cg-header-cell[data-col-key][aria-colindex="${col}"], .cg-cell[data-ci][aria-colindex="${col}"]`))) {
        el.classList.add('cg-col-hover');
      }
    };
    const over = (e: MouseEvent) => {
      const cell = (e.target as Element).closest?.('.cg-header-cell[data-col-key], .cg-cell[data-ci]');
      mark(cell?.getAttribute('aria-colindex') ?? '');
    };
    const out = () => mark('');
    root.addEventListener('mouseover', over);
    root.addEventListener('mouseleave', out);
    return () => {
      root.removeEventListener('mouseover', over);
      root.removeEventListener('mouseleave', out);
      mark('');
    };
  }, [highlightHoveredColumn]);

  const activeAddressLabel = state.activeCell
    ? `${colIndexToLetter(state.activeCell.colIndex)}${state.activeCell.rowIndex + 1}`
    : '';
  const filterCount = state.filters.length + (state.quickSearch ? 1 : 0) + (state.compoundFilter ? 1 : 0);
  const showLoading = loading || (serverSide && state.serverSide.initialLoad) || partsLoading;
  const isEmpty = !showLoading && rowCount === 0;
  const groupedColumns = state.grouping.columns
    .map((k) => state.columns.find((c) => c.key === k))
    .filter((c): c is ColumnDef<T> => Boolean(c));

  const SideBarView = sideBarControl.part?.SideBar;
  const sideBarAtStart = sideBarControl.options.position === 'start';
  const sideBarNode = sideBarControl.enabled
    ? (SideBarView ? (
        <SideBarView<T>
          options={sideBarControl.options}
          open={sideBarControl.open}
          onOpen={sideBarControl.setOpen}
          api={api}
          engine={controlEngine}
          state={state}
          t={t}
          localeText={localeText}
          locale={gridOptions.locale}
        />
      ) : (
        // Holds the strip's place while the part loads
        <div className={`cg-sidebar ${sideBarAtStart ? 'cg-sidebar-start' : 'cg-sidebar-end'}`} aria-hidden="true">
          <div className="cg-sidebar-strip" />
        </div>
      ))
    : null;
  const sideBarStart = sideBarAtStart ? sideBarNode : null;
  const sideBarEnd = sideBarAtStart ? null : sideBarNode;

  // Hidden until the saved layout is applied, so the default one never shows
  const rootStyle: React.CSSProperties = { ...(persistState && !panelsRuntime && panelsPart.status() !== 'failed' && { visibility: 'hidden' as const }), height, ...(minHeight !== undefined && { minHeight }), ...(maxHeight !== undefined && { maxHeight }), ...style, ...rootProps?.style };

  return (
    <IconOverridesContext.Provider value={icons}>
    <div
      {...rootProps}
      {...rootAttrs}
      ref={rootRef}
      className={`cg-vars cg-root ${themeClass}${className ? ` ${className}` : ''}${touch ? ' cg-touch' : ''}${fullScreen.className}${lineClasses(props)}${rootProps?.className ? ` ${rootProps.className}` : ''}`}
      style={rootStyle}
      dir={direction}
      data-theme={toAutoPair(theme) ? 'auto' : (theme as string)}
    >
      {showToolbar && replacePart(renderToolbar, api, (
        <Toolbar<T>
          items={toolbarItemList}
          api={api}
          t={t}
          searchText={searchText}
          onSearch={(text) => {
            engine.setQuickSearch(text);
            // A controlled parent may have refused the change
            setSearchText(engine.getState().quickSearch);
          }}
          filterCount={filterCount}
          onClearFilters={() => controlEngine.clearFilters()}
          pivot={enablePivotSwitch && state.pivot.valueColumns.length > 0 ? { on: state.pivot.enabled, toggle: () => engine.setPivot({ enabled: !engine.getState().pivot.enabled }) } : null}
          calc={
            enableCalculatedColumns
              ? (button) => {
                  const r = button.getBoundingClientRect();
                  expressionPart.request();
                  setPopover({ kind: 'calc', x: rtl ? r.left : r.right, y: r.bottom + 4, opener: button });
                }
              : null
          }
          density={props.showDensityToggle ? { label: `${t('density')}: ${t(densityKey(densityState.density))}`, next: () => setAnnouncement(t('announceDensity', { name: t(densityKey(densityState.next())) })) } : null}
          chart={enableCharts ? { open: chartState.open, toggle: () => setChartState((c) => ({ ...c, open: !c.open })) } : null}
          openMenu={(kind, button) => {
            const r = button.getBoundingClientRect();
            setPopover({ kind, x: rtl ? r.left : r.right, y: r.bottom + 4, opener: button });
          }}
          fullScreen={fullScreen.enabled ? { on: fullScreen.on, toggle: fullScreen.toggle } : null}
          extras={toolbarExtras}
        />
      ))}

      {showFormulaBar && replacePart(renderFormulaBar, api, (
        <div className="cg-formula-bar">
          <span className="cg-formula-address">{activeAddressLabel || ' '}</span>
          <span className="cg-formula-fx" aria-hidden="true">
            fx
          </span>
          <input
            className="cg-formula-input"
            value={formulaBarValue}
            spellCheck={false}
            placeholder={t('formulaPlaceholder')}
            aria-label={t('formulaLabel')}
            onChange={(e) => setFormulaBarValue(e.target.value)}
            onKeyDown={(e) => {
              e.stopPropagation();
              const active = stateRef.current.activeCell;
              if (e.key === 'Enter' && active) {
                const row = stateRef.current.visibleRows[active.rowIndex];
                const col = stateRef.current.visibleColumns[active.colIndex];
                const editable =
                  row &&
                  col &&
                  row.kind !== 'group' &&
                  row.kind !== 'detail' &&
                  (!stateRef.current.serverSide.enabled || stateRef.current.serverSide.editable) &&
                  isCellEditable(col, row, stateRef.current.treeData, stateRef.current.readOnly);
                const outcome = row && col && editable ? cellEditing.commitFormulaBar(row, col, formulaBarValue) : 'done';
                // A blocked entry stays in the bar. A reverted one goes back to what the cell holds.
                if (outcome === 'blocked') return;
                if (outcome === 'reverted' && active && col) {
                  setFormulaBarValue(formulaBarText(getRawFormulaOrValue(active.rowIndex, active.colIndex), col));
                }
                focusGrid();
              } else if (e.key === 'Escape') {
                const raw = active ? getRawFormulaOrValue(active.rowIndex, active.colIndex) : '';
                setFormulaBarValue(formulaBarText(raw, active ? stateRef.current.visibleColumns[active.colIndex] : undefined));
                focusGrid();
              }
            }}
          />
        </div>
      ))}

      {showGroupPanel && (
        <div
          className={`cg-group-panel${groupPanelOver ? ' cg-group-panel-over' : ''}`}
          onDragOver={(e) => {
            if (!draggingColumn.current) return;
            e.preventDefault();
            if (!groupPanelOver) setGroupPanelOver(true);
          }}
          onDragLeave={() => setGroupPanelOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setGroupPanelOver(false);
            const key = draggingColumn.current ?? e.dataTransfer.getData(COLUMN_DRAG_MIME);
            draggingColumn.current = null;
            const dropped = state.columns.find((c) => c.key === key);
            if (key && !state.grouping.columns.includes(key) && (!dropped || canGroupColumn(dropped))) {
              engine.setGrouping({ columns: [...state.grouping.columns, key] });
            }
          }}
        >
          <Icon name="group" />
          {groupedColumns.length === 0 ? (
            <span className="cg-muted">{t('groupPanelHint')}</span>
          ) : (
            groupedColumns.map((col, i) => (
              <React.Fragment key={col.key}>
                {i > 0 && <Icon name="chevronRight" size={11} className="cg-muted" />}
                <span className="cg-chip">
                  {col.title}
                  <button
                    type="button"
                    className="cg-chip-remove"
                    aria-label={`${t('ungroup')}: ${col.title}`}
                    onClick={() => engine.setGrouping({ columns: state.grouping.columns.filter((k) => k !== col.key) })}
                  >
                    <Icon name="close" size={10} />
                  </button>
                </span>
              </React.Fragment>
            ))
          )}
        </div>
      )}

      <div className="cg-main" style={autoHeightStyle}>
        {sideBarStart}
        <div
          ref={viewportRef}
          className="cg-viewport"
          role={state.treeData.enabled || state.masterDetail.enabled || state.grouping.columns.length > 0 ? 'treegrid' : 'grid'}
          tabIndex={0}
          aria-rowcount={state.serverSide.moreRows ? -1 : rowCount + 1 + layout.bandRows}
          aria-colcount={layout.columns.length}
          aria-multiselectable={gridOptions.selectionMode !== 'single'}
          aria-busy={showLoading || state.serverSide.showingPrevious || undefined}
          data-cg-previous={state.serverSide.showingPrevious || undefined}
          {...gridAttrs}
          aria-activedescendant={headerNav.activeId ?? (state.activeCell ? `${gridId}-active` : undefined)}
          style={{ '--cg-viewport-width': `${viewport.width}px`, ...(zoom !== 1 ? { zoom } : null) } as React.CSSProperties}
          onScroll={onScroll}
          onKeyDown={onKeyDown}
          onCopy={(e) => onCopy(e)}
          onCut={(e) => onCopy(e, true)}
          onPaste={onPaste}
        >
          <div ref={headerRef} className="cg-header" role="rowgroup" style={{ width: layout.totalWidth, ...headerSizeStyle({ headerHeight, groupHeaderHeight, floatingFilterHeight }, autoHeaderHeight) }}>
            <Header<T>
              layout={layout}
              colStart={colStart}
              colEnd={colEnd}
              state={state}
              showFloatingFilters={showFloatingFilters}
              enableColumnMenu={enableColumnMenu}
              collapsedGroups={collapsedGroups}
              ctx={headerCtx}
              gridId={gridId}
              headerFocus={headerNav.target}
              selectableVersion={engine.getSelectableVersion()}
            />
            {state.pinnedTopRows.length > 0 && (
              <div className="cg-pinned-rows cg-pinned-rows-top" onContextMenu={onPinnedContextMenu}>
                {state.pinnedTopRows.map((row) => pinnedRow(row, 'top'))}
              </div>
            )}
          </div>

          <div
            className="cg-body"
            role="rowgroup"
            style={{ height: canvasHeight, width: layout.totalWidth }}
            onMouseDown={onBodyMouseDown}
            onMouseOver={onBodyMouseOver}
            onClick={props.editTrigger === 'click' || props.editTrigger === 'secondClick' ? onBodyClick : undefined}
            onDoubleClick={onBodyDoubleClick}
            onContextMenu={onBodyContextMenu}
            onDragOver={enableRowDrag ? onBodyDragOver : undefined}
            onDrop={enableRowDrag ? onBodyDrop : undefined}
          >
            <div
              className="cg-body-rows"
              style={canvasShift ? { transform: `translateY(${canvasShift}px)` } : undefined}
            >
              {bodyRows}
            </div>
            {state.editingCell && <FormulaRefsHost draft={assistCtx.draft} />}
            {touch && !state.editingCell && TouchHandles && <TouchHandles ranges={state.selectionRanges} rtl={rtl} />}
          </div>

          {(state.pinnedBottomRows.length > 0 || hasFooters) && (
            <div ref={bottomRef} className="cg-pinned-rows cg-pinned-rows-bottom" style={{ width: layout.totalWidth }} onContextMenu={onPinnedContextMenu}>
              {state.pinnedBottomRows.map((row) => pinnedRow(row, 'bottom'))}
              {hasFooters && (
                <FooterSlot<T>
                  layout={layout}
                  colStart={colStart}
                  colEnd={colEnd}
                  rows={state.processedRows}
                  dataVersion={state.dataVersion}
                  aggregate={!state.serverSide.enabled}
                  height={effectiveRowHeight}
                  t={t}
                  context={context}
                />
              )}
            </div>
          )}
        </div>
        {sideBarEnd}

        {showLoading && (
          <Overlay kind="loading" render={renderOverlay} className="cg-overlay cg-overlay-loading" role="status">
            <span className="cg-spinner" aria-hidden="true" />
            <span>{t('loading')}</span>
          </Overlay>
        )}
        {isEmpty && !state.serverSide.error && (
          <Overlay
            kind={filterCount > 0 ? 'noMatches' : 'empty'}
            render={renderOverlay}
            className="cg-overlay cg-overlay-empty"
            role="status"
            style={{ top: chrome.header }}
          >
            <span>{filterCount > 0 ? t('noMatches') : t('noRows')}</span>
            {filterCount > 0 && (
              <button type="button" className="cg-btn" onClick={() => controlEngine.clearFilters()}>
                {t('clearFilters')}
              </button>
            )}
          </Overlay>
        )}
        {state.serverSide.error && (
          <Overlay kind="error" render={renderOverlay} className="cg-overlay cg-overlay-empty" role="alert" style={{ top: chrome.header }}>
            <span>
              {t('loadError')}: {state.serverSide.error}
            </span>
            <button type="button" className="cg-btn" onClick={() => engine.refreshServerSide()}>
              {t('retry')}
            </button>
          </Overlay>
        )}
      </div>

      {chartState.open && IntegratedChart && (
        <IntegratedChart
          data={chartModel.data}
          series={chartModel.series.length > 1 ? chartModel.series : undefined}
          locale={gridOptions.locale}
          localeText={localeText}
          formatValue={chartModel.format}
          type={chartState.type}
          onTypeChange={(type) => setChartState({ open: true, type })}
          onClose={() => setChartState((c) => ({ ...c, open: false }))}
        />
      )}

      {showStatusBar && replacePart(renderStatusBar, api, (
        <StatusBar state={state} t={t} locale={gridOptions.locale} engine={engine} stats={selectionStats} loading={serverSide && state.serverSide.loading} zoom={enableZoom ? zoom : undefined} onZoom={setZoom} pageSizes={pageSizes} autoPageSize={autoPageSize} pageButtons={pageButtons} renderPager={renderPager} items={statusItemList} api={api} />
      ))}

      <div className="cg-sr-only" aria-live="polite">
        {announcement}
      </div>
      {find.open && FindBar && <FindBar {...find.bar} t={t} locale={gridOptions.locale} />}
      {recordForm.element}
      {HeldBar && hook.heldEdits.count > 0 && <HeldBar held={hook.heldEdits} t={t} onSave={() => void hook.saveEdits()} onRevert={hook.revertEdits} />}
      {notice.text !== null && <Notice text={notice.text} action={notice.action} dismissLabel={t('noticeDismiss')} onDismiss={notice.dismiss} />}
      {RemoteCursorAnnouncer && <RemoteCursorAnnouncer cursors={remoteCursors} t={t} fromEmpty={cursorsFromEmpty.current} />}
      {sheet.dialog && (
        <SheetDialogHost
          dialog={sheet.dialog}
          columns={state.visibleColumns as unknown as ColumnDef<unknown>[]}
          formats={sheet.formats}
          setFormats={sheet.setFormats}
          setNote={sheet.setNote}
          close={sheet.closeDialog}
          t={t}
          dir={direction}
          themeClass={themeClass}
          themeStyle={style}
          returnFocus={focusGrid}
        />
      )}
      {panelsRuntime && persistState && <panelsRuntime.PersistState engine={engine} option={persistState} />}
      {panelsRuntime && enableFullScreen && <panelsRuntime.FullScreenRuntime rootRef={rootRef} control={fullScreen} onChange={onFullScreenChange} />}
      {panelsRuntime && tooltips && <panelsRuntime.Tooltips options={tooltips} host={{ rootRef, themeClass, themeStyle: style, dir: direction }} />}

      {menus && popover?.kind === 'column' && (
        <menus.Popover dir={direction} x={popover.x} y={popover.y} onClose={closePopover} themeClass={themeClass} themeStyle={style} label={popover.column.title} returnFocus={focusGrid}>
          <menus.ColumnMenu
            column={popover.column}
            engine={controlEngine}
            state={state}
            t={t}
            locale={gridOptions.locale}
            initialTab={popover.tab}
            onAutoSize={(key) => autoSizeAsked([key])}
            onAutoSizeAll={() => autoSizeAsked()}
            onFilterShown={(shown) => filterGroupEvents.current[shown ? 'onFilterOpened' : 'onFilterClosed']?.({ ui: 'columnMenu', colKey: popover.column.key })}
            onClose={closePopover}
            chooseTotal={enableColumnTotals}
            transformItems={
              columnMenuItems
                ? (defaults) =>
                    columnMenuItems(
                      {
                        column: popover.column,
                        colIndex: stateRef.current.visibleColumns.findIndex((c) => c.key === popover.column.key),
                        api,
                      },
                      defaults
                    )
                : undefined
            }
          />
        </menus.Popover>
      )}
      {menus && popover?.kind === 'context' && (
        <menus.Popover dir={direction} x={popover.x} y={popover.y} onClose={closePopover} themeClass={themeClass} themeStyle={style} returnFocus={focusGrid}>
          <menus.MenuList
            items={buildContextItems(popover.rowIndex, popover.colIndex)}
            onDone={() => {
              closePopover();
              focusGrid();
            }}
          />
        </menus.Popover>
      )}
      {menus && popover?.kind === 'actions' && (
        <menus.Popover dir={direction} x={popover.x} y={popover.y} onClose={closePopover} themeClass={themeClass} themeStyle={style} returnFocus={() => (popover.opener.isConnected ? popover.opener.focus() : focusGrid())}>
          <menus.MenuList items={popover.items} onDone={closePopover} />
        </menus.Popover>
      )}
      {menus && popover?.kind === 'export' && (
        <menus.Popover dir={direction} x={popover.x} y={popover.y} alignRight onClose={closePopover} themeClass={themeClass} themeStyle={style} label={t('export')} returnFocus={() => (popover.opener?.isConnected ? popover.opener.focus() : focusGrid())}>
          <menus.MenuList
            items={[
              { label: t('exportXlsx'), icon: 'download', onSelect: () => exportAs('xlsx') },
              { label: t('exportCsv'), onSelect: () => exportAs('csv') },
              { label: t('exportJson'), onSelect: () => exportAs('json') },
              { label: t('exportPdf'), onSelect: () => exportAs('pdf') },
              { kind: 'separator' },
              {
                label: t('copyMarkdown'),
                icon: 'copy',
                onSelect: () => {
                  const chosen = chooseExport(stateRef.current);
                  void markdownOf(prepareRowsForExport(chosen.rows, chosen.columns), chosen.columns).then(copyText);
                },
              },
              ...(state.selectedRowIds.size > 0
                ? [
                    { kind: 'separator' as const },
                    { label: `${t('exportSelectedRows')}: ${t('exportXlsx')}`, icon: 'download' as const, onSelect: () => exportAs('xlsx', { rows: 'selected' }) },
                    { label: `${t('exportSelectedRows')}: ${t('exportCsv')}`, onSelect: () => exportAs('csv', { rows: 'selected' }) },
                    { label: `${t('exportSelectedRows')}: ${t('exportJson')}`, onSelect: () => exportAs('json', { rows: 'selected' }) },
                    { label: `${t('exportSelectedRows')}: ${t('exportPdf')}`, onSelect: () => exportAs('pdf', { rows: 'selected' }) },
                    {
                      label: t('copySelectedMarkdown'),
                      icon: 'copy' as const,
                      onSelect: () => {
                        const chosen = chooseExport(stateRef.current, { rows: 'selected' });
                        void markdownOf(prepareRowsForExport(chosen.rows, chosen.columns), chosen.columns).then(copyText);
                      },
                    },
                  ]
                : []),
            ]}
            onDone={closePopover}
          />
        </menus.Popover>
      )}
      {menus && calculated.part && popover?.kind === 'calc' && (
        <menus.Popover dir={direction} x={popover.x} y={popover.y} alignRight onClose={closePopover} themeClass={themeClass} themeStyle={style} label={t('calcColumnAdd')} returnFocus={() => (popover.opener?.isConnected ? popover.opener.focus() : focusGrid())}>
          <calculated.part.CalculatedColumnPanel columns={state.columns} calculated={calculated.specs} onAdd={calculated.add} onRemove={calculated.remove} t={t} />
        </menus.Popover>
      )}
      {menus && popover?.kind === 'columns' && (
        <menus.Popover dir={direction} x={popover.x} y={popover.y} alignRight onClose={closePopover} themeClass={themeClass} themeStyle={style} label={t('columns')} returnFocus={() => (popover.opener?.isConnected ? popover.opener.focus() : focusGrid())}>
          <menus.ColumnsPanel engine={controlEngine} state={state} t={t} />
        </menus.Popover>
      )}
    </div>
    </IconOverridesContext.Provider>
  );
}

// ==================== OVERLAYS ====================

/** A message over the rows. `renderOverlay` may swap its content, or return `null` to show nothing. */
function Overlay({
  kind,
  render,
  children,
  ...rest
}: {
  kind: OverlayKind;
  render: CobaltGridProps['renderOverlay'];
  children: React.ReactNode;
} & React.HTMLAttributes<HTMLDivElement>) {
  const content = render ? render(kind, children) : children;
  if (content === null || content === undefined || content === false) return null;
  return <div {...rest}>{content}</div>;
}

// ==================== CHART FORMAT ====================

type ChartFormat = (value: number, series: number, index?: number) => string;

/**
 * Chart text in the format of the column each series comes from. Currency and
 * percent columns, and columns with decimals or a valueFormatter, show as the
 * grid shows them. Other columns return undefined so the chart uses the locale.
 */
function chartFormat<T>(cols: ColumnDef<T>[], rows: GridRow<T>[]): ChartFormat | undefined {
  const own = (c: ColumnDef<T>) =>
    c.valueFormatter || c.dataType === 'currency' || c.dataType === 'percent' || c.decimals !== undefined;
  if (!cols.some(own)) return undefined;
  return (value, series, index) => {
    const col = cols[Math.min(series, cols.length - 1)];
    if (!own(col)) return value.toLocaleString(col.locale);
    // An axis tick belongs to no row, so a valueFormatter is not run for it
    const useFormatter = index !== undefined;
    return formatCellValue(value, rows[index ?? 0], useFormatter ? col : { ...col, valueFormatter: undefined });
  };
}

// ==================== STATUS BAR ====================

interface StatusBarProps<T> {
  state: GridState<T>;
  engine: UseCobaltGridResult<T>['engine'];
  t: ReturnType<typeof createTranslator>;
  locale?: string;
  stats: ReturnType<typeof computeSelectionStats> | null;
  loading: boolean;
  /** Undefined when the user may not zoom */
  zoom?: number;
  onZoom: (zoom: number) => void;
  pageSizes?: PageSizeOption[];
  autoPageSize?: boolean;
  pageButtons?: boolean;
  renderPager?: (params: PagerParams) => React.ReactNode;
  items: StatusBarItem<T>[];
  api: CobaltGridApi<T>;
}

function fmt(n: number | null | undefined, locale?: string): string {
  if (n === null || n === undefined) return '';
  return n.toLocaleString(locale, { maximumFractionDigits: 2 });
}

function StatusBar<T>({ state, engine, t, locale, stats, loading, zoom, onZoom, pageSizes, autoPageSize, pageButtons, renderPager, items, api }: StatusBarProps<T>) {
  const { pagination } = state;
  const num = (n: number) => n.toLocaleString(locale);
  const parts: Record<StatusBarKey, React.ReactNode> = {
    rows: (
      <div className="cg-status-group">
        <span>
          {t('rows')}: <strong>{num(state.filteredRowCount)}{state.serverSide.moreRows ? '+' : ''}</strong>
          {state.filteredRowCount !== state.totalRowCount && (
            <span>
              {' '}
              {t('of')} {num(state.totalRowCount)}
            </span>
          )}
        </span>
        {state.selectedRowIds.size > 0 && (
          <span>
            {t('selected')}: <strong>{num(state.selectedRowIds.size)}</strong>
          </span>
        )}
        {state.reorderHeld && !state.editingCell && (
          <span className="cg-status-held">
            {t('rowsOutOfPlace', { n: num(state.reorderHeldCount) })}{' '}
            <button type="button" className="cg-btn cg-btn-chip" onClick={() => engine.refreshOrder()}>
              {t('refreshOrder')}
            </button>
          </span>
        )}
        {loading && (
          <span className="cg-status-loading">
            <span className="cg-spinner cg-spinner-sm" aria-hidden="true" />
            {t('loading')}
          </span>
        )}
      </div>
    ),
    stats: stats && stats.count > 0 && (
        <div className="cg-status-group cg-status-stats">
          <span>
            {t('count')} <strong>{num(stats.count)}</strong>
          </span>
          {stats.numericCount > 0 && (
            <>
              <span>
                {t('sum')} <strong>{fmt(stats.sum, locale)}</strong>
              </span>
              <span>
                {t('avg')} <strong>{fmt(stats.avg, locale)}</strong>
              </span>
              <span>
                {t('min')} <strong>{fmt(stats.min, locale)}</strong>
              </span>
              <span>
                {t('max')} <strong>{fmt(stats.max, locale)}</strong>
              </span>
            </>
          )}
        </div>
      ),
    pager: pagination.enabled && (
        <Pager state={state} engine={engine} t={t} locale={locale} pageSizes={pageSizes} autoPageSize={autoPageSize} pageButtons={pageButtons} renderPager={renderPager} />
      ),
    zoom: zoom !== undefined && (
        <div className="cg-status-group cg-zoom">
          <input
            type="range"
            min={ZOOM_MIN * 100}
            max={ZOOM_MAX * 100}
            step={10}
            value={Math.round(zoom * 100)}
            aria-label={t('zoom')}
            aria-valuetext={zoom.toLocaleString(locale, { style: 'percent' })}
            onChange={(e) => onZoom(Number(e.target.value) / 100)}
          />
          <button type="button" className="cg-btn" title={t('zoomReset')} onClick={() => onZoom(1)}>
            {zoom.toLocaleString(locale, { style: 'percent' })}
          </button>
        </div>
      ),
  };
  return (
    <div className="cg-status-bar">
      {items.map((item) =>
        typeof item === 'object' ? (
          <React.Fragment key={item.key}>{item.render({ api })}</React.Fragment>
        ) : (
          <React.Fragment key={item}>{parts[item]}</React.Fragment>
        )
      )}
    </div>
  );
}

export type { CellRendererParams, GroupRowRendererParams, CellEditorParams, CobaltGridColumn, EditMove, FilterComponentParams } from './grid/GridRow.js';
export type { HeaderComponentParams } from './grid/HeaderComponent.js';
export type { MenuEntry } from './grid/Menus.js';
export type { ExportEventParams, ExportOptions } from './grid/exportSelection.js';
export type { FillOperationParams } from './grid/fillRules.js';
export type {
  CopyBeforeParams,
  DeleteBeforeParams,
  NewPasteRow,
  PasteBeforeParams,
  ProcessCopyParams,
  ProcessPasteParams,
} from './grid/clipboardHooks.js';
export type { LocaleText, LocaleKey } from './grid/locale.js';
export { DEFAULT_LOCALE_TEXT } from './grid/locale.js';
export { Icon, type IconName } from './grid/icons.js';
