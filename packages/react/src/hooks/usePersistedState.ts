'use client';

import { useCallback, useRef } from 'react';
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

function defaultStorage(): StateStorage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    // Reading it can throw when the browser blocks storage
    return null;
  }
}

/**
 * Saves the layout (column order, widths, visibility, pinning, sort, filters, paging, grouping and pivot)
 * to storage as it changes, and applies the saved one when the grid first draws. Storage that is full,
 * blocked or holds something unreadable is ignored, and the grid starts as if nothing was saved.
 * Returns a function that forgets the saved layout.
 */
export function usePersistedState<T>(engine: GridEngine<T>, option: string | PersistStateOptions | undefined): () => void {
  const config: PersistStateOptions | null = option ? (typeof option === 'string' ? { key: option } : option) : null;
  const key = config?.key;
  const storageOption = config?.storage;
  const delay = config?.delay ?? 300;
  const onRestoreRef = useRef(config?.onRestore);
  onRestoreRef.current = config?.onRestore;
  const storeRef = useRef<StateStorage | null>(null);
  storeRef.current = key === undefined ? null : (storageOption ?? defaultStorage());
  const keyRef = useRef(key);
  keyRef.current = key;

  useIsomorphicLayoutEffect(() => {
    const store = storeRef.current;
    if (key === undefined || !store) return;
    let last = '';
    try {
      const saved = store.getItem(key);
      if (saved) {
        last = saved;
        const parsed = JSON.parse(saved) as Partial<SerializedGridState>;
        const report = engine.restoreState(parsed);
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
        const text = JSON.stringify(engine.serializeState());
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
  }, [engine, key, delay]);

  return useCallback(() => {
    try {
      if (keyRef.current !== undefined) storeRef.current?.removeItem(keyRef.current);
    } catch {
      // Nothing to forget
    }
  }, []);
}
