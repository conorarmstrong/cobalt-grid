import type React from 'react';
import type { ColumnKey, RowId } from '@cobalt-grid/core';

/** A cell, by the row's id and the column's key. */
export interface OverlayCell {
  rowId: RowId;
  colKey: ColumnKey;
}

/** What an overlay is fixed to. */
export type OverlayAnchor =
  | { type: 'cell'; rowId: RowId; colKey: ColumnKey }
  | { type: 'range'; from: OverlayCell; to: OverlayCell }
  | { type: 'header'; colKey: ColumnKey };

/** The size of the anchor on screen, given to content that is a function. */
export interface OverlayBox {
  width: number;
  height: number;
}

/**
 * Your own content fixed to a cell, a range or a column header. It follows the anchor as the grid
 * scrolls, sorts, filters, resizes and moves columns, and is not drawn while the anchor is not drawn.
 */
export interface GridOverlay {
  /** Names the overlay, as the key in a list */
  id: string;
  anchor: OverlayAnchor;
  /** What to draw. A function gets the size of the anchor. */
  content: React.ReactNode | ((box: OverlayBox) => React.ReactNode);
  /** `'cover'` (default) fills the anchor. `'below'` and `'above'` sit against its edge, at its start, at least as wide as it. An overlay that would leave the grid's viewport goes to the other side: below to above, above to below, and from the start of the anchor to its end. */
  placement?: 'cover' | 'below' | 'above';
  className?: string;
  /** Extra style for the box that holds the content. Its position and size are set by the grid. */
  style?: React.CSSProperties;
}
