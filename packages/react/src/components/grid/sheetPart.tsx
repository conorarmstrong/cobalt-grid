import type React from 'react';
import type { CellMerge, CellNote, CellSpanInfo, ColumnDef, ColumnKey, ConditionalFormat, GridRow, RowId } from '@cobalt-grid/core';
import type { SheetArgs, SheetDialog, SheetTools } from '../../hooks/useSheetTools.js';
import { valueEqual } from '../../hooks/useControlledGridState.js';
import { applyCellMerges, compileCellFormats, contextItems, onKeyDown, type SheetCtx } from './sheetLogic.js';

// The `sheet` part: notes, merged cells and conditional formats. It holds their state, which is not React state: the grid keeps a
// `SheetSlot` in a ref and calls `readSheet` while it draws, so a part that has loaded gives the same values in the same render
// (a server writes the merges and the styles too). A change the user makes sets the slot and asks the grid to draw again.

export * from './SheetDialogs.js';

const NO_NOTES: CellNote[] = [];
const NO_MERGES: CellMerge[] = [];
const NO_FORMATS: ConditionalFormat[] = [];

// The note of a cell is found by its row id and column key
const noteKey = (rowId: RowId, colKey: ColumnKey): string => `${String(rowId)}\u0001${colKey}`;

/** A value the app may control, as `useValueState` keeps it: with a callback and a value it is the value, otherwise the part's own, set again when the value changes */
interface Owned<V> {
  own: V;
  seen: V | undefined;
}

export interface SheetSlot<T> extends SheetCtx<T> {
  /** Draws the grid again */
  bump: () => void;
  /** A Shift+F2 pressed before the part had loaded */
  held?: React.KeyboardEvent;
  dialog: SheetDialog | null;
  /** The last result of each memo, by name, with the inputs it was made from */
  memo: Record<string, { deps: unknown[]; value: unknown } | undefined>;
  notesOwn: Owned<CellNote[]>;
  mergesOwn: Owned<CellMerge[]>;
  formatsOwn: Owned<ConditionalFormat[]>;
}

function pick<V>(box: Owned<V>, value: V | undefined, controlled: boolean): V {
  if (value === undefined) box.seen = undefined;
  else if (box.seen === undefined || !valueEqual(value, box.seen)) {
    box.seen = value;
    box.own = value;
  }
  return controlled && value !== undefined ? value : box.own;
}

function memo<V>(slot: Pick<SheetSlot<never>, 'memo'>, name: string, deps: unknown[], make: () => V): V {
  const old = slot.memo[name];
  if (old && old.deps.length === deps.length && old.deps.every((d, i) => Object.is(d, deps[i]))) return old.value as V;
  const value = make();
  slot.memo[name] = { deps, value };
  return value;
}

/** The tools for one draw of the grid, from the props and the state the slot holds */
export function readSheet<T>(slot: SheetSlot<T>, a: SheetArgs<T>, lib: typeof import('./sheetPart.js')): SheetTools<T> {
  const { props, stateRef } = a;
  const init = slot.memo === undefined;
  if (init) {
    slot.memo = {};
    slot.notesOwn = { own: props.cellNotes ?? NO_NOTES, seen: props.cellNotes };
    slot.mergesOwn = { own: props.mergedCells ?? NO_MERGES, seen: props.mergedCells };
    slot.formatsOwn = { own: props.conditionalFormats ?? NO_FORMATS, seen: props.conditionalFormats };
    slot.dialog = null;
    slot.noteKey = noteKey;
    slot.setDialog = (d) => {
      slot.dialog = d;
      slot.bump();
    };
  }
  const notes = pick(slot.notesOwn, props.cellNotes, props.onCellNotesChange !== undefined);
  const merges = pick(slot.mergesOwn, props.mergedCells, props.onMergedCellsChange !== undefined);
  const formats = pick(slot.formatsOwn, props.conditionalFormats, props.onConditionalFormatsChange !== undefined);
  const scales = props.colourScales ?? [];
  const notesByCell = memo(slot, 'notes', [notes], () => {
    const map = new Map<string, string>();
    for (const n of notes) if (n.text.trim() !== '') map.set(noteKey(n.rowId, n.colKey), n.text);
    return map;
  });
  const columns = stateRef.current.visibleColumns;
  // A scale reads every row of its columns, so it is built again when the rows change
  const rawRows = stateRef.current.rawRows;
  const format = memo(slot, 'format', [formats, props.colourScales, columns, rawRows], () => compileCellFormats(formats, scales, columns, rawRows));

  slot.props = props;
  slot.notes = notes;
  slot.merges = merges;
  slot.notesByCell = notesByCell;
  slot.stateRef = stateRef;
  slot.t = a.t;
  slot.gridId = a.gridId;
  slot.rtl = a.rtl;
  slot.fallbackAnchor = a.fallbackAnchor;
  const putNote = (rowId: RowId, colKey: ColumnKey, text: string | null) => {
    const key = noteKey(rowId, colKey);
    const rest = slot.notes.filter((n) => noteKey(n.rowId, n.colKey) !== key);
    const next = text === null || text.trim() === '' ? rest : [...rest, { rowId, colKey, text }];
    slot.notesOwn.own = next;
    slot.bump();
    slot.props.onCellNotesChange?.(next, { rowId, colKey, text: text === null || text.trim() === '' ? null : text });
  };
  const putMerges = (next: CellMerge[]) => {
    slot.mergesOwn.own = next;
    slot.bump();
    slot.props.onMergedCellsChange?.(next);
  };
  slot.setNote = (rowId, colKey, text) => {
    const key = noteKey(rowId, colKey);
    const was = slot.notes.find((n) => noteKey(n.rowId, n.colKey) === key)?.text ?? null;
    const now = text === null || text.trim() === '' ? null : text;
    putNote(rowId, colKey, text);
    if (was === now) return;
    a.history.pushAction(was === null ? 'Add Note' : now === null ? 'Delete Note' : 'Edit Note', {
      undo: () => putNote(rowId, colKey, was),
      redo: () => putNote(rowId, colKey, now),
    });
  };
  slot.setMerges = (next, label) => {
    const was = slot.merges;
    const same = (x: CellMerge, y: CellMerge) => noteKey(x.rowId, x.colKey) === noteKey(y.rowId, y.colKey) && x.rowSpan === y.rowSpan && x.colSpan === y.colSpan;
    const added = next.filter((m) => !was.some((w) => same(w, m)));
    const removed = was.filter((w) => !next.some((m) => same(w, m)));
    // Each step applies this one change to the merges as they are now, so merges replaced from outside survive
    const swap = (out: CellMerge[], inn: CellMerge[]) => {
      const drop = (m: CellMerge) => out.some((o) => noteKey(o.rowId, o.colKey) === noteKey(m.rowId, m.colKey));
      putMerges([...slot.merges.filter((m) => !drop(m)), ...inn]);
    };
    putMerges(next);
    a.history.pushAction(label, {
      undo: () => swap(added, removed),
      redo: () => swap(removed, added),
    });
  };
  slot.setFormats = (next) => {
    slot.formatsOwn.own = next;
    slot.bump();
    slot.props.onConditionalFormatsChange?.({ formats: next });
  };

  return {
    lib,
    merges,
    notes,
    applyMerges: memo(slot, 'apply', [merges], () => (spans: Map<string, CellSpanInfo>, rows: GridRow<T>[], cols: ColumnDef<T>[]) => {
      if (merges.length > 0) applyCellMerges(spans, merges, rows, cols);
    }),
    getNote: memo(slot, 'getNote', [notesByCell], () => (row: GridRow<T>, col: ColumnDef<T>) => (notesByCell.size > 0 ? notesByCell.get(noteKey(row.id, col.key)) : undefined)),
    getCellFormat: memo(slot, 'getFormat', [format], () => (row: GridRow<T>, col: ColumnDef<T>) => (format ? (format(row, col) as React.CSSProperties | undefined) : undefined)),
    contextItems: (rowIndex, colIndex) => contextItems(slot, rowIndex, colIndex),
    onKeyDown: (e) => onKeyDown(slot, e),
    dialog: slot.dialog,
    closeDialog: memo(slot, 'close', [], () => () => slot.setDialog(null)),
    formats,
    setFormats: slot.setFormats,
    setNote: slot.setNote,
  };
}
