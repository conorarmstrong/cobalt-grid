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
    moveRow: (rowId: RowId, targetRowId: RowId) => ({ action: 'rowMove', rowId, targetRowId }),
  };
  const wrapped = new Map<string | symbol, unknown>();
  return new Proxy(engine, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver) as unknown;
      if (typeof value !== 'function') return value;
      const cached = wrapped.get(prop);
      // The engine's methods do not change, so one wrapper each keeps their identity steady
      if (cached) return cached;
      const describe = typeof prop === 'string' ? guards[prop] : undefined;
      const wrapper = (...args: unknown[]) => {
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
