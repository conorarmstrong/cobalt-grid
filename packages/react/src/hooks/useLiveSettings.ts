import { useEffect, useRef } from 'react';
import type { GridEngine, GridOptions } from '@cobalt-grid/core';

function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  const ka = Object.keys(a);
  if (ka.length !== Object.keys(b).length) return false;
  return ka.every((k) => Object.prototype.hasOwnProperty.call(b, k) && (a as Record<string, unknown>)[k] === (b as Record<string, unknown>)[k]);
}

/**
 * Equal when every data setting is, and a plain object or array inside is equal one level down, so an
 * inline `expandedIds` is not a change. A function in both is equal whichever function it is, since
 * `liveFunctions` makes the engine call the latest.
 */
function sameSettings(a: object | undefined, b: object | undefined): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  const ka = Object.keys(a);
  if (ka.length !== Object.keys(b).length) return false;
  return ka.every((k) => {
    if (!Object.prototype.hasOwnProperty.call(b, k)) return false;
    const x = (a as Record<string, unknown>)[k];
    const y = (b as Record<string, unknown>)[k];
    if (typeof x === 'function' && typeof y === 'function') return true;
    return same(x, y);
  });
}

/**
 * Settings whose functions call the latest one the app passed. An inline `getDataPath` is a new
 * function on every render, and this keeps the engine on the current one without a reset.
 */
export function liveFunctions<S extends object>(settings: S | undefined, latest: () => S | undefined): S | undefined {
  if (!settings) return settings;
  const out = { ...settings } as Record<string, unknown>;
  for (const key of Object.keys(out)) {
    if (typeof out[key] !== 'function') continue;
    out[key] = (...args: unknown[]) => {
      const fn = (latest() as Record<string, unknown> | undefined)?.[key];
      return typeof fn === 'function' ? (fn as (...a: unknown[]) => unknown)(...args) : undefined;
    };
  }
  return out as S;
}

/** The functions `prev` had that `next` does not, set to nothing, since the engine merges settings. */
function droppedFunctions(prev: object | undefined, next: object | undefined): Record<string, undefined> {
  const out: Record<string, undefined> = {};
  for (const [k, v] of Object.entries(prev ?? {})) {
    if (typeof v === 'function' && !(next && Object.prototype.hasOwnProperty.call(next, k))) out[k] = undefined;
  }
  return out;
}

/** A compound filter is plain data, so its text stands for it. Null when it cannot be written as text. */
function filterKey(f: unknown): string | null {
  try {
    return JSON.stringify(f ?? null);
  } catch {
    return null;
  }
}

/**
 * Passes `treeData`, `masterDetail`, `compoundFilter`, `context` and `serverSide` on to an engine you do not
 * own when they change after mount. The first value is read by the engine itself. A setting you
 * take away goes back to its default. `serverSide` follows the prop only when it is turned on or
 * off. A new source object while one is on is ignored, since an inline one is new every render and
 * each swap drops the blocks already fetched. Swap it with `engine.setServerSide`.
 */
export function useLiveSettings<T>(
  engine: GridEngine<T>,
  ownsEngine: boolean,
  options: Pick<GridOptions<T>, 'treeData' | 'masterDetail' | 'compoundFilter' | 'serverSide' | 'context'>
): void {
  const { treeData, masterDetail, compoundFilter, serverSide, context } = options;

  const latest = useRef(options);
  latest.current = options;

  const treeRef = useRef(treeData);
  useEffect(() => {
    if (!ownsEngine || sameSettings(treeRef.current, treeData)) return;
    const gone = droppedFunctions(treeRef.current, treeData);
    treeRef.current = treeData;
    engine.setTreeData({ ...gone, ...(liveFunctions(treeData, () => latest.current.treeData) ?? { enabled: false }) });
  }, [engine, ownsEngine, treeData]);

  const detailRef = useRef(masterDetail);
  useEffect(() => {
    if (!ownsEngine || sameSettings(detailRef.current, masterDetail)) return;
    const gone = droppedFunctions(detailRef.current, masterDetail);
    detailRef.current = masterDetail;
    engine.setMasterDetail({ ...gone, ...(liveFunctions(masterDetail, () => latest.current.masterDetail) ?? { enabled: false }) });
  }, [engine, ownsEngine, masterDetail]);

  const filterRef = useRef({ key: filterKey(compoundFilter), value: compoundFilter });
  useEffect(() => {
    const key = filterKey(compoundFilter);
    const seen = filterRef.current;
    if (!ownsEngine || (key === null ? compoundFilter === seen.value : key === seen.key)) return;
    filterRef.current = { key, value: compoundFilter };
    engine.setCompoundFilter(compoundFilter ?? null);
  }, [engine, ownsEngine, compoundFilter]);

  const sourceOn = useRef(Boolean(serverSide));
  useEffect(() => {
    if (!ownsEngine || sourceOn.current === Boolean(serverSide)) return;
    sourceOn.current = Boolean(serverSide);
    engine.setServerSide(serverSide ?? null);
  }, [engine, ownsEngine, serverSide]);

  useEffect(() => {
    if (ownsEngine) engine.setContext(context);
  }, [engine, ownsEngine, context]);
}
