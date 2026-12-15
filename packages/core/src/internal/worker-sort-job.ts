import { applyFilters } from '../filter-compile.js';
import { sortRows } from '../sort-rows.js';
import type { FilterRowsOptions } from '../data-pipeline.js';
import type { ColumnDef, ColumnFilter, ColumnKey, CompoundFilter, GridRow, SortCollationOptions, SortModelItem } from '../types.js';
import { planGroups, type GroupNode } from './worker-group.js';

/** The part of a column a sort reads, as plain data a worker can be given. */
export interface SortColumnData {
  key: ColumnKey;
  field?: string;
  dataType?: string;
  locale?: string;
  sortByAbs?: boolean;
  sortCollation?: SortCollationOptions;
}

/**
 * Messages to the worker. `rows` gives it the rows to work on. The other messages ask for a job on the rows it
 * holds, or on the `subset` of them, as positions. `filter` and `group` send whole columns, with their functions left out.
 */
export type SortWorkerRequest =
  | { type: 'rows'; rowsKey: number; rows: Array<{ id: string | number; data: unknown }> }
  | { type: 'sort'; req: number; rowsKey: number; subset?: Uint32Array; columns: SortColumnData[]; sortModel: SortModelItem[] }
  | { type: 'filter'; req: number; rowsKey: number; subset?: Uint32Array; columns: ColumnDef[]; filters: ColumnFilter[]; compound: CompoundFilter | null; quickSearch: string; options?: FilterRowsOptions }
  | { type: 'group'; req: number; rowsKey: number; subset?: Uint32Array; columns: ColumnDef[]; groupColumns: ColumnKey[] };

/**
 * Messages from the worker. `sorted` is the order of the rows asked about as positions in them, and for a filter
 * the positions of the rows that match. `grouped` is a plan of groups. `error` is why it could not.
 */
export type SortWorkerReply =
  | { type: 'sorted'; req: number; rowsKey: number; order: Uint32Array }
  | { type: 'grouped'; req: number; rowsKey: number; order: Uint32Array; nodes: GroupNode[] }
  | { type: 'error'; req: number; message: string };

/** What the worker module runs. It keeps the last rows it was given and works on them on request. */
export function createSortWorkerHandler(post: (reply: SortWorkerReply, transfer?: Transferable[]) => void) {
  let held: { rowsKey: number; rows: GridRow[] } | null = null;
  return (message: SortWorkerRequest): void => {
    if (message.type === 'rows') {
      held = { rowsKey: message.rowsKey, rows: message.rows.map((r) => ({ id: r.id, data: r.data, kind: 'data' }) as GridRow) };
      return;
    }
    try {
      if (!held || held.rowsKey !== message.rowsKey) throw new Error('The worker does not hold these rows');
      const base = held.rows;
      const rows = message.subset ? Array.from(message.subset, (i) => base[i]) : base;
      if (message.type === 'group') {
        const cols = new Map(message.columns.map((c) => [c.key, c]));
        const plan = planGroups(rows, message.groupColumns.map((k) => cols.get(k) as ColumnDef), message.columns.filter((c) => c.aggFunc !== undefined));
        post({ type: 'grouped', req: message.req, rowsKey: message.rowsKey, order: plan.order, nodes: plan.nodes }, [plan.order.buffer]);
        return;
      }
      const result =
        message.type === 'sort'
          ? sortRows(rows, message.columns as ColumnDef[], message.sortModel)
          : applyFilters(rows, message.columns, message.filters, message.compound, message.quickSearch, undefined, message.options);
      const place = new Map<GridRow, number>();
      rows.forEach((r, i) => place.set(r, i));
      const order = new Uint32Array(result.length);
      for (let i = 0; i < result.length; i++) order[i] = place.get(result[i]) as number;
      post({ type: 'sorted', req: message.req, rowsKey: message.rowsKey, order }, [order.buffer]);
    } catch (err) {
      post({ type: 'error', req: message.req, message: err instanceof Error ? err.message : String(err) });
    }
  };
}
