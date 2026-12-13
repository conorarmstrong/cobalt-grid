import React, { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
  findCellText,
  formatCellValue,
  dateTimeToEditText,
  isCellEditable,
  numberToEditText,
  objectText,
  tagsText,
  readDateTime,
  readTime,
  timeToText,
  toISODate,
  getCellValue,
  isWrapColumn,
  type CellSpanInfo,
  type ChangeRejection,
  type ColumnDef,
  type ColumnFilter,
  type GridRow as GridRowModel,
  type SelectOption,
  type RowId,
  type ValidationResult,
} from '@cobalt-grid/core';
import { FORMULA_LOADING } from '../../hooks/useCobaltGrid.js';
import { ContentCell } from './ContentCell.js';
import type { HeaderComponentParams } from './HeaderComponent.js';
import { DetailMeasure } from './detailRows.js';
import type { RowDragColumnOptions, RowSelectColumnOptions } from './utilityColumns.js';
import { Icon } from './icons.js';
import { highlightText, type FindHighlight } from './findHighlight.js';
import type { MenuEntry } from './Menus.js';
import { LazyFormulaAssist, type FormulaAssistContext } from './formulaPoint.js';
import { percentEditText } from '@cobalt-grid/core/internal';
import { LazyEditor } from './LazyEditor.js';
import type { InPlaceSet } from './inPlaceEdit.js';
import { editorsPart, searchPart } from '../lazyParts.js';
import { rowColumn, stepEditText } from './editOptions.js';
import {
  isNumericColumn,
  parseRowRangeKey,
  pinnedCellStyle,
  spanAwareStart,
  utilityCellStyle,
  type ColumnLayout,
} from './layout.js';
import type { Translate } from './locale.js';
import type { CellFlash } from './useCellFlash.js';
import { cursorsForColumn, type RemoteCursor } from './remoteCursors.js';
import { remoteCursorsPart, selectionToolsPart } from '../lazyParts.js';

export type EditMove = 'down' | 'up' | 'right' | 'left' | null;

export interface CellRendererParams<T = Record<string, unknown>> {
  value: unknown;
  formattedValue: string;
  row: GridRowModel<T>;
  column: ColumnDef<T>;
  rowIndex: number;
  colIndex: number;
  /** The grid's `context` prop */
  context?: unknown;
}

/** What `groupRowRenderer` is given for a group row. */
export interface GroupRowRendererParams<T = Record<string, unknown>> {
  row: GridRowModel<T>;
  rowIndex: number;
  /** The value the group is made of. `null` or empty for the blank group. */
  value: unknown;
  /** Key of the column the group is made from */
  field: string | undefined;
  /** Title of that column */
  title: string;
  /** Rows under the group */
  count: number;
  depth: number;
  expanded: boolean;
  /** Opens or closes the group */
  toggle: () => void;
  /** The group's aggregates, by column field */
  aggregates: T;
}

/** What `renderExpandIcon` is given for the mark that opens and closes a group, tree node or detail row. */
/** What `renderFocusOutline` is given for the active cell. */
export interface FocusOutlineParams<T = Record<string, unknown>> {
  rowIndex: number;
  colIndex: number;
  column: ColumnDef<T>;
  row: GridRowModel<T>;
  /** True while the cell holds an editor */
  editing: boolean;
}

export interface ExpandIconParams<T = Record<string, unknown>> {
  row: GridRowModel<T>;
  rowIndex: number;
  /** What the mark opens: a row group, a tree node or a master-detail row */
  kind: 'group' | 'tree' | 'detail';
  expanded: boolean;
  /** A tree node whose children are loading, with `treeData.getChildren` */
  loading: boolean;
  /** A tree node whose children failed to load */
  failed: boolean;
  /** The mark the grid draws. Return it to keep it, or wrap it. */
  defaultNode: React.ReactNode;
}

export interface CellEditorParams<T = Record<string, unknown>> {
  /** Current raw value (the formula text when the cell holds a formula) */
  value: unknown;
  /** Character the user typed to start editing, if any */
  initialText: string | null;
  row: GridRowModel<T>;
  column: ColumnDef<T>;
  /** Save and close. `move` shifts the active cell afterwards. */
  commit: (value: unknown, move?: EditMove) => void;
  cancel: () => void;
  /** Set when `invalidEdits="block"` refused the last commit. The editor is still open. Show the message. */
  error?: string;
  /** Goes up each time a commit is blocked, so an editor can take focus again and accept another commit */
  errorTick?: number;
  /** In row editing, true for the editor that has focus. Take focus when this becomes true. */
  autoFocus?: boolean;
  /** True in row editing. Then `commit` keeps the value as a draft and `move` says where to go: 'right' and 'left' go to the next editor, 'down' and 'up' save the row. The editor stays open. */
  rowMode?: boolean;
  /** In row editing, the value this editor held before it was scrolled out of view, if any */
  draft?: unknown;
  /** In row editing, call with the editor's value as it changes, so it survives being scrolled out of view */
  onDraft?: (value: unknown) => void;
  /** Call when the editor loses focus. When it answers true (the grid's `editBlur="cancel"`), call `cancel` and not `commit`. */
  cancelOnBlur?: () => boolean;
  /** Ctrl or Cmd with Enter: save the value into every editable cell of the selection. Absent in row editing. */
  commitRange?: (value: unknown) => void;
  /** Suggestions, argument hints and click-to-insert for a formula in the built-in editor */
  assist?: FormulaAssistContext;
  /** The grid's `context` prop */
  context?: unknown;
}

/** A tool button in a column header. See the column option `headerButtons`. */
export interface HeaderButton<T = Record<string, unknown>> {
  /** Names the button, for the React key */
  key: string;
  /** The content of the button, such as an icon */
  icon: React.ReactNode;
  /** The accessible name and the tooltip */
  label: string;
  /** Runs on a click. A click on the button does not sort the column. */
  onClick: (params: { column: ColumnDef<T>; event: React.MouseEvent<HTMLButtonElement> }) => void;
  /** Return true to leave the button out for this column */
  hidden?: (column: ColumnDef<T>) => boolean;
}

/** What a column's `filterComponent` is given. */
export interface FilterComponentParams<T = Record<string, unknown>> {
  column: ColumnDef<T>;
  /** What the component last passed to `onChange`, or undefined when there is no filter */
  value: unknown;
  /** Apply a filter value. `undefined`, `null` or an empty string clears the filter. */
  onChange: (value: unknown) => void;
  /** Shut the filter menu */
  close: () => void;
}

/** What a column's `floatingFilterComponent` is given. */
export interface FloatingFilterComponentParams<T = Record<string, unknown>> {
  column: ColumnDef<T>;
  /** The first filter on this column, or undefined when there is none */
  filter: ColumnFilter | undefined;
  /** Every filter on this column */
  filters: ColumnFilter[];
  /** Replace the column's filter. `null` clears it. `colKey` is filled in for you. */
  setFilter: (filter: Omit<ColumnFilter, 'colKey'> | null) => void;
}

/** Column definition with React-specific renderer and editor hooks. */
export type CobaltGridColumn<T = Record<string, unknown>> = ColumnDef<T> & {
  cellRenderer?: (params: CellRendererParams<T>) => React.ReactNode;
  /** Draws this column's cell on a group row, for the columns that show an aggregate. The cell that holds the group label is drawn by `groupRowRenderer`. */
  groupCellRenderer?: (params: CellRendererParams<T>) => React.ReactNode;
  cellEditor?: (params: CellEditorParams<T>) => React.ReactNode;
  headerRenderer?: (column: ColumnDef<T>) => React.ReactNode;
  /** An icon drawn before the header text. Ignored when `headerComponent` is set. */
  headerIcon?: React.ReactNode;
  /** Small buttons at the end of the header text, such as a help or settings button. Ignored when `headerComponent` is set. */
  headerButtons?: HeaderButton<T>[];
  /**
   * The cell keeps one line and shows a small button that opens a pop-up with the whole text. An
   * editable column with no `editor` or `cellEditor` edits in the large text pop-up. Alt and Down
   * Arrow opens the reader from the keyboard.
   */
  longText?: boolean;
  /**
   * A ready-made editor for this column, in place of the plain box. Ignored when `cellEditor` is set
   * or the column is `searchable`. `'largeText'` is a multi-line box, `'slider'` and `'stepper'` take
   * a number between `min` and `max` in `step`s, `'color'` is a colour picker, `'mask'` fills
   * the pattern in `mask`, and `'multiSelect'` picks several of the column's `options` and stores an
   * array of their values. The editors load the first time one opens.
   */
  editor?: 'largeText' | 'slider' | 'stepper' | 'color' | 'mask' | 'multiSelect';
  /**
   * For `rating` and `progress` columns: the stars or bar edit in place. A click on a star sets the
   * rating, and a click or drag on the bar sets the progress, written on release. With the cell
   * active, `0` to `5` set a rating, and `+` and `-` step a rating by 1 or a progress by `step`
   * (default 10). It goes through `editable`, `valueSetter`, `onBeforeCellChange` and `invalidEdits`
   * like any edit, and is one undo step. F2, Enter and a double click still open the plain editor.
   */
  editInPlace?: boolean;
  /**
   * Where this column's editor opens. `'cell'` (default) draws it in the cell. `'popup'` floats it
   * under the cell, or over it when there is no room. `'dialog'` shows it in a modal dialog over the
   * grid, which suits a long form control. The editor, its keys and its checks are the same, and
   * a click outside the editor saves or cancels it as `editBlur` says. Not used in `editMode="row"`.
   */
  editorPlacement?: 'cell' | 'popup' | 'dialog';
  /**
   * Options that depend on the row, for `select` and `badge` columns, the searchable drop-down and the
   * `'multiSelect'` editor. When set it is used in place of `options` for that row, in the cell and in the editor.
   */
  optionsFor?: (row: GridRowModel<T>) => SelectOption[];
  /** The smallest number the column takes when it is edited. Typing, the slider and the stepper all keep to it. */
  min?: number;
  /** The largest number the column takes when it is edited */
  max?: number;
  /** How far the Up and Down arrows in a number editor, the slider and the stepper move the value */
  step?: number;
  /** Round edited numbers to this many decimal places. Unlike `decimals`, it changes what is stored. */
  editDecimals?: number;
  /** The pattern of a `'mask'` editor: `#` is a digit, `A` a letter, `*` either, and any other character is fixed. For example `(###) ###-####`. */
  mask?: string;
  /**
   * Draws the whole content of this column's header cell, and places the sort mark, filter button and
   * menu button itself: the grid does not draw them. Click, drag, resize, keyboard sorting and
   * the right-click menu stay with the cell. It replaces `headerRenderer`.
   */
  headerComponent?: (params: HeaderComponentParams<T>) => React.ReactNode;
  /** Let the header text wrap onto several lines. Give the row room with the grid's `headerHeight`, or `'auto'`. */
  wrapHeader?: boolean;
  /** `'vertical'` runs the header text from bottom to top, for narrow columns. Default `'horizontal'`. */
  headerOrientation?: 'horizontal' | 'vertical';
  /** The cells of this column name their row, so screen readers announce them as row headers */
  rowHeader?: boolean;
  /**
   * Your own filter tab for this column, in place of the built-in one. It stores its value under
   * the operator `custom`, and `filterTest` decides which rows pass.
   */
  filterComponent?: (params: FilterComponentParams<T>) => React.ReactNode;
  /**
   * Draws the tooltip of this column's header, in place of its plain text. Gets the text the tooltip
   * would hold (`headerTooltip`, `description` or the title). The grid draws its own tooltips for it,
   * as with the `tooltips` prop.
   */
  headerTooltipRenderer?: (params: { column: ColumnDef<T>; text: string; context?: unknown }) => React.ReactNode;
  /**
   * Your own control for this column's cell in the floating filter row, in place of the built-in
   * box. It is rendered as a component, so hooks work in it.
   */
  floatingFilterComponent?: React.ComponentType<FloatingFilterComponentParams<T>>;
  /** What the column's footer cell shows, in place of its text. Gets the text the grid would show as `text`. */
  footerRenderer?: (params: { column: ColumnDef<T>; value: unknown; text: string; context?: unknown }) => React.ReactNode;
};

/**
 * Stable object shared with every row. Its identity never changes, so it does
 * not defeat row memoization; its fields are refreshed on each grid render.
 */
export interface RowContext<T = Record<string, unknown>> {
  gridId: string;
  /** Mark rows and cells with `data-row-id` and `data-col-key` */
  testIds?: boolean;
  t: Translate;
  /** The grid's locale, for counts. Without it the browser's is used. */
  locale?: string;
  getValue: (rowIndex: number, colIndex: number) => unknown;
  /** True until formulas have loaded */
  formulasLoading?: boolean;
  getEditValue: (rowIndex: number, colIndex: number) => unknown;
  getValidation: (row: GridRowModel<T>, col: ColumnDef<T>) => ValidationResult | undefined;
  /** Pending and rejected state of a row, or of one of its cells when `col` is given */
  getChange: (
    row: GridRowModel<T>,
    col?: ColumnDef<T>
  ) => { pending: boolean; rejection?: ChangeRejection; elsewhere?: boolean; held?: boolean };
  getSpan: (rowIndex: number, colIndex: number) => CellSpanInfo | undefined;
  /** The widest column span in the grid, 1 when there are none */
  maxColSpan: number;
  getColumnTitle: (colKey: string) => string;
  renderCell?: (params: CellRendererParams<T>) => React.ReactNode;
  renderGroupRow?: (params: GroupRowRendererParams<T>) => React.ReactNode;
  /** Draws the whole of a group row, in place of its label and cells */
  renderGroupRowFull?: (params: GroupRowRendererParams<T>) => React.ReactNode;
  /** Draws the open and close mark of a group, tree node or detail row */
  renderExpandIcon?: (params: ExpandIconParams<T>) => React.ReactNode;
  renderDetailRow?: (row: GridRowModel<T>) => React.ReactNode;
  renderLoadingCell?: (params: { rowIndex: number; colIndex: number; column: ColumnDef<T>; context?: unknown }) => React.ReactNode;
  /** The grid's `context` prop */
  context?: unknown;
  treeEnabled: boolean;
  treeAggregate: boolean;
  readOnly: boolean;
  masterDetailEnabled: boolean;
  editInitialText: string | null;
  commitEdit: (rowIndex: number, colIndex: number, value: unknown, move: EditMove) => void;
  cancelEdit: () => void;
  toggleExpand: (row: GridRowModel<T>) => void;
  toggleMaster: (row: GridRowModel<T>) => void;
  toggleRowSelected: (row: GridRowModel<T>, rowIndex: number, shiftKey: boolean) => void;
  setCellValue: (row: GridRowModel<T>, col: ColumnDef<T>, value: unknown) => void;
  /** Opens the pop-up that shows a long text cell in full, for a column with `longText` */
  openReader?: (rowIndex: number, colIndex: number, anchor: HTMLElement) => void;
  /** Writes a rating or progress value set in place, as a user edit. Says what became of it. */
  setInPlace: (row: GridRowModel<T>, col: ColumnDef<T>, value: number) => ReturnType<InPlaceSet>;
  /** The handle at the corner of the selection grows it, in place of filling */
  rangeHandle?: boolean;
  /** Copies one cell to the clipboard, for a column with `copyButton` */
  copyCell?: (rowIndex: number, colIndex: number) => void;
  /** True when the cell shows an editor because its row is being edited */
  rowEditCell?: (row: GridRowModel<T>, col: ColumnDef<T>) => boolean;
  /** Extra editor parameters for a cell */
  editorExtras?: (row: GridRowModel<T>, col: ColumnDef<T>) => Partial<CellEditorParams<T>> | undefined;
  onRowDragStart: (row: GridRowModel<T>, e: React.DragEvent) => void;
  onRowDragEnd: (e?: React.DragEvent) => void;
  /** False for a row that may not be dragged. Absent means every row may. */
  rowDraggable?: (row: GridRowModel<T>) => boolean;
  /** Draws the checkbox cell of a row, from `rowSelectColumn.render` */
  renderSelectCell?: RowSelectColumnOptions<T>['render'];
  /** Draws the handle cell of a row, from `rowDragColumn.render` */
  renderDragCell?: RowDragColumnOptions<T>['render'];
  /** Drag from any part of the row, not only the handle */
  dragWholeRow?: boolean;
  /** Starts a drag on a row's bottom edge to set its height. Absent when users cannot resize rows. */
  rowResizeStart?: (row: GridRowModel<T>, e: React.PointerEvent<HTMLElement>) => void;
  rowResizeClear?: (row: GridRowModel<T>) => void;
  /** True for a row drawn as one panel by `renderFullWidthRow` */
  isFullWidthRow?: (row: GridRowModel<T>) => boolean;
  renderFullWidthRow?: (params: { row: GridRowModel<T>; rowIndex: number }) => React.ReactNode;
  /** Reports the height a detail row's content needs. Set when `masterDetail.autoDetailHeight` is on. */
  measureDetail?: (masterRowId: RowId, height: number) => void;
  /** True for a pinned row that is a row of the data, so it has a menu and a checkbox */
  pinnedChoosable?: (row: GridRowModel<T>) => boolean;
  /** Opens the overflow menu of an actions cell, under `anchor` */
  openActionMenu?: (anchor: HTMLElement, items: MenuEntry[]) => void;
  /** Formula help for the cell editor */
  formulaAssist?: FormulaAssistContext;
  /** The note on a cell, if any */
  getNote?: (row: GridRowModel<T>, col: ColumnDef<T>) => string | undefined;
  /** The style the conditional format rules give a cell, if any */
  getCellFormat?: (row: GridRowModel<T>, col: ColumnDef<T>) => React.CSSProperties | undefined;
  /** The caption of a row, as the class and style it gives the row and the line itself. Null for none. */
  caption?: (row: GridRowModel<T>) => { cls: string; style: React.CSSProperties; node: React.ReactNode } | null;
}

export interface GridRowProps<T = Record<string, unknown>> {
  row: GridRowModel<T> | undefined;
  rowIndex: number;
  top: number;
  height: number;
  layout: ColumnLayout<T>;
  colStart: number;
  colEnd: number;
  activeCol: number;
  editingCol: number;
  rangeKey: string;
  fillCol: number;
  /** What the opt-in selection features draw on this row: highlights, the copy outline, a paste preview. Empty when none. */
  cellMarks?: string;
  selected: boolean;
  /** `groupSelectsChildren`: some, not all, of the rows under this group or parent are selected. Left out for any other row. */
  partial?: boolean;
  dragOver: boolean;
  /** Where dropped rows would land, as a line on that edge of the row */
  dropPosition?: 'before' | 'after' | 'inside';
  masterExpanded: boolean;
  /** Changes when formula results may have changed */
  dataTick: number;
  /** Identity of the validation error map */
  errorTick: unknown;
  /** Identity of the span map */
  spanTick: unknown;
  /** Identity of the pending and rejected change state */
  changeTick?: unknown;
  /** Changes when notes or conditional formats do */
  sheetTick?: unknown;
  /** Changes when the editors of the row being edited need to draw again */
  editTick?: number;
  pinned?: 'top' | 'bottom';
  /** Other users' cursors on this row */
  remote?: readonly RemoteCursor[];
  /** The find in progress, for highlighting matches in text the grid draws */
  find?: FindHighlight | null;
  ctx: RowContext<T>;
  /** Class names from `getRowClass` */
  extraClass?: string;
  /** Style from `getRowStyle`. Kept as one object while its content is the same. */
  extraStyle?: React.CSSProperties;
  /** False when `isRowSelectable` refuses the row, so its checkbox is disabled */
  selectable?: boolean;
  /** The number the row numbers column shows, undefined for rows that have none */
  rowNumber?: number;
  /** Flashes asked for by `api.flashCells` on this row's cells, by column key */
  flashes?: ReadonlyMap<string, CellFlash>;
  /** True when header rows are hidden, so `aria-rowindex` starts at 1 for the first data row */
  hideHeader?: boolean;
}

// ==================== CELL EDITOR ====================

interface DefaultEditorProps<T> {
  params: CellEditorParams<T>;
}

const pickSearchEditor = (m: typeof import('./SearchSelectEditor.js')) => m.SearchSelectEditor;
const pickExtraEditor = (m: typeof import('./ExtraEditors.js')) => m.ExtraEditor;
const pickPlacedEditor = (m: typeof import('./ExtraEditors.js')) => m.PlacedEditor;

/** A rating or progress cell that edits in place. It shows as plain until the code for editing it has loaded. */
function InPlace({ fallback, render }: { fallback: React.ReactNode; render: (m: typeof import('./ExtraEditors.js')) => React.ReactNode }) {
  useSyncExternalStore(editorsPart.subscribe, editorsPart.status, () => 'idle' as const);
  useEffect(() => {
    editorsPart.request();
  }, []);
  const part = editorsPart.get();
  return <>{part ? render(part) : fallback}</>;
}

function toEditText(value: unknown, col: ColumnDef<unknown>): string {
  if (value === null || value === undefined) return '';
  if (col.dataType === 'date') {
    return toISODate(value) ?? String(value);
  }
  if (col.dataType === 'datetime') {
    const ms = readDateTime(value);
    return ms === null ? String(value) : dateTimeToEditText(ms);
  }
  if (col.dataType === 'time') {
    const s = readTime(value);
    return s === null ? String(value) : timeToText(s);
  }
  if (col.dataType === 'object') return objectText(value);
  if (col.dataType === 'tags') return tagsText(value, col);
  if (typeof value === 'number' && col.dataType === 'percent') return percentEditText(value, col.locale);
  if (typeof value === 'number' && isNumericColumn(col)) return numberToEditText(value, col.locale);
  return String(value);
}

/**
 * The browser's own date and time input, when the draft is in the form it takes. Text typed to
 * start the edit, or text it cannot show, gets a plain text box, so nothing typed is hidden.
 */
function nativeInput(col: Pick<ColumnDef<unknown>, 'dataType'>, draft: string, typed: boolean): { type: string; step?: number } | null {
  if (typed) return null;
  if (col.dataType === 'datetime' && (draft === '' || /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?$/.test(draft))) {
    return { type: 'datetime-local', step: draft.length > 16 ? 1 : 60 };
  }
  if (col.dataType === 'time' && (draft === '' || /^\d{2}:\d{2}(?::\d{2})?$/.test(draft))) {
    return { type: 'time', step: draft.length > 5 ? 1 : 60 };
  }
  return null;
}

function DefaultCellEditor<T>({ params }: DefaultEditorProps<T>) {
  const { column, value, initialText, commit, cancel, rowMode, autoFocus, draft: restored, onDraft, error, errorTick } = params;
  const [draft, setDraft] = useState(() =>
    restored !== undefined
      ? String(restored ?? '')
      : column.dataType === 'boolean'
        ? String(Boolean(value))
        : initialText !== null
          ? initialText
          : toEditText(value, column as ColumnDef<unknown>)
  );
  const inputRef = useRef<HTMLInputElement | HTMLSelectElement | null>(null);
  const doneRef = useRef(false);
  const assistKeys = useRef<((e: React.KeyboardEvent) => boolean) | null>(null);
  const assistSel = useRef<[number, number] | null>(null);
  const [, drawAgain] = useState(0);
  // In row editing, only an editor the user changed has something to save
  const touched = useRef(restored !== undefined || (rowMode === true && initialText !== null));

  useLayoutEffect(() => {
    const el = inputRef.current;
    if (!el || autoFocus === false) return;
    el.focus({ preventScroll: true });
    if (el instanceof HTMLInputElement && initialText === null && el.type === 'text') el.select();
  }, [initialText, autoFocus]);

  useEffect(() => {
    if (rowMode && restored === undefined && initialText !== null) onDraft?.(initialText);
    // Once, when the editor opens on a typed character
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A blocked commit leaves the editor open: let it commit again, and take focus back
  useEffect(() => {
    if (errorTick === undefined) return;
    doneRef.current = false;
    if (autoFocus !== false) inputRef.current?.focus({ preventScroll: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [errorTick]);

  const change = (text: string) => {
    touched.current = true;
    setDraft(text);
    onDraft?.(text);
  };

  const assist = params.assist;
  useLayoutEffect(() => {
    const sel = assistSel.current;
    const el = inputRef.current;
    if (sel && el instanceof HTMLInputElement) el.setSelectionRange(sel[0], sel[1]);
    assistSel.current = null;
  });

  const finish = (text: string, move: EditMove) => {
    if (rowMode) {
      // The editor stays open after a commit, so it only stops once Escape has closed the row
      if (!doneRef.current) commit(touched.current ? text : value, move);
      return;
    }
    if (doneRef.current) return;
    doneRef.current = true;
    commit(text, move);
  };

  // Clicking away drops the value when the grid says so. Taking the window out of focus does not.
  const leave = (e: React.FocusEvent) => {
    if (!rowMode && params.cancelOnBlur?.() && e.currentTarget.ownerDocument.activeElement !== e.currentTarget) {
      doneRef.current = true;
      cancel();
      return;
    }
    finish(draft, null);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    e.stopPropagation();
    if (assistKeys.current?.(e)) {
      e.preventDefault();
      return;
    }
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && params.commitRange) {
      e.preventDefault();
      if (doneRef.current) return;
      doneRef.current = true;
      params.commitRange(draft);
    } else if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && !e.altKey && stepEditText(draft, e.key === 'ArrowUp' ? 1 : -1, column as ColumnDef<unknown>) !== null) {
      e.preventDefault();
      change(stepEditText(draft, e.key === 'ArrowUp' ? 1 : -1, column as ColumnDef<unknown>) as string);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      finish(draft, e.shiftKey ? 'up' : 'down');
    } else if (e.key === 'Tab') {
      e.preventDefault();
      finish(draft, e.shiftKey ? 'left' : 'right');
    } else if (e.key === 'Escape') {
      e.preventDefault();
      doneRef.current = true;
      cancel();
    }
  };

  if (column.dataType === 'boolean') {
    return (
      <input
        ref={inputRef as React.RefObject<HTMLInputElement>}
        className="cg-checkbox cg-cell-editor-check"
        type="checkbox"
        checked={draft === 'true'}
        aria-label={column.title}
        aria-invalid={error ? true : undefined}
        onChange={(e) => {
          touched.current = true;
          setDraft(String(e.target.checked));
          commit(e.target.checked, null);
        }}
        onKeyDown={onKeyDown}
      />
    );
  }

  if (column.dataType === 'select' || (column.dataType === 'badge' && column.options)) {
    return (
      <select
        ref={inputRef as React.RefObject<HTMLSelectElement>}
        className="cg-cell-editor"
        value={draft}
        onChange={(e) => {
          touched.current = true;
          setDraft(e.target.value);
          const opt = column.options?.find((o) => String(o.value) === e.target.value);
          if (rowMode) {
            commit(opt ? opt.value : e.target.value, null);
            return;
          }
          if (doneRef.current) return;
          doneRef.current = true;
          commit(opt ? opt.value : e.target.value, null);
        }}
        onBlur={leave}
        onKeyDown={onKeyDown}
        aria-label={column.title}
        aria-invalid={error ? true : undefined}
        title={error}
      >
        {(column.options ?? []).map((opt) => (
          <option key={String(opt.value)} value={String(opt.value)}>
            {opt.label}
          </option>
        ))}
      </select>
    );
  }

  const numeric = isNumericColumn(column);
  const native = nativeInput(column, draft, initialText !== null);
  return (
    <>
    <input
      ref={inputRef as React.RefObject<HTMLInputElement>}
      className={`cg-cell-editor${numeric ? ' cg-cell-editor-num' : ''}${error ? ' cg-cell-editor-invalid' : ''}`}
      type={native?.type ?? (column.dataType === 'date' && !draft.startsWith('=') ? 'date' : 'text')}
      step={native?.step}
      inputMode={numeric && !draft.startsWith('=') ? 'decimal' : column.dataType === 'bigint' ? 'numeric' : undefined}
      value={draft}
      spellCheck={false}
      autoComplete="off"
      onChange={(e) => change(e.target.value)}
      onBlur={leave}
      onKeyDown={onKeyDown}
      aria-label={column.title}
      aria-invalid={error ? true : undefined}
      title={error}
    />
    {assist && draft.startsWith('=') && (
      <LazyFormulaAssist
        assist={assist}
        input={inputRef as React.RefObject<HTMLInputElement | null>}
        text={draft}
        apply={(text, start, end) => {
          assistSel.current = [start, end];
          change(text);
          drawAgain((n) => n + 1);
        }}
        keys={assistKeys}
      />
    )}
    </>
  );
}

// ==================== CELL CONTENT ====================

function renderBuiltIn<T>(
  col: ColumnDef<T>,
  value: unknown,
  formatted: string,
  row: GridRowModel<T>,
  ctx: RowContext<T>,
  interactive: boolean,
  find?: FindHighlight | null,
  current?: boolean
): React.ReactNode {
  switch (col.dataType) {
    case 'sparkline':
      return Array.isArray(value) && value.length > 0 ? <ContentCell col={col} value={value} formatted="" row={row} t={ctx.t} openMenu={ctx.openActionMenu} /> : null;
    case 'badge': {
      if (value === null || value === undefined || value === '') return null;
      const opt = col.options?.find((o) => o.value === value);
      return (
        <span
          className="cg-badge"
          style={
            opt?.color
              ? ({ '--cg-badge-color': opt.color } as React.CSSProperties)
              : undefined
          }
        >
          {find ? highlightText(opt?.label ?? String(value), find, current === true) : (opt?.label ?? String(value))}
        </span>
      );
    }
    case 'select': {
      const opt = col.options?.find((o) => o.value === value);
      return <span className="cg-cell-text">{find ? highlightText(opt?.label ?? formatted, find, current === true) : (opt?.label ?? formatted)}</span>;
    }
    case 'progress': {
      if (value === null || value === undefined || value === '') return null;
      const pct = Math.max(0, Math.min(100, Number(value) || 0));
      const plain = (
        <span className="cg-progress" role="img" aria-label={`${pct}%`}>
          <span className="cg-progress-track">
            <span className="cg-progress-fill" style={{ width: `${pct}%` }} />
          </span>
          <span className="cg-progress-label">{`${pct}%`}</span>
        </span>
      );
      return interactive && (col as CobaltGridColumn<T>).editInPlace && isCellEditable(col, row, { enabled: ctx.treeEnabled, aggregate: ctx.treeAggregate }, ctx.readOnly) ? (
        <InPlace fallback={plain} render={(m) => <m.ProgressEdit pct={pct} label={col.title} onSet={(v) => ctx.setInPlace(row, col, v)} />} />
      ) : (
        plain
      );
    }
    case 'rating': {
      if (value === null || value === undefined || value === '') return null;
      const stars = Math.max(0, Math.min(5, Math.round(Number(value) || 0)));
      const plain = (
        <span className="cg-rating" role="img" aria-label={ctx.t('ratingLabel', { n: stars })}>
          <span className="cg-rating-on">{'★'.repeat(stars)}</span>
          <span className="cg-rating-off">{'★'.repeat(5 - stars)}</span>
        </span>
      );
      return interactive && (col as CobaltGridColumn<T>).editInPlace && isCellEditable(col, row, { enabled: ctx.treeEnabled, aggregate: ctx.treeAggregate }, ctx.readOnly) ? (
        <InPlace fallback={plain} render={(m) => <m.RatingEdit stars={stars} label={col.title} onSet={(v) => ctx.setInPlace(row, col, v)} />} />
      ) : (
        plain
      );
    }
    case 'boolean': {
      if (!interactive) return <span className="cg-cell-text">{value ? '✓' : ''}</span>;
      const editable = isCellEditable(col, row, { enabled: ctx.treeEnabled, aggregate: ctx.treeAggregate }, ctx.readOnly);
      return (
        <input
          type="checkbox"
          className="cg-checkbox"
          checked={Boolean(value)}
          disabled={!editable}
          tabIndex={-1}
          aria-label={col.title}
          onChange={(e) => ctx.setCellValue(row, col, e.target.checked)}
        />
      );
    }
    case 'actions':
      return <ContentCell col={col} value={value} formatted="" row={row} t={ctx.t} openMenu={ctx.openActionMenu} />;
    case 'tags':
    case 'link':
    case 'image':
    case 'avatar':
    case 'button':
    case 'markdown':
      return <ContentCell col={col} value={value} formatted={formatted} row={row} t={ctx.t} openMenu={ctx.openActionMenu} />;
    default:
      return <span className="cg-cell-text">{find ? highlightText(formatted, find, current === true) : formatted}</span>;
  }
}

interface FlashEntry {
  rowId: unknown;
  value: unknown;
  seq: number;
  dir: 'up' | 'down';
}

// ==================== ROW ====================

/**
 * The editor of one cell: the app's `cellEditor`, the search or extra editors, or the default input, inside its pop-up or dialog when
 * the column asks for one. The row draws it in the editing cell. The shared body draws it through the cell bridge.
 */
export function renderCellEditor<T>(ctx: RowContext<T>, row: GridRowModel<T>, col: ColumnDef<T>, rowIndex: number, ci: number): React.ReactNode {
  const reactCol = col as CobaltGridColumn<T>;
  const params: CellEditorParams<T> = {
    value: ctx.getEditValue(rowIndex, ci),
    initialText: ctx.editInitialText,
    row,
    column: rowColumn(col, row),
    commit: (v, move) => ctx.commitEdit(rowIndex, ci, v, move ?? null),
    cancel: ctx.cancelEdit,
    assist: col.formulas === false ? undefined : ctx.formulaAssist,
    context: ctx.context,
    ...ctx.editorExtras?.(row, col),
  };
  const editorNode = reactCol.cellEditor ? (
    reactCol.cellEditor(params)
  ) : col.searchable || col.loadOptions ? (
    <LazyEditor part={searchPart} pick={pickSearchEditor} params={params as CellEditorParams<unknown>} t={ctx.t} />
  ) : reactCol.editor || reactCol.longText ? (
    <LazyEditor part={editorsPart} pick={pickExtraEditor} params={params as CellEditorParams<unknown>} t={ctx.t} />
  ) : (
    <DefaultCellEditor params={params} />
  );
  // A pop-up or dialog holds the editor outside the cell. Row editing keeps every editor in its cell.
  return (
    (reactCol.editorPlacement === 'popup' || reactCol.editorPlacement === 'dialog') && !params.rowMode ? (
      <LazyEditor part={editorsPart} pick={pickPlacedEditor} params={params as CellEditorParams<unknown>} t={ctx.t}>
        {editorNode}
      </LazyEditor>
    ) : (
      editorNode
    )
  );

}

function GridRowInner<T>(props: GridRowProps<T>) {
  const {
    row,
    rowIndex,
    top,
    height,
    layout,
    colStart,
    colEnd,
    activeCol,
    editingCol,
    rangeKey,
    fillCol,
    cellMarks,
    selected,
    partial,
    dragOver,
    dropPosition,
    masterExpanded,
    pinned,
    remote,
    find,
    ctx,
    extraClass,
    extraStyle,
    selectable,
    rowNumber,
    flashes,
    hideHeader,
  } = props;
  const ariaRowIndex = rowIndex + 1 + (hideHeader ? 0 : 1 + layout.bandRows);

  const segments = useMemo(() => parseRowRangeKey(rangeKey), [rangeKey]);
  const flashRef = useRef<Map<string, FlashEntry> | null>(null);
  const pendingFlash = useRef<Array<[string, FlashEntry]>>([]);

  useEffect(() => {
    // Commit flash bookkeeping after paint so StrictMode double renders agree
    if (pendingFlash.current.length === 0) return;
    const map = flashRef.current ?? (flashRef.current = new Map());
    for (const [k, v] of pendingFlash.current) map.set(k, v);
    pendingFlash.current = [];
  });

  const rowStyle: React.CSSProperties = {
    top,
    height,
    width: layout.totalWidth,
  };

  // ---------- Loading skeleton (server-side block not here yet) ----------
  if (!row) {
    const cells: React.ReactNode[] = [];
    // The grey bar, or what `renderLoadingCell` gives
    const skeleton = (ci: number, width: string): React.ReactNode =>
      ctx.renderLoadingCell?.({ rowIndex, colIndex: ci, column: layout.columns[ci], context: ctx.context }) ?? (
        <span className="cg-skeleton" style={{ width }} />
      );
    const pushSkeleton = (ci: number, style: React.CSSProperties, cls: string) => {
      cells.push(
        <div key={ci} className={`cg-cell ${cls}`} style={style}>
          {skeleton(ci, `${35 + ((rowIndex * 7 + ci * 13) % 50)}%`)}
        </div>
      );
    };
    for (let ci = 0; ci < layout.leftCount; ci++) {
      pushSkeleton(ci, { width: layout.widths[ci], insetInlineStart: layout.stickyLeft[ci] }, 'cg-pinned-left');
    }
    const center: React.ReactNode[] = [];
    for (let ci = colStart; ci < colEnd; ci++) {
      center.push(
        <div
          key={ci}
          className="cg-cell cg-cell-center-zone"
          style={{ width: layout.widths[ci], insetInlineStart: layout.centerOffsets[ci] }}
        >
          {skeleton(ci, `${35 + ((rowIndex * 7 + ci * 13) % 50)}%`)}
        </div>
      );
    }
    return (
      <div className="cg-row cg-row-loading" style={rowStyle} aria-rowindex={ariaRowIndex} role="row" aria-busy="true">
        {layout.leading > 0 && <div className="cg-cell cg-pinned-left" style={{ width: layout.leading, insetInlineStart: 0 }} />}
        {cells}
        <div className="cg-center" style={{ width: layout.centerWidth }}>
          {center}
        </div>
        {(() => {
          const right: React.ReactNode[] = [];
          for (let ci = layout.centerEnd; ci < layout.columns.length; ci++) {
            right.push(
              <div
                key={ci}
                className={`cg-cell cg-pinned-right${ci === layout.centerEnd ? ' cg-pinned-right-first' : ''}`}
                style={{ width: layout.widths[ci], insetInlineEnd: layout.stickyRight[ci] }}
              >
                {skeleton(ci, '60%')}
              </div>
            );
          }
          return right;
        })()}
      </div>
    );
  }

  const groupParams = (): GroupRowRendererParams<T> => ({
    row,
    rowIndex,
    value: row.groupValue,
    field: row.groupField,
    title: row.groupField ? ctx.getColumnTitle(row.groupField) : '',
    count: row.groupChildCount ?? 0,
    depth: row.depth ?? 0,
    expanded: row.isExpanded ?? true,
    toggle: () => ctx.toggleExpand(row),
    aggregates: row.data,
  });

  // ---------- Full-width row: one panel in place of the cells ----------
  const wholeGroup = !pinned && row.kind === 'group' && !row.total && ctx.renderGroupRowFull;
  if (wholeGroup || (!pinned && row.kind !== 'group' && row.kind !== 'detail' && !row.total && ctx.renderFullWidthRow && ctx.isFullWidthRow?.(row))) {
    return (
      <div
        className={`cg-row cg-row-fullwidth${wholeGroup ? ' cg-row-group' : ''}${selected ? ' cg-row-selected' : ''}${extraClass ? ` ${extraClass}` : ''}`}
        style={extraStyle ? { ...extraStyle, ...rowStyle } : rowStyle}
        role="row"
        aria-rowindex={ariaRowIndex}
        aria-selected={layout.selectsRows ? selected : undefined}
        aria-expanded={wholeGroup ? (row.isExpanded ?? true) : undefined}
        data-ri={rowIndex}
      >
        <div className="cg-fullwidth-inner" role="gridcell" aria-colspan={layout.columns.length}>
          {wholeGroup ? wholeGroup(groupParams()) : ctx.renderFullWidthRow!({ row, rowIndex })}
        </div>
      </div>
    );
  }

  // ---------- Master-detail panel ----------
  if (row.kind === 'detail') {
    return (
      <div className="cg-row cg-row-detail" style={rowStyle} role="row" data-ri={rowIndex}>
        <div className="cg-detail-inner" role="gridcell">
          {ctx.measureDetail && row.masterRowId !== undefined ? (
            <DetailMeasure onHeight={(h) => ctx.measureDetail?.(row.masterRowId as RowId, h)}>
              {ctx.renderDetailRow ? (
                ctx.renderDetailRow(row)
              ) : (
                <pre className="cg-detail-json">{JSON.stringify(row.data, null, 2)}</pre>
              )}
            </DetailMeasure>
          ) : ctx.renderDetailRow ? (
            ctx.renderDetailRow(row)
          ) : (
            <pre className="cg-detail-json">{JSON.stringify(row.data, null, 2)}</pre>
          )}
        </div>
      </div>
    );
  }

  // A totals row is a group row that is not a group: no toggle, no checkbox, no change marks
  const isTotal = row.total !== undefined;
  const isGroup = row.kind === 'group' && !isTotal;
  const interactive = !pinned;
  // The label goes in the first column that does not show a total of its own
  const totalLabelCi = isTotal ? Math.max(0, layout.columns.findIndex((c) => c.aggFunc === undefined)) : -1;

  const expandMark = (kind: 'group' | 'tree' | 'detail', expanded: boolean): React.ReactNode => {
    const loading = row.loadingChildren === true;
    const failed = row.childrenError === true;
    const defaultNode = loading ? <span className="cg-spinner cg-spinner-sm" /> : <Icon name={failed ? 'redo' : expanded ? 'chevronDown' : 'chevronRight'} size={12} />;
    return ctx.renderExpandIcon ? ctx.renderExpandIcon({ row, rowIndex, kind, expanded, loading, failed, defaultNode }) : defaultNode;
  };

  const renderCell = (ci: number, zone: 'left' | 'center' | 'right'): React.ReactNode => {
    const col = layout.columns[ci];
    const span = interactive ? ctx.getSpan(rowIndex, ci) : undefined;
    if (span?.covered) return null;

    let width = layout.widths[ci];
    if (span && span.colSpan > 1) {
      for (let s = 1; s < span.colSpan; s++) width += layout.widths[ci + s] ?? 0;
    }

    const style: React.CSSProperties = { width };
    let cls = 'cg-cell' + pinnedCellStyle(zone, layout, ci, style);
    if (span && span.rowSpan > 1) {
      style.height = height * span.rowSpan;
      cls += ' cg-cell-spanned';
    }

    const isActive = activeCol === ci;
    const isEditing = editingCol === ci || (editingCol >= 0 && ctx.rowEditCell?.(row, col) === true);

    if (interactive) {
      for (let s = 0; s < segments.length; s++) {
        const seg = segments[s];
        if (ci < seg.c0 || ci > seg.c1) continue;
        cls += ' cg-cell-in-range';
        if (seg.top) cls += ' cg-range-top';
        if (seg.bottom) cls += ' cg-range-bottom';
        if (ci === seg.c0) cls += ' cg-range-left';
        if (ci === seg.c1) cls += ' cg-range-right';
      }
      if (isActive) cls += ' cg-cell-active';
    }

    const align =
      col.align ?? (isNumericColumn(col) || col.dataType === 'bigint' ? 'right' : col.dataType === 'boolean' ? 'center' : 'left');
    const wrap = isWrapColumn(col);
    if (wrap) cls += ' cg-cell-wrap';
    if (align === 'right') cls += ' cg-cell-right';
    else if (align === 'center') cls += ' cg-cell-center';

    const value = pinned ? getCellValue(row, col) : ctx.getValue(rowIndex, ci);

    // A renderer expects a value, so it is not asked to draw a formula that has none yet
    const loading =
      !pinned && ctx.formulasLoading === true && value === FORMULA_LOADING && String(ctx.getEditValue(rowIndex, ci)).startsWith('=');

    if (col.cellClass && !loading) {
      const extra = typeof col.cellClass === 'function' ? col.cellClass(value, row) : col.cellClass;
      if (extra) cls += ` ${extra}`;
    }
    const userStyle = loading ? undefined : col.cellStyle?.(value, row);
    const ruleStyle = interactive && !loading ? ctx.getCellFormat?.(row, col) : undefined;
    const cellStyle = userStyle || ruleStyle ? { ...userStyle, ...ruleStyle, ...style } : style;

    const validation = interactive ? ctx.getValidation(row, col) : undefined;
    if (validation) cls += validation.severity === 'warning' ? ' cg-cell-warning' : ' cg-cell-invalid';

    const marks = interactive ? cursorsForColumn(remote, col.key) : null;
    // The grid hands over `remote` once this has loaded
    const RemoteCursorMarks = marks ? remoteCursorsPart.get()?.RemoteCursorMarks : undefined;
    if (marks) cls += ' cg-cell-remote';

    const change = interactive ? ctx.getChange(row, col) : undefined;
    if (change?.pending) cls += change.held ? ' cg-cell-pending cg-cell-held' : ' cg-cell-pending';
    if (change?.rejection) cls += ' cg-cell-rejected';
    if (change?.elsewhere) cls += ' cg-cell-elsewhere';

    let title: string | undefined =
      validation?.message ?? change?.rejection?.message ?? (change?.elsewhere ? ctx.t('changedElsewhere') : undefined);
    if (!title && col.tooltip && !loading) title = col.tooltip(value, row);
    const note = interactive ? ctx.getNote?.(row, col) : undefined;
    if (note) {
      cls += ' cg-cell-note';
      title ??= note;
    }

    let content: React.ReactNode;
    if (isEditing) {
      cls += ' cg-cell-editing';
      content = renderCellEditor(ctx, row, col, rowIndex, ci);
    } else {
      const formatted = loading ? FORMULA_LOADING : formatCellValue(value, row, col);
      const reactCol = col as CobaltGridColumn<T>;
      // A cell that holds a hit is tinted, whatever draws it. Text the grid draws also gets marks.
      let findHere = false;
      let findCurrent = false;
      if (find && !loading && !isGroup && interactive) {
        find.re.lastIndex = 0;
        findHere = find.re.test(findCellText(value, row, col));
        find.re.lastIndex = 0;
        findCurrent = findHere && find.current?.rowId === row.id && find.current.colKey === col.key;
        if (findHere) cls += findCurrent ? ' cg-find-match cg-find-match-current' : ' cg-find-match';
      }
      const rendererParams: CellRendererParams<T> | null =
        reactCol.cellRenderer || ctx.renderCell || (isGroup && reactCol.groupCellRenderer)
          ? { value, formattedValue: formatted, row, column: col, rowIndex, colIndex: ci, context: ctx.context }
          : null;

      let inner: React.ReactNode;
      if (loading) {
        inner = <span className="cg-cell-text">{FORMULA_LOADING}</span>;
      } else if (reactCol.groupCellRenderer && isGroup && !isTotal) {
        inner = reactCol.groupCellRenderer(rendererParams as CellRendererParams<T>);
      } else if (reactCol.cellRenderer && !isGroup && !isTotal) {
        inner = reactCol.cellRenderer(rendererParams as CellRendererParams<T>);
      } else if (ctx.renderCell && !isGroup && !isTotal) {
        inner = ctx.renderCell(rendererParams as CellRendererParams<T>);
      } else {
        inner = renderBuiltIn(rowColumn(col, row), value, formatted, row, ctx, interactive, findHere ? find : null, findCurrent);
      }

      if (ci === totalLabelCi) {
        content = (
          <span className="cg-total-label" style={{ paddingInlineStart: (row.depth ?? 0) * 18 }}>
            {String(row.groupValue ?? '')}
          </span>
        );
      } else if (isGroup && interactive && (ci === 0 || col.key === row.groupField)) {
        // The group label is drawn once as a sticky overlay (see below)
        content = null;
      } else if (ci === 0 && interactive && row.hasChildren) {
        const expanded = row.isExpanded ?? true;
        content = (
          <span className="cg-tree-cell" style={{ paddingInlineStart: (row.depth ?? 0) * 18, '--cg-d': row.depth ?? 0 } as React.CSSProperties}>
            <button
              type="button"
              className="cg-expand-btn"
              tabIndex={-1}
              aria-label={ctx.t('toggleGroup')}
              aria-expanded={expanded}
              aria-busy={row.loadingChildren || undefined}
              title={row.childrenError ? ctx.t('treeLoadFailed') : undefined}
              onMouseDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                ctx.toggleExpand(row);
              }}
            >
              {expandMark('tree', expanded)}
            </button>
            {inner}
          </span>
        );
      } else if (ci === 0 && interactive && ctx.masterDetailEnabled && row.kind === 'data') {
        content = (
          <span className="cg-tree-cell">
            <button
              type="button"
              className="cg-expand-btn"
              tabIndex={-1}
              aria-label={ctx.t('toggleDetail')}
              aria-expanded={masterExpanded}
              onMouseDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                ctx.toggleMaster(row);
              }}
            >
              {expandMark('detail', masterExpanded)}
            </button>
            {inner}
          </span>
        );
      } else if (ci === 0 && interactive && ctx.treeEnabled) {
        content = (
          <span className="cg-tree-cell" style={{ paddingInlineStart: (row.depth ?? 0) * 18 + 22, '--cg-d': row.depth ?? 0 } as React.CSSProperties}>
            {inner}
          </span>
        );
      } else {
        content = inner;
      }
    }

    // Live-data flash: compare against the value this row slot last painted
    let flash: React.ReactNode = null;
    if (col.flashOnChange && interactive && !isGroup && !loading) {
      const prev = flashRef.current?.get(col.key);
      let entry = prev;
      if (!prev || prev.rowId !== row.id) {
        entry = { rowId: row.id, value, seq: 0, dir: 'up' };
        pendingFlash.current.push([col.key, entry]);
      } else if (prev.value !== value) {
        const up = Number(value) >= Number(prev.value);
        entry = { rowId: row.id, value, seq: prev.seq + 1, dir: up ? 'up' : 'down' };
        pendingFlash.current.push([col.key, entry]);
      }
      if (entry && entry.seq > 0) {
        flash = <span key={entry.seq} className={`cg-flash cg-flash-${entry.dir}`} aria-hidden="true" />;
      }
    }

    const manual = interactive ? flashes?.get(col.key) : undefined;

    return (
      <div
        key={col.key}
        role={(col as CobaltGridColumn<T>).rowHeader ? 'rowheader' : 'gridcell'}
        id={isActive ? `${ctx.gridId}-active` : undefined}
        aria-colindex={ci + 1}
        aria-selected={interactive ? isActive || undefined : undefined}
        aria-invalid={validation && validation.severity !== 'warning' ? true : undefined}
        aria-busy={(change?.pending && !change.held) || loading || undefined}
        aria-description={note}
        className={cls}
        style={cellStyle}
        title={title}
        data-ci={interactive ? ci : undefined}
        data-ck={wrap && interactive ? col.key : undefined}
        data-col-key={ctx.testIds ? col.key : undefined}
      >
        {flash}
        {manual && (
          <span
            key={`m${manual.seq}`}
            className={`cg-flash cg-flash-${manual.tone}`}
            style={{ animationDuration: `${manual.duration}ms` }}
            aria-hidden="true"
          />
        )}
        {content}
        {col.copyButton && col.dataType !== 'button' && col.dataType !== 'actions' && ctx.copyCell && interactive && !isEditing && !loading && !isGroup && !isTotal && (
          <button
            type="button"
            className="cg-copy-btn"
            tabIndex={-1}
            aria-label={`${ctx.t('copyCell')}: ${col.title}`}
            title={ctx.t('copyCell')}
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              ctx.copyCell?.(rowIndex, ci);
            }}
          >
            <Icon name="copy" size={11} />
          </button>
        )}
        {(col as CobaltGridColumn<T>).longText && ctx.openReader && interactive && !isEditing && !loading && !isGroup && !isTotal && (
          <button
            type="button"
            className="cg-readmore-btn"
            tabIndex={-1}
            aria-label={`${ctx.t('showFullText')}: ${col.title}`}
            title={ctx.t('showFullText')}
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              ctx.openReader?.(rowIndex, ci, e.currentTarget);
            }}
          >
            <Icon name="expand" size={11} />
          </button>
        )}
        {marks && RemoteCursorMarks && <RemoteCursorMarks cursors={marks} t={ctx.t} />}
        {cellMarks && selectionToolsPart.get()?.markAt(cellMarks, ci)}
        {change?.pending && <span className="cg-sr-only">{ctx.t(change.held ? 'changeUnsaved' : 'changePending')}</span>}
        {change?.rejection && (
          <span className="cg-reject-marker" role="img" aria-label={ctx.t('changeRejected', { message: change.rejection.message })} />
        )}
        {change?.elsewhere && (
          <span className="cg-elsewhere-marker" role="img" aria-label={ctx.t('changedElsewhere')} />
        )}
        {fillCol === ci && !isEditing && (
          <span className={ctx.rangeHandle ? 'cg-fill-handle cg-range-handle' : 'cg-fill-handle'} data-fill="1" title={ctx.t(ctx.rangeHandle ? 'rangeHandle' : 'fillHandle')} />
        )}
      </div>
    );
  };

  const left: React.ReactNode[] = [];
  for (let ci = 0; ci < layout.leftCount; ci++) left.push(renderCell(ci, 'left'));
  const center: React.ReactNode[] = [];
  const centerFrom = interactive && ctx.maxColSpan > 1 ? spanAwareStart(colStart, layout.leftCount, rowIndex, ctx.maxColSpan, ctx.getSpan) : colStart;
  for (let ci = centerFrom; ci < colEnd; ci++) center.push(renderCell(ci, 'center'));
  const right: React.ReactNode[] = [];
  for (let ci = layout.centerEnd; ci < layout.columns.length; ci++) right.push(renderCell(ci, 'right'));

  let rowCls = 'cg-row';
  if (pinned) rowCls += ` cg-row-pinned cg-row-pinned-${pinned}`;
  else rowCls += rowIndex % 2 === 0 ? ' cg-row-even' : ' cg-row-odd';
  if (selected) rowCls += ' cg-row-selected';
  if (isGroup) rowCls += ' cg-row-group';
  if (isTotal) rowCls += ` cg-row-total cg-row-total-${row.total}`;
  if (dragOver) rowCls += ' cg-row-drag-over';
  if (dropPosition) rowCls += ` cg-row-drop-${dropPosition}`;
  if (extraClass) rowCls += ` ${extraClass}`;

  const rowChange = pinned || isGroup || isTotal ? undefined : ctx.getChange(row);
  if (rowChange?.pending) rowCls += ' cg-row-pending';
  if (rowChange?.rejection) rowCls += ' cg-row-rejected';

  const cap = !pinned && !isGroup && !isTotal ? ctx.caption?.(row) : null;
  if (cap) rowCls += cap.cls;

  const draggableRow = layout.hasRowDrag && !isGroup && !isTotal && !pinned && (ctx.rowDraggable?.(row) ?? true);
  const dragWhole = draggableRow && ctx.dragWholeRow === true && editingCol < 0;

  const dragCell = layout.hasRowDrag && (
    <div
      role="gridcell"
      className={`cg-cell cg-cell-util${layout.dragRight ? ' cg-pinned-right' : ' cg-pinned-left'}${draggableRow ? ' cg-drag-handle' : ''}`}
      style={utilityCellStyle('drag', layout)}
      draggable={draggableRow && !dragWhole}
      onDragStart={draggableRow && !dragWhole ? (e) => ctx.onRowDragStart(row, e) : undefined}
      onDragEnd={draggableRow && !dragWhole ? ctx.onRowDragEnd : undefined}
      title={draggableRow ? ctx.t('dragRow') : undefined}
    >
      {ctx.renderDragCell
        ? ctx.renderDragCell({ row, rowIndex, draggable: draggableRow, handle: draggableRow ? <Icon name="grip" size={14} /> : null })
        : draggableRow && <Icon name="grip" size={14} />}
    </div>
  );
  const selectCell = layout.hasRowSelect && (
    <div
      role="gridcell"
      className={`cg-cell cg-cell-util${layout.selectRight ? ' cg-pinned-right' : ' cg-pinned-left'}`}
      style={utilityCellStyle('select', layout)}
    >
      {(!isGroup || partial !== undefined) && !isTotal && (!pinned || ctx.pinnedChoosable?.(row)) && (() => {
        const box = (
          <input
            type="checkbox"
            className="cg-checkbox"
            checked={selected}
            disabled={selectable === false && partial === undefined}
            ref={partial === undefined ? undefined : (el) => {
              if (el) el.indeterminate = partial;
            }}
            tabIndex={-1}
            aria-label={ctx.t('selectRow')}
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => ctx.toggleRowSelected(row, rowIndex, pinned ? false : e.shiftKey)}
            onChange={() => undefined}
          />
        );
        return ctx.renderSelectCell
          ? ctx.renderSelectCell({
              row,
              rowIndex,
              selected,
              indeterminate: partial === true,
              selectable: selectable !== false,
              toggle: (shiftKey = false) => ctx.toggleRowSelected(row, rowIndex, pinned ? false : shiftKey),
              checkbox: box,
            })
          : box;
      })()}
    </div>
  );

  return (
    <div
      className={rowCls}
      style={{
        ...(extraStyle ? { ...extraStyle, ...(pinned ? { height, width: layout.totalWidth } : rowStyle) } : pinned ? { height, width: layout.totalWidth } : rowStyle),
        ...cap?.style,
      }}
      role="row"
      aria-rowindex={pinned ? undefined : ariaRowIndex}
      aria-selected={layout.selectsRows && !pinned ? selected : undefined}
      aria-expanded={isGroup || row.hasChildren ? (row.isExpanded ?? true) : undefined}
      aria-level={row.depth !== undefined ? row.depth + 1 : undefined}
      aria-busy={rowChange?.pending || undefined}
      title={rowChange?.rejection?.message}
      data-ri={pinned ? undefined : rowIndex}
      data-row-id={ctx.testIds ? String(row.id) : undefined}
      data-pid={pinned && ctx.pinnedChoosable?.(row) ? String(row.id) : undefined}
      draggable={dragWhole || undefined}
      onDragStart={dragWhole ? (e) => ctx.onRowDragStart(row, e) : undefined}
      onDragEnd={dragWhole ? ctx.onRowDragEnd : undefined}
    >
      {isGroup && !pinned && (
        <div className="cg-group-overlay" role="gridcell" style={{ insetInlineStart: layout.leading }}>
          <span
            className="cg-group-overlay-inner"
            style={{ paddingInlineStart: (row.depth ?? 0) * 18 }}
            onMouseDown={(e) => e.stopPropagation()}
            onClick={() => ctx.toggleExpand(row)}
          >
            <button
              type="button"
              className="cg-expand-btn"
              tabIndex={-1}
              aria-label={ctx.t('toggleGroup')}
              aria-expanded={row.isExpanded ?? true}
            >
              {expandMark('group', row.isExpanded ?? true)}
            </button>
            {ctx.renderGroupRow ? (
              ctx.renderGroupRow(groupParams())
            ) : (
              <span className="cg-group-label">
                {row.groupField && (
                  <span className="cg-group-field">{ctx.getColumnTitle(row.groupField)}</span>
                )}
                <span className="cg-group-value">
                  {row.groupValue === null || row.groupValue === undefined || row.groupValue === ''
                    ? ctx.t('blanks')
                    : String(row.groupValue)}
                </span>
                <span className="cg-group-count">{(row.groupChildCount ?? 0).toLocaleString(ctx.locale)}</span>
              </span>
            )}
          </span>
        </div>
      )}
      {!layout.dragRight && dragCell}
      {!layout.selectRight && selectCell}
      {layout.rowNumberWidth > 0 && (
        <div
          role="rowheader"
          className="cg-cell cg-cell-util cg-cell-rownum cg-pinned-left"
          style={utilityCellStyle('number', layout)}
          data-rn={rowNumber !== undefined && !pinned ? '' : undefined}
        >
          {rowNumber !== undefined && !pinned && rowNumber.toLocaleString(ctx.locale, { useGrouping: false })}
        </div>
      )}
      {ctx.rowResizeStart && !pinned && !isGroup && !isTotal && (
        <div className="cg-row-resize-anchor">
          <div
            className="cg-row-resize"
            style={{ width: layout.leading > 0 ? layout.leading : 16 }}
            title={ctx.t('resizeRow')}
            onPointerDown={(e) => ctx.rowResizeStart?.(row, e)}
            onMouseDown={(e) => e.stopPropagation()}
            onDoubleClick={(e) => {
              e.stopPropagation();
              ctx.rowResizeClear?.(row);
            }}
          />
        </div>
      )}
      {cap?.node}
      {left}
      <div className="cg-center" style={{ width: layout.centerWidth }}>
        {center}
      </div>
      {right}
      {layout.selectRight && selectCell}
      {layout.dragRight && dragCell}
    </div>
  );
}

export const GridRowView = memo(GridRowInner) as typeof GridRowInner;
