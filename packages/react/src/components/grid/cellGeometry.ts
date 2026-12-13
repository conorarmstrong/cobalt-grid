import type { ColumnKey, RowId } from '@cobalt-grid/core';
import type { ColumnLayout } from './layout.js';

/** A cell, named by row id and column key and placed by index in `visibleRows` and `visibleColumns` */
export interface CellLocation {
  rowId: RowId;
  colKey: ColumnKey;
  rowIndex: number;
  colIndex: number;
}

/** What is needed to turn a point on the screen into a cell, and a cell into a box */
export interface CellFrame<T> {
  /** The scrolling element's box, in screen pixels */
  left: number;
  right: number;
  top: number;
  /** Screen pixels for each laid out pixel */
  scale: number;
  rtl: boolean;
  clientWidth: number;
  /** Height of the sticky header, with any top pinned rows */
  header: number;
  /** Height of the rows on show */
  bodyHeight: number;
  /** Rows are scrolled this far, in row pixels. In a very tall grid this is the virtual offset. */
  scrollTop: number;
  /** Columns are scrolled this far from the start edge */
  scrollLeft: number;
  layout: ColumnLayout<T>;
  rowCount: number;
  rowOffset: (index: number) => number;
  rowHeight: (index: number) => number;
  rowAtOffset: (offset: number) => number;
  /** False for a detail row and a full-width row, which are one panel and have no cells */
  rowHasCells: (index: number) => boolean;
}

/** Where a column starts, measured from the start edge of the grid. Pinned columns stay put. */
function columnStart<T>(f: CellFrame<T>, ci: number): number {
  const l = f.layout;
  const w = l.widths[ci];
  if (l.pins[ci] === 'left') return l.stickyLeft[ci];
  if (l.pins[ci] === 'right') {
    return Math.min(l.totalWidth - l.stickyRight[ci] - w - f.scrollLeft, f.clientWidth - l.stickyRight[ci] - w);
  }
  return l.leading + l.leftWidth + l.centerOffsets[ci] - f.scrollLeft;
}

/** The box of a cell in screen pixels. It can lie outside the grid when the cell is scrolled out of sight. */
export function cellBox<T>(f: CellFrame<T>, rowIndex: number, colIndex: number): DOMRect | null {
  if (rowIndex < 0 || rowIndex >= f.rowCount || colIndex < 0 || colIndex >= f.layout.columns.length || !f.rowHasCells(rowIndex)) return null;
  const w = f.layout.widths[colIndex] * f.scale;
  const start = columnStart(f, colIndex) * f.scale;
  const x = f.rtl ? f.right - start - w : f.left + start;
  const y = f.top + (f.header + f.rowOffset(rowIndex) - f.scrollTop) * f.scale;
  return new DOMRect(x, y, w, f.rowHeight(rowIndex) * f.scale);
}

/** The cell under a screen point, or `null` over the header, the scroll bars, a gap between rows, a detail or full-width row, or past the last row. */
export function cellIndexAt<T>(f: CellFrame<T>, clientX: number, clientY: number): { rowIndex: number; colIndex: number } | null {
  const x = ((f.rtl ? f.right - clientX : clientX - f.left)) / f.scale;
  const y = (clientY - f.top) / f.scale - f.header;
  if (x < f.layout.leading || x >= f.clientWidth - f.layout.trailing || y < 0 || y >= f.bodyHeight) return null;
  const offset = y + f.scrollTop;
  const rowIndex = f.rowAtOffset(offset);
  if (rowIndex < 0 || rowIndex >= f.rowCount) return null;
  if (offset < f.rowOffset(rowIndex) || offset >= f.rowOffset(rowIndex) + f.rowHeight(rowIndex)) return null;
  if (!f.rowHasCells(rowIndex)) return null;
  const { columns, pins, widths } = f.layout;
  let center = -1;
  for (let ci = 0; ci < columns.length; ci++) {
    const start = columnStart(f, ci);
    if (x < start || x >= start + widths[ci]) continue;
    // A pinned column is drawn over the columns that scroll under it
    if (pins[ci]) return { rowIndex, colIndex: ci };
    center = ci;
  }
  return center < 0 ? null : { rowIndex, colIndex: center };
}
