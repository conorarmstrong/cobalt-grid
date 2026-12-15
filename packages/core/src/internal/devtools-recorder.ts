import type { GridEngine, GridState } from '@cobalt-grid/core';

export interface DevtoolsLogEntry {
  /** Milliseconds since the recorder started */
  at: number;
  kind: string;
  text: string;
}

export interface DevtoolsStats {
  /** Calls of `engine.recompute`, by scope. Several can run for one change. */
  recomputes: { all: number; rows: number; columns: number };
  lastMs: number;
  maxMs: number;
  totalMs: number;
  /** Changes the engine announced to its listeners */
  emits: number;
}

export interface DevtoolsSnapshot {
  stats: DevtoolsStats;
  log: DevtoolsLogEntry[];
}

export interface DevtoolsRecorder {
  subscribe: (listener: () => void) => () => void;
  getSnapshot: () => DevtoolsSnapshot;
  clear: () => void;
  stop: () => void;
}

const LIMIT = 200;
const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

type AnyState = GridState<unknown>;

// The engine changes its state object in place before it announces the change, so the parts to compare are kept apart
const pick = (s: AnyState) => ({
  sortModel: s.sortModel,
  filters: s.filters,
  compoundFilter: s.compoundFilter,
  quickSearch: s.quickSearch,
  pagination: s.pagination,
  selectedRowIds: s.selectedRowIds,
  activeCell: s.activeCell,
  editingCell: s.editingCell,
  columnOrder: s.columnOrder,
  hiddenColumns: s.hiddenColumns,
  pinnedColumns: s.pinnedColumns,
  columnWidths: s.columnWidths,
  dataVersion: s.dataVersion,
  rows: s.rawRows.length,
});
type Picked = ReturnType<typeof pick>;

function describe(prev: Picked, next: Picked): Array<[string, string]> {
  const out: Array<[string, string]> = [];
  if (prev.sortModel !== next.sortModel) out.push(['sort', next.sortModel.map((m) => `${m.colKey} ${m.direction}`).join(', ') || 'cleared']);
  if (prev.filters !== next.filters || prev.compoundFilter !== next.compoundFilter) out.push(['filter', `${next.filters.length} column filter(s)`]);
  if (prev.quickSearch !== next.quickSearch) out.push(['search', JSON.stringify(next.quickSearch)]);
  if (prev.pagination.pageIndex !== next.pagination.pageIndex || prev.pagination.pageSize !== next.pagination.pageSize) {
    out.push(['page', `page ${next.pagination.pageIndex + 1}, ${next.pagination.pageSize} per page`]);
  }
  if (prev.selectedRowIds !== next.selectedRowIds) out.push(['selection', `${next.selectedRowIds.size} row(s) selected`]);
  if (prev.activeCell !== next.activeCell && next.activeCell) out.push(['active cell', `row ${next.activeCell.rowIndex}, column ${next.activeCell.colKey ?? next.activeCell.colIndex}`]);
  if (prev.editingCell !== next.editingCell) out.push(['edit', next.editingCell ? 'editor opened' : 'editor closed']);
  if (prev.columnOrder !== next.columnOrder || prev.hiddenColumns !== next.hiddenColumns || prev.pinnedColumns !== next.pinnedColumns) out.push(['columns', 'order, visibility or pinning changed']);
  if (prev.columnWidths !== next.columnWidths) out.push(['columns', 'width changed']);
  if (prev.dataVersion !== next.dataVersion) out.push(['data', `rows or cells changed, ${next.rows} row(s)`]);
  return out;
}

/** Wrappers that were stopped, and the method each one wrapped */
const dead = new WeakMap<object, object>();

/** Starts watching an engine. It times `recompute` by wrapping it on this one engine, until `stop`. */
export function startRecorder<T>(engine: GridEngine<T>): DevtoolsRecorder {
  const started = now();
  const listeners = new Set<() => void>();
  let snapshot: DevtoolsSnapshot = { stats: { recomputes: { all: 0, rows: 0, columns: 0 }, lastMs: 0, maxMs: 0, totalMs: 0, emits: 0 }, log: [] };
  const publish = (next: DevtoolsSnapshot) => {
    snapshot = next;
    listeners.forEach((l) => l());
  };
  const add = (kind: string, text: string, stats = snapshot.stats) => {
    publish({ stats, log: [...snapshot.log, { at: now() - started, kind, text }].slice(-LIMIT) });
  };

  const original = engine.recompute;
  let stopped = false;
  const timed: typeof original = function (this: GridEngine<T>, notify, scope = 'all') {
    // A recorder stopped under another one stays in the chain and only passes the call on
    if (stopped) return original.call(this, notify, scope);
    const t = now();
    try {
      original.call(this, notify, scope);
    } finally {
      const ms = now() - t;
      const s = snapshot.stats;
      // Nested calls inside one pass are counted in their own right
      publish({
        ...snapshot,
        stats: { ...s, recomputes: { ...s.recomputes, [scope]: s.recomputes[scope] + 1 }, lastMs: ms, maxMs: Math.max(s.maxMs, ms), totalMs: s.totalMs + ms },
      });
    }
  };
  engine.recompute = timed;

  let prev = pick(engine.getState() as AnyState);
  const offState = engine.subscribe((next) => {
    const state = pick(next as AnyState);
    const changes = describe(prev, state);
    prev = state;
    const stats = { ...snapshot.stats, emits: snapshot.stats.emits + 1 };
    if (changes.length === 0) publish({ ...snapshot, stats });
    else publish({ stats, log: [...snapshot.log, ...changes.map(([kind, text]) => ({ at: now() - started, kind, text }))].slice(-LIMIT) });
  });
  const offRows = engine.onRowsChanged((e) => add('rows', `${e.added.length} added, ${e.removed.length} removed, ${e.moved.length} moved (${e.source})`));
  const offUndo = engine.onUndo((e) => add('undo', e.entry.label));
  const offRedo = engine.onRedo((e) => add('redo', e.entry.label));

  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getSnapshot: () => snapshot,
    clear: () => publish({ stats: { ...snapshot.stats, recomputes: { all: 0, rows: 0, columns: 0 }, lastMs: 0, maxMs: 0, totalMs: 0 }, log: [] }),
    stop() {
      offState();
      offRows();
      offUndo();
      offRedo();
      listeners.clear();
      stopped = true;
      dead.set(timed, original);
      // Take the wrapper off, and only when it is the one in place: another recorder may sit on top
      if (engine.recompute !== timed) return;
      let target = original;
      for (let next = dead.get(target); next; next = dead.get(target)) target = next as typeof original;
      // The method of the class needs no copy on the engine. One the engine had of its own is put back.
      if (target === Object.getPrototypeOf(engine).recompute) delete (engine as { recompute?: unknown }).recompute;
      else (engine as { recompute: unknown }).recompute = target;
    },
  };
}

/** The rows of the state tab: a label and a value. Shared by the React panel and the element's. */
export function devtoolsStateRows<T>(engine: GridEngine<T>): Array<[string, string | number]> {
  const s = engine.getState() as GridState<T>;
  return [
    ['rows', s.rawRows.length],
    ['after filter and sort', s.processedRows.length],
    ['shown', s.visibleRows.length],
    ['columns (visible)', `${s.columns.length} (${s.visibleColumns.length})`],
    ['sort', s.sortModel.map((m) => `${m.colKey} ${m.direction}`).join(', ') || 'none'],
    ['column filters', s.filters.length],
    ['quick search', s.quickSearch || 'none'],
    ['page', s.pagination.enabled ? `${s.pagination.pageIndex + 1} of ${s.pageCount}` : 'off'],
    ['selected rows', s.selectedRowIds.size],
    ['active cell', s.activeCell ? `${s.activeCell.rowIndex}, ${s.activeCell.colKey ?? s.activeCell.colIndex}` : 'none'],
    ['state version', s.version],
    ['data version', s.dataVersion],
    ['cache version', engine.cacheVersion],
    ['history', `${engine.canUndo() ? 'can' : 'cannot'} undo, ${engine.canRedo() ? 'can' : 'cannot'} redo`],
  ];
}

/** The rows of the timings tab */
export function devtoolsTimingRows(stats: DevtoolsStats): Array<[string, string | number]> {
  const ms = (n: number) => `${n.toFixed(2)} ms`;
  return [
    ['recompute, all', stats.recomputes.all],
    ['recompute, rows', stats.recomputes.rows],
    ['recompute, columns', stats.recomputes.columns],
    ['last', ms(stats.lastMs)],
    ['slowest', ms(stats.maxMs)],
    ['total', ms(stats.totalMs)],
    ['changes announced', stats.emits],
  ];
}
