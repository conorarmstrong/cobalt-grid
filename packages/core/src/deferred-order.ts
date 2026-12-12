import type { ColumnDef, ColumnFilter, CompoundFilter, GridRow, RowId, SortModelItem, TreeDataConfig } from './types.js';

/**
 * A hold on row order and filter membership. While a hold exists, rows keep the
 * position they had when it began, whatever their new values say. The memoised
 * filter and sort stages are never written to by a hold. It is a separate view
 * over the current rows, so releasing it needs no repair.
 */
export interface OrderHold<T> {
  /** Inputs the order was built from. A change to any of them releases the hold. */
  columns: ColumnDef<T>[];
  filters: ColumnFilter[];
  compoundFilter: CompoundFilter | null;
  quickSearch: string;
  sortModel: SortModelItem[];
  hiddenRowIds: Set<RowId>;
  treeEnabled: boolean;
  treeFilterMode: TreeDataConfig<T>['filterMode'];
  /** Ids of the rows that passed the filter when the hold began, in display order */
  order: RowId[];
  /** Every id seen so far, including rows that were filtered out. Anything else is new. */
  known: Set<RowId>;
  /** Rows changed since the hold began in a way that could have moved them */
  changed: Set<RowId>;
  memoRaw?: GridRow<T>[];
  memoRows?: GridRow<T>[];
}

export function createHold<T>(
  sorted: GridRow<T>[],
  raw: GridRow<T>[],
  inputs: Pick<OrderHold<T>, 'columns' | 'filters' | 'compoundFilter' | 'quickSearch' | 'sortModel' | 'hiddenRowIds'> & {
    treeData: Pick<TreeDataConfig<T>, 'enabled' | 'filterMode'>;
  }
): OrderHold<T> {
  const known = new Set<RowId>();
  for (const r of raw) known.add(r.id);
  const { treeData, ...rest } = inputs;
  return {
    ...rest,
    treeEnabled: treeData.enabled,
    treeFilterMode: treeData.filterMode,
    order: sorted.map((r) => r.id),
    known,
    changed: new Set(),
  };
}

/** True while the inputs the hold was built from are still the current ones. */
export function holdIsCurrent<T>(
  hold: OrderHold<T>,
  inputs: Pick<OrderHold<T>, 'columns' | 'filters' | 'compoundFilter' | 'quickSearch' | 'sortModel' | 'hiddenRowIds'> & {
    treeData: Pick<TreeDataConfig<T>, 'enabled' | 'filterMode'>;
  }
): boolean {
  return (
    hold.columns === inputs.columns &&
    hold.filters === inputs.filters &&
    hold.compoundFilter === inputs.compoundFilter &&
    hold.quickSearch === inputs.quickSearch &&
    hold.sortModel === inputs.sortModel &&
    hold.hiddenRowIds === inputs.hiddenRowIds &&
    hold.treeEnabled === inputs.treeData.enabled &&
    hold.treeFilterMode === inputs.treeData.filterMode
  );
}

/**
 * The held rows for the current raw rows: the held order with each row's current
 * data. Removed rows drop out. A row the hold has not seen is filtered with
 * `filterNew` and appended if it passes. Memoised on the raw array.
 */
export function heldRows<T>(
  hold: OrderHold<T>,
  raw: GridRow<T>[],
  index: Map<RowId, number>,
  filterNew: (rows: GridRow<T>[]) => GridRow<T>[],
  /**
   * Rows put back by undo or redo, with a test for whether `row` sorts before `held`. Given while a
   * sort is on. A returning row goes to its sorted place, since its raw position says nothing. A new
   * row still goes after the row before it in raw order. Ids are taken out of `returning` once placed.
   */
  returning?: { ids: Set<RowId>; sortsBefore: (row: GridRow<T>, held: GridRow<T>) => boolean }
): GridRow<T>[] {
  if (hold.memoRows && hold.memoRaw === raw) return hold.memoRows;

  // A row that has gone keeps its place in the order, so one that comes back (an undone
  // delete) returns to its held position. One that was filtered out is forgotten, so it
  // is treated as new when it returns.
  if (hold.known.size > hold.order.length) {
    const inOrder = new Set(hold.order);
    for (const id of hold.known) if (!index.has(id) && !inOrder.has(id)) hold.known.delete(id);
  }
  // A gone row no longer counts as changed, and under heavy churn the gone rows are let go
  for (const id of hold.changed) if (!index.has(id)) hold.changed.delete(id);
  if (hold.order.length > raw.length * 2 + 64) {
    hold.order = hold.order.filter((id) => index.has(id));
    for (const id of hold.known) if (!index.has(id)) hold.known.delete(id);
  }
  const fresh: GridRow<T>[] = [];
  for (const r of raw) if (!hold.known.has(r.id)) fresh.push(r);
  if (fresh.length > 0) {
    for (const r of fresh) hold.known.add(r.id);
    const passing = new Set<RowId>();
    for (const r of filterNew(fresh)) passing.add(r.id);
    const back = new Set<RowId>();
    if (returning) {
      for (const id of passing) if (returning.ids.has(id)) back.add(id);
      for (const id of back) passing.delete(id);
    }
    if (passing.size > 0) hold.order = placeNew(hold.order, raw, passing);
    if (back.size > 0) hold.order = placeSorted(hold.order, raw, index, back, hold.changed, returning!.sortsBefore);
    for (const id of passing) hold.changed.add(id);
    for (const id of back) {
      hold.changed.add(id);
      returning!.ids.delete(id);
    }
  }

  const rows: GridRow<T>[] = [];
  for (const id of hold.order) {
    const at = index.get(id);
    if (at !== undefined) rows.push(raw[at]);
  }
  hold.memoRaw = raw;
  hold.memoRows = rows;
  return rows;
}

/**
 * Insert rows where the sort puts them among the held rows, found by binary search on current
 * values. Held rows that are gone, or whose values were changed during the hold, sit out of
 * sorted order, so only the others are compared. A row equal to held ones goes after them.
 */
function placeSorted<T>(
  order: RowId[],
  raw: GridRow<T>[],
  index: Map<RowId, number>,
  added: Set<RowId>,
  changed: Set<RowId>,
  sortsBefore: (row: GridRow<T>, held: GridRow<T>) => boolean
): RowId[] {
  const out = order.slice();
  const rowOf = (id: RowId) => {
    const at = index.get(id);
    return at === undefined ? undefined : raw[at];
  };
  for (const id of added) {
    const row = rowOf(id);
    if (!row) continue;
    const comparable: number[] = [];
    for (let i = 0; i < out.length; i++) if (!changed.has(out[i]) && index.has(out[i])) comparable.push(i);
    let lo = 0;
    let hi = comparable.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (sortsBefore(row, rowOf(out[comparable[mid]])!)) hi = mid;
      else lo = mid + 1;
    }
    out.splice(lo < comparable.length ? comparable[lo] : out.length, 0, id);
  }
  return out;
}

/**
 * Insert new rows after the nearest row before them in raw order that is already in
 * the held order, or at the front when there is none. A row added at the top of an
 * unsorted grid stays at the top.
 */
function placeNew<T>(order: RowId[], raw: GridRow<T>[], added: Set<RowId>): RowId[] {
  const inOrder = new Set(order);
  const after = new Map<RowId | undefined, RowId[]>();
  let last: RowId | undefined;
  for (const r of raw) {
    if (added.has(r.id)) {
      const list = after.get(last);
      if (list) list.push(r.id);
      else after.set(last, [r.id]);
    } else if (inOrder.has(r.id)) last = r.id;
  }
  const out: RowId[] = [...(after.get(undefined) ?? [])];
  for (const id of order) {
    out.push(id);
    const list = after.get(id);
    if (list) out.push(...list);
  }
  return out;
}
