import { relativeFilterDay } from './relative-day.js';
import type { ColumnFilter, CompoundFilter } from './types.js';

/** A query as text, to see whether it has changed. A filter value may be a bigint, which JSON cannot hold. */
export function querySignature(query: unknown): string {
  const json = JSON.stringify(query, (_k, v: unknown) => (typeof v === 'bigint' ? `${v}n` : v));
  const q = query as { filters?: ColumnFilter[]; compoundFilter?: CompoundFilter | null } | null;
  // A `relative` filter names different days after midnight, so the same query is not the same
  const day = q && Array.isArray(q.filters) ? relativeFilterDay(q.filters, q.compoundFilter ?? null) : '';
  return day ? `${json}@${day}` : json;
}
