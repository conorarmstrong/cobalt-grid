import type { ColumnFilter, ColumnKey, GridEngine, PinPosition, RowId, SortModelItem } from '@cobalt-grid/core';

/**
 * What the user is about to do, from a header click, the column menu, the columns panel, a drag or the header keys.
 * Copy, cut, paste, delete and cell changes have their own `onBefore` callbacks. Calls made through the API or the engine are not asked.
 */
export type BeforeActionParams =
  | {
      action: 'sort';
      /** The column clicked. Absent when the menu or the API gave a whole new model. */
      colKey?: ColumnKey;
      /** The click was with Shift, Ctrl or Cmd, to add to the sort */
      multi?: boolean;
      /** The whole new sort, when the menu sets one */
      sortModel?: SortModelItem[];
    }
  | {
      action: 'filter';
      /** `null` for Clear filters */
      colKey: ColumnKey | null;
      /** The filter that will be set, or `null` to remove it */
      filter: ColumnFilter | null;
    }
  | { action: 'columnMove'; colKey: ColumnKey; targetKey: ColumnKey; position: 'before' | 'after' }
  | {
      action: 'columnResize';
      colKey: ColumnKey;
      /** The new width for a key press. Absent when a drag starts. Return `false` for the drag and it does not begin. */
      width?: number;
    }
  | { action: 'columnPin'; colKey: ColumnKey; pinned: PinPosition }
  | { action: 'columnVisibility'; colKey: ColumnKey; visible: boolean }
  /** A column renamed from its header or menu. `title` is `null` when the name is cleared. */
  | { action: 'columnRename'; colKey: ColumnKey; title: string | null }
  | { action: 'rowMove'; rowId: RowId; targetRowId: RowId }
  /** The check-all box in a boolean column's header, from `headerCheckAll`. `checked` is what it will set. */
  | { action: 'checkAll'; colKey: ColumnKey; checked: boolean };

export type BeforeActionHandler = (params: BeforeActionParams) => boolean | void;

/**
 * The engine as the grid's own controls see it. A call that matches a `BeforeActionParams` first asks the app, and
 * does nothing when it answers `false`. Everything else goes straight to the engine, so the API is never blocked.
 */
export function guardEngine<T>(engine: GridEngine<T>, getHandler: () => BeforeActionHandler | undefined): GridEngine<T> {
  const ask = (params: BeforeActionParams) => getHandler()?.(params) !== false;
  const guards: Record<string, (...args: never[]) => BeforeActionParams> = {
    toggleSort: (colKey: ColumnKey, multi?: boolean) => ({ action: 'sort', colKey, multi: Boolean(multi) }),
    setSortModel: (sortModel: SortModelItem[]) => ({ action: 'sort', sortModel }),
    setColumnFilter: (filter: ColumnFilter | null, colKey?: ColumnKey) => ({
      action: 'filter',
      colKey: colKey ?? filter?.colKey ?? null,
      filter,
    }),
    clearFilters: () => ({ action: 'filter', colKey: null, filter: null }),
    moveColumn: (colKey: ColumnKey, targetKey: ColumnKey, position?: 'before' | 'after') => ({
      action: 'columnMove',
      colKey,
      targetKey,
      position: position ?? 'before',
    }),
    setColumnWidth: (colKey: ColumnKey, width: number) => ({ action: 'columnResize', colKey, width }),
    setColumnPinned: (colKey: ColumnKey, pinned: PinPosition) => ({ action: 'columnPin', colKey, pinned }),
    setColumnHidden: (colKey: ColumnKey, hidden: boolean) => ({ action: 'columnVisibility', colKey, visible: !hidden }),
    setColumnTitle: (colKey: ColumnKey, title: string | null) => ({ action: 'columnRename', colKey, title }),
    moveRow: (rowId: RowId, targetRowId: RowId) => ({ action: 'rowMove', rowId, targetRowId }),
  };
  const wrapped = new Map<string | symbol, unknown>();
  return new Proxy(engine, {
    get(target, prop) {
      const value = Reflect.get(target, prop) as unknown;
      if (typeof value !== 'function') return value;
      const cached = wrapped.get(prop);
      // The engine's methods do not change, so one wrapper each keeps their identity steady
      if (cached) return cached;
      const describe = typeof prop === 'string' ? guards[prop] : undefined;
      const wrapper = (...args: unknown[]) => {
        // Bulk calls are asked once per column, and a column the app refuses is left out
        if (prop === 'setColumnsHidden') {
          const [keys, hidden] = args as [ColumnKey[], boolean];
          const allowed = keys.filter((colKey) => ask({ action: 'columnVisibility', colKey, visible: !hidden }));
          if (keys.length > 0 && allowed.length === 0) return undefined;
          return (value as (...a: unknown[]) => unknown).apply(target, [allowed, hidden]);
        }
        // A whole new filter list is asked for each column whose filter it changes. One no refuses it all.
        if (prop === 'setFilters') {
          const [next] = args as [ColumnFilter[]];
          const now = target.getState().filters;
          const text = (f?: ColumnFilter) => JSON.stringify(f, (_k, v: unknown) => (typeof v === 'bigint' ? `${v}n` : v));
          const same = (a?: ColumnFilter, b?: ColumnFilter) => text(a) === text(b);
          const keys = new Set([...now, ...next].map((f) => f.colKey));
          for (const colKey of keys) {
            const filter = next.find((f) => f.colKey === colKey);
            if (!same(now.find((f) => f.colKey === colKey), filter) && !ask({ action: 'filter', colKey, filter: filter ?? null })) return undefined;
          }
        }
        // A read-only grid does not let its own controls move rows
        if (prop === 'moveRow' && target.getState().readOnly) return false;
        if (describe && !ask((describe as (...a: unknown[]) => BeforeActionParams)(...args))) return prop === 'moveRow' ? false : undefined;
        return (value as (...a: unknown[]) => unknown).apply(target, args);
      };
      wrapped.set(prop, wrapper);
      return wrapper;
    },
  });
}
