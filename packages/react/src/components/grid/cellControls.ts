import type { ColumnDef } from '@cobalt-grid/core';

/** Types whose cell holds a button or link that Enter on the cell moves focus to. */
export function hasCellControls(col: Pick<ColumnDef<unknown>, 'dataType'> | undefined): boolean {
  return col?.dataType === 'actions' || col?.dataType === 'link' || col?.dataType === 'button';
}
