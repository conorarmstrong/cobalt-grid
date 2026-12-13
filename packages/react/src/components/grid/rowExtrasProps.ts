import type React from 'react';
import type { GridRow } from '@cobalt-grid/core';

/** Props for the rows, the ends of the grid and the keys that work on whole rows. `CobaltGridProps` includes them. */
export interface CobaltGridRowExtrasProps<T = Record<string, unknown>> {
  /**
   * Keep the first rows of the grid in view while the rest scroll under them, as freezing rows does in a
   * spreadsheet. They stay in the body, so they can be edited, selected and sorted like any row. It is the
   * first rows in view order, so a sort changes which rows they are. Default 0.
   */
  frozenRows?: number;
  /**
   * Slides rows to their new place when the order changes, after a sort, a filter, a group opening or a live
   * update, instead of jumping. Only rows in view move, and scrolling does no work. Nothing moves for a user who
   * prefers reduced motion. Default `false`.
   */
  animateRows?: boolean;
  /** Slides columns to their new place when they are moved, shown or hidden. Pinned columns stay put. Default `false`. */
  animateColumns?: boolean;
  /** How long a move takes, in milliseconds, for `animateRows` and `animateColumns`. Default 200. */
  animationDuration?: number;
  /**
   * Lets a selected range be dragged out of the grid, to a text box, a document, a spreadsheet or another grid.
   * It leaves as plain text, tab-separated values and a table. Press on a cell of a range of two or more cells
   * and drag. To drag one selected cell, hold Alt (Option on a Mac). A click that does not drag still selects
   * the cell. `onBeforeCopy` can refuse the text.
   */
  enableCellDragOut?: boolean;
  /**
   * Lets text, a table or a text file be dropped on a cell and pasted from there, as a paste is: `onBeforePaste`,
   * the column types, `onPasteResult` and undo all apply. A drop of rows from `enableRowDrag` is left alone, and
   * a file drop goes to `fileImport` when that is set.
   */
  enableCellDrop?: boolean;
  /**
   * Keep the group rows above the rows in view under the header while their children scroll, so you always see
   * which group you are in. Nested groups stack, outermost first, under any frozen rows. The copies are for
   * the eye: they open and close their group, and carry no focus or selection.
   */
  stickyGroupRows?: boolean;
  /**
   * Keep the totals row of each group the view is inside at the foot of the grid until its own row comes
   * into view, innermost above outermost. Needs `groupTotals: 'bottom'`.
   */
  stickyGroupTotals?: boolean;
  /** Text above or below each row, from the row. Return nothing for a row with no caption. It is not a detail row: it is part of the row and is not opened or closed. */
  rowCaption?: (row: GridRow<T>) => React.ReactNode;
  /** Where `rowCaption` goes. Default `'below'`. */
  rowCaptionPosition?: 'above' | 'below';
  /** The height of the caption line in pixels. Added to the height of a row that has a caption. Default 20. */
  rowCaptionHeight?: number;
  /**
   * Called when the rows run low, so you can add more. It fires once for each row count, when the last
   * visible row is within `loadMoreThreshold` rows of the end. With `loadMoreButton` it fires when the
   * button is pressed instead. It works with plain rows and is ignored for server-side rows. Return a
   * promise to show the loading state on the button while it runs.
   */
  onLoadMore?: () => void | Promise<unknown>;
  /** `false` when there are no more rows, which stops `onLoadMore` and removes the button. Default `true`. */
  hasMoreRows?: boolean;
  /** How many rows from the end the scroll must reach to call `onLoadMore`. Default 10. */
  loadMoreThreshold?: number;
  /** Show a Load more button under the last row, in place of loading on scroll. Needs `onLoadMore`. */
  loadMoreButton?: boolean;
  /**
   * An inline row for a new record, at the top or bottom of the grid. Type in its cells, then press Enter or the
   * add button. The values are read as pasted text is, checked by the column validators, and added as a row that
   * undo takes away. Only editable columns have a cell. Nothing is added from an empty draft. An object sets the
   * place and when the row is added: `{ position: 'bottom', commit: 'onLeave' }` adds it when focus leaves the row
   * with something typed, with no Enter. The default `commit` is `'enter'`.
   */
  draftRow?: 'top' | 'bottom' | { position: 'top' | 'bottom'; commit?: 'enter' | 'onLeave' };
  /** Values a draft row starts every new record with, under what is typed. */
  draftRowDefaults?: Partial<T>;
  /** Called with the record before it is added. Return `false` to refuse, or a record to add that one. */
  onDraftRowCommit?: (record: T) => T | false | void;
  /**
   * A vertical bar of letters at the edge of the grid. Pressing a letter scrolls to the first row whose value
   * starts with it. `true` reads the sorted column, or the first column when none is sorted. A string is a column key.
   */
  indexBar?: boolean | string;
  /** Show an add column button at the end of the header and call this when it is pressed. */
  onAddColumn?: () => void;
  /** A panel at the end of the columns, below the header. It scrolls sideways with the columns. */
  endPanel?: React.ReactNode;
  /** The width of `endPanel` in pixels. Default 240. */
  endPanelWidth?: number;
  /** Space in pixels to scroll past the last column. Default 0. */
  overscrollX?: number;
  /** Space in pixels to scroll past the last row. Default 0. */
  overscrollY?: number;
  /**
   * Adds Cut rows, Paste rows above, Paste rows below, Move row up and Move row down to the cell menu, and
   * Alt+Shift+Up and Down to step the row. Each is one undo step. Needs no `enableRowDrag`.
   */
  enableRowActions?: boolean;
}
