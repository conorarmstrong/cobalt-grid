import type React from 'react';
import type { GridRow } from '@cobalt-grid/core';

/** What `rowSelectColumn.render` is given, for one row. */
export interface RowSelectCellParams<T = Record<string, unknown>> {
  row: GridRow<T>;
  rowIndex: number;
  /** The row is selected */
  selected: boolean;
  /** On a group row with `groupSelectsChildren`: some, not all, of the rows under it are selected */
  indeterminate: boolean;
  /** `isRowSelectable` allows the row to be selected */
  selectable: boolean;
  /** Select or deselect the row as a click on the grid's own checkbox does */
  toggle: (shiftKey?: boolean) => void;
  /** The grid's own checkbox, ready to place */
  checkbox: React.ReactNode;
}

/** What `rowSelectColumn.renderHeader` is given. */
export interface RowSelectHeaderParams {
  /** Every row that can be selected is selected */
  allSelected: boolean;
  /** Some, not all, of the rows are selected */
  indeterminate: boolean;
  /** The grid selects one row at a time, so there is no select all */
  single: boolean;
  /** Select all the rows, or with `false` none of them, as the grid's own box does */
  selectAll: (selected?: boolean) => void;
  /** The grid's own select all box, ready to place, or null in single selection */
  checkbox: React.ReactNode;
}

/** The width, side and drawing of the checkbox column. See the `rowSelectColumn` prop. */
export interface RowSelectColumnOptions<T = Record<string, unknown>> {
  /** Width in pixels. Default 38. */
  width?: number;
  /** The edge the column sits at. Default `'left'`, the start edge. `'right'` is the end edge, after the right pinned columns. Both follow the text direction. */
  position?: 'left' | 'right';
  /** Draws the header cell in place of the select all box. */
  renderHeader?: (params: RowSelectHeaderParams) => React.ReactNode;
  /** Draws the cell of a row in place of the checkbox. The cell keeps its width and position. */
  render?: (params: RowSelectCellParams<T>) => React.ReactNode;
}

/** What `rowDragColumn.render` is given, for one row. */
export interface RowDragCellParams<T = Record<string, unknown>> {
  row: GridRow<T>;
  rowIndex: number;
  /** The row can be dragged. False for group, total and pinned rows, locked rows and a read-only grid. */
  draggable: boolean;
  /** The grid's own grip icon, or null when the row cannot be dragged */
  handle: React.ReactNode;
}

/** The width, side and drawing of the row drag column. See the `rowDragColumn` prop. */
export interface RowDragColumnOptions<T = Record<string, unknown>> {
  /** Width in pixels. Default 30. */
  width?: number;
  /** The edge the column sits at. Default `'left'`, the start edge. `'right'` is the end edge, after the right pinned columns. Both follow the text direction. */
  position?: 'left' | 'right';
  /** Draws the handle of a row in place of the grip icon. The cell is still the drag source. */
  render?: (params: RowDragCellParams<T>) => React.ReactNode;
}
