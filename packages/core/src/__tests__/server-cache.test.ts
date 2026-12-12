import { describe, it, expect, vi, afterEach } from 'vitest';
import { GridEngine, createServerCache, type ServerBlockRequest, type ServerBlockResponse, type ServerDataSource, type ColumnDef } from '../index';
import { ServerSideRowModel } from '../enterprise-engine.js';

interface Rec {
  id: string;
  g: string;
  v: number;
}

const query = { sortModel: [], filters: [], quickSearch: '', groupColumns: [] };
const flush = () => new Promise<void>((r) => setTimeout(r, 0));
const cols: ColumnDef<Rec>[] = [
  { key: 'g', title: 'g' },
  { key: 'v', title: 'v' },
];

function source(extra: Partial<ServerDataSource<Rec>> = {}) {
  const getRows = vi.fn(async (req: ServerBlockRequest): Promise<ServerBlockResponse<Rec>> => {
    if (req.groupColumns.length > 0 && (req.groupKeys?.length ?? 0) < req.groupColumns.length) {
      return { rows: [], groups: [{ key: 'a', count: 25 }, { key: 'b', count: 3 }], totalRows: 2 };
    }
    const n = Math.min(req.endRow, 25) - req.startRow;
    return { rows: Array.from({ length: Math.max(0, n) }, (_, i) => ({ id: `r${req.startRow + i}`, g: 'a', v: i })), totalRows: 25 };
  });
  const ds: ServerDataSource<Rec> = { getRows, blockSize: 10, ...extra };
  return { ds, getRows };
}

afterEach(() => vi.useRealTimers());

describe('cacheTtl', () => {
  it('refetches a block that has outlived the lifetime, keeping its rows meanwhile', async () => {
    vi.useFakeTimers();
    const { ds, getRows } = source({ cacheTtl: 1000 });
    const m = new ServerSideRowModel<Rec>(ds);
    await m.ensureRangeLoaded(0, 5, query);
    expect(getRows).toHaveBeenCalledTimes(1);
    await m.ensureRangeLoaded(0, 5, query);
    expect(getRows).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1500);
    expect(m.isBlockStale(0)).toBe(true);
    expect(m.getRow(0)?.id).toBe('r0');
    await m.ensureRangeLoaded(0, 5, query);
    expect(getRows).toHaveBeenCalledTimes(2);
    expect(m.isBlockStale(0)).toBe(false);
  });

  it('does nothing without a lifetime', async () => {
    vi.useFakeTimers();
    const { ds, getRows } = source();
    const m = new ServerSideRowModel<Rec>(ds);
    await m.ensureRangeLoaded(0, 5, query);
    vi.advanceTimersByTime(10 ** 9);
    await m.ensureRangeLoaded(0, 5, query);
    expect(getRows).toHaveBeenCalledTimes(1);
  });
});

describe('relative filters', () => {
  it('refetch for the new day once midnight has passed', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2024, 2, 4, 23, 59));
    const { ds, getRows } = source();
    const m = new ServerSideRowModel<Rec>(ds);
    const q = { ...query, filters: [{ colKey: 'd', operator: 'relative' as const, value: 'today' }] };
    await m.ensureRangeLoaded(0, 5, q);
    await m.ensureRangeLoaded(0, 5, q);
    expect(getRows).toHaveBeenCalledTimes(1);
    vi.setSystemTime(new Date(2024, 2, 5, 0, 1));
    await m.ensureRangeLoaded(0, 5, q);
    expect(getRows).toHaveBeenCalledTimes(2);
  });
});

describe('cache', () => {
  it('answers from the cache for a block seen before, across a query change', async () => {
    const { ds, getRows } = source({ cache: createServerCache<Rec>() });
    const m = new ServerSideRowModel<Rec>(ds);
    await m.ensureRangeLoaded(0, 5, query);
    await m.ensureRangeLoaded(0, 5, { ...query, quickSearch: 'x' });
    expect(getRows).toHaveBeenCalledTimes(2);
    await m.ensureRangeLoaded(0, 5, query);
    expect(getRows).toHaveBeenCalledTimes(2);
    expect(m.getRow(0)?.id).toBe('r0');
  });

  it('skips the cache for a stale block, and for blocks fetched after a refresh', async () => {
    const cache = createServerCache<Rec>();
    const clear = vi.spyOn(cache, 'clear');
    const { ds, getRows } = source({ cache });
    const e = new GridEngine<Rec>({ rows: [], columns: cols, serverSide: ds });
    await flush();
    expect(getRows).toHaveBeenCalledTimes(1);
    e.markServerBlocksStale([0]);
    await flush();
    expect(getRows).toHaveBeenCalledTimes(2);
    e.refreshServerSide();
    await flush();
    expect(clear).toHaveBeenCalledTimes(1);
    expect(getRows).toHaveBeenCalledTimes(3);
  });

  it('uses the cache again once a refreshed block has come back', async () => {
    const { ds, getRows } = source({ cache: createServerCache<Rec>(), maxCachedBlocks: 1 });
    const m = new ServerSideRowModel<Rec>(ds);
    await m.ensureRangeLoaded(0, 5, query);
    m.invalidate();
    await m.ensureRangeLoaded(0, 5, query);
    expect(getRows).toHaveBeenCalledTimes(2);
    await m.ensureRangeLoaded(10, 15, query);
    expect(getRows).toHaveBeenCalledTimes(3);
    await m.ensureRangeLoaded(0, 5, query);
    expect(getRows).toHaveBeenCalledTimes(3);
  });

  it('never returns a block cached before an invalidate, however late it is fetched', async () => {
    let version = 1;
    const getRows = vi.fn(async (req: ServerBlockRequest): Promise<ServerBlockResponse<Rec>> => ({
      rows: Array.from({ length: Math.min(req.endRow, 25) - req.startRow }, (_, i) => ({ id: `r${req.startRow + i}`, g: 'a', v: version })),
      totalRows: 25,
    }));
    const m = new ServerSideRowModel<Rec>({ getRows, blockSize: 10, maxCachedBlocks: 1, cache: createServerCache<Rec>() });
    await m.ensureRangeLoaded(0, 5, query);
    await m.ensureRangeLoaded(10, 15, query);
    version = 2;
    m.invalidate();
    await m.ensureRangeLoaded(0, 5, query);
    // block 1 was never fetched since the invalidate: its old rows are in the cache and must not be used
    await m.ensureRangeLoaded(10, 15, query);
    expect(m.getRow(10)?.data.v).toBe(2);
    expect(getRows).toHaveBeenCalledTimes(4);
    // blocks fetched after the refresh are cached and reused
    await m.ensureRangeLoaded(0, 5, query);
    expect(getRows).toHaveBeenCalledTimes(4);
  });

  it('skips pre-invalidate cache entries for group blocks fetched after the first block', async () => {
    let version = 1;
    const getRows = vi.fn(async (req: ServerBlockRequest): Promise<ServerBlockResponse<Rec>> => {
      if ((req.groupKeys?.length ?? 0) < req.groupColumns.length) {
        return { rows: [], groups: [{ key: 'a', count: 5 }, { key: 'b', count: 5 }], totalRows: 2 };
      }
      return { rows: Array.from({ length: 5 }, (_, i) => ({ id: `${req.groupKeys?.join()}${i}`, g: String(req.groupKeys?.[0]), v: version })), totalRows: 5 };
    });
    const m = new ServerSideRowModel<Rec>({ getRows, blockSize: 10, cache: createServerCache<Rec>() });
    const gq = { ...query, groupColumns: ['g'] };
    await m.ensureRangeLoaded(0, 20, gq);
    const open = () => true;
    await m.groups.ensureRangeLoaded(0, 20, gq, open);
    version = 2;
    m.invalidate();
    const before = getRows.mock.calls.length;
    await m.groups.ensureRangeLoaded(0, 20, gq, open);
    // root plus both children refetched, none served from pre-invalidate cache
    expect(getRows.mock.calls.length - before).toBe(3);
  });

  it('does not use a cached answer given for another query', async () => {
    const get = vi.fn(() => undefined);
    const set = vi.fn();
    const { ds, getRows } = source({ cache: { get, set } });
    const m = new ServerSideRowModel<Rec>(ds);
    await m.ensureRangeLoaded(0, 5, query);
    await m.ensureRangeLoaded(0, 5, { ...query, quickSearch: 'x' });
    expect(getRows).toHaveBeenCalledTimes(2);
    const keys = set.mock.calls.map((c) => c[0] as string);
    expect(new Set(keys).size).toBe(2);
  });

  it('works with a cache that answers later, and ignores it when the query changed meanwhile', async () => {
    const stored = new Map<string, ServerBlockResponse<Rec>>();
    const waiting: Array<() => void> = [];
    const { ds, getRows } = source({
      cache: {
        get: (k) => new Promise((resolve) => waiting.push(() => resolve(stored.get(k)))),
        set: (k, r) => void stored.set(k, r),
      },
    });
    const m = new ServerSideRowModel<Rec>(ds);
    const first = m.ensureRangeLoaded(0, 5, query);
    // the query changes before the cache has answered the first
    const second = m.ensureRangeLoaded(0, 5, { ...query, quickSearch: 'x' });
    waiting.splice(0).forEach((w) => w());
    await Promise.all([first, second]);
    expect(getRows).toHaveBeenCalledTimes(2);
    expect(m.getRow(0)?.id).toBe('r0');
    expect(m.getTotalRows()).toBe(25);
  });
});

describe('createServerCache', () => {
  it('keeps the most recent entries and forgets old ones', async () => {
    vi.useFakeTimers();
    const c = createServerCache<Rec>({ ttl: 100, maxEntries: 2 });
    const r = { rows: [] };
    c.set('a', r);
    c.set('b', r);
    c.set('c', r);
    expect(c.get('a')).toBeUndefined();
    expect(c.get('b')).toBe(r);
    vi.advanceTimersByTime(200);
    expect(c.get('b')).toBeUndefined();
    c.clear?.();
  });
});

describe('levels', () => {
  it('uses a block size for each level of server-side groups', async () => {
    const { ds, getRows } = source({ levels: [{ blockSize: 1 }, { blockSize: 5 }] });
    const e = new GridEngine<Rec>({ rows: [], columns: cols, serverSide: ds, grouping: { columns: ['g'], expandedGroups: { 'g="a"': true } } } as never);
    await flush();
    await flush();
    const groupCalls = getRows.mock.calls.filter((c) => (c[0].groupKeys?.length ?? 0) === 0);
    const leafCalls = getRows.mock.calls.filter((c) => (c[0].groupKeys?.length ?? 0) === 1);
    expect(groupCalls[0][0].endRow - groupCalls[0][0].startRow).toBe(1);
    expect(leafCalls[0][0].endRow - leafCalls[0][0].startRow).toBe(5);
    expect(e.getState().serverSide.error).toBeNull();
  });
});
