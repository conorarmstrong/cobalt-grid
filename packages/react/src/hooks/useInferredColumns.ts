import { useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import { getCellValue, isGridRow } from '@cobalt-grid/core';
import type { ColumnDef, GridRow, InferTypesOptions } from '@cobalt-grid/core';
import { inferPart } from '../components/lazyParts.js';

const idle = () => 'idle' as const;

/** Whether the sampled rows give the column any value, by the same rule `inferColumnType` reads them */
function hasValues<T>(col: ColumnDef<T>, rows: ReadonlyArray<T | GridRow<T>>, sample = 200): boolean {
  const n = Math.min(rows.length, Math.max(1, Math.min(5000, Math.floor(sample) || 200)));
  for (let i = 0; i < n; i++) {
    const item = rows[i];
    const row = isGridRow<T>(item) ? item : ({ id: i, data: item as T } as GridRow<T>);
    if (row.kind === 'group' || row.kind === 'detail') continue;
    let v: unknown;
    try {
      v = getCellValue(row, col);
    } catch {
      continue;
    }
    if (v === null || v === undefined || (typeof v === 'string' && (v.trim() === '' || v.startsWith('=')))) continue;
    return true;
  }
  return false;
}

/**
 * Gives a type to the columns that have none, from the first rows. A column is read once, when
 * rows with values first arrive, and keeps its answer, so live data does not change a column's
 * type under the user. Columns with a `dataType` of their own are never touched. The reading code
 * is a lazy part, so columns get their type a moment after the grid first draws.
 */
export function useInferredColumns<T, C extends ColumnDef<T>>(
  columns: C[],
  rows: ReadonlyArray<T | GridRow<T>> | undefined,
  option: boolean | InferTypesOptions<T> | undefined
): C[] {
  const answers = useRef(new Map<string, Partial<ColumnDef<T>>>());
  // Columns whose first sample with values was read, whether or not it gave a type
  const read = useRef(new Set<string>());
  const on = Boolean(option);
  const options = typeof option === 'object' ? option : undefined;
  useSyncExternalStore(inferPart.subscribe, inferPart.status, idle);
  const part = inferPart.get();
  useEffect(() => {
    if (on) inferPart.request();
  }, [on]);

  if (on && part && rows && rows.length > 0) {
    for (const col of columns) {
      if (col.dataType !== undefined || answers.current.has(col.key) || read.current.has(col.key)) continue;
      const found = part.inferColumnType<T>(col, rows, options);
            if (found) answers.current.set(col.key, found);
      if (found || hasValues(col, rows, options?.sample)) read.current.add(col.key);
    }
  }
  const known = on ? answers.current.size : 0;

  return useMemo(() => {
    if (!on || answers.current.size === 0) return columns;
    let changed = false;
    const out = columns.map((c) => {
      const found = c.dataType === undefined ? answers.current.get(c.key) : undefined;
      if (!found) return c;
      changed = true;
      // The column's own settings win over what was inferred
      const merged: Record<string, unknown> = { ...found };
      for (const [k, v] of Object.entries(c)) if (v !== undefined) merged[k] = v;
      merged.dataType = (found as ColumnDef<T>).dataType ?? merged.dataType;
      return merged as unknown as C;
    });
    return changed ? out : columns;
    // `known` stands for the answers, which are kept in a ref
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [columns, on, known]);
}
