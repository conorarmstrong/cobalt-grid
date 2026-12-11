'use client';

import { useEffect, useSyncExternalStore } from 'react';
import type { FilterBuilderProps } from './grid/FilterBuilder.js';
import type { FiltersPanelProps } from './grid/FiltersPanel.js';
import { filterBuilderPart, filtersPart } from './lazyParts.js';

const serverStatus = () => 'idle' as const;

/** The filters panel. Its code is fetched the first time one is drawn, and nothing shows until then. */
export function FiltersPanel<T>(props: FiltersPanelProps<T>) {
  useSyncExternalStore(filtersPart.subscribe, filtersPart.status, serverStatus);
  useEffect(() => {
    filtersPart.request();
  }, []);
  const Panel = filtersPart.get()?.FiltersPanel;
  return Panel ? <Panel {...props} /> : null;
}

/** The filter builder. Its code is fetched the first time one is drawn, and nothing shows until then. */
export function FilterBuilder<T>(props: FilterBuilderProps<T>) {
  useSyncExternalStore(filterBuilderPart.subscribe, filterBuilderPart.status, serverStatus);
  useEffect(() => {
    filterBuilderPart.request();
  }, []);
  const Builder = filterBuilderPart.get()?.FilterBuilder;
  return Builder ? <Builder {...props} /> : null;
}

export type { FilterBuilderProps, FiltersPanelProps };
