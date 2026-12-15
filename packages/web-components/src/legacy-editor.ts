import type { ColumnDef, GridEngine, GridRow } from '@cobalt-grid/core';
import { buildEditor, coerceEditValue, editText, type EditExit } from './editor.js';

/** What the element's own editor needs of the element */
export interface LegacyEditorHost<T extends Record<string, unknown>> {
  engine: GridEngine<T>;
  /** What the cell shows when edited: a formula as A1 text */
  displayValue(row: GridRow<T>, col: ColumnDef<T>): unknown;
  /** Stores a value from the user */
  commit(row: GridRow<T>, col: ColumnDef<T>, value: unknown): void;
  paint(): void;
  select(rowIndex: number, colIndex: number): void;
  focusGrid(): void;
  /** Runs `fn`, and the grid draws once when it returns */
  batch<R>(fn: () => R): R;
  /** The edit is over */
  finish(): void;
}

/**
 * The element's own in-cell editor. It opens at once, from the code that loads with the selection, so a number typed before the shared
 * editors have arrived is stored. Enter and Tab commit and move, Escape cancels, and leaving commits.
 */
export function makeLegacyEditor<T extends Record<string, unknown>>(
  h: LegacyEditorHost<T>,
  row: GridRow<T>,
  col: ColumnDef<T>,
  rowIndex: number,
  colIndex: number,
  initial?: string
): HTMLInputElement | HTMLSelectElement {
  const rawText = editText(h.displayValue(row, col), col);
  const finish = () => h.finish();
  // The row may have moved since the editor opened
  const currentIndex = () => {
    const i = h.engine.getState().visibleRows.findIndex((r) => r.id === row.id);
    return i < 0 ? rowIndex : i;
  };
  return buildEditor(
    col,
    initial ?? rawText,
    initial !== undefined,
    (text: string, exit: EditExit) => {
      h.batch(() => {
        finish();
        if (text === rawText) h.paint();
        else h.commit(row, col, coerceEditValue(col, text));
        if (exit === 'enter') h.select(currentIndex() + 1, colIndex);
        else if (exit === 'tab') h.select(currentIndex(), colIndex + 1);
      });
      if (exit !== 'blur') h.focusGrid();
    },
    () => {
      finish();
      h.paint();
      h.focusGrid();
    }
  );
}
