import { sortRows } from '../data-pipeline.js';
import type { ColumnDef, ColumnKey, GridRow, SortCollationOptions, SortModelItem } from '../types.js';

/** The part of a column a sort reads, as plain data a worker can be given. */
export interface SortColumnData {
  key: ColumnKey;
  field?: string;
  dataType?: string;
  locale?: string;
  sortByAbs?: boolean;
  sortCollation?: SortCollationOptions;
}

/** Messages to the worker. `rows` gives it the rows to sort. `sort` asks for an order of the rows it holds. */
export type SortWorkerRequest =
  | { type: 'rows'; rowsKey: number; rows: Array<{ id: string | number; data: unknown }> }
  | { type: 'sort'; req: number; rowsKey: number; columns: SortColumnData[]; sortModel: SortModelItem[] };

/** Messages from the worker: the order as indices into the rows it was given, or why it could not sort. */
export type SortWorkerReply = { type: 'sorted'; req: number; rowsKey: number; order: Uint32Array } | { type: 'error'; req: number; message: string };

/** What the worker module runs. It keeps the last rows it was given and sorts them on request. */
export function createSortWorkerHandler(post: (reply: SortWorkerReply, transfer?: Transferable[]) => void) {
  let held: { rowsKey: number; rows: GridRow[] } | null = null;
  return (message: SortWorkerRequest): void => {
    if (message.type === 'rows') {
      held = { rowsKey: message.rowsKey, rows: message.rows.map((r) => ({ id: r.id, data: r.data, kind: 'data' }) as GridRow) };
      return;
    }
    try {
      if (!held || held.rowsKey !== message.rowsKey) throw new Error('The worker does not hold these rows');
      const place = new Map<GridRow, number>();
      held.rows.forEach((r, i) => place.set(r, i));
      const sorted = sortRows(held.rows, message.columns as ColumnDef[], message.sortModel);
      const order = new Uint32Array(sorted.length);
      for (let i = 0; i < sorted.length; i++) order[i] = place.get(sorted[i]) as number;
      post({ type: 'sorted', req: message.req, rowsKey: message.rowsKey, order }, [order.buffer]);
    } catch (err) {
      post({ type: 'error', req: message.req, message: err instanceof Error ? err.message : String(err) });
    }
  };
}
