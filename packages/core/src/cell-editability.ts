import type { ColumnDef, GridRow, TreeDataConfig } from './types.js';

/**
 * True when the cell shows a tree aggregate instead of the row's own value.
 * That is a parent row, in a column with an `aggFunc`, while `treeData.aggregate` is on.
 */
export function isTreeAggregateCell<T>(
  col: ColumnDef<T>,
  row: GridRow<T>,
  treeData: Pick<TreeDataConfig<T>, 'enabled' | 'aggregate'> | undefined
): boolean {
  return Boolean(treeData?.enabled && treeData.aggregate && row.hasChildren && col.aggFunc !== undefined);
}

/**
 * The editability check shared by the grid surfaces. A column is editable when its
 * `editable` option says so for the row, except that tree aggregate cells never are.
 * Nothing is editable while the grid is `readOnly`.
 */
export function isCellEditable<T>(
  col: ColumnDef<T>,
  row: GridRow<T>,
  treeData?: Pick<TreeDataConfig<T>, 'enabled' | 'aggregate'>,
  readOnly?: boolean
): boolean {
  if (readOnly || col.dataType === 'actions' || col.dataType === 'button' || isTreeAggregateCell(col, row, treeData)) return false;
  return typeof col.editable === 'function' ? col.editable(row) : Boolean(col.editable);
}
