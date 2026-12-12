import type { GridRow, RowId, ServerBlockRequest, ServerBlockResponse, ServerDataSource } from './types.js';
import { resolveLevelSize } from './server-blocks.js';

/** What `engine.fetchServerRows` is given. */
export interface ServerFetchOptions {
  /** Stop after this many rows. The result then says it is not complete. Default: no limit. */
  maxRows?: number;
  /** Rows asked for in each request. Default is the data source's `blockSize`, or 100. */
  blockSize?: number;
  /** Stops the fetch. The promise rejects with an error named `AbortError`. */
  signal?: AbortSignal;
  /** Called after each block. `total` is set when the server has given one. */
  onProgress?: (progress: { loaded: number; total?: number }) => void;
}

/** The rows `engine.fetchServerRows` got. */
export interface ServerFetchResult<T = Record<string, unknown>> {
  rows: GridRow<T>[];
  /** False when `maxRows` stopped the fetch before the last row. */
  complete: boolean;
  /** The row count the server gave, when it did. */
  total?: number;
}

function aborted(): Error {
  const e = new Error('The fetch was stopped');
  e.name = 'AbortError';
  return e;
}

/**
 * Read every row for a query, a block after another, straight from `getRows`. The cache is not
 * used. The query is the one given, whatever the grid does meanwhile. Group columns are not sent,
 * so the server answers with plain rows.
 */
export async function fetchAllServerRows<T>(
  source: ServerDataSource<T>,
  query: Omit<ServerBlockRequest, 'startRow' | 'endRow'>,
  getRowId: ((data: T, index: number) => RowId) | undefined,
  options: ServerFetchOptions = {}
): Promise<ServerFetchResult<T>> {
  const own = options.blockSize ?? source.blockSize;
  const size = typeof own === 'number' && Number.isFinite(own) && own >= 1 ? Math.floor(own) : 100;
  const limit = typeof options.maxRows === 'number' && options.maxRows >= 0 ? Math.floor(options.maxRows) : Infinity;
  const rows: GridRow<T>[] = [];
  const { groupKeys: _keys, aggregates: _aggregates, ...rest } = query;
  const flat = { ...rest, groupColumns: [] as string[] };
  let level: { total: number; more: boolean } = { total: 0, more: false };
  let known: number | undefined;
  // Each block starts where the last one ended, so a server that sends fewer rows than asked loses none
  for (let start = 0; rows.length < limit; ) {
    if (options.signal?.aborted) throw aborted();
    const res: ServerBlockResponse<T> = await source.getRows({ ...flat, startRow: start, endRow: start + size });
    if (options.signal?.aborted) throw aborted();
    for (let i = 0; i < res.rows.length && rows.length < limit; i++) {
      const data = res.rows[i];
      const index = start + i;
      const key = getRowId ? getRowId(data, index) : ((data as Record<string, unknown>).id as RowId | undefined);
      rows.push({ id: key ?? `ssrm-${index}`, data, kind: 'data' });
    }
    level = resolveLevelSize(res, start, res.rows.length, size, level);
    if (typeof res.totalRows === 'number' && Number.isFinite(res.totalRows)) known = Math.floor(res.totalRows);
    options.onProgress?.({ loaded: rows.length, ...(known !== undefined ? { total: known } : {}) });
    if (res.rows.length === 0 || (!level.more && start + res.rows.length >= level.total)) return { rows, complete: true, total: known };
    start += res.rows.length;
  }
  return { rows, complete: false, total: known };
}
