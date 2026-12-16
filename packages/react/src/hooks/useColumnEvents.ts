'use client';

import type { ColumnKey, ColumnsEditedEvent, GridEngine, GridState, PinPosition } from '@cobalt-grid/core';
import { columnsPart } from '../components/lazyParts.js';
import type { Baseline } from './useColumnEventsPart.js';

export interface ColumnMovedEvent {
  colKey: ColumnKey;
  /** Place in the full column order, hidden columns included */
  fromIndex: number;
  toIndex: number;
}

export interface ColumnResizedEvent {
  colKey: ColumnKey;
  width: number;
  /** False while the user is still dragging, and true once at the end. Other causes send one event with `true`. */
  finished: boolean;
}

export interface ColumnPinnedEvent {
  colKey: ColumnKey;
  pinned: PinPosition;
}

export interface ColumnVisibilityEvent {
  colKey: ColumnKey;
  visible: boolean;
}

/** A column's title changed: the user renamed it, `setColumnTitle` was called, or the box was used. A new title in the columns prop is not reported. */
export interface ColumnRenamedEvent {
  colKey: ColumnKey;
  /** The new title. It is the column's own title when a name was cleared. */
  title: string;
  previousTitle: string;
}

export type { ColumnsEditedEvent };

export interface ColumnEventHandlers {
  onColumnsEdited?: (event: ColumnsEditedEvent) => void;
  onColumnRenamed?: (event: ColumnRenamedEvent) => void;
  onColumnMoved?: (event: ColumnMovedEvent) => void;
  onColumnResized?: (event: ColumnResizedEvent) => void;
  onColumnPinned?: (event: ColumnPinnedEvent) => void;
  onColumnVisibilityChanged?: (event: ColumnVisibilityEvent) => void;
}

interface Snapshot {
  columns: unknown;
  order: ColumnKey[];
  widths: Record<ColumnKey, number>;
  hidden: ReadonlySet<ColumnKey>;
  pinnedRef: unknown;
  pins: Record<ColumnKey, PinPosition>;
}

function effectivePins<T>(s: GridState<T>): Record<ColumnKey, PinPosition> {
  const out: Record<ColumnKey, PinPosition> = {};
  for (const col of s.columns) {
    const explicit = Object.prototype.hasOwnProperty.call(s.pinnedColumns, col.key) ? s.pinnedColumns[col.key] : undefined;
    out[col.key] = explicit !== undefined ? explicit : col.pinned ?? null;
  }
  return out;
}

function snapshot<T>(s: GridState<T>): Snapshot {
  return {
    columns: s.columns,
    order: s.columnOrder,
    widths: s.columnWidths,
    hidden: s.hiddenColumns,
    pinnedRef: s.pinnedColumns,
    pins: effectivePins(s),
  };
}

function sameKeys(a: ColumnKey[], b: ColumnKey[]): boolean {
  if (a.length !== b.length) return false;
  const set = new Set(a);
  return b.every((k) => set.has(k));
}

/** The moves that turn `from` into `to`. A single column that jumped gives one move. */
function movesBetween(from: ColumnKey[], to: ColumnKey[]): ColumnMovedEvent[] {
  let i = 0;
  while (i < from.length && from[i] === to[i]) i++;
  if (i === from.length) return [];
  const without = (list: ColumnKey[], key: ColumnKey) => list.filter((k) => k !== key);
  const insert = (list: ColumnKey[], key: ColumnKey, at: number) => [...list.slice(0, at), key, ...list.slice(at)];
  const same = (a: ColumnKey[], b: ColumnKey[]) => a.every((k, n) => k === b[n]);
  for (const key of [from[i], to[i]]) {
    const rest = without(from, key);
    const target = to.indexOf(key);
    if (same(insert(rest, key, target), to)) return [{ colKey: key, fromIndex: from.indexOf(key), toIndex: target }];
  }
  // Several columns changed at once, for example a new order set as a whole
  const out: ColumnMovedEvent[] = [];
  to.forEach((key, toIndex) => {
    const fromIndex = from.indexOf(key);
    if (fromIndex !== toIndex) out.push({ colKey: key, fromIndex, toIndex });
  });
  return out;
}

/**
 * Tells the app when a column is moved, resized, pinned, hidden or shown, whatever caused it: the
 * user, a menu or the API. Nothing is sent for the state the grid starts with. `resizing` is the column
 * the resize drag is on, so `finished` can be reported. With `from`, the state the grid held when it
 * should have started, a change since then is reported as soon as the events start.
 */
export function createColumnEvents<T>(engine: GridEngine<T>, ref: { current: ColumnEventHandlers }, resizing: { current: ColumnKey | null }, from?: Baseline<T>) {
  return {
    attach(): () => void {
      let last = snapshot(from?.state ?? engine.getState());
      let edits = from?.edits ?? engine.getColumnEdits();
      let titles = from?.titles ?? engine.getColumnTitles();
      const observe = (s: GridState<T>): void => {
        const h = ref.current;
        const nowEdits = engine.getColumnEdits();
        if (nowEdits !== edits) {
          const was = edits;
          edits = nowEdits;
          // A change through the engine itself can come before the part that works out the events has loaded
          const report = h.onColumnsEdited;
          if (report) {
            const emit = (m: { columnEditEvents: (a: typeof was, b: typeof nowEdits) => ColumnsEditedEvent[] }) => m.columnEditEvents(was, nowEdits).forEach((e) => report(e));
            const loaded = columnsPart.get();
            if (loaded) emit(loaded);
            else void columnsPart.load().then(emit);
          }
        }
        const prev = last;
        const next = snapshot(s);
        last = next;
        // Only titles the user or `setColumnTitle` changed are renames, not a new title in the columns prop
        const nowTitles = engine.getColumnTitles();
        const was = titles;
        titles = nowTitles;
        // A new set of columns is a new grid, not a change the user made
        if (prev.columns !== next.columns && !sameKeys(prev.order, next.order)) return;
        if (was !== nowTitles && next.columns !== prev.columns && h.onColumnRenamed) {
          for (const c of s.columns) {
            if (was.get(c.key) === nowTitles.get(c.key)) continue;
            const old = (prev.columns as GridState<T>['columns']).find((p) => p.key === c.key);
            if (old && old.title !== c.title) h.onColumnRenamed({ colKey: c.key, title: c.title, previousTitle: old.title });
          }
        }
        if (next.order !== prev.order && h.onColumnMoved) {
          for (const move of movesBetween(prev.order, next.order)) h.onColumnMoved(move);
        }
        if (next.widths !== prev.widths && prev.columns === next.columns && h.onColumnResized) {
          for (const key of Object.keys(next.widths)) {
            if (next.widths[key] !== prev.widths[key]) {
              h.onColumnResized({ colKey: key, width: next.widths[key], finished: resizing.current !== key });
            }
          }
        }
        if (next.pinnedRef !== prev.pinnedRef || next.columns !== prev.columns) {
          if (h.onColumnPinned) {
            for (const key of Object.keys(next.pins)) {
              if (key in prev.pins && next.pins[key] !== prev.pins[key]) h.onColumnPinned({ colKey: key, pinned: next.pins[key] });
            }
          }
        }
        if (next.hidden !== prev.hidden && h.onColumnVisibilityChanged) {
          for (const key of next.hidden) if (!prev.hidden.has(key)) h.onColumnVisibilityChanged({ colKey: key, visible: false });
          for (const key of prev.hidden) if (!next.hidden.has(key)) h.onColumnVisibilityChanged({ colKey: key, visible: true });
        }
      };
      const off = engine.subscribe(observe);
      if (from) observe(engine.getState());
      return off;
    },
  };
}
