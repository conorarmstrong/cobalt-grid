import type { GridEngine } from './grid-engine.js';
import { columnEditsPart } from './internal/lazy-parts.js';
import type { AddColumnOptions, DuplicateColumnOptions } from './user-columns.js';
import type { ColumnKey } from './types.js';

export type { AddColumnOptions, ColumnsEditedEvent, DuplicateColumnOptions } from './user-columns.js';
export type { ColumnEdits, UserColumnSpec } from './internal/column-edits.js';

// The code is a part that loads the first time it is used, so these give promises.

/**
 * Adds an empty column that keeps its values in the rows, under its key. It can be edited and renamed. One undo step
 * takes it away. `serializeState` saves it as `columnEdits`. Resolves with the key.
 */
export const addColumn = <T>(engine: GridEngine<T>, options?: AddColumnOptions): Promise<ColumnKey> =>
  columnEditsPart.load().then((m) => m.addColumn(engine, options));

/**
 * Copies a column and the values in it, and puts the copy next to it. A column worked out by a `valueGetter` is
 * copied as it is. Resolves with the new key, or null when the column is not there.
 */
export const duplicateColumn = <T>(engine: GridEngine<T>, colKey: ColumnKey, options?: DuplicateColumnOptions): Promise<ColumnKey | null> =>
  columnEditsPart.load().then((m) => m.duplicateColumn(engine, colKey, options));

/**
 * Takes a column away, whether the app gave it or a user added it. Its values stay in the rows. One undo step brings it
 * back in its place. Sorting, filters and grouping on it are dropped and not brought back. Resolves with false when the
 * column is not there.
 */
export const removeColumn = <T>(engine: GridEngine<T>, colKey: ColumnKey): Promise<boolean> =>
  columnEditsPart.load().then((m) => m.removeColumn(engine, colKey));
