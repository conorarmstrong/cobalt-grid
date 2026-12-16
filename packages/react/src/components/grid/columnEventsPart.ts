import type { ColumnKey, GridEngine } from '@cobalt-grid/core';
import { createColumnEvents, type ColumnEventHandlers } from '../../hooks/useColumnEvents.js';
import type { Baseline } from '../../hooks/useColumnEventsPart.js';

// The `columnEvents` part: the code that tells the app when a column is moved, resized, pinned, hidden, shown, renamed or edited. It runs from
// `useColumnEventsPart` in the place in the grid's effects where it has always run.

export interface ColumnEvents {
  /** Starts reporting. Returns the stop. */
  attach: () => () => void;
}

/** With `from`, what the grid held when the events should have started, a change since then is reported on `attach` */
export function createEvents<T>(
  engine: GridEngine<T>,
  handlers: { current: ColumnEventHandlers },
  resizing: { current: ColumnKey | null },
  from?: Baseline<T>
): ColumnEvents {
  return createColumnEvents(engine, handlers, resizing, from);
}
