import type { GridEngine, GridState } from '@cobalt-grid/core';
import { createFilterGroupEvents, type FilterGroupEventHandlers } from '../../hooks/useFilterGroupEvents.js';

// The `filterGroupEvents` part: the code that tells the app when one column's filter changes and when a group opens or closes. It runs from
// `useFilterGroupEventsPart` in the place in the grid's effects where it has always run.

/** Starts reporting. Returns the stop. With `from`, what changed since that state is reported at once. */
export function attach<T>(engine: GridEngine<T>, handlers: { current: FilterGroupEventHandlers }, from?: GridState<T>): () => void {
  return createFilterGroupEvents(engine, handlers, from);
}
