'use client';

import { useEffect, useMemo, useReducer, useRef } from 'react';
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
import type { GridOverlay } from '../components/grid/overlayTypes.js';
import type { UseCobaltGridOptions } from './useCobaltGrid.js';
import type { MenuEntry } from '../components/grid/menuTree.js';
import type { Translate } from '../components/grid/locale.js';
import type { SheetSlot } from '../components/grid/sheetPart.js';
import { sheetPart } from '../components/partRegistry.js';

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
   * Adds a toolbar that formats the selected cells: font, colours, borders, alignment and number format, with Ctrl+B, Ctrl+I and
   * Ctrl+U and entries in the cell menu. Formats are drawn whatever this is set to. Not in server-side mode.
   */
  enableCellFormatting?: boolean;
  /**
   * Colour scales: cells shaded between two or three colours by where their number falls in the column.
   * A conditional format that matches a cell wins over a scale. Draw a key with `ColourScaleLegend`.
   */
  colourScales?: ColourScale[];
  /** Your own content fixed to cells, ranges and headers. See `CobaltGridProps`. */
  overlays?: GridOverlay[];
  /** Names for ranges, such as `{ Sales: 'B2:B10' }`, so a formula can say `=SUM(Sales)`. See `UseCobaltGridOptions`. */
  namedRanges?: UseCobaltGridOptions['namedRanges'];
}

const NO_NOTES: CellNote[] = [];
const NO_MERGES: CellMerge[] = [];
const NO_FORMATS: ConditionalFormat[] = [];
const noop = () => undefined;
const noItems = () => [];

export type SheetDialog =
  | { kind: 'note'; rowId: RowId; colKey: ColumnKey; text: string; x: number; y: number }
  | { kind: 'formats'; colKey: ColumnKey | null; x: number; y: number };

export interface SheetTools<T> {
  /** The code of the tools, once it has loaded */
  lib: typeof import('../components/grid/sheetPart.js') | undefined;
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

export interface SheetArgs<T> {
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
 * What the grid draws from notes, merged cells and conditional formats. Until the `sheet` part has loaded it is the first
 * frame: the notes of the props, drawn as they are, and nothing else. The part holds the state and what the tools do, and
 * `sheetPart.readSheet` gives this object once it has loaded. A Shift+F2 pressed before then is held and replayed.
 */
export function useSheetTools<T>(args: SheetArgs<T>): SheetTools<T> {
  const { props } = args;
  const lib = sheetPart.get();
  const slot = useRef<SheetSlot<T>>({} as SheetSlot<T>).current;
  slot.bump = useReducer((n: number) => n + 1, 0)[1] as () => void;
  const plain = props.cellNotes;
  const getNote = useMemo(
    () =>
      plain?.length
        ? (row: GridRow<T>, col: ColumnDef<T>) => {
            for (let i = plain.length; i--; ) if (plain[i].rowId === row.id && plain[i].colKey === col.key && plain[i].text.trim() !== '') return plain[i].text;
            return undefined;
          }
        : noop,
    [plain]
  );
  useEffect(() => {
    // The Shift+F2 held before the part arrived
    if (lib && slot.held) {
      const e = slot.held;
      slot.held = undefined;
      lib.onKeyDown(slot, e);
    }
  }, [lib, slot]);
  if (lib) return lib.readSheet(slot, args, lib);
  return {
    lib,
    merges: props.mergedCells ?? NO_MERGES,
    notes: plain ?? NO_NOTES,
    applyMerges: noop,
    getNote,
    getCellFormat: noop,
    contextItems: noItems,
    onKeyDown: (e) => {
      // Before the note code has loaded, hold the key so it does not start an edit, and open the note once it arrives
      if (!props.enableCellNotes || e.key !== 'F2' || !e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return false;
      e.preventDefault();
      slot.held = e;
      return true;
    },
    dialog: null,
    closeDialog: noop,
    formats: props.conditionalFormats ?? NO_FORMATS,
    setFormats: noop,
    setNote: noop,
  };
}
