import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { type ColumnDef } from '@cobalt-grid/core';
import { filterValueKey } from '@cobalt-grid/core/internal';
import { readValueList } from './filterValuesLogic.js';

export interface FilterValueList {
  /** The values, in your order. Null when the column has no list of its own. */
  values: unknown[] | null;
  /** Your labels, by the key a set filter compares. */
  labels: Map<unknown, string>;
  status: 'ready' | 'loading' | 'error';
  /** True when a function supplies the list, so it is the server that narrows it by the search text. */
  remote: boolean;
  retry: () => void;
}

const NONE: FilterValueList = { values: null, labels: new Map(), status: 'ready', remote: false, retry: () => {} };

/**
 * The column's own value list from `filterParams.values`. An array is read at once. A function is
 * called when the menu opens and again 250 ms after `search` stops changing. An answer to an older
 * call is dropped.
 */
export function useFilterValues<T>(column: ColumnDef<T>, search: string): FilterValueList {
  const source = column.filterParams?.values;
  const keyOf = useCallback((v: unknown) => filterValueKey(v, column), [column]);
  const fixed = useMemo(() => (Array.isArray(source) ? readValueList(source, keyOf) : null), [source, keyOf]);
  const [answer, setAnswer] = useState<{ values: unknown[]; labels: Map<unknown, string> } | null>(null);
  const [status, setStatus] = useState<'ready' | 'loading' | 'error'>(typeof source === 'function' ? 'loading' : 'ready');
  const [attempt, setAttempt] = useState(0);
  const epoch = useRef(0);
  const first = useRef(true);

  useEffect(() => {
    if (typeof source !== 'function') return;
    const mine = ++epoch.current;
    setStatus('loading');
    // The first call is at once, those after typing wait for a pause
    const wait = first.current ? 0 : 250;
    first.current = false;
    const handle = setTimeout(() => {
      let promise: Promise<unknown[]>;
      try {
        promise = Promise.resolve(source({ column, search }));
      } catch (e) {
        promise = Promise.reject(e);
      }
      promise.then(
        (list) => {
          if (mine !== epoch.current) return;
          setAnswer(readValueList(list, keyOf));
          setStatus('ready');
        },
        () => {
          if (mine === epoch.current) setStatus('error');
        }
      );
    }, wait);
    return () => clearTimeout(handle);
  }, [source, column, search, keyOf, attempt]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  if (source === undefined) return NONE;
  if (fixed) return { values: fixed.values, labels: fixed.labels, status: 'ready', remote: false, retry };
  return { values: answer?.values ?? [], labels: answer?.labels ?? new Map(), status, remote: true, retry };
}
