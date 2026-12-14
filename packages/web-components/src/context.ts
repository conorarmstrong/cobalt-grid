import type { CellRange, ColumnDef, GridEngine, GridRow } from '@cobalt-grid/core';
import type { Translate } from './locale.js';

/** What the renderer modules need from the element. Keeps them free of the element class. */
export interface GridContext<T extends Record<string, unknown> = Record<string, unknown>> {
  engine: GridEngine<T>;
  t: Translate;
  /** Formats a count with the element's `locale` attribute when set */
  num(n: number, options?: Intl.NumberFormatOptions): string;
  emit(name: string, detail: Record<string, unknown>): void;
  /** Value of a cell by visible row and column index, with formulas evaluated */
  evaluateCell(rowIndex: number, colIndex: number): unknown;
  copyCell(rowIndex: number, colIndex: number): unknown;
  isEditable(col: ColumnDef<T>, row: GridRow<T>): boolean;
  focusGrid(): void;
  /** True while the grid draws right to left */
  isRtl(): boolean;
  /** Set by a part that changes what a copy puts on the clipboard: gets the range and the text, returns the text to use */
  clip?: { copy(range: CellRange, text: string): string };
}
