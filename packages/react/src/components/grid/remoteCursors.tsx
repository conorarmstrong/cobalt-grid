import { useMemo, useRef } from 'react';

/**
 * Another user's active cell. The grid draws an outline and a name label on it.
 * It knows nothing about where the list comes from: `@cobalt-grid/sync` can supply it,
 * and so can any other source.
 */
export interface RemoteCursor {
  /** The row's id, as a string. */
  rowKey: string;
  /** The column's `key`. */
  columnKey: string;
  userName: string;
  /** Any CSS colour. Used for the outline and the label background. */
  color: string;
}

const EMPTY = new Map<string, readonly RemoteCursor[]>();

const sameList = (a: readonly RemoteCursor[], b: readonly RemoteCursor[]): boolean =>
  a.length === b.length &&
  a.every((c, i) => c.columnKey === b[i].columnKey && c.userName === b[i].userName && c.color === b[i].color);

/**
 * Groups cursors by row. A row whose cursors did not change keeps the same array,
 * so memoised rows do not redraw when someone else moves.
 */
export function useRemoteCursors(cursors: readonly RemoteCursor[] | undefined): ReadonlyMap<string, readonly RemoteCursor[]> {
  const cache = useRef<ReadonlyMap<string, readonly RemoteCursor[]>>(EMPTY);
  return useMemo(() => {
    if (!cursors || cursors.length === 0) {
      cache.current = EMPTY;
      return EMPTY;
    }
    const grouped = new Map<string, RemoteCursor[]>();
    for (const c of cursors) {
      const list = grouped.get(c.rowKey);
      if (list) list.push(c);
      else grouped.set(c.rowKey, [c]);
    }
    const out = new Map<string, readonly RemoteCursor[]>();
    for (const [key, list] of grouped) {
      const prev = cache.current.get(key);
      out.set(key, prev && sameList(prev, list) ? prev : list);
    }
    cache.current = out;
    return out;
  }, [cursors]);
}

/** The cursors of one row that sit on one column. */
export function cursorsForColumn(row: readonly RemoteCursor[] | undefined, columnKey: string): RemoteCursor[] | null {
  if (!row) return null;
  const hit = row.filter((c) => c.columnKey === columnKey);
  return hit.length > 0 ? hit : null;
}
