'use client';

import { useCallback, useEffect, useRef } from 'react';
import type { ColumnKey, GridEngine, GridState } from '@cobalt-grid/core';
import { columnEventsPart } from '../components/partRegistry.js';
import { PART_PROPS } from '../components/partTriggers.js';
import type { ColumnEvents } from '../components/grid/columnEventsPart.js';
import type { ColumnEventHandlers } from './useColumnEvents.js';

/** What the grid held when its column events should have started, so the part can report what changed while it loaded */
export interface Baseline<T> {
  state: GridState<T>;
  edits: ReturnType<GridEngine<T>['getColumnEdits']>;
  titles: ReturnType<GridEngine<T>['getColumnTitles']>;
}

/**
 * The column events of a grid. Their code is the part `columnEvents`, which `usePartSlots` requests for the props in `partTriggers.ts`.
 * Once loaded they start where they always did, after the first draw. A grid that draws before the part has loaded keeps what it held
 * then, and the part reports the net change of each event since, as soon as it starts. The state that `onXChange` controls is not held
 * back: `useControlledGridState` tracks it, and it must put the grid back at once, so it is in the first load.
 * Returns the two calls the resize drag makes, so `finished` can be reported.
 */
export function useColumnEventsPart<T>(engine: GridEngine<T>, props: ColumnEventHandlers) {
  const handlers = useRef(props);
  handlers.current = props;
  const resizing = useRef<ColumnKey | null>(null);
  const from = useRef<Baseline<T> | null>(null);
  const events = useRef<{ engine: GridEngine<T>; events: ColumnEvents } | null>(null);
  const part = columnEventsPart.get();
  // A new engine gets its own events, so the callbacks follow the grid's current engine
  if (part && events.current?.engine !== engine)
    events.current = { engine, events: part.createEvents(engine, handlers, resizing, from.current ?? undefined) };
  const loaded = events.current?.events;
  const wanted = PART_PROPS.columnEvents.some((k) => !!props[k]);
  useEffect(() => {
    if (loaded) return loaded.attach();
    // The engine sets fields of its state in place and copies the state when it tells the app, so what is kept is a copy
    if (wanted && !from.current) from.current = { state: { ...engine.getState() }, edits: engine.getColumnEdits(), titles: engine.getColumnTitles() };
    return undefined;
  }, [engine, loaded, wanted]);

  const beginResize = useCallback((colKey: ColumnKey) => {
    resizing.current = colKey;
  }, []);
  const endResize = useCallback(
    (colKey: ColumnKey) => {
      resizing.current = null;
      const width = engine.getState().columnWidths[colKey];
      if (width !== undefined) handlers.current.onColumnResized?.({ colKey, width, finished: true });
    },
    [engine]
  );
  return { beginResize, endResize };
}
