import { useEffect, useRef } from 'react';
import type { GridEngine, GridOptions } from '@cobalt-grid/core';

function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  const ka = Object.keys(a);
  if (ka.length !== Object.keys(b).length) return false;
  return ka.every((k) => Object.prototype.hasOwnProperty.call(b, k) && (a as Record<string, unknown>)[k] === (b as Record<string, unknown>)[k]);
}

/** Equal when every setting is, and a plain object or array inside is equal one level down, so an inline `expandedIds` is not a change. */
function sameSettings(a: object | undefined, b: object | undefined): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  const ka = Object.keys(a);
  if (ka.length !== Object.keys(b).length) return false;
  return ka.every((k) => {
    if (!Object.prototype.hasOwnProperty.call(b, k)) return false;
    return same((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]);
  });
}

/** A compound filter is plain data, so its text stands for it. */
function filterKey(f: unknown): string {
  try {
    return JSON.stringify(f ?? null);
  } catch {
    return String(Math.random());
  }
}

/**
 * Passes `treeData`, `masterDetail`, `compoundFilter` and `serverSide` on to an engine you do not
 * own when they change after mount. The first value is read by the engine itself. A setting you
 * take away goes back to its default. A new `serverSide` source drops the blocks already fetched.
 */
export function useLiveSettings<T>(
  engine: GridEngine<T>,
  ownsEngine: boolean,
  options: Pick<GridOptions<T>, 'treeData' | 'masterDetail' | 'compoundFilter' | 'serverSide'>
): void {
  const { treeData, masterDetail, compoundFilter, serverSide } = options;

  const treeRef = useRef(treeData);
  useEffect(() => {
    if (!ownsEngine || sameSettings(treeRef.current, treeData)) return;
    treeRef.current = treeData;
    engine.setTreeData(treeData ?? { enabled: false });
  }, [engine, ownsEngine, treeData]);

  const detailRef = useRef(masterDetail);
  useEffect(() => {
    if (!ownsEngine || sameSettings(detailRef.current, masterDetail)) return;
    detailRef.current = masterDetail;
    engine.setMasterDetail(masterDetail ?? { enabled: false });
  }, [engine, ownsEngine, masterDetail]);

  const filterRef = useRef(filterKey(compoundFilter));
  useEffect(() => {
    const key = filterKey(compoundFilter);
    if (!ownsEngine || key === filterRef.current) return;
    filterRef.current = key;
    engine.setCompoundFilter(compoundFilter ?? null);
  }, [engine, ownsEngine, compoundFilter]);

  const sourceRef = useRef(serverSide);
  useEffect(() => {
    if (!ownsEngine || sourceRef.current === serverSide) return;
    sourceRef.current = serverSide;
    engine.setServerSide(serverSide ?? null);
  }, [engine, ownsEngine, serverSide]);
}
