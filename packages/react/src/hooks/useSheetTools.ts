'use client';

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type React from 'react';
import type {
  CellMerge,
  CellNote,
  CellSpanInfo,
  ColourScale,
  ColumnDef,
  ColumnKey,
  ConditionalFormat,
  GridRow,
  GridState,
  HistoryManager,
  RowId,
} from '@cobalt-grid/core';
import type { UseCobaltGridOptions } from './useCobaltGrid.js';
import type { MenuEntry } from '../components/grid/menuTree.js';
import type { Translate } from '../components/grid/locale.js';
import type { SheetCtx } from '../components/grid/sheetLogic.js';
import { useValueState } from './useValueState.js';
import { valueEqual } from './useControlledGridState.js';
import { sheetDialogsPart } from '../components/lazyParts.js';

/**
 * Notes, merged cells and conditional formats. Each is controlled when its value and callback are both
 * given. With only the value, it is applied on mount and again when it changes by value.
 */
// The type parameter lets this merge into `CobaltGridProps<T>`
export interface SheetToolProps<_T = unknown> {
  /** Notes on cells. Controlled with `onCellNotesChange`. With only this, it is applied again when it changes. */
  cellNotes?: CellNote[];
  /** Called with every note after one is added, changed or removed. `change` is the note that moved, with `text` `null` when it was removed. */
  onCellNotesChange?: (notes: CellNote[], change: { rowId: RowId; colKey: ColumnKey; text: string | null }) => void;
  /** Offers Add, Edit and Delete note in the cell menu, and Shift+F2 on the active cell. Notes are drawn and read whatever this is set to. */
  enableCellNotes?: boolean;
  /** Merged cells. Controlled with `onMergedCellsChange`. With only this, it is applied again when it changes. */
  mergedCells?: CellMerge[];
  /** Called with every merge after the user merges or unmerges cells. */
  onMergedCellsChange?: (merges: CellMerge[]) => void;
  /** Offers Merge cells and Unmerge cells in the cell menu. Not in server-side mode. */
  enableMergeCells?: boolean;
  /** Rules that style cells by their value. Controlled with `onConditionalFormatsChange`. With only this, it is applied again when it changes. */
  conditionalFormats?: ConditionalFormat[];
  /** Called with every rule after the user adds or removes one. */
  onConditionalFormatsChange?: (params: { formats: ConditionalFormat[] }) => void;
  /** Offers Conditional formatting in the cell menu, where users add and remove rules. */
  enableConditionalFormatting?: boolean;
  /**
   * Colour scales: cells shaded between two or three colours by where their number falls in the column.
   * A conditional format that matches a cell wins over a scale. Draw a key with `ColourScaleLegend`.
   */
  colourScales?: ColourScale[];
  /** Names for ranges, such as `{ Sales: 'B2:B10' }`, so a formula can say `=SUM(Sales)`. See `UseCobaltGridOptions`. */
  namedRanges?: UseCobaltGridOptions['namedRanges'];
}

const NO_NOTES: CellNote[] = [];
const NO_MERGES: CellMerge[] = [];
const NO_FORMATS: ConditionalFormat[] = [];
const NO_SCALES: ColourScale[] = [];

// The note of a cell is found by its row id and column key
const noteKey = (rowId: RowId, colKey: ColumnKey): string => `${String(rowId)}\u0001${colKey}`;
const serverStatus = () => (sheetDialogsPart.preloaded() ? 'ready' : 'idle');

/** A value the app may control: it is, when it gives the value and a way to hear about changes. */
function useOwned<V>(value: V | undefined, empty: V, controlled: boolean): [V, (next: V) => void] {
  return useValueState(value, empty, controlled, valueEqual);
}

export type SheetDialog =
  | { kind: 'note'; rowId: RowId; colKey: ColumnKey; text: string; x: number; y: number }
  | { kind: 'formats'; colKey: ColumnKey | null; x: number; y: number };

export interface SheetTools<T> {
  /** Changes when a note or a rule does, so rows draw again */
  tick: unknown;
  merges: CellMerge[];
  /** The cell notes, for export */
  notes: CellNote[];
  /** Adds the merges to the spans of the columns. Does nothing until the code for merges has loaded. */
  applyMerges: (spans: Map<string, CellSpanInfo>, rows: GridRow<T>[], columns: ColumnDef<T>[]) => void;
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
}

interface Args<T> {
  props: SheetToolProps;
  stateRef: React.MutableRefObject<GridState<T>>;
  t: Translate;
  gridId: string;
  rtl: boolean;
  /** Where a dialog opens when the cell has no place on screen */
  fallbackAnchor: () => DOMRect | undefined;
  /** Notes and merges the user makes are recorded here as undo steps */
  history: HistoryManager;
}

/**
 * The state of the three tools and what the grid draws from it. What they do when the user acts is in
 * `sheetLogic`, which loads when a grid uses one of them.
 */
export function useSheetTools<T>({ props, stateRef, t, gridId, rtl, fallbackAnchor, history }: Args<T>): SheetTools<T> {
  const [notes, setNotesOwn] = useOwned(props.cellNotes, NO_NOTES, props.onCellNotesChange !== undefined);
  const [merges, setMergesOwn] = useOwned(props.mergedCells, NO_MERGES, props.onMergedCellsChange !== undefined);
  const [formats, setFormatsOwn] = useOwned(props.conditionalFormats, NO_FORMATS, props.onConditionalFormatsChange !== undefined);
  const [dialog, setDialog] = useState<SheetDialog | null>(null);

  const scales = props.colourScales ?? NO_SCALES;
  const wanted =
    merges.length > 0 || formats.length > 0 || scales.length > 0 || !!(props.enableCellNotes || props.enableMergeCells || props.enableConditionalFormatting);
  const status = useSyncExternalStore(sheetDialogsPart.subscribe, sheetDialogsPart.status, serverStatus);
  useEffect(() => {
    if (wanted) sheetDialogsPart.request();
  }, [wanted]);
  const lib = status === 'ready' ? sheetDialogsPart.get() : undefined;

  const notesByCell = useMemo(() => {
    const map = new Map<string, string>();
    for (const n of notes) if (n.text.trim() !== '') map.set(noteKey(n.rowId, n.colKey), n.text);
    return map;
  }, [notes]);
  const columns = stateRef.current.visibleColumns;
  const format = useMemo(
    () => (lib && formats.length > 0 ? lib.compileConditionalFormats(formats, columns) : null),
    [lib, formats, columns]
  );
  // A scale reads every row of its columns, so it is built again when the rows change
  const rawRows = stateRef.current.rawRows;
  const scaleFormat = useMemo(
    () => (lib && scales.length > 0 ? lib.compileColourScales(scales, columns, rawRows) : null),
    [lib, scales, columns, rawRows]
  );
  const applyMerges = useCallback<SheetTools<T>['applyMerges']>(
    (spans, rows, cols) => {
      if (lib && merges.length > 0) lib.applyCellMerges(spans, merges, rows, cols);
    },
    [lib, merges]
  );
  const tick = useMemo(() => ({ notes, formats, scaleFormat }), [notes, formats, scaleFormat]);

  const ctx = useRef<SheetCtx<T>>({} as SheetCtx<T>).current;
  ctx.props = props;
  ctx.notes = notes;
  ctx.merges = merges;
  ctx.notesByCell = notesByCell;
  ctx.stateRef = stateRef;
  ctx.t = t;
  ctx.gridId = gridId;
  ctx.rtl = rtl;
  ctx.fallbackAnchor = fallbackAnchor;
  ctx.noteKey = noteKey;
  ctx.setDialog = setDialog;
  const putNote = (rowId: RowId, colKey: ColumnKey, text: string | null) => {
    const key = noteKey(rowId, colKey);
    const rest = ctx.notes.filter((n) => noteKey(n.rowId, n.colKey) !== key);
    const next = text === null || text.trim() === '' ? rest : [...rest, { rowId, colKey, text }];
    setNotesOwn(next);
    ctx.props.onCellNotesChange?.(next, { rowId, colKey, text: text === null || text.trim() === '' ? null : text });
  };
  const putMerges = (next: CellMerge[]) => {
    setMergesOwn(next);
    ctx.props.onMergedCellsChange?.(next);
  };
  ctx.setNote = (rowId, colKey, text) => {
    const key = noteKey(rowId, colKey);
    const was = ctx.notes.find((n) => noteKey(n.rowId, n.colKey) === key)?.text ?? null;
    const now = text === null || text.trim() === '' ? null : text;
    putNote(rowId, colKey, text);
    if (was === now) return;
    history.pushAction(was === null ? 'Add Note' : now === null ? 'Delete Note' : 'Edit Note', {
      undo: () => putNote(rowId, colKey, was),
      redo: () => putNote(rowId, colKey, now),
    });
  };
  ctx.setMerges = (next, label) => {
    const was = ctx.merges;
    const same = (a: CellMerge, b: CellMerge) =>
      noteKey(a.rowId, a.colKey) === noteKey(b.rowId, b.colKey) && a.rowSpan === b.rowSpan && a.colSpan === b.colSpan;
    const added = next.filter((m) => !was.some((w) => same(w, m)));
    const removed = was.filter((w) => !next.some((m) => same(w, m)));
    // Each step applies this one change to the merges as they are now, so merges replaced from outside survive
    const swap = (out: CellMerge[], inn: CellMerge[]) => {
      const drop = (m: CellMerge) => out.some((o) => noteKey(o.rowId, o.colKey) === noteKey(m.rowId, m.colKey));
      putMerges([...ctx.merges.filter((m) => !drop(m)), ...inn]);
    };
    putMerges(next);
    history.pushAction(label, {
      undo: () => swap(added, removed),
      redo: () => swap(removed, added),
    });
  };
  ctx.setFormats = (next) => {
    setFormatsOwn(next);
    ctx.props.onConditionalFormatsChange?.({ formats: next });
  };

  return {
    tick,
    merges,
    notes,
    applyMerges,
    getNote: useCallback((row, col) => (notesByCell.size > 0 ? notesByCell.get(noteKey(row.id, col.key)) : undefined), [notesByCell]),
    getCellFormat: useCallback(
      (row, col) => {
        const rule = format ? format(row, col) : undefined;
        const scale = scaleFormat ? scaleFormat(row, col) : undefined;
        return (rule && scale ? { ...scale, ...rule } : (rule ?? scale)) as React.CSSProperties | undefined;
      },
      [format, scaleFormat]
    ),
    contextItems: (rowIndex, colIndex) => (lib ? lib.contextItems(ctx, rowIndex, colIndex) : []),
    onKeyDown: (e) => {
      if (lib) return lib.onKeyDown(ctx, e);
      // Shift+F2 before the note code has loaded: hold the key, so it does not start an edit, and open the note once it arrives
      if (!props.enableCellNotes || e.key !== 'F2' || !e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return false;
      e.preventDefault();
      const key = { key: 'F2', shiftKey: true, ctrlKey: false, metaKey: false, altKey: false, preventDefault: () => undefined };
      sheetDialogsPart.load().then((m) => m.onKeyDown(ctx, key as unknown as React.KeyboardEvent), () => undefined);
      return true;
    },
    dialog,
    closeDialog: useCallback(() => setDialog(null), []),
    formats,
    setFormats: ctx.setFormats,
    setNote: ctx.setNote,
  };
}
