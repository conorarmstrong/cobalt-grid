import type { GridRow, RowId } from '@cobalt-grid/core';
import type { CobaltGridApi } from '../CobaltGrid.js';

export type { PasteMode, PasteSpecial, PendingPreview, RangeHighlight } from '@cobalt-grid/dom/selection-tools';

/** What a bulk action is given. */
export interface BulkActionParams<T = Record<string, unknown>> {
  /** The selected rows. A row that is no longer in the grid is left out. */
  rows: GridRow<T>[];
  rowIds: RowId[];
  api: CobaltGridApi<T>;
}

/** A button of the bulk bar. */
export interface BulkAction<T = Record<string, unknown>> {
  key: string;
  label: string;
  onSelect: (params: BulkActionParams<T>) => void;
  danger?: boolean;
}

export type BulkActionName = 'export' | 'delete';
