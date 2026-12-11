import { useCallback, useEffect, useRef, useState } from 'react';
import {
  FIND_MATCH_CAP,
  createFindSearch,
  findCellText,
  findPattern,
  getCellValue,
  type FindSearch,
  type GridEngine,
  type GridRow,
  type GridState,
} from '@cobalt-grid/core';
import type { FindHighlight } from './findHighlight.js';
import type { FindBarProps } from './FindBar.js';

/** Time given to the search in each slice, in milliseconds. The page paints between slices. */
const SLICE_MS = 8;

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

/**
 * The find over the grid: the text, the search that runs in slices, the matches and the one that
 * is current. It reads the rows after filtering, on every page, and hides none of them.
 */
export function useFind<T>(o: UseFindOptions<T>): UseFindResult {
  const { enabled, engine, stateRef } = o;
  const live = useRef(o);
  live.current = o;

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [focusTick, setFocusTick] = useState(0);
  const [progress, setProgress] = useState({ count: 0, done: true, capped: false });
  const [index, setIndex] = useState(-1);
  const [highlight, setHighlight] = useState<FindHighlight | null>(null);

  const search = useRef<FindSearch | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const openRef = useRef(false);
  const run = useRef(0);
  const indexRef = useRef(-1);
  const queryRef = useRef('');
  const waiting = useRef<Array<(n: number) => void>>([]);
  const jumpFirst = useRef(false);
  const highlightKey = useRef<FindHighlight['current']>(null);
  highlightKey.current = highlight?.current ?? null;

  const stop = () => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
    if (showTimer.current !== null) clearTimeout(showTimer.current);
    showTimer.current = null;
    run.current++;
  };

  const settle = (n: number) => {
    for (const fn of waiting.current.splice(0)) fn(n);
  };

  /** Make match `i` the current one: its page shown, its cell active and in view. */
  const goTo = useCallback(
    (i: number) => {
      const s = search.current;
      if (!s || s.matches.length === 0) return;
      const at = ((i % s.matches.length) + s.matches.length) % s.matches.length;
      const m = s.matches[at];
      indexRef.current = at;
      setIndex(at);
      const st = stateRef.current;
      const row = engine.getState().processedRows[m.rowIndex];
      const col = st.visibleColumns[m.colIndex];
      if (!row || !col) return;
      setHighlight((h) => (h ? { ...h, current: { rowId: row.id, colKey: col.key } } : h));
      const pg = engine.getState().pagination;
      const pageSize = Math.max(1, pg.pageSize);
      const page = pg.enabled ? Math.floor(m.rowIndex / pageSize) : 0;
      const show = () => {
        const pageRow = m.rowIndex - (pg.enabled ? page * pageSize : 0);
        engine.setActiveCell({ rowIndex: pageRow, colIndex: m.colIndex, rowId: row.id, colKey: col.key });
        live.current.scrollToCell(pageRow, m.colIndex);
      };
      if (pg.enabled && page !== pg.pageIndex) {
        engine.setPagination({ pageIndex: page });
        // The page draws on the next render, and the scroll needs its rows
        showTimer.current = setTimeout(show, 0);
      } else show();
    },
    [engine, stateRef]
  );

  const start = useCallback(
    (text: string, jump: boolean) => {
      stop();
      queryRef.current = text;
      const pattern = findPattern(text);
      if (!pattern) {
        search.current = null;
        indexRef.current = -1;
        setIndex(-1);
        setHighlight(null);
        setProgress({ count: 0, done: true, capped: false });
        settle(0);
        return;
      }
      const st = engine.getState();
      const rows = st.processedRows;
      const pg = st.pagination;
      const offset = pg.enabled ? pg.pageIndex * Math.max(1, pg.pageSize) : 0;
      const pageLength = st.visibleRows.length;
      const columns = st.visibleColumns;
      // What the current match was, so a search started again by a data change keeps it
      const prev = highlightKey.current;
      const s = createFindSearch<T>({
        rows,
        columns,
        pattern,
        text: (row: GridRow<T>, ri, col, ci) => {
          const onPage = ri >= offset && ri < offset + pageLength;
          const value = onPage ? live.current.getValue(ri - offset, ci) : getCellValue(row, col);
          return findCellText(value, row, col);
        },
      });
      search.current = s;
      jumpFirst.current = jump;
      indexRef.current = -1;
      setIndex(-1);
      setHighlight({ re: new RegExp(pattern.source, 'giu'), current: jump ? null : prev });
      const id = run.current;
      let lastReport = 0;
      const tick = () => {
        if (id !== run.current) return;
        const done = s.step(SLICE_MS);
        // Drawing the count on every slice would cost more than the search, so it is drawn about ten times a second
        const at = Date.now();
        if (done || at - lastReport >= 100) {
          lastReport = at;
          setProgress({ count: s.matches.length, done, capped: s.capped });
        }
        if (indexRef.current < 0 && s.matches.length > 0) {
          if (jumpFirst.current) goTo(0);
          else if (prev) {
            const rowsNow = engine.getState().processedRows;
            const cols = engine.getState().visibleColumns;
            const at = s.matches.findIndex((m) => rowsNow[m.rowIndex]?.id === prev.rowId && cols[m.colIndex]?.key === prev.colKey);
            if (at >= 0) {
              indexRef.current = at;
              setIndex(at);
            }
          }
        }
        if (done) {
          if (indexRef.current < 0 && s.matches.length > 0 && !jumpFirst.current) {
            indexRef.current = 0;
            setIndex(0);
          }
          settle(s.matches.length);
        } else timer.current = setTimeout(tick, 0);
      };
      timer.current = setTimeout(tick, 0);
    },
    [engine, goTo]
  );
  const startRef = useRef(start);
  startRef.current = start;

  const openBar = useCallback(() => {
    openRef.current = true;
    setOpen(true);
    setFocusTick((n) => n + 1);
  }, []);

  const close = useCallback(() => {
    stop();
    search.current = null;
    indexRef.current = -1;
    openRef.current = false;
    setOpen(false);
    setIndex(-1);
    setHighlight(null);
    setProgress({ count: 0, done: true, capped: false });
    settle(0);
    live.current.focus();
  }, []);

  const step = useCallback(
    (dir: 1 | -1) => {
      const s = search.current;
      if (!s || s.matches.length === 0) return;
      goTo(indexRef.current < 0 ? (dir === 1 ? 0 : s.matches.length - 1) : indexRef.current + dir);
    },
    [goTo]
  );

  // The data, columns or page changed under a find that is open: search again and keep the match
  useEffect(() => {
    if (!open || queryRef.current === '') return;
    const id = setTimeout(() => startRef.current(queryRef.current, false), 120);
    return () => clearTimeout(id);
  }, [open, o.version]);

  useEffect(() => () => stop(), []);
  // Turning find off while it is open closes it
  useEffect(() => {
    if (!enabled && open) close();
  }, [enabled, open, close]);

  const api: FindApi = {
    find: (text) => {
      if (!live.current.enabled) return Promise.resolve(0);
      openRef.current = true;
      setOpen(true);
      setQuery(text);
      return new Promise<number>((resolve) => {
        waiting.current.push(resolve);
        start(text, true);
      });
    },
    findNext: () => step(1),
    findPrevious: () => step(-1),
    closeFind: () => {
      if (openRef.current) close();
    },
  };

  return {
    ...api,
    open: enabled && open,
    highlight,
    bar: {
      query,
      onQuery: (text) => {
        setQuery(text);
        start(text, true);
      },
      count: progress.count,
      index,
      done: progress.done,
      capped: progress.capped,
      cap: FIND_MATCH_CAP,
      onNext: () => step(1),
      onPrev: () => step(-1),
      onClose: close,
      focusTick,
    },
    onKeyDown: (e) => {
      if (!enabled || !(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== 'f') return false;
      e.preventDefault();
      openBar();
      return true;
    },
  };
}
