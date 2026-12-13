'use client';

import { useRef } from 'react';
import type { GridEngine, RestoreReport, SerializedGridState } from '@cobalt-grid/core';
import { useIsomorphicLayoutEffect } from './useIsomorphicLayoutEffect.js';

/** The part of `Storage` the grid uses. Pass `window.sessionStorage`, or your own store. */
export interface StateStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface PersistStateOptions {
  /** The key the layout is saved under. Give each grid its own. */
  key: string;
  /** Where to save it. Default `window.localStorage`. */
  storage?: StateStorage;
  /** Milliseconds to wait after a change before saving. Default 300. */
  delay?: number;
  /** Called once after a saved layout is applied, with what could not be applied. */
  onRestore?: (report: RestoreReport) => void;
}

/** A bigint filter value is saved as `{ $bigint: "123" }`, since JSON cannot hold one. */
export const replace = (_k: string, v: unknown): unknown => (typeof v === 'bigint' ? { $bigint: v.toString() } : v);
export const revive = (_k: string, v: unknown): unknown => {
  if (v && typeof v === 'object' && Object.keys(v).length === 1 && typeof (v as { $bigint?: unknown }).$bigint === 'string') {
    try {
      return BigInt((v as { $bigint: string }).$bigint);
    } catch {
      return v;
    }
  }
  return v;
};

function defaultStorage(): StateStorage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    // Reading it can throw when the browser blocks storage
    return null;
  }
}

function resolve(option: string | PersistStateOptions | undefined): { key: string; store: StateStorage | null; config: PersistStateOptions } | null {
  if (!option) return null;
  const config: PersistStateOptions = typeof option === 'string' ? { key: option } : option;
  return { key: config.key, store: config.storage ?? defaultStorage(), config };
}

/** Forgets the layout saved under the option's key. */
export function clearSaved(option: string | PersistStateOptions | undefined): void {
  const found = resolve(option);
  try {
    found?.store?.removeItem(found.key);
  } catch {
    // Nothing to forget
  }
}

/**
 * Saves the layout (column order, widths, visibility, pinning, sort, filters, paging, grouping and pivot)
 * to storage as it changes, and applies the saved one when the grid first draws. Storage that is full,
 * blocked or holds something unreadable is ignored, and the grid starts as if nothing was saved.
 * It is a separate part, loaded when `persistState` is set. It draws nothing.
 */
export function PersistState<T>({ engine, option }: { engine: GridEngine<T>; option: string | PersistStateOptions }): null {
  const found = resolve(option);
  const key = found?.key;
  const delay = found?.config.delay ?? 300;
  const store = found?.store ?? null;
  const onRestoreRef = useRef(found?.config.onRestore);
  onRestoreRef.current = found?.config.onRestore;

  useIsomorphicLayoutEffect(() => {
    if (key === undefined || !store) return;
    let last = '';
    try {
      const saved = store.getItem(key);
      if (saved) {
        last = saved;
        const report = engine.restoreState(JSON.parse(saved, revive) as Partial<SerializedGridState>);
        onRestoreRef.current?.(report);
      }
    } catch {
      // A damaged entry is left as it is, and replaced by the next save
      last = '';
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    const save = () => {
      timer = undefined;
      try {
        const text = JSON.stringify(engine.serializeState(), replace);
        if (text === last) return;
        store.setItem(key, text);
        last = text;
      } catch {
        // Full or blocked storage must not break the grid
      }
    };
    const unsubscribe = engine.subscribe(() => {
      if (timer === undefined) timer = setTimeout(save, delay);
    });
    return () => {
      unsubscribe();
      if (timer !== undefined) {
        clearTimeout(timer);
        save();
      }
    };
  }, [engine, key, store, delay]);
  return null;
}
