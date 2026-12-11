import {
  FIND_MATCH_CAP,
  createFindSearch,
  findCellText,
  findPattern,
  getCellValue,
  type FindSearch,
  type GridRow,
} from '@cobalt-grid/core';
import type { FindHighlight } from './findHighlight.js';
import type { UseFindOptions, UseFindResult } from './useFind.js';

/** Time given to the search in each slice, in milliseconds. The page paints between slices. */
const SLICE_MS = 8;

export interface FindController {
  /** What the grid shows. A new object whenever something changed. */
  snapshot(): UseFindResult;
  subscribe(listener: () => void): () => void;
  /** The data, columns or page changed under a find that is open: search again, keeping the match */
  versionChanged(): () => void;
  /** Close a find that is open because find was turned off */
  turnedOff(): void;
  dispose(): void;
  find: UseFindResult['find'];
  onKeyDown: UseFindResult['onKeyDown'];
}

/**
 * The find over the grid: the text, the search that runs in slices, the matches and the one that
 * is current. It reads the rows after filtering, on every page, and hides none of them. The grid
 * reads `snapshot` and draws again when `subscribe` says it changed.
 */
export function createFindController<T>(live: () => UseFindOptions<T>): FindController {
  const listeners = new Set<() => void>();
  let open = false;
  let query = '';
  let focusTick = 0;
  let progress = { count: 0, done: true, capped: false };
  let index = -1;
  let highlight: FindHighlight | null = null;
  let current: UseFindResult | null = null;

  let search: FindSearch | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let showTimer: ReturnType<typeof setTimeout> | null = null;
  let run = 0;
  let waiting: Array<(n: number) => void> = [];
  let jumpFirst = false;

  const changed = () => {
    current = null;
    for (const fn of [...listeners]) fn();
  };

  const stop = () => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    if (showTimer !== null) clearTimeout(showTimer);
    showTimer = null;
    run++;
  };

  const settle = (n: number) => {
    const list = waiting;
    waiting = [];
    for (const fn of list) fn(n);
  };

  /** Make match `i` the current one: its page shown, its cell active and in view. */
  const goTo = (i: number) => {
    const s = search;
    if (!s || s.matches.length === 0) return;
    const { engine, stateRef } = live();
    const at = ((i % s.matches.length) + s.matches.length) % s.matches.length;
    const m = s.matches[at];
    index = at;
    const st = stateRef.current;
    const row = engine.getState().processedRows[m.rowIndex];
    const col = st.visibleColumns[m.colIndex];
    if (!row || !col) {
      changed();
      return;
    }
    if (highlight) highlight = { ...highlight, current: { rowId: row.id, colKey: col.key } };
    changed();
    const pg = engine.getState().pagination;
    const pageSize = Math.max(1, pg.pageSize);
    const page = pg.enabled ? Math.floor(m.rowIndex / pageSize) : 0;
    const show = () => {
      const pageRow = m.rowIndex - (pg.enabled ? page * pageSize : 0);
      engine.setActiveCell({ rowIndex: pageRow, colIndex: m.colIndex, rowId: row.id, colKey: col.key });
      live().scrollToCell(pageRow, m.colIndex);
    };
    if (pg.enabled && page !== pg.pageIndex) {
      engine.setPagination({ pageIndex: page });
      // The page draws on the next render, and the scroll needs its rows
      showTimer = setTimeout(show, 0);
    } else show();
  };

  const start = (text: string, jump: boolean) => {
    stop();
    query = text;
    const { engine } = live();
    const pattern = findPattern(text);
    if (!pattern) {
      search = null;
      index = -1;
      highlight = null;
      progress = { count: 0, done: true, capped: false };
      changed();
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
    const prev = highlight?.current ?? null;
    const s = createFindSearch<T>({
      rows,
      columns,
      pattern,
      text: (row: GridRow<T>, ri, col, ci) => {
        const onPage = ri >= offset && ri < offset + pageLength;
        const value = onPage ? live().getValue(ri - offset, ci) : getCellValue(row, col);
        return findCellText(value, row, col);
      },
    });
    search = s;
    jumpFirst = jump;
    index = -1;
    highlight = { re: new RegExp(pattern.source, 'giu'), current: jump ? null : prev };
    changed();
    const id = run;
    let lastReport = 0;
    const tick = () => {
      if (id !== run) return;
      const done = s.step(SLICE_MS);
      // Drawing the count on every slice would cost more than the search, so it is drawn about ten times a second
      const at = Date.now();
      if (done || at - lastReport >= 100) {
        lastReport = at;
        progress = { count: s.matches.length, done, capped: s.capped };
        changed();
      }
      if (index < 0 && s.matches.length > 0) {
        if (jumpFirst) goTo(0);
        else if (prev) {
          const rowsNow = engine.getState().processedRows;
          const cols = engine.getState().visibleColumns;
          const found = s.matches.findIndex((m) => rowsNow[m.rowIndex]?.id === prev.rowId && cols[m.colIndex]?.key === prev.colKey);
          if (found >= 0) {
            index = found;
            changed();
          }
        }
      }
      if (done) {
        if (index < 0 && s.matches.length > 0 && !jumpFirst) {
          index = 0;
          changed();
        }
        settle(s.matches.length);
      } else timer = setTimeout(tick, 0);
    };
    timer = setTimeout(tick, 0);
  };

  const openBar = () => {
    open = true;
    focusTick++;
    changed();
  };

  const close = () => {
    stop();
    search = null;
    index = -1;
    open = false;
    highlight = null;
    progress = { count: 0, done: true, capped: false };
    changed();
    settle(0);
    live().focus();
  };

  const step = (dir: 1 | -1) => {
    const s = search;
    if (!s || s.matches.length === 0) return;
    goTo(index < 0 ? (dir === 1 ? 0 : s.matches.length - 1) : index + dir);
  };

  const build = (): UseFindResult => {
    const { enabled } = live();
    return {
      find: (text) => {
        if (!live().enabled) return Promise.resolve(0);
        open = true;
        query = text;
        changed();
        return new Promise<number>((resolve) => {
          waiting.push(resolve);
          start(text, true);
        });
      },
      findNext: () => step(1),
      findPrevious: () => step(-1),
      closeFind: () => {
        if (open) close();
      },
      open: enabled && open,
      highlight,
      bar: {
        query,
        onQuery: (text) => {
          query = text;
          changed();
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
        if (!live().enabled || !(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== 'f') return false;
        e.preventDefault();
        openBar();
        return true;
      },
    };
  };

  return {
    snapshot: () => (current ??= build()),
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    versionChanged() {
      if (!open || query === '') return () => undefined;
      const id = setTimeout(() => start(query, false), 120);
      return () => clearTimeout(id);
    },
    turnedOff() {
      if (open) close();
    },
    dispose: stop,
    find: (text) => build().find(text),
    onKeyDown: (e) => build().onKeyDown(e),
  };
}
