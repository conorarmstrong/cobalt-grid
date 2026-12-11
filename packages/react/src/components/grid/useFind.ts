import { useEffect, useRef, useSyncExternalStore } from 'react';
import type { GridEngine, GridState } from '@cobalt-grid/core';
import { findPart } from '../lazyParts.js';
import type { FindController } from './findController.js';
import type { FindHighlight } from './findHighlight.js';
import type { FindBarProps } from './FindBar.js';

export interface UseFindOptions<T> {
  enabled: boolean;
  engine: GridEngine<T>;
  /** Live state, so the search reads what is on screen now */
  stateRef: { current: GridState<T> };
  /** The value of a cell on the current page, with formulas worked out */
  getValue: (rowIndex: number, colIndex: number) => unknown;
  scrollToCell: (rowIndex: number, colIndex: number) => void;
  focus: () => void;
  /** Changes whenever what a search reads has changed, so a running find starts again */
  version: unknown;
  /** The find code could not be loaded */
  onLoadFailed?: () => void;
}

export interface FindApi {
  find: (text: string) => Promise<number>;
  findNext: () => void;
  findPrevious: () => void;
  closeFind: () => void;
}

export interface UseFindResult extends FindApi {
  open: boolean;
  highlight: FindHighlight | null;
  /** Props for the bar */
  bar: Omit<FindBarProps, 't' | 'locale'>;
  /** Handles Ctrl+F or Cmd+F. True when it did. */
  onKeyDown: (e: { key: string; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; altKey: boolean; preventDefault: () => void }) => boolean;
}


/** What the grid shows of a find that has not been used */
const NO_FIND: UseFindResult = {
  find: () => Promise.resolve(0),
  findNext: () => undefined,
  findPrevious: () => undefined,
  closeFind: () => undefined,
  open: false,
  highlight: null,
  bar: {
    query: '',
    onQuery: () => undefined,
    count: 0,
    index: -1,
    done: true,
    capped: false,
    cap: 0,
    onNext: () => undefined,
    onPrev: () => undefined,
    onClose: () => undefined,
    focusTick: 0,
  },
  onKeyDown: () => false,
};

/**
 * The find over the grid. Its code, the search that runs in slices, the matches and the current one,
 * loads the first time find is used, so a grid that never searches never downloads it. Until then
 * there is nothing open, and the grid draws no highlight.
 */
export function useFind<T>(o: UseFindOptions<T>): UseFindResult {
  const live = useRef(o);
  live.current = o;
  const control = useRef<FindController | null>(null);
  const listeners = useRef(new Set<() => void>());
  const store = useRef({
    subscribe(fn: () => void) {
      listeners.current.add(fn);
      return () => listeners.current.delete(fn);
    },
    snapshot: () => control.current?.snapshot() ?? NO_FIND,
  }).current;
  const view = useSyncExternalStore(store.subscribe, store.snapshot, store.snapshot);

  /** The find, made as soon as its code is in */
  const take = (): FindController | null => {
    const mod = findPart.get();
    if (!control.current && mod) {
      control.current = mod.createFindController<T>(() => live.current);
      control.current.subscribe(() => {
        for (const fn of [...listeners.current]) fn();
      });
    }
    return control.current;
  };
  const failed = () => live.current.onLoadFailed?.();

  const open = view.open;
  const { enabled, version } = o;
  useEffect(() => control.current?.versionChanged(), [open, version]);
  // Turning find off while it is open closes it
  useEffect(() => {
    if (!enabled && open) control.current?.turnedOff();
  }, [enabled, open]);
  useEffect(() => () => control.current?.dispose(), []);

  return {
    ...view,
    find: (text) => {
      if (!enabled) return Promise.resolve(0);
      const c = take();
      if (c) return c.find(text);
      return findPart.load().then(
        () => (take() as FindController).find(text),
        () => {
          failed();
          return 0;
        }
      );
    },
    findNext: () => view.findNext(),
    findPrevious: () => view.findPrevious(),
    closeFind: () => view.closeFind(),
    onKeyDown: (e) => {
      if (!enabled || !(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== 'f') return false;
      e.preventDefault();
      const c = take();
      if (c) c.onKeyDown(e);
      else findPart.load().then(() => take()?.onKeyDown(e), failed);
      return true;
    },
  };
}
