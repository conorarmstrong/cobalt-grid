import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { GridEngine, GridState } from '@cobalt-grid/core';
import { findPart } from '../lazyParts.js';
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


/** What the grid keeps of a find it has not opened yet */
const NO_BAR: UseFindResult['bar'] = {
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
};

interface Waiting {
  run: (r: UseFindResult) => void;
  cancel: () => void;
}

export interface FindRunnerProps<T> {
  live: { current: UseFindOptions<T> };
  enabled: boolean;
  version: unknown;
  publish: (result: UseFindResult) => void;
}

/**
 * The find over the grid. Its code, the search that runs in slices, the matches and the current one,
 * loads the first time find is used, so a grid that never searches never downloads it. Until then
 * there is nothing open, and the grid draws no highlight.
 */
export function useFind<T>(o: UseFindOptions<T>): UseFindResult & { runner: React.ReactNode } {
  const [active, setActive] = useState(false);
  const [result, setResult] = useState<UseFindResult | null>(null);
  const resultRef = useRef<UseFindResult | null>(null);
  const waiting = useRef<Waiting[]>([]);
  const live = useRef(o);
  live.current = o;
  const part = findPart.get();

  useEffect(() => {
    if (!active) return;
    findPart.load().catch(() => {
      for (const w of waiting.current.splice(0)) w.cancel();
      setActive(false);
      live.current.onLoadFailed?.();
    });
  }, [active]);

  const publish = useCallback((next: UseFindResult) => {
    resultRef.current = next;
    setResult(next);
    for (const w of waiting.current.splice(0)) w.run(next);
  }, []);

  /** Runs `fn` on the find once its code is in, starting the load if it has not started */
  const whenReady = (fn: (r: UseFindResult) => void, cancel: () => void = () => undefined) => {
    const r = resultRef.current;
    if (r) fn(r);
    else {
      waiting.current.push({ run: fn, cancel });
      setActive(true);
    }
  };

  const enabled = o.enabled;
  return {
    find: (text) => (enabled ? new Promise<number>((resolve) => whenReady((r) => void r.find(text).then(resolve), () => resolve(0))) : Promise.resolve(0)),
    findNext: () => resultRef.current?.findNext(),
    findPrevious: () => resultRef.current?.findPrevious(),
    closeFind: () => resultRef.current?.closeFind(),
    open: enabled && (result?.open ?? false),
    highlight: result?.highlight ?? null,
    bar: result?.bar ?? NO_BAR,
    onKeyDown: (e) => {
      if (!enabled || !(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== 'f') return false;
      e.preventDefault();
      whenReady((r) => r.onKeyDown(e));
      return true;
    },
    runner: active && part ? <part.FindRunner live={live} enabled={enabled} version={o.version} publish={publish} /> : null,
  };
}
