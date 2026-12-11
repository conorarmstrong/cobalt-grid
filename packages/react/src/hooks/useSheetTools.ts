'use client';

import { useCallback, useMemo, useRef, useState } from 'react';
import type React from 'react';
import {
  cellNoteKey,
  compileConditionalFormats,
  mergeBlock,
  noteMap,
  unmergeBlock,
  withCellNote,
  type CellBlock,
  type CellMerge,
  type CellNote,
  type ColumnKey,
  type ConditionalFormat,
  type GridRow,
  type GridState,
  type RowId,
  type ColumnDef,
} from '@cobalt-grid/core';
import type { UseCobaltGridOptions } from './useCobaltGrid.js';
import type { MenuEntry } from '../components/grid/menuTree.js';
import type { Translate } from '../components/grid/locale.js';
import { normalizeRect } from '../components/grid/layout.js';

/** Notes, merged cells and conditional formats. Each is controlled when its value and callback are both given. */
// The type parameter lets this merge into `CobaltGridProps<T>`
export interface SheetToolProps<_T = unknown> {
  /** Notes on cells. Controlled with `onCellNotesChange`. With only this, it is the first value. */
  cellNotes?: CellNote[];
  /** Called with every note after one is added, changed or removed. */
  onCellNotesChange?: (params: { notes: CellNote[]; rowId: RowId; colKey: ColumnKey; text: string | null }) => void;
  /** Offers Add, Edit and Delete note in the cell menu, and Shift+F2 on the active cell. Notes are drawn and read whatever this is set to. */
  enableCellNotes?: boolean;
  /** Merged cells. Controlled with `onMergedCellsChange`. With only this, it is the first value. */
  mergedCells?: CellMerge[];
  /** Called with every merge after the user merges or unmerges cells. */
  onMergedCellsChange?: (params: { merges: CellMerge[] }) => void;
  /** Offers Merge cells and Unmerge cells in the cell menu. Not in server-side mode. */
  enableMergeCells?: boolean;
  /** Rules that style cells by their value. Controlled with `onConditionalFormatsChange`. With only this, it is the first value. */
  conditionalFormats?: ConditionalFormat[];
  /** Called with every rule after the user adds or removes one. */
  onConditionalFormatsChange?: (params: { formats: ConditionalFormat[] }) => void;
  /** Offers Conditional formatting in the cell menu, where users add and remove rules. */
  enableConditionalFormatting?: boolean;
  /** Names for ranges, such as `{ Sales: 'B2:B10' }`, so a formula can say `=SUM(Sales)`. See `UseCobaltGridOptions`. */
  namedRanges?: UseCobaltGridOptions['namedRanges'];
}

const NO_NOTES: CellNote[] = [];
const NO_MERGES: CellMerge[] = [];
const NO_FORMATS: ConditionalFormat[] = [];

/** A value the app may control: it is, when it gives the value and a way to hear about changes. */
function useOwned<V>(value: V | undefined, empty: V, controlled: boolean): [V, (next: V) => void] {
  const [own, setOwn] = useState<V>(value ?? empty);
  return [controlled && value !== undefined ? value : own, setOwn];
}

export type SheetDialog =
  | { kind: 'note'; rowId: RowId; colKey: ColumnKey; text: string; x: number; y: number }
  | { kind: 'formats'; colKey: ColumnKey | null; x: number; y: number };

export interface SheetTools<T> {
  /** Changes when a note or a rule does, so rows draw again */
  tick: unknown;
  merges: CellMerge[];
  getNote: (row: GridRow<T>, col: ColumnDef<T>) => string | undefined;
  getCellFormat: (row: GridRow<T>, col: ColumnDef<T>) => React.CSSProperties | undefined;
  contextItems: (rowIndex: number, colIndex: number) => MenuEntry[];
  /** Handles Shift+F2. True when the key was used. */
  onKeyDown: (e: React.KeyboardEvent) => boolean;
  dialog: SheetDialog | null;
  closeDialog: () => void;
  formats: ConditionalFormat[];
  setFormats: (next: ConditionalFormat[]) => void;
  setNote: (rowId: RowId, colKey: ColumnKey, text: string | null) => void;
  mergeSelection: () => boolean;
  unmergeSelection: () => boolean;
}

interface Args<T> {
  props: SheetToolProps;
  stateRef: React.MutableRefObject<GridState<T>>;
  t: Translate;
  gridId: string;
  rtl: boolean;
  /** Where a dialog opens when the cell has no place on screen */
  fallbackAnchor: () => DOMRect | undefined;
}

export function useSheetTools<T>({ props, stateRef, t, gridId, rtl, fallbackAnchor }: Args<T>): SheetTools<T> {
  const [notes, setNotesOwn] = useOwned(props.cellNotes, NO_NOTES, props.onCellNotesChange !== undefined);
  const [merges, setMergesOwn] = useOwned(props.mergedCells, NO_MERGES, props.onMergedCellsChange !== undefined);
  const [formats, setFormatsOwn] = useOwned(props.conditionalFormats, NO_FORMATS, props.onConditionalFormatsChange !== undefined);
  const [dialog, setDialog] = useState<SheetDialog | null>(null);
  const a = useRef({ props, notes, merges, formats });
  a.current = { props, notes, merges, formats };

  const notesByCell = useMemo(() => noteMap(notes), [notes]);
  const columns = stateRef.current.visibleColumns;
  const format = useMemo(
    () => (formats.length > 0 ? compileConditionalFormats(formats, columns) : null),
    [formats, columns]
  );
  const tick = useMemo(() => ({ notes, formats }), [notes, formats]);

  const getNote = useCallback<SheetTools<T>['getNote']>(
    (row, col) => (notesByCell.size > 0 ? notesByCell.get(cellNoteKey(row.id, col.key)) : undefined),
    [notesByCell]
  );
  const getCellFormat = useCallback<SheetTools<T>['getCellFormat']>(
    (row, col) => (format ? (format(row, col) as React.CSSProperties | undefined) : undefined),
    [format]
  );

  const setNote = useCallback<SheetTools<T>['setNote']>((rowId, colKey, text) => {
    const next = withCellNote(a.current.notes, rowId, colKey, text);
    setNotesOwn(next);
    a.current.props.onCellNotesChange?.({ notes: next, rowId, colKey, text: text === null || text.trim() === '' ? null : text });
  }, [setNotesOwn]);

  const setFormats = useCallback((next: ConditionalFormat[]) => {
    setFormatsOwn(next);
    a.current.props.onConditionalFormatsChange?.({ formats: next });
  }, [setFormatsOwn]);

  const block = (): CellBlock | null => {
    const s = stateRef.current;
    const range = s.selectionRanges[s.selectionRanges.length - 1];
    if (!range) return null;
    const n = normalizeRect(range);
    return { r0: n.r0, c0: n.c0, r1: n.r1, c1: n.c1 };
  };

  const mergeSelection = useCallback((): boolean => {
    const s = stateRef.current;
    const b = block();
    if (!b || s.serverSide.enabled) return false;
    const next = mergeBlock(a.current.merges, s.visibleRows, s.visibleColumns, b);
    if (!next) return false;
    setMergesOwn(next);
    a.current.props.onMergedCellsChange?.({ merges: next });
    return true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [setMergesOwn]);

  const unmergeSelection = useCallback((): boolean => {
    const s = stateRef.current;
    const b = block();
    if (!b || s.serverSide.enabled) return false;
    const next = unmergeBlock(a.current.merges, s.visibleRows, s.visibleColumns, b);
    if (next === a.current.merges) return false;
    const list = [...next];
    setMergesOwn(list);
    a.current.props.onMergedCellsChange?.({ merges: list });
    return true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [setMergesOwn]);

  /** Under the active cell, or the cell menu's own point */
  const anchor = (): { x: number; y: number } => {
    const el = typeof document !== 'undefined' ? document.getElementById(`${gridId}-active`) : null;
    const r = el?.getBoundingClientRect() ?? fallbackAnchor();
    if (!r) return { x: 16, y: 16 };
    return { x: rtl ? r.right : r.left, y: r.bottom + 2 };
  };

  const openNote = useCallback(
    (rowIndex: number, colIndex: number) => {
      const s = stateRef.current;
      const row = s.visibleRows[rowIndex];
      const col = s.visibleColumns[colIndex];
      if (!row || !col || row.kind === 'group' || row.kind === 'detail') return false;
      const text = noteMap(a.current.notes).get(cellNoteKey(row.id, col.key)) ?? '';
      setDialog({ kind: 'note', rowId: row.id, colKey: col.key, text, ...anchor() });
      return true;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  const contextItems = (rowIndex: number, colIndex: number): MenuEntry[] => {
    const { props: p } = a.current;
    const s = stateRef.current;
    const out: MenuEntry[] = [];
    const row = s.visibleRows[rowIndex];
    const col = s.visibleColumns[colIndex];
    if (p.enableCellNotes && row && col && row.kind !== 'group' && row.kind !== 'detail') {
      const has = notesByCell.has(cellNoteKey(row.id, col.key));
      out.push({ key: 'cellNote', label: t(has ? 'noteEdit' : 'noteAdd'), shortcut: 'Shift+F2', onSelect: () => void openNote(rowIndex, colIndex) });
      if (has) out.push({ key: 'cellNoteDelete', label: t('noteDelete'), danger: true, onSelect: () => setNote(row.id, col.key, null) });
    }
    if (p.enableMergeCells && !s.serverSide.enabled) {
      const b = block();
      if (b && (b.r0 !== b.r1 || b.c0 !== b.c1) && mergeBlock(merges, s.visibleRows, s.visibleColumns, b)) {
        out.push({ key: 'mergeCells', label: t('mergeCells'), onSelect: () => void mergeSelection() });
      }
      if (b && unmergeBlock(merges, s.visibleRows, s.visibleColumns, b) !== merges) {
        out.push({ key: 'unmergeCells', label: t('unmergeCells'), onSelect: () => void unmergeSelection() });
      }
    }
    if (p.enableConditionalFormatting) {
      out.push({
        key: 'conditionalFormatting',
        label: t('cfOpen'),
        onSelect: () => setDialog({ kind: 'formats', colKey: col?.key ?? null, ...anchor() }),
      });
    }
    return out.length > 0 ? [{ kind: 'separator', key: 'separatorSheet' }, ...out] : out;
  };

  const onKeyDown = (e: React.KeyboardEvent): boolean => {
    if (!a.current.props.enableCellNotes || e.key !== 'F2' || !e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return false;
    const active = stateRef.current.activeCell;
    if (!active || !openNote(active.rowIndex, active.colIndex)) return false;
    e.preventDefault();
    return true;
  };

  return {
    tick,
    merges,
    getNote,
    getCellFormat,
    contextItems,
    onKeyDown,
    dialog,
    closeDialog: useCallback(() => setDialog(null), []),
    formats,
    setFormats,
    setNote,
    mergeSelection,
    unmergeSelection,
  };
}
