'use client';

import { useEffect, useRef } from 'react';
import type { GridEngine, GridState } from '@cobalt-grid/core';
import { filterGroupEventsPart } from '../components/partRegistry.js';
import { PART_PROPS } from '../components/partTriggers.js';
import type { FilterGroupEventHandlers } from './useFilterGroupEvents.js';

/**
 * The filter and group events of a grid. Their code is the part `filterGroupEvents`, which `usePartSlots` requests for the props in
 * `partTriggers.ts`. Once loaded they start where they always did, after the first draw. A grid that draws before the part has loaded
 * keeps what it held then, and the part reports the net change since, as soon as it starts. Returns the handlers, which the menus read
 * for `onFilterOpened` and `onFilterClosed`: those need no part.
 */
export function useFilterGroupEventsPart<T>(engine: GridEngine<T>, props: FilterGroupEventHandlers) {
  const handlers = useRef(props);
  handlers.current = props;
  const from = useRef<GridState<T> | null>(null);
  const part = filterGroupEventsPart.get();
  const wanted = PART_PROPS.filterGroupEvents.some((k) => !!props[k]);
  useEffect(() => {
    if (part) return part.attach(engine, handlers, from.current ?? undefined);
    // The engine sets fields of its state in place and copies the state when it tells the app, so what is kept is a copy
    if (wanted && !from.current) from.current = { ...engine.getState() };
    return undefined;
  }, [engine, part, wanted]);
  return handlers;
}
