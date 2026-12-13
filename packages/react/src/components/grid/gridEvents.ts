import { useEffect, useRef, useState } from 'react';
import type { ColumnDef, GridRow, GridState } from '@cobalt-grid/core';
import type { CobaltGridApi } from '../CobaltGrid.js';

/** What a cell event carries */
export interface CellEventParams<T = Record<string, unknown>, E extends Event = MouseEvent> {
  row: GridRow<T>;
  column: ColumnDef<T>;
  rowIndex: number;
  colIndex: number;
  /** The value of the cell, with formulas worked out */
  value: unknown;
  /** The browser's own event */
  event: E;
  api: CobaltGridApi<T>;
}

/** A key pressed while the grid has focus, on its active cell. Call `event.preventDefault()` to stop the grid's own handling. */
export type CellKeyEventParams<T = Record<string, unknown>> = CellEventParams<T, KeyboardEvent>;

export interface HeaderEventParams<T = Record<string, unknown>> {
  column: ColumnDef<T>;
  colIndex: number;
  event: MouseEvent;
  api: CobaltGridApi<T>;
}

/** A click on a group row */
export interface GroupEventParams<T = Record<string, unknown>> {
  /** The group row */
  row: GridRow<T>;
  rowIndex: number;
  groupKey: string | undefined;
  /** Key of the column the rows are grouped by */
  groupField: string | undefined;
  groupValue: unknown;
  /** Whether the group is open, before the click changes it */
  expanded: boolean;
  event: MouseEvent;
  api: CobaltGridApi<T>;
}

export interface GridEventHandlers<T = Record<string, unknown>> {
  onCellClick?: (params: CellEventParams<T>) => void;
  onCellDoubleClick?: (params: CellEventParams<T>) => void;
  onCellContextMenu?: (params: CellEventParams<T>) => void;
  /** Runs before the grid's own keys. `preventDefault()` stops them. */
  onCellKeyDown?: (params: CellKeyEventParams<T>) => void;
  onCellMouseEnter?: (params: CellEventParams<T>) => void;
  onCellMouseLeave?: (params: CellEventParams<T>) => void;
  onHeaderClick?: (params: HeaderEventParams<T>) => void;
  onHeaderContextMenu?: (params: HeaderEventParams<T>) => void;
  onGroupClick?: (params: GroupEventParams<T>) => void;
}

interface Options<T> {
  viewportRef: React.RefObject<HTMLElement | null>;
  headerRef: React.RefObject<HTMLElement | null>;
  stateRef: React.MutableRefObject<GridState<T>>;
  handlers: GridEventHandlers<T>;
  getApi: () => CobaltGridApi<T>;
  getValue: (rowIndex: number, colIndex: number) => unknown;
  /** True while a header cell holds the keyboard focus */
  headerFocused: () => boolean;
  /** Whether the header element is in the DOM. Its listeners are put on again when it comes back. */
  headerMounted: boolean;
}

type Hit = { ri: number; ci: number } | null;

function cellAt(target: EventTarget | null): Hit {
  if (!(target instanceof Element)) return null;
  const cellEl = target.closest<HTMLElement>('[data-ci]');
  const rowEl = target.closest<HTMLElement>('[data-ri]');
  if (!cellEl || !rowEl) return null;
  return { ri: Number(rowEl.dataset.ri), ci: Number(cellEl.dataset.ci) };
}

/**
 * Cell, header and group events. Each is one listener on the grid, never one per cell, and a
 * listener is added only for an event the app handles. Rows are read when the event fires.
 */
export function useGridEvents<T>(options: Options<T>): void {
  const opts = useRef(options);
  opts.current = options;
  const h = options.handlers;
  const has = {
    click: Boolean(h.onCellClick || h.onGroupClick),
    dblclick: Boolean(h.onCellDoubleClick),
    contextmenu: Boolean(h.onCellContextMenu),
    keydown: Boolean(h.onCellKeyDown),
    hover: Boolean(h.onCellMouseEnter || h.onCellMouseLeave),
    headerClick: Boolean(h.onHeaderClick),
    headerContext: Boolean(h.onHeaderContextMenu),
  };

  const onViewport = useRef<HTMLElement | null>(null);
  const onHeader = useRef<HTMLElement | null>(null);
  const [swaps, setSwaps] = useState(0);

  useEffect(() => {
    const viewport = opts.current.viewportRef.current;
    onViewport.current = viewport;
    onHeader.current = opts.current.headerRef.current;
    if (!viewport) return;
    const cleanups: Array<() => void> = [];
    const listen = (el: HTMLElement, type: string, fn: (e: never) => void) => {
      el.addEventListener(type, fn as EventListener);
      cleanups.push(() => el.removeEventListener(type, fn as EventListener));
    };

    const params = <E extends Event>(hit: Hit, event: E): CellEventParams<T, E> | null => {
      if (!hit) return null;
      const o = opts.current;
      const s = o.stateRef.current;
      const row = s.visibleRows[hit.ri];
      const column = s.visibleColumns[hit.ci];
      if (!row || !column) return null;
      return { row, column, rowIndex: hit.ri, colIndex: hit.ci, value: o.getValue(hit.ri, hit.ci), event, api: o.getApi() };
    };
    const cell = (name: 'onCellClick' | 'onCellDoubleClick' | 'onCellContextMenu') => (e: MouseEvent) => {
      const p = params(cellAt(e.target), e);
      if (p) opts.current.handlers[name]?.(p);
    };

    if (has.click) {
      listen(viewport, 'click', (e: MouseEvent) => {
        const o = opts.current;
        const target = e.target instanceof Element ? e.target : null;
        const rowEl = target?.closest<HTMLElement>('.cg-row-group[data-ri]');
        if (rowEl && o.handlers.onGroupClick) {
          const rowIndex = Number(rowEl.dataset.ri);
          const row = o.stateRef.current.visibleRows[rowIndex];
          if (row) {
            o.handlers.onGroupClick({
              row,
              rowIndex,
              groupKey: row.groupKey,
              groupField: row.groupField,
              groupValue: row.groupValue,
              expanded: row.isExpanded ?? true,
              event: e,
              api: o.getApi(),
            });
          }
        }
        cell('onCellClick')(e);
      });
    }
    if (has.dblclick) listen(viewport, 'dblclick', cell('onCellDoubleClick'));
    if (has.contextmenu) listen(viewport, 'contextmenu', cell('onCellContextMenu'));

    if (has.keydown) {
      listen(viewport, 'keydown', (e: KeyboardEvent) => {
        const o = opts.current;
        // Keys typed into an editor or a button inside a cell are not the grid's
        if (e.target !== viewport || o.headerFocused()) return;
        const s = o.stateRef.current;
        const a = s.activeCell;
        if (!a || s.editingCell) return;
        const p = params({ ri: a.rowIndex, ci: a.colIndex }, e);
        if (p) o.handlers.onCellKeyDown?.(p);
      });
    }

    if (has.hover) {
      let current: { hit: { ri: number; ci: number }; p: CellEventParams<T, MouseEvent> } | null = null;
      const leave = (e: MouseEvent) => {
        if (!current) return;
        const last = current;
        current = null;
        opts.current.handlers.onCellMouseLeave?.({ ...last.p, event: e });
      };
      listen(viewport, 'mouseover', (e: MouseEvent) => {
        const hit = cellAt(e.target);
        if (current && hit && current.hit.ri === hit.ri && current.hit.ci === hit.ci) return;
        leave(e);
        const p = params(hit, e);
        if (!p || !hit) return;
        current = { hit, p };
        opts.current.handlers.onCellMouseEnter?.(p);
      });
      listen(viewport, 'mouseleave', leave);
    }

    const header = opts.current.headerRef.current;
    if (header) {
      const headerParams = (e: MouseEvent): HeaderEventParams<T> | null => {
        const target = e.target instanceof Element ? e.target : null;
        // The sort arrows, menu button and resize handle have their own jobs
        if (target?.closest('.cg-header-btn, .cg-resize-handle, input, select')) return null;
        const key = target?.closest<HTMLElement>('[data-col-key]')?.dataset.colKey;
        if (key === undefined) return null;
        const o = opts.current;
        const colIndex = o.stateRef.current.visibleColumns.findIndex((c) => c.key === key);
        if (colIndex < 0) return null;
        return { column: o.stateRef.current.visibleColumns[colIndex], colIndex, event: e, api: o.getApi() };
      };
      if (has.headerClick) {
        listen(header, 'click', (e: MouseEvent) => {
          const p = headerParams(e);
          if (p) opts.current.handlers.onHeaderClick?.(p);
        });
      }
      if (has.headerContext) {
        listen(header, 'contextmenu', (e: MouseEvent) => {
          const p = headerParams(e);
          if (p) opts.current.handlers.onHeaderContextMenu?.(p);
        });
      }
    }

    return () => cleanups.forEach((fn) => fn());
    // The booleans are the triggers. Everything else is read when an event fires.
  }, [has.click, has.dblclick, has.contextmenu, has.keydown, has.hover, has.headerClick, has.headerContext, options.headerMounted, swaps]);

  // The shared body makes its own viewport and header elements, and after hydration swaps them. The listeners go on the new ones.
  // eslint-disable-next-line react-hooks/exhaustive-deps -- it runs on every commit on purpose: it asks only whether an element was swapped
  useEffect(() => {
    if (opts.current.viewportRef.current !== onViewport.current || opts.current.headerRef.current !== onHeader.current) setSwaps((n) => n + 1);
  });
}
