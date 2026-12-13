'use client';

import { useEffect, useSyncExternalStore } from 'react';
import type { FilterBuilderProps } from './grid/FilterBuilder.js';
import type { FiltersPanelProps } from './grid/FiltersPanel.js';
import type { FilterExpressionBoxProps, FilterPillsProps, SavedFilter, SavedFiltersOptions, SavedFiltersProps } from './grid/filterTools.js';
import { filterBuilderPart, filterToolsPart, filtersPart } from './lazyParts.js';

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

/** The saved filters list. Its code is fetched the first time one is drawn, and nothing shows until then. */
export function SavedFilters<T>(props: SavedFiltersProps<T>) {
  useSyncExternalStore(filterToolsPart.subscribe, filterToolsPart.status, serverStatus);
  useEffect(() => {
    filterToolsPart.request();
  }, []);
  const View = filterToolsPart.get()?.SavedFilters;
  return View ? <View {...props} /> : null;
}

/** The box for a filter typed as an expression. Its code is fetched the first time one is drawn, and nothing shows until then. */
export function FilterExpressionBox<T>(props: FilterExpressionBoxProps<T>) {
  useSyncExternalStore(filterToolsPart.subscribe, filterToolsPart.status, serverStatus);
  useEffect(() => {
    filterToolsPart.request();
  }, []);
  const View = filterToolsPart.get()?.FilterExpressionBox;
  return View ? <View {...props} /> : null;
}

/** The bar of pills for filters, groups and columns. Its code is fetched the first time one is drawn, and nothing shows until then. */
export function FilterPills<T>(props: FilterPillsProps<T>) {
  useSyncExternalStore(filterToolsPart.subscribe, filterToolsPart.status, serverStatus);
  useEffect(() => {
    filterToolsPart.request();
  }, []);
  const View = filterToolsPart.get()?.FilterPills;
  return View ? <View {...props} /> : null;
}

export type { FilterBuilderProps, FilterExpressionBoxProps, FilterPillsProps, FiltersPanelProps, SavedFilter, SavedFiltersOptions, SavedFiltersProps };
