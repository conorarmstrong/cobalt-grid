import { changeKey, type ChangeRejection, type PendingChangesState } from '../pending-changes.js';
import type { ColumnKey, RowId } from '../types.js';

/**
 * What a grid draws of the changes on a cell, or with no `colKey`, on a row. A refusal the grid raises itself carries a
 * code, and its text comes from the locale.
 */
export function changeMarks(
  pc: PendingChangesState,
  rowId: RowId,
  colKey: ColumnKey | undefined,
  t: (key: 'undoDropped') => string
): { pending: boolean; rejection?: ChangeRejection; elsewhere?: boolean; held?: boolean } {
  const key = changeKey(rowId, colKey);
  const r = pc.rejections[key];
  const rejection = r && r.code === 'undo_dropped' ? { ...r, message: t('undoDropped') } : r;
  return colKey === undefined ? { pending: key in pc.rows, rejection } : { pending: key in pc.cells, rejection, elsewhere: key in pc.elsewhere };
}
