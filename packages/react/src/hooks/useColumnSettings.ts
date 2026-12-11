import { useEffect, useMemo, useRef } from 'react';
import { resolveColumns, type ColumnDefaults, type ColumnTypes, type GridEngine, type GridOptions } from '@cobalt-grid/core';

type Typed = { key: string; type?: string | string[] };

function shallowEqual(a: object | undefined, b: object | undefined): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  const ka = Object.keys(a);
  if (ka.length !== Object.keys(b).length) return false;
  return ka.every((k) => Object.prototype.hasOwnProperty.call(b, k) && (a as Record<string, unknown>)[k] === (b as Record<string, unknown>)[k]);
}

function typesEqual(a: object | undefined, b: object | undefined): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  const ka = Object.keys(a);
  if (ka.length !== Object.keys(b).length) return false;
  return ka.every((k) => Object.prototype.hasOwnProperty.call(b, k) && shallowEqual((a as Record<string, object>)[k], (b as Record<string, object>)[k]));
}

/** Gives back the last value while the new one has the same settings, so an inline object does not count as a change. */
function useSteady<V extends object | undefined>(value: V, equal: (a: V, b: V) => boolean): V {
  const ref = useRef(value);
  if (!equal(ref.current, value)) ref.current = value;
  return ref.current;
}

/**
 * The columns with `defaultColumn` and `columnTypes` merged in. The result keeps its identity while
 * `columns` does and the defaults and types have the same settings, so an inline `defaultColumn={{ ... }}`
 * does not reset the engine's columns on every render.
 */
export function useResolvedColumns<C extends Typed>(
  columns: C[],
  defaultColumn: ColumnDefaults<C> | undefined,
  columnTypes: ColumnTypes<C> | undefined
): C[] {
  const defaults = useSteady(defaultColumn, shallowEqual);
  const types = useSteady(columnTypes, typesEqual);
  return useMemo(() => resolveColumns(columns, defaults, types), [columns, defaults, types]);
}

/**
 * Passes `sortCycle` and `fitColumns` on to the engine when they change. An engine you own keeps
 * its own unless you set one.
 */
export function useColumnSettings<T>(
  engine: GridEngine<T>,
  ownsEngine: boolean,
  options: Pick<GridOptions<T>, 'sortCycle' | 'fitColumns' | 'multiSortKey' | 'maxSortColumns'>
): void {
  const { sortCycle, fitColumns, multiSortKey, maxSortColumns } = options;
  const sortRuleSeen = useRef(false);
  useEffect(() => {
    if (multiSortKey === undefined && maxSortColumns === undefined && !ownsEngine && !sortRuleSeen.current) return;
    sortRuleSeen.current = true;
    engine.setMultiSort({ key: multiSortKey, max: maxSortColumns });
  }, [engine, ownsEngine, multiSortKey, maxSortColumns]);
  const cycleKey = sortCycle ? sortCycle.join(',') : undefined;
  const seen = useRef(false);
  useEffect(() => {
    if (cycleKey === undefined && !ownsEngine && !seen.current) return;
    seen.current = true;
    engine.setSortCycle(cycleKey === undefined ? undefined : sortCycle);
    // The array is rebuilt on every render when it is written inline, so its text stands for it
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engine, ownsEngine, cycleKey]);
  const fitSeen = useRef(false);
  useEffect(() => {
    if (fitColumns === undefined && !ownsEngine && !fitSeen.current) return;
    fitSeen.current = true;
    engine.setFitColumns(fitColumns);
  }, [engine, ownsEngine, fitColumns]);
}
