// The keyboard handling of the grid body. It loads after the first render, and a key pressed before it has loaded is replayed
// once it has (see `onKeyDown` in CobaltGrid.tsx). The values it reads belong to the component, so it is handed them on each key.
import { cellFormatsPart } from '@cobalt-grid/core/internal';
import type React from 'react';
import type { CellAddress, CellRange, GridEngine, GridVirtualizer, RowId, VirtualRange, GridState, CellChangeSource } from '@cobalt-grid/core';
import { getCellValue, isCellEditable } from '@cobalt-grid/core';
import { editStartFor, isImeKey } from '@cobalt-grid/core/internal/lazy';
import type { CobaltGridApi, CobaltGridProps } from '../CobaltGrid.js';
import type { PopoverState } from './popoverState.js';
import { focusCellControl, focusRowActions, hasCellControls, inBodyCell } from './cellControls.js';
import { fillFromEdge } from './fillEdge.js';
import { columnStepForKey, normalizeRect } from './layout.js';
import { askNavigate } from './navigateCallback.js';
import { editorsPart } from '../lazyParts.js';
import type { ColumnSelect } from './useColumnParts.js';
import type { UseFindResult } from './useFind.js';
import type { CobaltGridColumn, RowContext } from './GridRow.js';
import type { RowDrag } from './rowDrag.js';
import type { RowNumbers } from './rowNumbers.js';
import type { RowResize } from './rowResize.js';
import type { ShortcutAction, ShortcutMatcher } from './shortcuts.js';
import type { SelectionStore } from './selectionTools.js';
import type { SheetTools } from '../../hooks/useSheetTools.js';
import type { GridView } from '@cobalt-grid/dom/internal';

/** What the key handler reads from the component, taken afresh on each key. */
export interface KeyContext<T> {
  props: CobaltGridProps<T>;
  shortcuts: ShortcutMatcher;
  headerNav: { onKeyDown: (e: React.KeyboardEvent<HTMLElement>) => boolean };
  focusCellControls: boolean;
  stateRef: React.RefObject<GridState<T>>;
  focusGrid: () => void;
  isFormField: (target: EventTarget | null) => boolean;
  hasCellTextSelection: () => boolean;
  clipboardKeys: { arm: (kind: 'c' | 'x' | 'v') => void };
  find: Pick<UseFindResult, 'onKeyDown'>;
  redo: () => void;
  undo: () => void;
  rowResize: Pick<RowResize<T>, 'onKey'>;
  enableRowDrag: boolean;
  rowDrag: Pick<RowDrag<T>, 'moveByKey'>;
  gridId: string;
  setPopover: React.Dispatch<React.SetStateAction<PopoverState<T>>>;
  rtl: boolean;
  enableColumnMenu: boolean;
  enableContextMenu: boolean;
  sheet: Pick<SheetTools<T>, 'onKeyDown'>;
  engine: GridEngine<T>;
  selectCell: (rowIndex: number, colIndex: number, mode?: 'replace' | 'extend' | 'add') => void;
  domView: GridView<T> | null;
  virtualizer: GridVirtualizer<T>;
  rowRange: VirtualRange;
  bodyViewHeight: number;
  effectiveRowHeight: number;
  rowGap: number;
  navigateToNextCell: CobaltGridProps<T>['navigateToNextCell'];
  api: CobaltGridApi<T>;
  columnSelectApi: Pick<ColumnSelect, 'onKeyDown'>;
  selectsRows: boolean;
  rowNumbersApi: Pick<RowNumbers, 'onKeyDown'>;
  openReader: (rowIndex: number, colIndex: number, anchor: HTMLElement | null, opener?: HTMLElement) => void;
  startEditing: (rowIndex: number, colIndex: number, initialText?: string) => boolean;
  rowCtx: RowContext<T>;
  deleteCells: (ranges: CellRange[]) => void;
  toolsStore: React.RefObject<SelectionStore<T> | null>;
  commitCellEdit: (rowId: RowId, colKey: string, nextValue: unknown, label?: string, source?: CellChangeSource) => unknown;
  whenFillLoaded: (run: () => void) => void;
  runFill: (source: CellRange, target: CellRange, revert?: () => void, copy?: boolean) => void;
  rootRef: React.RefObject<HTMLDivElement | null>;
  /** Announces how many cells a formatting key changed */
  sayFormatted: (count: number) => void;
}

export function handleKeyDown<T>(c: KeyContext<T>, e: React.KeyboardEvent<HTMLDivElement>): void {
  const { props, shortcuts, headerNav, focusCellControls, stateRef, focusGrid, isFormField, hasCellTextSelection, clipboardKeys, find, redo, undo, rowResize, enableRowDrag, rowDrag, gridId, setPopover, rtl, enableColumnMenu, enableContextMenu, sheet, engine, selectCell, domView, virtualizer, rowRange, bodyViewHeight, effectiveRowHeight, rowGap, navigateToNextCell, api, columnSelectApi, selectsRows, rowNumbersApi, openReader, startEditing, rowCtx, deleteCells, toolsStore, commitCellEdit, whenFillLoaded, runFill, rootRef } = c;
  // The app's own key for an action, else the grid's key, given as `legacy`
  const act = (action: ShortcutAction, legacy: boolean) => (shortcuts.has(action) ? shortcuts.matches(action, e) : legacy);
  // onCellKeyDown has run already. If it called preventDefault, the key is the app's. A replayed key says so itself, as the grid blocked its scroll.
  const claimed = (e as { appClaimed?: boolean }).appClaimed ?? e.nativeEvent.defaultPrevented;
  if (props.onCellKeyDown && claimed) return;
  if (headerNav.onKeyDown(e)) return;
  if (focusCellControls && e.key === 'Escape' && !stateRef.current.editingCell && !claimed && inBodyCell(e.target, e.currentTarget)) {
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
    if (lower === 'c' && hasCellTextSelection()) return;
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
  if ((enableRowDrag || props.enableRowActions) && e.altKey && e.shiftKey && !mod && (key === 'ArrowUp' || key === 'ArrowDown')) {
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
  if (props.enableCellFormatting && cellFormatsPart.get()?.formatKey(engine, e, c.sayFormatted)) return;
  if (act('focusBulkBar', e.key === 'F6' && !e.shiftKey && !mod && !e.altKey)) {
    const bar = rootRef.current?.querySelector<HTMLElement>('.cg-bulk-bar button');
    if (bar) {
      e.preventDefault();
      bar.focus();
      return;
    }
  }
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
      selectCell(domView ? Math.max(0, virtualizer.getRowIndexAtOffset(domView.viewport().scale.virtualTop)) : rowRange.startIndex, 0);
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
    if (props.tabBehavior === 'leave') return; // focus moves on as it does for any control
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
  if (key === 'Enter' && e.altKey && !mod && !e.shiftKey && (col as CobaltGridColumn<T> | undefined)?.longText && row && row.kind !== 'group') {
    e.preventDefault();
    openReader(active.rowIndex, active.colIndex, document.getElementById(`${gridId}-active`));
    return;
  }
  if (act('startEdit', key === 'Enter' || key === 'F2')) {
    e.preventDefault();
    if (row?.kind === 'group' && startEditing(active.rowIndex, active.colIndex)) return;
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
    toolsStore.current?.clearCopy();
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
      whenFillLoaded(() => runFill(fill.source, fill.target));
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
  // A rating or progress cell edited in place takes its own keys
  const placed = row && col && !mod && !e.altKey && !row.total && row.kind !== 'group' ? editorsPart.get()?.inPlaceKeyValue(col, getCellValue(row, col), key) : undefined;
  if (row && col && placed !== undefined && isCellEditable(col, row, stateRef.current.treeData, stateRef.current.readOnly)) {
    e.preventDefault();
    rowCtx.setInPlace(row, col, placed);
    return;
  }
  // Typing replaces the cell content, like a spreadsheet
  // An input method that has the key opens the editor empty, so the composition goes on in it
  const start = editStartFor({ key, ctrl: e.ctrlKey, meta: e.metaKey, alt: e.altKey, ime: isImeKey({ key, keyCode: e.keyCode, isComposing: e.nativeEvent.isComposing }) }, true);
  if (start?.kind === 'key' && startEditing(active.rowIndex, active.colIndex, start.text) && start.text !== '') e.preventDefault();
}
