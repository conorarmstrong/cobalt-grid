import type React from 'react';
import {
  applyCellMerges,
  compileColourScales,
  compileConditionalFormats,
  mergeBlock,
  unmergeBlock,
  type CellBlock,
  type CellMerge,
  type CellNote,
  type ColourScale,
  type ColumnDef,
  type ColumnKey,
  type ConditionalFormat,
  type GridRow,
  type GridState,
  type RowId,
} from '@cobalt-grid/core';
import type { SheetDialog, SheetToolProps } from '../../hooks/useSheetTools.js';
import type { MenuEntry } from './menuTree.js';
import type { Translate } from './locale.js';
import { normalizeRect } from './layout.js';

// What notes, merged cells and conditional formats do, for `useSheetTools`. It loads only when a grid
// uses one of them, so it is kept out of the first load.

export { applyCellMerges };

/**
 * One function that gives the inline style of a cell from conditional formats and colour scales, or
 * null when there are none. A conditional format that matches wins over a scale. Scales read every row
 * of their columns, so build it again when the rows change.
 */
export function compileCellFormats<T>(
  formats: readonly ConditionalFormat[],
  scales: readonly ColourScale[],
  columns: ReadonlyArray<ColumnDef<T>>,
  rows: ReadonlyArray<GridRow<T>>
): ((row: GridRow<T>, column: ColumnDef<T>) => Record<string, string> | undefined) | null {
  const rule = formats.length > 0 ? compileConditionalFormats(formats, columns) : null;
  const scale = scales.length > 0 ? compileColourScales(scales, columns, rows) : null;
  if (!rule || !scale) return rule ?? scale;
  return (row, column) => {
    const a = rule(row, column);
    const b = scale(row, column);
    return a && b ? { ...b, ...a } : (a ?? b);
  };
}

/** What the logic needs from the grid, kept current by the hook */
export interface SheetCtx<T> {
  props: SheetToolProps;
  notes: CellNote[];
  merges: CellMerge[];
  notesByCell: Map<string, string>;
  stateRef: React.MutableRefObject<GridState<T>>;
  t: Translate;
  gridId: string;
  rtl: boolean;
  fallbackAnchor: () => DOMRect | undefined;
  noteKey: (rowId: RowId, colKey: ColumnKey) => string;
  setDialog: (dialog: SheetDialog | null) => void;
  setNote: (rowId: RowId, colKey: ColumnKey, text: string | null) => void;
  setMerges: (next: CellMerge[], label: 'Merge Cells' | 'Unmerge Cells') => void;
  setFormats: (next: ConditionalFormat[]) => void;
}

function block<T>(c: SheetCtx<T>): CellBlock | null {
  const s = c.stateRef.current;
  const range = s.selectionRanges[s.selectionRanges.length - 1];
  if (!range) return null;
  const n = normalizeRect(range);
  return { r0: n.r0, c0: n.c0, r1: n.r1, c1: n.c1 };
}

export function mergeSelection<T>(c: SheetCtx<T>): boolean {
  const s = c.stateRef.current;
  const b = block(c);
  if (!b || s.serverSide.enabled) return false;
  const next = mergeBlock(c.merges, s.visibleRows, s.visibleColumns, b);
  if (!next) return false;
  c.setMerges(next, 'Merge Cells');
  return true;
}

export function unmergeSelection<T>(c: SheetCtx<T>): boolean {
  const s = c.stateRef.current;
  const b = block(c);
  if (!b || s.serverSide.enabled) return false;
  const next = unmergeBlock(c.merges, s.visibleRows, s.visibleColumns, b);
  if (next === c.merges) return false;
  c.setMerges([...next], 'Unmerge Cells');
  return true;
}

/** Under the active cell, or the cell menu's own point */
function anchor<T>(c: SheetCtx<T>): { x: number; y: number } {
  const el = typeof document !== 'undefined' ? document.getElementById(`${c.gridId}-active`) : null;
  const r = el?.getBoundingClientRect() ?? c.fallbackAnchor();
  if (!r) return { x: 16, y: 16 };
  return { x: c.rtl ? r.right : r.left, y: r.bottom + 2 };
}

function openNote<T>(c: SheetCtx<T>, rowIndex: number, colIndex: number): boolean {
  const s = c.stateRef.current;
  const row = s.visibleRows[rowIndex];
  const col = s.visibleColumns[colIndex];
  if (!row || !col || row.kind === 'group' || row.kind === 'detail') return false;
  c.setDialog({ kind: 'note', rowId: row.id, colKey: col.key, text: c.notesByCell.get(c.noteKey(row.id, col.key)) ?? '', ...anchor(c) });
  return true;
}

export function contextItems<T>(c: SheetCtx<T>, rowIndex: number, colIndex: number): MenuEntry[] {
  const { props: p, t } = c;
  const s = c.stateRef.current;
  const out: MenuEntry[] = [];
  const row = s.visibleRows[rowIndex];
  const col = s.visibleColumns[colIndex];
  if (p.enableCellNotes && row && col && row.kind !== 'group' && row.kind !== 'detail') {
    const has = c.notesByCell.has(c.noteKey(row.id, col.key));
    out.push({ key: 'cellNote', label: t(has ? 'noteEdit' : 'noteAdd'), shortcut: 'Shift+F2', onSelect: () => void openNote(c, rowIndex, colIndex) });
    if (has) out.push({ key: 'cellNoteDelete', label: t('noteDelete'), danger: true, onSelect: () => c.setNote(row.id, col.key, null) });
  }
  if (p.enableMergeCells && !s.serverSide.enabled) {
    const b = block(c);
    if (b && (b.r0 !== b.r1 || b.c0 !== b.c1) && mergeBlock(c.merges, s.visibleRows, s.visibleColumns, b)) {
      out.push({ key: 'mergeCells', label: t('mergeCells'), onSelect: () => void mergeSelection(c) });
    }
    if (b && unmergeBlock(c.merges, s.visibleRows, s.visibleColumns, b) !== c.merges) {
      out.push({ key: 'unmergeCells', label: t('unmergeCells'), onSelect: () => void unmergeSelection(c) });
    }
  }
  if (p.enableConditionalFormatting) {
    out.push({
      key: 'conditionalFormatting',
      label: t('cfOpen'),
      onSelect: () => c.setDialog({ kind: 'formats', colKey: col?.key ?? null, ...anchor(c) }),
    });
  }
  return out.length > 0 ? [{ kind: 'separator', key: 'separatorSheet' }, ...out] : out;
}

/** Shift+F2 opens the note editor. True when the key was used. */
export function onKeyDown<T>(c: SheetCtx<T>, e: React.KeyboardEvent): boolean {
  if (!c.props.enableCellNotes || e.key !== 'F2' || !e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return false;
  const active = c.stateRef.current.activeCell;
  if (!active || !openNote(c, active.rowIndex, active.colIndex)) return false;
  e.preventDefault();
  return true;
}
