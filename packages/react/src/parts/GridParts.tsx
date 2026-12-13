'use client';

import {
  Fragment,
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type HTMLAttributes,
  type ReactNode,
  type UIEvent,
} from 'react';
import type { ColumnDef, GridRow } from '@cobalt-grid/core';
import { useIsomorphicLayoutEffect } from '../hooks/useIsomorphicLayoutEffect.js';
import type { UseCobaltGridResult } from '../hooks/useCobaltGrid.js';

type Api<T> = UseCobaltGridResult<T>;

interface PartsContext {
  api: Api<never>;
  scrollTop: number;
  viewportHeight: number;
  rowHeight: number;
  /** Sum of the visible column widths */
  width: number;
}

const Context = createContext<PartsContext | null>(null);

/** The context the parts share. Throws outside `GridPartsRoot`. */
export function useGridParts<T = Record<string, unknown>>(): {
  api: Api<T>;
  scrollTop: number;
  viewportHeight: number;
  rowHeight: number;
  width: number;
} {
  const ctx = useContext(Context);
  if (!ctx) throw new Error('Grid parts must be inside a GridPartsRoot.');
  return ctx as unknown as ReturnType<typeof useGridParts<T>>;
}

export interface VirtualRows<T> {
  /** The rows to draw, each with its top edge in pixels */
  items: Array<{ row: GridRow<T>; index: number; top: number; height: number }>;
  /** The height of all the rows, to size the body */
  totalHeight: number;
}

/**
 * The rows that fall in a scroll window, from the engine's virtualiser. Use it to build a scroller of
 * your own. `GridPartsBody` uses it for the scroller of `GridPartsRoot`.
 */
export function useVirtualRows<T = Record<string, unknown>>(
  api: Api<T>,
  scrollTop: number,
  viewportHeight: number
): VirtualRows<T> {
  const { engine, state } = api;
  const virtualizer = engine.getVirtualizer();
  return useMemo(() => {
    const range = virtualizer.computeViewport(scrollTop, 0, viewportHeight, 1).rowRange;
    return {
      items: range.items.map((item) => ({
        row: state.visibleRows[item.index],
        index: item.index,
        top: item.offset,
        height: item.size,
      })),
      totalHeight: range.totalSize,
    };
    // `state` changes with every engine change, which is when rows, heights or order may differ
  }, [virtualizer, scrollTop, viewportHeight, state]);
}

export interface GridPartsRootProps<T> extends Omit<HTMLAttributes<HTMLDivElement>, 'children'> {
  /** The result of `useCobaltGrid` */
  api: Api<T>;
  /** Height of every row in pixels. Default 32. */
  rowHeight?: number;
  /** Height of the scrolling area. Default 400. */
  height?: number | string;
  children: ReactNode;
}

/**
 * The scrolling container. It reads its own size, tells the parts how far it has scrolled, and keeps
 * the header in place. Put `GridPartsHeader` and `GridPartsBody` inside it.
 */
export function GridPartsRoot<T = Record<string, unknown>>({
  api,
  rowHeight = 32,
  height = 400,
  children,
  style,
  onScroll,
  ...rest
}: GridPartsRootProps<T>): ReactNode {
  const ref = useRef<HTMLDivElement>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(typeof height === 'number' ? height : 400);
  const { engine, state } = api;

  // The engine reads the row height when it lays rows out
  useIsomorphicLayoutEffect(() => {
    engine.setDefaultRowHeight(rowHeight);
  }, [engine, rowHeight]);

  useIsomorphicLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setViewportHeight(el.clientHeight || 400);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const width = state.visibleColumns.reduce((sum, c) => sum + engine.getColumnWidth(c.key), 0);

  const handleScroll = useCallback(
    (e: UIEvent<HTMLDivElement>) => {
      setScrollTop(e.currentTarget.scrollTop);
      onScroll?.(e);
    },
    [onScroll]
  );

  const value = useMemo<PartsContext>(
    () => ({ api: api as unknown as Api<never>, scrollTop, viewportHeight, rowHeight, width }),
    [api, scrollTop, viewportHeight, rowHeight, width]
  );

  return (
    <Context.Provider value={value}>
      <div
        tabIndex={0}
        {...rest}
        ref={ref}
        role="grid"
        aria-rowcount={state.visibleRows.length + 1}
        aria-colcount={state.visibleColumns.length}
        onScroll={handleScroll}
        style={{ position: 'relative', overflow: 'auto', height, ...style }}
      >
        {children}
      </div>
    </Context.Provider>
  );
}

export interface GridPartsHeaderProps<T> extends Omit<HTMLAttributes<HTMLDivElement>, 'children'> {
  /** Draws one header cell. Default `GridPartsHeaderCell`. */
  children?: (column: ColumnDef<T>) => ReactNode;
}

/** The header row. It stays at the top while the body scrolls under it. */
export function GridPartsHeader<T = Record<string, unknown>>({ children, style, ...rest }: GridPartsHeaderProps<T>): ReactNode {
  const { api, width, rowHeight } = useGridParts<T>();
  return (
    <div
      {...rest}
      role="row"
      style={{ position: 'sticky', top: 0, zIndex: 1, display: 'flex', width, height: rowHeight, ...style }}
    >
      {api.state.visibleColumns.map((column) => (
        <Fragment key={column.key}>{children ? children(column) : <GridPartsHeaderCell column={column} />}</Fragment>
      ))}
    </div>
  );
}

export interface GridPartsHeaderCellProps<T> extends Omit<HTMLAttributes<HTMLDivElement>, 'children'> {
  column: ColumnDef<T>;
  /** What to show. Default the column title and a sort mark. */
  children?: ReactNode;
}

/** One header cell. A click sorts by the column, and shift or ctrl adds it to the sort. */
export function GridPartsHeaderCell<T = Record<string, unknown>>({
  column,
  children,
  style,
  onClick,
  ...rest
}: GridPartsHeaderCellProps<T>): ReactNode {
  const { api } = useGridParts<T>();
  const sort = api.state.sortModel.find((m) => m.colKey === column.key);
  const sortable = column.sortable !== false;
  return (
    <div
      {...rest}
      role="columnheader"
      aria-sort={sort ? (sort.direction === 'asc' ? 'ascending' : 'descending') : 'none'}
      data-col={column.key}
      onClick={(e) => {
        onClick?.(e);
        if (!e.defaultPrevented && sortable) api.engine.toggleSort(column.key, e.shiftKey || e.ctrlKey || e.metaKey);
      }}
      style={{ width: api.engine.getColumnWidth(column.key), flex: 'none', cursor: sortable ? 'pointer' : undefined, ...style }}
    >
      {children ?? (
        <>
          {column.title}
          {sort ? (sort.direction === 'asc' ? ' ▲' : ' ▼') : null}
        </>
      )}
    </div>
  );
}

export interface GridPartsBodyProps<T> extends Omit<HTMLAttributes<HTMLDivElement>, 'children'> {
  /** Draws one row. Default `GridPartsRow` with a `GridPartsCell` for each column. */
  children?: (row: GridRow<T>, index: number) => ReactNode;
}

/** The rows. Only the ones in or near view are drawn. */
export function GridPartsBody<T = Record<string, unknown>>({ children, style, ...rest }: GridPartsBodyProps<T>): ReactNode {
  const { api, scrollTop, viewportHeight, width } = useGridParts<T>();
  const { items, totalHeight } = useVirtualRows(api, scrollTop, viewportHeight);
  return (
    <div {...rest} role="rowgroup" style={{ position: 'relative', width, height: totalHeight, ...style }}>
      {items.map(({ row, index }) => (
        <Fragment key={row.id}>{children ? children(row, index) : <GridPartsRow row={row} index={index} />}</Fragment>
      ))}
    </div>
  );
}

export interface GridPartsRowProps<T> extends Omit<HTMLAttributes<HTMLDivElement>, 'children'> {
  row: GridRow<T>;
  /** Position in the visible rows */
  index: number;
  /** Cells to show. Default a `GridPartsCell` for each visible column. */
  children?: ReactNode;
}

/** One row, placed by its offset. It has `data-selected` when the row is selected. */
export function GridPartsRow<T = Record<string, unknown>>({ row, index, children, style, ...rest }: GridPartsRowProps<T>): ReactNode {
  const { api, width } = useGridParts<T>();
  const virtualizer = api.engine.getVirtualizer();
  return (
    <div
      {...rest}
      role="row"
      aria-rowindex={index + 2}
      data-row={String(row.id)}
      data-selected={api.state.selectedRowIds.has(row.id) ? '' : undefined}
      style={{
        position: 'absolute',
        top: virtualizer.getRowOffset(index),
        height: virtualizer.getRowHeight(index),
        width,
        display: 'flex',
        ...style,
      }}
    >
      {children ??
        api.state.visibleColumns.map((column) => <GridPartsCell key={column.key} row={row} column={column} />)}
    </div>
  );
}

export interface GridPartsCellProps<T> extends Omit<HTMLAttributes<HTMLDivElement>, 'children'> {
  row: GridRow<T>;
  column: ColumnDef<T>;
  /** What to show. Default the formatted value. */
  children?: ReactNode;
}

/** One cell, the formatted value of the column for the row unless given children. */
export function GridPartsCell<T = Record<string, unknown>>({ row, column, children, style, ...rest }: GridPartsCellProps<T>): ReactNode {
  const { api } = useGridParts<T>();
  const base: CSSProperties = { width: api.engine.getColumnWidth(column.key), flex: 'none', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' };
  return (
    <div {...rest} role="gridcell" data-col={column.key} style={{ ...base, ...style }}>
      {children ?? api.engine.formatCellValue(row, column.key)}
    </div>
  );
}
