import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  dateTimeToEditText,
  numberToEditText,
  objectText,
  tagsText,
  readDateTime,
  readTime,
  timeToText,
  toISODate,
  type CellSpanInfo,
  type ChangeRejection,
  type ColumnDef,
  type ColumnFilter,
  type GridRow as GridRowModel,
  type SelectOption,
  type RowId,
  type ValidationResult,
} from '@cobalt-grid/core';
import type { HeaderComponentParams } from './HeaderComponent.js';
import type { RowDragColumnOptions, RowSelectColumnOptions } from './utilityColumns.js';
import type { MenuEntry } from './Menus.js';
import { LazyFormulaAssist, type FormulaAssistContext } from './formulaPoint.js';
import { percentEditText } from '@cobalt-grid/core/internal';
import { LazyEditor } from './LazyEditor.js';
import type { InPlaceSet } from './inPlaceEdit.js';
import { editorsPart, searchPart } from '../lazyParts.js';
import { rowColumn } from './editOptions.js';
import { stepEditText } from './editStep.js';
import { isNumericColumn } from './layout.js';
import type { Translate } from './locale.js';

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

// ==================== CELL EDITOR ====================

interface DefaultEditorProps<T> {
  params: CellEditorParams<T>;
}

const pickSearchEditor = (m: typeof import('./SearchSelectEditor.js')) => m.SearchSelectEditor;
const pickExtraEditor = (m: typeof import('./ExtraEditors.js')) => m.ExtraEditor;
const pickPlacedEditor = (m: typeof import('./ExtraEditors.js')) => m.PlacedEditor;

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
