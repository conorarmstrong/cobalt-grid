// The pointer handling of the grid body: the press that selects and starts a drag, the double click, the click that opens an editor,
// and the context menu. It loads with the key handling, and a press before it has loaded is replayed once it has (see `onBodyMouseDown`
// in CobaltGrid.tsx). The values it reads belong to the component, so it is handed them on each event.
import type React from 'react';
import type { CellAddress, CellRange, GridEngine, GridRow, GridState } from '@cobalt-grid/core';
import { getCellValue } from '@cobalt-grid/core';
import type { CobaltGridProps } from '../CobaltGrid.js';
import type { PopoverState } from './popoverState.js';
import { fillPart } from '../lazyParts.js';
import { fillDownExtent } from './fillRules.js';
import { normalizeRect } from './layout.js';
import type { CellEditing } from './editing.js';
import type { FormulaAssistContext } from './formulaPoint.js';
import type { RowContext } from './GridRow.js';
import type { RowNumbers } from './rowNumbers.js';
import type { RowSelection } from './rowSelection.js';

/** What the pointer handlers read from the component, taken afresh on each event. */
export interface MouseContext<T> {
  assistCtx: FormulaAssistContext;
  cellEditing: CellEditing<T>;
  cellFromEvent: (target: EventTarget | null) => { ri: number; ci: number; fill: boolean } | null;
  clickEdits: { current: { ri: number; ci: number } | null };
  dragMode: { current: 'select' | 'fill' | null };
  enableCellTextSelection: boolean;
  enableContextMenu: boolean;
  enableFillHandle: boolean;
  endDrag: () => void;
  engine: GridEngine<T>;
  fillSource: { current: CellRange | null };
  focusGrid: () => void;
  hasCellTextSelection: () => boolean;
  isFormField: (target: EventTarget | null) => boolean;
  /** The active cell a right press replaced, which the cell menu may extend the selection from */
  menuAnchor: { current: CellAddress | null };
  onRowClicked: ((row: GridRow<T>, rowIndex: number) => void) | undefined;
  /** The latest `onRowClicked`, read when the button is let go */
  onRowClickedRef: { current: ((row: GridRow<T>, rowIndex: number) => void) | undefined };
  /** Ends the press that may still become a click, so it is one per grid */
  press: { current: (() => void) | null };
  /** False once the grid has gone */
  alive: { current: boolean };
  onRowDoubleClicked: ((row: GridRow<T>, rowIndex: number) => void) | undefined;
  props: CobaltGridProps<T>;
  rangeHandle: boolean | undefined;
  rowCtx: RowContext<T>;
  rowNumbersApi: Pick<RowNumbers, 'onMouseDown'>;
  rowSelect: RowSelection<T>;
  runFill: (source: CellRange, target: CellRange, revert?: () => void) => void;
  selectCell: (rowIndex: number, colIndex: number, mode?: 'replace' | 'extend' | 'add') => void;
  selectRowOnClick: boolean;
  setPopover: React.Dispatch<React.SetStateAction<PopoverState<T>>>;
  startEditing: (rowIndex: number, colIndex: number, initialText?: string) => boolean;
  stateRef: React.RefObject<GridState<T>>;
  whenFillLoaded: (run: () => void) => void;
}

/**
 * Runs `fire` when the button is let go over the cell it went down on, and not when the press becomes a drag, since a drag sends no release to the page.
 * Each grid has its own pending press. The release is heard in the capture phase, so a handler that stops the event does not lose the click.
 */
function onRelease<T>(c: MouseContext<T>, hit: { ri: number; ci: number }, fire: () => void, released: boolean): void {
  c.press.current?.();
  if (released) return fire();
  const end = () => {
    window.removeEventListener('mouseup', up, true);
    window.removeEventListener('dragstart', end, true);
    if (c.press.current === end) c.press.current = null;
  };
  const up = (e: MouseEvent) => {
    end();
    // A release on another cell, or outside the grid, ends a range drag. A release the page sent to the window itself has no cell to compare.
    if (e.target instanceof Node) {
      const at = c.cellFromEvent(e.target);
      if (!at || at.ri !== hit.ri || at.ci !== hit.ci) return;
    }
    fire();
  };
  c.press.current = end;
  window.addEventListener('mouseup', up, true);
  window.addEventListener('dragstart', end, true);
}

export function handleMouseDown<T>(c: MouseContext<T>, e: React.MouseEvent, released = false): void {
  const { assistCtx, cellEditing, cellFromEvent, clickEdits, dragMode, enableCellTextSelection, enableFillHandle, endDrag, engine, fillSource, focusGrid, isFormField, menuAnchor, onRowClicked, props, rangeHandle, rowNumbersApi, rowSelect, selectCell, selectRowOnClick, stateRef } = c;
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
    // The press replaces the selection, so the cell it leaves is kept for "Select to here"
    menuAnchor.current = inside ? null : s.activeCell;
    if (!inside) selectCell(hit.ri, hit.ci);
    return;
  }
  if (e.button !== 0) return;

  if (hit.fill && rangeHandle && s.activeCell) {
    // The handle grows the selection from the active cell, as a drag over cells does
    e.preventDefault();
    dragMode.current = 'select';
    window.addEventListener('mouseup', endDrag);
    return;
  }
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
  if (!enableCellTextSelection) {
    dragMode.current = 'select';
    window.addEventListener('mouseup', endDrag);
  }
  focusGrid();
  const row = s.visibleRows[hit.ri];
  if (row && selectRowOnClick) rowSelect.click(row, hit.ri, e);
  if (row && onRowClicked) onRelease(c, hit, () => { if (c.alive.current) c.onRowClickedRef.current?.(row, hit.ri); }, released);
}

export function handleMouseOver<T>(c: MouseContext<T>, e: React.MouseEvent): void {
  const { cellFromEvent, dragMode, engine, fillSource, stateRef } = c;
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
}

export function handleDoubleClick<T>(c: MouseContext<T>, e: React.MouseEvent): void {
  const { cellFromEvent, enableFillHandle, engine, isFormField, onRowDoubleClicked, props, rangeHandle, rowCtx, runFill, startEditing, stateRef, whenFillLoaded } = c;
  if (isFormField(e.target)) return;
  const hit = cellFromEvent(e.target);
  if (!hit) return;
  if (hit.fill && rangeHandle) return;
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
      whenFillLoaded(() => runFill(fill.source, fill.target));
      engine.setSelectionRanges([fill.target]);
    }
    return;
  }
  const row = stateRef.current.visibleRows[hit.ri];
  if (row && onRowDoubleClicked) onRowDoubleClicked(row, hit.ri);
  // A group total that spreads opens an editor in place of toggling the group
  if (row?.kind === 'group' && (props.editTrigger ?? 'doubleClick') === 'doubleClick' && startEditing(hit.ri, hit.ci)) return;
  if (row && !row.total && (row.kind === 'group' || (row.hasChildren && hit.ci === 0))) {
    rowCtx.toggleExpand(row);
    return;
  }
  if ((props.editTrigger ?? 'doubleClick') === 'doubleClick') startEditing(hit.ri, hit.ci);
}

export function handleClick<T>(c: MouseContext<T>, e: React.MouseEvent): void {
  const { cellFromEvent, clickEdits, hasCellTextSelection, isFormField, startEditing, stateRef } = c;
  const pending = clickEdits.current;
  clickEdits.current = null;
  if (!pending || e.button !== 0 || e.shiftKey || e.metaKey || e.ctrlKey || e.altKey) return;
  if (isFormField(e.target) || (e.target instanceof HTMLElement && e.target.closest('a'))) return;
  const hit = cellFromEvent(e.target);
  // A drag that ended on another cell or highlighted text is a selection, not a click
  if (!hit || hit.ri !== pending.ri || hit.ci !== pending.ci || stateRef.current.editingCell || hasCellTextSelection()) return;
  startEditing(hit.ri, hit.ci);
}

export function handleContextMenu<T>(c: MouseContext<T>, e: React.MouseEvent): void {
  const { cellFromEvent, enableContextMenu, isFormField, menuAnchor, setPopover } = c;
  if (!enableContextMenu || isFormField(e.target)) return;
  const hit = cellFromEvent(e.target);
  if (!hit) return;
  e.preventDefault();
  const anchor = menuAnchor.current;
  menuAnchor.current = null;
  setPopover({ kind: 'context', x: e.clientX, y: e.clientY, rowIndex: hit.ri, colIndex: hit.ci, anchor });
}
