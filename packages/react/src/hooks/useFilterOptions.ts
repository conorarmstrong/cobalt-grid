import { useEffect, useRef } from 'react';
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
  useEffect(() => {
    if (ignoreAccents === undefined && searchKey === undefined && externalFilter === undefined && !ownsEngine && !seen.current) return;
    seen.current = true;
    engine.setFilterOptions({ ignoreAccents, searchOptions: latest.current, externalFilter });
  }, [engine, ownsEngine, ignoreAccents, searchKey, externalFilter]);
}
