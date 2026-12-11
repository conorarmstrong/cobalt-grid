import type { CellRange, GridState } from '@cobalt-grid/core';

/**
 * The selected rows on show as ranges of whole rows, one for each run of rows side by side.
 * Group, detail and totals rows are left out, as are selected rows on other pages.
 */
export function selectedRowRanges<T>(s: Pick<GridState<T>, 'visibleRows' | 'visibleColumns' | 'selectedRowIds'>): CellRange[] {
  const last = s.visibleColumns.length - 1;
  const ranges: CellRange[] = [];
  if (last < 0 || s.selectedRowIds.size === 0) return ranges;
  let open: CellRange | null = null;
  for (let i = 0; i < s.visibleRows.length; i++) {
    const r = s.visibleRows[i];
    const picked = r !== undefined && r.kind !== 'group' && r.kind !== 'detail' && !r.total && s.selectedRowIds.has(r.id);
    if (picked) {
      if (open) open.end = { rowIndex: i, colIndex: last };
      else {
        open = { start: { rowIndex: i, colIndex: 0 }, end: { rowIndex: i, colIndex: last } };
        ranges.push(open);
      }
    } else open = null;
  }
  return ranges;
}

/** The text of the selected rows, one line each in view order, or null when none is on show. */
export function selectedRowsText<T>(
  s: Pick<GridState<T>, 'visibleRows' | 'visibleColumns' | 'selectedRowIds'>,
  toTSV: (range: CellRange, headers: boolean) => string,
  headers: boolean
): { text: string; range: CellRange } | null {
  const ranges = selectedRowRanges(s);
  if (ranges.length === 0) return null;
  const text = ranges.map((range, i) => toTSV(range, headers && i === 0)).join('\n');
  return { text, range: { start: ranges[0].start, end: ranges[ranges.length - 1].end } };
}
