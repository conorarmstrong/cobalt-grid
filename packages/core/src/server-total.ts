import { relativeFilterDay } from './relative-day.js';
import type { ColumnFilter, CompoundFilter, ServerBlockRequest, ServerBlockResponse, ServerDataSource } from './types.js';

/** What a block response says about the size of its level. */
export interface TotalSource {
  totalRows?: number;
  hasMore?: boolean;
}

/** The rows known so far and whether more follow. `more` is only ever true when no total is known. */
export interface LevelSize {
  total: number;
  more: boolean;
}

/**
 * Work out the size of a level from a block response.
 *
 * With `totalRows` the size is known. Without it, the block shows `count` rows from
 * `blockStart`. A full block with `hasMore` means more follow, so the known size is the
 * end of this block. Anything else makes this block the last, and the size ends with it.
 * A block that is not the furthest seen does not move the end back, unless it is the last.
 */
export function resolveLevelSize(res: TotalSource, blockStart: number, count: number, blockSize: number, prev: LevelSize): LevelSize {
  if (typeof res.totalRows === 'number' && Number.isFinite(res.totalRows) && res.totalRows >= 0) {
    return { total: Math.floor(res.totalRows), more: false };
  }
  const end = blockStart + count;
  if (res.hasMore === true && count >= blockSize) {
    return end >= prev.total ? { total: end, more: true } : prev;
  }
  return { total: end, more: false };
}

/** A query as text, to see whether it has changed. A filter value may be a bigint, which JSON cannot hold. */
export function querySignature(query: unknown): string {
  const json = JSON.stringify(query, (_k, v: unknown) => (typeof v === 'bigint' ? `${v}n` : v));
  const q = query as { filters?: ColumnFilter[]; compoundFilter?: CompoundFilter | null } | null;
  // A `relative` filter names different days after midnight, so the same query is not the same
  const day = q && Array.isArray(q.filters) ? relativeFilterDay(q.filters, q.compoundFilter ?? null) : '';
  return day ? `${json}@${day}` : json;
}

/**
 * Ask for a block, through the data source's `cache` when it has one. `fresh` skips the lookup,
 * for a block that is known to be out of date. A response is kept either way.
 */
let lastGeneration = 0;
/** A cache generation no earlier invalidate, in this process, has used. */
export function nextCacheGeneration(): number {
  return ++lastGeneration;
}

export async function fetchBlock<T>(
  ds: ServerDataSource<T>,
  request: ServerBlockRequest,
  fresh: boolean,
  generation = 0
): Promise<ServerBlockResponse<T>> {
  const cache = ds.cache;
  if (!cache) return ds.getRows(request);
  // After an invalidate every block is keyed under a new generation, so entries written before it are never read
  const key = generation ? `${generation}\u0000${querySignature(request)}` : querySignature(request);
  if (!fresh) {
    const hit = await cache.get(key);
    if (hit) return hit;
  }
  const res = await ds.getRows(request);
  cache.set(key, res);
  return res;
}
