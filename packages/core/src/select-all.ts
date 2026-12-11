import type { SelectAllScope, ServerBlockRequest } from './types.js';

export const normaliseSelectAllScope = (scope: unknown): SelectAllScope => (scope === 'page' || scope === 'all' ? scope : 'filtered');

/** The query for the ids select-all asks a server for. With scope `'all'` the filters and search are left out. */
export function selectAllQuery(query: Omit<ServerBlockRequest, 'startRow' | 'endRow'>, scope: SelectAllScope): Omit<ServerBlockRequest, 'startRow' | 'endRow'> {
  if (scope !== 'all') return query;
  const { compoundFilter: _compound, ...rest } = query;
  return { ...rest, filters: [], quickSearch: '' };
}
