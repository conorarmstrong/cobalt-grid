import type { RowId } from '@cobalt-grid/core';

/** What the rows need to draw a find: the pattern, and the one match that is current. */
export interface FindHighlight {
  /** Global and case-blind */
  re: RegExp;
  current: { rowId: RowId; colKey: string } | null;
}
