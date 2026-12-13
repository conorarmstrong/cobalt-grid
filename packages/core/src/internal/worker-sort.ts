import type { ColumnDef, GridRow, SortModelItem, SortWorkerOptions } from '../types.js';
import type { SortColumnData, SortWorkerReply, SortWorkerRequest } from './worker-sort-job.js';

/* eslint-disable @typescript-eslint/no-explicit-any */
type AnyRow = GridRow<any>;
type AnyColumn = ColumnDef<any>;

interface Bridge {
  worker: Worker;
  failed: boolean;
  /** Names the rows the worker holds */
  sentKey: number;
  nextKey: number;
  nextReq: number;
  /** The rows the worker holds */
  sent: AnyRow[] | null;
  /** What was asked for last, and what came back for it */
  asked: { rows: AnyRow[]; sortModel: SortModelItem[]; columns: AnyColumn[]; req: number } | null;
  done: { rows: AnyRow[]; sortModel: SortModelItem[]; columns: AnyColumn[]; sorted: AnyRow[] } | null;
  refresh: () => void;
}

const bridges = new WeakMap<SortWorkerOptions, Bridge>();

/** A column the worker can sort: it reads a plain field with the built-in order. */
function plain(col: AnyColumn): boolean {
  return !col.valueGetter && !col.comparator && !col.sortType && col.dataType !== 'tags' && col.dataType !== 'masked';
}

function columnData(col: AnyColumn): SortColumnData {
  return { key: col.key, field: col.field, dataType: col.dataType, locale: col.locale, sortByAbs: col.sortByAbs, sortCollation: col.sortCollation };
}

/**
 * Sorts `rows` in the worker of `config` when it can, and says so by returning rows. Returns undefined when the
 * sort is not for the worker: too few rows, a column that needs a function, or a worker that failed. Until the
 * worker answers it gives back the last order it made for these rows, or the rows as they are, and calls
 * `refresh` when the answer arrives.
 */
export function sortInWorker<T>(
  config: SortWorkerOptions,
  rows: GridRow<T>[],
  columns: ColumnDef<T>[],
  sortModel: SortModelItem[],
  refresh: () => void
): GridRow<T>[] | undefined {
  if (sortModel.length === 0 || rows.length < (config.minRows ?? 50000)) return undefined;
  const byKey = new Map(columns.map((c) => [c.key, c]));
  if (!sortModel.every((m) => byKey.has(m.colKey) && plain(byKey.get(m.colKey) as AnyColumn))) return undefined;
  let b = bridges.get(config);
  if (!b) {
    let worker: Worker;
    try {
      worker = typeof config.worker === 'function' ? config.worker() : config.worker;
    } catch {
      return undefined;
    }
    const bridge: Bridge = { worker, failed: false, sentKey: 0, nextKey: 1, nextReq: 1, sent: null, asked: null, done: null, refresh };
    worker.addEventListener('message', (event) => {
      const reply = (event as MessageEvent<SortWorkerReply>).data;
      const ask = bridge.asked;
      if (reply.type === 'error') {
        bridge.failed = true;
        bridge.refresh();
        return;
      }
      if (!ask || ask.req !== reply.req || !bridge.sent) return;
      const src = ask.rows;
      const sorted = new Array<AnyRow>(reply.order.length);
      for (let i = 0; i < sorted.length; i++) sorted[i] = src[reply.order[i]];
      bridge.done = { rows: ask.rows, sortModel: ask.sortModel, columns: ask.columns, sorted };
      bridge.refresh();
    });
    worker.addEventListener('error', () => {
      bridge.failed = true;
      bridge.refresh();
    });
    bridges.set(config, bridge);
    b = bridge;
  }
  b.refresh = refresh;
  if (b.failed) return undefined;
  const d = b.done;
  if (d && d.rows === rows && d.sortModel === sortModel && d.columns === columns) return d.sorted as GridRow<T>[];
  const a = b.asked;
  if (!a || a.rows !== rows || a.sortModel !== sortModel || a.columns !== columns) {
    try {
      if (b.sent !== rows) {
        b.sentKey = b.nextKey++;
        const data = new Array(rows.length);
        for (let i = 0; i < rows.length; i++) data[i] = { id: rows[i].id, data: rows[i].data };
        b.worker.postMessage({ type: 'rows', rowsKey: b.sentKey, rows: data } satisfies SortWorkerRequest);
        b.sent = rows;
      }
      const req = b.nextReq++;
      const used = sortModel.map((m) => byKey.get(m.colKey) as AnyColumn);
      b.asked = { rows, sortModel, columns, req };
      b.worker.postMessage({ type: 'sort', req, rowsKey: b.sentKey, columns: used.map(columnData), sortModel } satisfies SortWorkerRequest);
    } catch {
      // The rows cannot be sent: they are not plain data
      b.failed = true;
      return undefined;
    }
  }
  // Waiting: the last order made for these rows, or the rows as they are
  return (d && d.rows === rows ? d.sorted : rows) as GridRow<T>[];
}
