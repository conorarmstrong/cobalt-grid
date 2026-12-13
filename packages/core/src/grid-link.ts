import type { GridEngine } from './grid-engine.js';
import type { ColumnKey, GridRow, RowId } from './types.js';

/** A small message bus. Grids and plain code publish to a topic and every subscriber of it is called. */
export interface GridChannel {
  publish: <P>(topic: string, payload: P) => void;
  subscribe: <P>(topic: string, listener: (payload: P) => void) => () => void;
}

/** What `linkGrids` publishes when the source selection changes */
export interface GridLinkMessage<S = Record<string, unknown>> {
  /** The rows now selected in the source grid, in the order they were selected */
  rows: GridRow<S>[];
  ids: RowId[];
}

export interface LinkGridsOptions<S = Record<string, unknown>, T = Record<string, unknown>> {
  /** What counts as the selection: ticked rows (default) or the row of the active cell. */
  from?: 'selectedRows' | 'activeRow';
  /** Keep the target to rows whose `to` column holds the value of the `from` column in a selected source row. */
  match?: { from: ColumnKey; to: ColumnKey };
  /** With `match`, what the target shows when nothing is selected: `'all'` rows (default) or `'none'`. */
  whenEmpty?: 'all' | 'none';
  /** Called with the selected rows, after `match` is applied, to do anything else to the target. */
  apply?: (rows: GridRow<S>[], target: GridEngine<T>) => void;
  /** Publish each change here too, so a third grid or any code can react. */
  channel?: GridChannel;
  /** The topic used with `channel`. Default `'cobalt-grid:selection'`. */
  topic?: string;
}

/** A new message bus. */
export function createGridChannel(): GridChannel {
  const topics = new Map<string, Set<(payload: never) => void>>();
  return {
    publish(topic, payload) {
      for (const fn of Array.from(topics.get(topic) ?? [])) (fn as (p: unknown) => void)(payload);
    },
    subscribe(topic, listener) {
      let set = topics.get(topic);
      if (!set) topics.set(topic, (set = new Set()));
      set.add(listener as (payload: never) => void);
      return () => {
        set.delete(listener as (payload: never) => void);
      };
    },
  };
}

/**
 * Link two grids: what is selected in `source` drives `target`. Returns a function that ends the
 * link and removes the filter `match` set.
 */
export function linkGrids<S = Record<string, unknown>, T = Record<string, unknown>>(
  source: GridEngine<S>,
  target: GridEngine<T>,
  options: LinkGridsOptions<S, T> = {}
): () => void {
  const { from = 'selectedRows', match, whenEmpty = 'all', apply, channel, topic = 'cobalt-grid:selection' } = options;
  let last: string | null = null;

  const run = (): void => {
    const s = source.getState();
    const ids: RowId[] =
      from === 'activeRow'
        ? [s.activeCell?.rowId ?? s.visibleRows[s.activeCell?.rowIndex ?? -1]?.id].filter((id): id is RowId => id !== undefined)
        : Array.from(s.selectedRowIds);
    const key = JSON.stringify(ids);
    if (key === last) return;
    last = key;
    const rows = ids.map((id) => source.getRowById(id)).filter((r): r is GridRow<S> => r !== undefined);
    if (match) {
      if (rows.length === 0 && whenEmpty === 'all') target.setColumnFilter(null, match.to);
      else {
        const values = rows.map((r) => source.getCellValue(r, match.from));
        target.setColumnFilter({ colKey: match.to, operator: 'in', value: values });
      }
    }
    apply?.(rows, target);
    channel?.publish<GridLinkMessage<S>>(topic, { rows, ids });
  };

  const stop = source.subscribe(run);
  run();
  return () => {
    stop();
    if (match) target.setColumnFilter(null, match.to);
  };
}
