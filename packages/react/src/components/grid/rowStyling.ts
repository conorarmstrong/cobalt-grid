import { useMemo, useRef } from 'react';
import type { GridRow, RowId } from '@cobalt-grid/core';

export interface RowStyling {
  className: string;
  style: React.CSSProperties | undefined;
}

const NONE: RowStyling = { className: '', style: undefined };
const MAX_CACHED = 2000;

/**
 * Turns `getRowClass` and `getRowStyle` into values a memoised row can compare. The class is a
 * string, so it compares by value. A style is kept as the same object for as long as its content
 * is the same, so a callback that makes a fresh object on every call does not redraw the row.
 */
export function useRowStyling<T>(
  getRowClass: ((row: GridRow<T>) => string | undefined | null | false) | undefined,
  getRowStyle: ((row: GridRow<T>) => React.CSSProperties | undefined | null) | undefined
): ((row: GridRow<T>, pinned?: 'top' | 'bottom') => RowStyling) | null {
  const cache = useRef(new Map<string, { key: string; style: React.CSSProperties }>());
  return useMemo(() => {
    if (!getRowClass && !getRowStyle) return null;
    const styles = cache.current;
    return (row, pinned) => {
      if (!row || row.kind === 'detail') return NONE;
      const className = (getRowClass?.(row) || '').toString().trim();
      let style: React.CSSProperties | undefined;
      const made = getRowStyle?.(row);
      if (made) {
        const key = JSON.stringify(made);
        const id = `${pinned ?? 'b'}${typeof row.id === 'number' ? 'n' : 's'}${String(row.id as RowId)}`;
        const prev = styles.get(id);
        if (prev && prev.key === key) style = prev.style;
        else {
          if (styles.size >= MAX_CACHED) styles.clear();
          styles.set(id, { key, style: made });
          style = made;
        }
      }
      return className || style ? { className, style } : NONE;
    };
  }, [getRowClass, getRowStyle]);
}
