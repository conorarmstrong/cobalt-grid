import type { CellChangeSource, CellMutation, CellRange, ColumnDef } from '@cobalt-grid/core';

/** The text of a message and the values it takes. The React grid and the element both read their strings through a function of this shape. */
type Say = (key: AnnounceKey, vars?: Record<string, string | number>) => string;

export type AnnounceKey =
  | 'announceEdited'
  | 'announceEmptyValue'
  | 'announceCellsChanged'
  | 'announcePasted'
  | 'announceFilled'
  | 'announceUndone'
  | 'announceRedone'
  | 'announceSelection';

/** How long a selection must hold still before its size is said, so a drag does not read out every size on the way. */
export const SELECTION_DELAY = 250;
const MAX_VALUE_CHARS = 60;

function describe(value: unknown, t: Say): string {
  if (value === null || value === undefined || value === '') return t('announceEmptyValue');
  const text = value instanceof Date ? value.toISOString() : typeof value === 'object' ? JSON.stringify(value) : String(value);
  return text.length > MAX_VALUE_CHARS ? `${text.slice(0, MAX_VALUE_CHARS)}...` : text;
}

/**
 * What to say for a batch of cell changes, or null for none. A single change names the column and the new value, several say how
 * many, and undo and redo say that they happened. A masked value is never said aloud.
 */
export function changeAnnouncement<T>(changes: readonly CellMutation[], source: CellChangeSource, columns: readonly ColumnDef<T>[], t: Say): string | null {
  if (changes.length === 0) return null;
  if (source === 'undo') return t('announceUndone');
  if (source === 'redo') return t('announceRedone');
  if (source === 'paste') return t('announcePasted', { n: changes.length });
  if (source === 'fill') return t('announceFilled', { n: changes.length });
  if (changes.length > 1) return t('announceCellsChanged', { n: changes.length });
  const c = changes[0];
  const col = columns.find((x) => x.key === c.colKey);
  return t('announceEdited', { col: col?.title ?? c.colKey, value: col?.dataType === 'masked' ? '' : describe(c.after, t) });
}

/** What to say for a selection, or null when it is one cell, none, or several separate ranges. */
export function selectionAnnouncement(ranges: readonly CellRange[], t: Say): string | null {
  const last = ranges[ranges.length - 1];
  if (!last || ranges.length > 1) return null;
  const rows = Math.abs(last.end.rowIndex - last.start.rowIndex) + 1;
  const cols = Math.abs(last.end.colIndex - last.start.colIndex) + 1;
  const n = rows * cols;
  return n <= 1 ? null : t('announceSelection', { n, rows, cols });
}
