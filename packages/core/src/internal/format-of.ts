import type { CellFormat } from '../cell-format.js';
import type { ColumnKey, GridRow } from '../types.js';

/** The format of a cell. A column may be named like a member every object has, such as `constructor`. */
export const formatOf = (row: Pick<GridRow, 'formats'> | null | undefined, key: ColumnKey): CellFormat | undefined => (row?.formats && Object.hasOwn(row.formats, key) ? row.formats[key] : undefined);
