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
  type RowId,
} from '@cobalt-grid/core';

// The find over the grid, which the React grid and the custom element share: the text, the search that runs in slices, the matches and the
// one that is current. Neither the bar nor the highlight is here, only what they read.

/** What the rows need to draw a find: the pattern, and the one match that is current. */
export interface FindHighlight {
  /** Global and case-blind */
  re: RegExp;
  current: { rowId: RowId; colKey: string } | null;
}

/** What the find reads of the grid, at each call */
export interface FindLive<T> {
  enabled: boolean;
  engine: GridEngine<T>;
  /** Live state, so the search reads what is on screen now */
  stateRef: { current: GridState<T> };
  /** The value of a cell on the current page, with formulas worked out */
  getValue: (rowIndex: number, colIndex: number) => unknown;
  scrollToCell: (rowIndex: number, colIndex: number) => void;
  focus: () => void;
}

/** What a bar shows and drives */
export interface FindBarState {
  query: string;
  onQuery: (text: string) => void;
  /** Matches found so far */
  count: number;
  /** The current match, from 0, or -1 */
  index: number;
  /** False while the search is still running */
  done: boolean;
  capped: boolean;
  /** The most matches that are kept */
  cap: number;
  onNext: () => void;
  onPrev: () => void;
  onClose: () => void;
  /** Goes up each time Ctrl+F is pressed, to put the cursor back in the box */
  focusTick: number;
}

export interface FindKeyEvent {
  key: string;
  /** The physical key, such as `'KeyF'`. Read when `key` is not a Latin letter, as on a Cyrillic layout. */
  code?: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  preventDefault: () => void;
}

/** What the grid shows of a find */
export interface FindSnapshot {
  find: (text: string) => Promise<number>;
  findNext: () => void;
  findPrevious: () => void;
  closeFind: () => void;
  open: boolean;
  highlight: FindHighlight | null;
  bar: FindBarState;
  /** Handles Ctrl+F or Cmd+F. True when it did. */
  onKeyDown: (e: FindKeyEvent) => boolean;
}

/** Time given to the search in each slice, in milliseconds. The page paints between slices. */
const SLICE_MS = 8;

export interface FindController {
  /** What the grid shows. A new object whenever something changed. */
  snapshot(): FindSnapshot;
  subscribe(listener: () => void): () => void;
  /** The data, columns or page changed under a find that is open: search again, keeping the match */
  versionChanged(): () => void;
  /** Close a find that is open because find was turned off */
  turnedOff(): void;
  dispose(): void;
  find: FindSnapshot['find'];
  onKeyDown: FindSnapshot['onKeyDown'];
}

/**
 * The find over the grid: the text, the search that runs in slices, the matches and the one that
 * is current. It reads the rows after filtering, on every page, and hides none of them. The grid
 * reads `snapshot` and draws again when `subscribe` says it changed.
 */
export function createFindController<T>(live: () => FindLive<T>): FindController {
  const listeners = new Set<() => void>();
  let open = false;
  let query = '';
  let focusTick = 0;
  let progress = { count: 0, done: true, capped: false };
  let index = -1;
  let highlight: FindHighlight | null = null;
  let current: FindSnapshot | null = null;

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

  /** Where each searched row sits among the scrolling rows, or -1 for a pinned one. Null when nothing is pinned. */
  let scrolling: Int32Array | null = null;
  const placeRows = (rows: GridRow<T>[]) => {
    const { pinnedTopRows, pinnedBottomRows } = live().engine.getState();
    if (pinnedTopRows.length === 0 && pinnedBottomRows.length === 0) return null;
    const pinned = new Set<RowId>();
    for (const r of pinnedTopRows) pinned.add(r.id);
    for (const r of pinnedBottomRows) pinned.add(r.id);
    const out = new Int32Array(rows.length);
    let n = 0;
    for (let i = 0; i < rows.length; i++) out[i] = pinned.has(rows[i].id) ? -1 : n++;
    return out;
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
    // The rows after the pinned ones are what pages and the active cell count
    const slot = scrolling ? scrolling[m.rowIndex] : m.rowIndex;
    if (slot < 0) return;
    const pg = engine.getState().pagination;
    const pageSize = Math.max(1, pg.pageSize);
    const page = pg.enabled ? Math.floor(slot / pageSize) : 0;
    const show = () => {
      const pageRow = slot - (pg.enabled ? page * pageSize : 0);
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
    scrolling = placeRows(rows);
    const flat = scrolling;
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
        const at = flat ? flat[ri] : ri;
        const onPage = at >= offset && at < offset + pageLength;
        const value = onPage ? live().getValue(at - offset, ci) : getCellValue(row, col);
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

  const build = (): FindSnapshot => {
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
        const letter = e.key.toLowerCase();
        const isF = letter === 'f' || (!/^[a-z]$/.test(letter) && e.code === 'KeyF');
        if (!live().enabled || !(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || !isF) return false;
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
      // Not after the bar was closed: the search would mark the cells again
      const id = setTimeout(() => {
        if (open) start(query, false);
      }, 120);
      return () => clearTimeout(id);
    },
    turnedOff() {
      if (open) close();
    },
    dispose() {
      stop();
      settle(0);
    },
    find: (text) => build().find(text),
    onKeyDown: (e) => build().onKeyDown(e),
  };
}
