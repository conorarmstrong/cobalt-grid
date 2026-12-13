import type { FilterRowsOptions } from '../data-pipeline.js';
import type { ColumnDef, ColumnFilter, CompoundFilter, GridRow, GroupingState, SortModelItem, SortWorkerOptions } from '../types.js';
import type { SortColumnData, SortWorkerReply, SortWorkerRequest } from './worker-sort-job.js';
import type { GroupPlan } from './worker-group.js';
import { untrackData } from '../row-tracking.js';

/* eslint-disable @typescript-eslint/no-explicit-any */
type AnyRow = GridRow<any>;
type AnyColumn = ColumnDef<any>;
type Kind = 'sort' | 'filter' | 'group';

/** A question sent to the worker, and its answer when it comes */
interface Job {
  /** The rows asked about, and the settings that go with them, by identity */
  rows: AnyRow[];
  inputs: unknown[];
  req: number;
  /** Which held rows the question was about, and which of them when it was a part */
  key: number;
  subset?: Uint32Array;
  out?: AnyRow[];
  plan?: GroupPlan;
}

interface Bridge {
  worker: Worker;
  failed: boolean;
  /** Kinds of job that cannot go to the worker, because their settings could not be copied */
  off: Set<Kind>;
  /** Names the rows the worker holds, and which array they are */
  sentKey: number;
  nextKey: number;
  nextReq: number;
  sent: AnyRow[] | null;
  /** Arrays made from the held rows by an answer: which rows, and where each of their rows is in them */
  derived: WeakMap<AnyRow[], { key: number; at: Uint32Array }>;
  asked: Partial<Record<Kind, Job>>;
  done: Partial<Record<Kind, Job>>;
  refresh: () => void;
}

const bridges = new WeakMap<SortWorkerOptions, Bridge>();

/** A column the worker can sort: it reads a plain field with the built-in order. */
function plain(col: AnyColumn): boolean {
  return !col.valueGetter && !col.comparator && !col.sortType && col.dataType !== 'tags' && col.dataType !== 'masked';
}

/** A column a filter, a search or a group can read in the worker: no function that changes what it reads. */
function dataPlain(col: AnyColumn): boolean {
  return plain(col) && !col.valueFormatter && !col.filterTest && !col.isBlank && typeof col.valueLabels !== 'function' && typeof col.groupBy !== 'function';
}

function columnData(col: AnyColumn): SortColumnData {
  return { key: col.key, field: col.field, dataType: col.dataType, locale: col.locale, sortByAbs: col.sortByAbs, sortCollation: col.sortCollation };
}

/** A column with its functions left out, as the worker is given it. `dataPlain` says they are not read. */
function wholeColumn(col: AnyColumn): AnyColumn {
  return Object.fromEntries(Object.entries(col).filter(([, v]) => typeof v !== 'function')) as AnyColumn;
}

function bridgeOf(config: SortWorkerOptions, refresh: () => void): Bridge | undefined {
  let b = bridges.get(config);
  if (!b) {
    let worker: Worker;
    try {
      worker = typeof config.worker === 'function' ? config.worker() : config.worker;
    } catch {
      return undefined;
    }
    const bridge: Bridge = { worker, failed: false, off: new Set(), sentKey: 0, nextKey: 1, nextReq: 1, sent: null, derived: new WeakMap(), asked: {}, done: {}, refresh };
    worker.addEventListener('message', (event) => {
      const reply = (event as MessageEvent<SortWorkerReply>).data;
      if (reply.type === 'error') {
        bridge.failed = true;
        bridge.refresh();
        return;
      }
      const kind = (Object.keys(bridge.asked) as Kind[]).find((k) => bridge.asked[k]?.req === reply.req);
      const job = kind && bridge.asked[kind];
      if (!kind || !job || !bridge.sent) return;
      const done: Job = { ...job };
      if (reply.type === 'grouped') done.plan = { order: reply.order, nodes: reply.nodes };
      else {
        const out = new Array<AnyRow>(reply.order.length);
        const at = new Uint32Array(reply.order.length);
        for (let i = 0; i < out.length; i++) {
          out[i] = job.rows[reply.order[i]];
          at[i] = job.subset ? job.subset[reply.order[i]] : reply.order[i];
        }
        done.out = out;
        bridge.derived.set(out, { key: job.key, at });
      }
      bridge.done[kind] = done;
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
  return b.failed ? undefined : b;
}

/**
 * Asks the worker about `rows` and the settings in `inputs`, unless that was already asked. Returns the answer
 * when it is in, or `wait` with the last answer there was for these rows. Returns undefined when the job cannot
 * go to the worker.
 */
function ask(
  b: Bridge,
  kind: Kind,
  rows: AnyRow[],
  inputs: unknown[],
  build: (req: number, key: number, subset?: Uint32Array) => SortWorkerRequest
): { now?: Job; last?: Job } | undefined {
  if (b.off.has(kind)) return undefined;
  const same = (j: Job | undefined): j is Job => !!j && j.rows === rows && j.inputs.length === inputs.length && j.inputs.every((x, i) => x === inputs[i]);
  const d = b.done[kind];
  if (same(d)) return { now: d, last: d };
  if (!same(b.asked[kind])) {
    // The rows are in the worker already when they came out of an answer about the rows it holds
    const from = b.derived.get(rows);
    const subset = from && from.key === b.sentKey && b.sent ? from.at : undefined;
    try {
      if (!subset && b.sent !== rows) {
        b.sentKey = b.nextKey++;
        const data = new Array(rows.length);
        for (let i = 0; i < rows.length; i++) data[i] = { id: rows[i].id, data: untrackData(rows[i].data) };
        b.worker.postMessage({ type: 'rows', rowsKey: b.sentKey, rows: data } satisfies SortWorkerRequest);
        b.sent = rows;
      }
    } catch {
      // The rows cannot be sent: they are not plain data
      b.failed = true;
      return undefined;
    }
    const req = b.nextReq++;
    try {
      const message = build(req, b.sentKey, subset);
      b.worker.postMessage(message);
    } catch {
      // The settings cannot be sent, so this job stays on the page
      b.off.add(kind);
      return undefined;
    }
    b.asked[kind] = { rows, inputs, req, key: b.sentKey, subset };
  }
  return { last: d };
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
  const b = bridgeOf(config, refresh);
  if (!b) return undefined;
  const used = sortModel.map((m) => byKey.get(m.colKey) as AnyColumn);
  const r = ask(b, 'sort', rows, [sortModel, columns], (req, rowsKey, subset) => ({ type: 'sort', req, rowsKey, subset, columns: used.map(columnData), sortModel }));
  if (!r) return undefined;
  // Waiting: the last order made for these rows, or the rows as they are
  return (r.now?.out ?? (r.last?.rows === rows ? r.last.out : undefined) ?? rows) as GridRow<T>[];
}

/** The keys of the columns a compound filter reads */
function filterKeys(f: CompoundFilter | ColumnFilter, into: Set<string>): void {
  if ('conditions' in f) for (const c of f.conditions) filterKeys(c as CompoundFilter | ColumnFilter, into);
  else into.add(f.colKey);
}

/**
 * Filters `rows` in the worker when `config.filter` is on and the filter can go: enough rows, columns that read a
 * plain field, no function in the options. Returns the rows that match, or undefined when the page should filter.
 * Until the worker answers it gives back the last result, or `rows` unfiltered, and calls `refresh` when it arrives.
 */
export function filterInWorker<T>(
  config: SortWorkerOptions,
  rows: GridRow<T>[],
  columns: ColumnDef<T>[],
  filters: ColumnFilter[],
  compound: CompoundFilter | null,
  quickSearch: string,
  options: FilterRowsOptions<T> | undefined,
  refresh: () => void
): GridRow<T>[] | undefined {
  if (!config.filter || rows.length < (config.minRows ?? 50000)) return undefined;
  const search = quickSearch.trim() !== '';
  if (!search && filters.length === 0 && !compound?.conditions.length) return undefined;
  if (options?.external || options?.isBlank || options?.search?.mode === 'fuzzy') return undefined;
  const keys = new Set<string>();
  filters.forEach((f) => filterKeys(f, keys));
  if (compound) filterKeys(compound, keys);
  // A search reads every column, a filter only its own
  const used = columns.filter((c) => search || keys.has(c.key));
  if (used.some((c) => !dataPlain(c as AnyColumn)) || [...keys].some((k) => !columns.some((c) => c.key === k))) return undefined;
  const b = bridgeOf(config, refresh);
  if (!b) return undefined;
  const r = ask(b, 'filter', rows, [columns, filters, compound, quickSearch, options], (req, rowsKey, subset) => ({
    type: 'filter',
    req,
    rowsKey,
    subset,
    columns: used.map((c) => wholeColumn(c as AnyColumn)),
    filters,
    compound,
    quickSearch,
    options: options && ({ ...options, external: undefined } as FilterRowsOptions),
  }));
  if (!r) return undefined;
  return (r.now?.out ?? (r.last?.rows === rows ? r.last.out : undefined) ?? rows) as GridRow<T>[];
}

/**
 * Groups `rows` in the worker when `config.group` is on and the groups can be worked out there: enough rows, group
 * columns and aggregate columns that read a plain field with a built-in function. Returns the rows in group order
 * and the groups, `null` while the worker has not answered, or undefined when the page should group.
 */
export function groupInWorker<T>(
  config: SortWorkerOptions,
  rows: GridRow<T>[],
  columns: ColumnDef<T>[],
  grouping: GroupingState,
  refresh: () => void
): { rows: GridRow<T>[]; plan: GroupPlan } | null | undefined {
  if (!config.group || rows.length < (config.minRows ?? 50000)) return undefined;
  const byKey = new Map(columns.map((c) => [c.key, c]));
  const groupCols = grouping.columns.map((k) => byKey.get(k));
  if (groupCols.length === 0 || groupCols.some((c) => !c || !dataPlain(c as AnyColumn) || c.groupBy !== undefined)) return undefined;
  const aggCols = columns.filter((c) => c.aggFunc !== undefined);
  if (aggCols.some((c) => typeof c.aggFunc === 'function' || c.totalAs !== undefined || !dataPlain(c as AnyColumn))) return undefined;
  const b = bridgeOf(config, refresh);
  if (!b) return undefined;
  const used = [...new Set([...(groupCols as AnyColumn[]), ...aggCols])];
  const r = ask(b, 'group', rows, [columns, grouping.columns], (req, rowsKey, subset) => ({ type: 'group', req, rowsKey, subset, columns: used.map((c) => wholeColumn(c)), groupColumns: grouping.columns }));
  if (!r) return undefined;
  const plan = r.now?.plan;
  if (!plan) return null;
  const order = plan.order;
  const out = new Array<GridRow<T>>(order.length);
  for (let i = 0; i < out.length; i++) out[i] = rows[order[i]];
  return { rows: out, plan };
}
