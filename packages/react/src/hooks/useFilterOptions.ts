import { useEffect, useMemo, useRef } from 'react';
import type { GridEngine, GridOptions } from '@cobalt-grid/core';

/**
 * Passes `ignoreAccents`, `searchOptions` and `externalFilter` on to the engine when they change.
 * An engine you own keeps its own unless you set one. An inline `searchOptions` object does not
 * count as a change while its settings are the same.
 */
export function useFilterOptions<T>(
  engine: GridEngine<T>,
  ownsEngine: boolean,
  options: Pick<GridOptions<T>, 'ignoreAccents' | 'searchOptions' | 'externalFilter'>
): void {
  const { ignoreAccents, searchOptions, externalFilter } = options;
  const searchKey = searchOptions ? JSON.stringify(searchOptions) : undefined;
  const latest = useRef(searchOptions);
  latest.current = searchOptions;
  const seen = useRef(false);
  // An inline function is new on every render. The engine gets one that never changes, which calls the latest.
  const filterRef = useRef(externalFilter);
  filterRef.current = externalFilter;
  const stable = useMemo(() => (row: Parameters<NonNullable<typeof externalFilter>>[0]) => filterRef.current?.(row) ?? true, []);
  const hasFilter = typeof externalFilter === 'function';
  useEffect(() => {
    if (ignoreAccents === undefined && searchKey === undefined && !hasFilter && !ownsEngine && !seen.current) return;
    seen.current = true;
    engine.setFilterOptions({ ignoreAccents, searchOptions: latest.current, externalFilter: hasFilter ? stable : undefined });
  }, [engine, ownsEngine, ignoreAccents, searchKey, hasFilter, stable]);
  // A new function may test rows another way, so the rows are tested again, without going back to the first page
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (hasFilter) engine.refreshExternalFilter();
  }, [engine, externalFilter, hasFilter]);
}
