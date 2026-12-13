import type { CellRange, GridRow, RowId } from '@cobalt-grid/core';
import type { CobaltGridApi } from '../CobaltGrid.js';
import type { PreviewChange } from '../../hooks/useCobaltGrid.js';

/** A range drawn in a colour, from `rangeHighlights` or `api.addRangeHighlight`. */
export interface RangeHighlight {
  /** Names the highlight, for `api.removeRangeHighlight`. A highlight with the same id is replaced. */
  id: string;
  /** The cells. A `rowId` or `colKey` on an end wins over its index, so the highlight follows the row or column. */
  range: CellRange;
  /** Any CSS colour. Used for the tint and the edge. */
  color: string;
  /** Read out to screen readers at the first cell of the range */
  label?: string;
}

/** How a paste places what it reads: over cells, into the rows with the same key, or as new rows. */
export type PasteMode = 'overwrite' | 'update' | 'insert';

/** One paste with its own placing. `mode` is how it places the rows, the others change what is placed. */
export interface PasteSpecial {
  /** Default: the grid's `pasteMode` */
  mode?: PasteMode;
  /** Turns the pasted rows into columns and the columns into rows */
  transpose?: boolean;
  /** A blank pasted cell leaves the cell under it as it is. Default: the grid's `pasteSkipBlanks`. */
  skipBlanks?: boolean;
}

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

/** A paste or fill waiting for the user to confirm it. */
export interface PendingPreview {
  changes: PreviewChange[];
  apply: () => void;
  cancel?: () => void;
}
