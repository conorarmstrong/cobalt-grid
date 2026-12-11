import type { ColumnDef, GridEngine, GridRow } from '@cobalt-grid/core';
import type { Translate } from './locale.js';

/** What the renderer modules need from the element. Keeps them free of the element class. */
export interface GridContext<T extends Record<string, unknown> = Record<string, unknown>> {
  engine: GridEngine<T>;
  t: Translate;
  /** Formats a count with the element's `locale` attribute when set */
  num(n: number, options?: Intl.NumberFormatOptions): string;
  /** Unique prefix for element ids, so several grids can share a page */
  uid: string;
  emit(name: string, detail: Record<string, unknown>): void;
  /** Value of a cell by visible row and column index, with formulas evaluated */
  evaluateCell(rowIndex: number, colIndex: number): unknown;
  copyCell(rowIndex: number, colIndex: number): unknown;
  isEditable(col: ColumnDef<T>, row: GridRow<T>): boolean;
  focusGrid(): void;
  /** True while the grid draws right to left */
  isRtl(): boolean;
  /** Stores a value the user chose, as an edit does */
  setCellValue(row: GridRow<T>, col: ColumnDef<T>, value: unknown): void;
}
