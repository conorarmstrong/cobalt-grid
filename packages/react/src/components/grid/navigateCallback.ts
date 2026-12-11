import type { CellAddress } from '@cobalt-grid/core';
import type { CobaltGridApi } from '../CobaltGrid.js';

/** What `navigateToNextCell` gets. It runs for the arrow keys, Home, End, Page Up, Page Down, Ctrl with those keys, and Tab. */
export interface NavigateParams<T = Record<string, unknown>> {
  /** The key, as `KeyboardEvent.key`: `'ArrowDown'`, `'Tab'`, `'PageUp'` and so on */
  key: string;
  /** The cell the key was pressed in. With Shift held on an arrow key, the cell the selection has reached. */
  previousCell: CellAddress;
  /**
   * Where the grid would go. It is `previousCell` at an edge, and `null` for Tab at the last cell or Shift + Tab at
   * the first, where focus would leave the grid.
   */
  nextCell: CellAddress | null;
  event: KeyboardEvent;
  api: CobaltGridApi<T>;
}

/**
 * The cell to go to instead of `nextCell`. `false` or `null` stays where it is, and for Tab keeps focus in the grid.
 * Anything else, such as `undefined`, lets the grid go on as it would have. The cell is clamped to the rows and columns.
 */
export type NavigateResult = CellAddress | false | null | void | undefined;

export type NavigateOutcome = { kind: 'default' } | { kind: 'stay' } | { kind: 'to'; cell: CellAddress };

/** Asks the app where a key should move, and reads the answer */
export function askNavigate<T>(
  callback: ((params: NavigateParams<T>) => NavigateResult) | undefined,
  params: NavigateParams<T>
): NavigateOutcome {
  if (!callback) return { kind: 'default' };
  const result = callback(params);
  if (result === false || result === null) return { kind: 'stay' };
  if (result && typeof result === 'object' && Number.isFinite(result.rowIndex) && Number.isFinite(result.colIndex)) {
    return { kind: 'to', cell: result };
  }
  return { kind: 'default' };
}
