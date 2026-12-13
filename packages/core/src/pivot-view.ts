import { plainText } from './dates.js';
import { PIVOT_GROUP_PREFIX } from './pivot-prefix.js';
import { getCellValue } from './data-pipeline.js';
import type {
  AggregationFnName,
  ColumnDef,
  ColumnKey,
  GridRow,
  PivotConfig,
  PivotFilter,
  PivotLabelOperator,
  PivotTotalOperator,
} from './types.js';

// What a pivot needs beyond the plain table: filters, the records behind a cell, and the outline
// of subtotal rows. The aggregate function comes in as an argument so this file does not import
// the enterprise engine, which imports it.

const BLANK = '(Blank)';

/** Computes one aggregate, as `computeAggregation` does */
export type PivotAggregate = (fn: AggregationFnName, values: unknown[], rows: GridRow<never>[]) => unknown;

function labelOf<T>(row: GridRow<T>, col: ColumnDef<T> | undefined): string {
  const v = col ? getCellValue(row, col) : undefined;
  return v === null || v === undefined ? BLANK : plainText(v, col?.dataType === 'date');
}

function labelPasses(operator: PivotLabelOperator, label: string, wanted: string): boolean {
  const a = label.toLowerCase();
  const b = wanted.toLowerCase();
  switch (operator) {
    case 'equals':
      return a === b;
    case 'notEquals':
      return a !== b;
    case 'contains':
      return a.includes(b);
    case 'notContains':
      return !a.includes(b);
    case 'startsWith':
      return a.startsWith(b);
    case 'endsWith':
      return a.endsWith(b);
    default:
      return true;
  }
}

function totalPasses(operator: PivotTotalOperator, total: number, value: number, value2: number | undefined): boolean {
  switch (operator) {
    case 'gt':
      return total > value;
    case 'gte':
      return total >= value;
    case 'lt':
      return total < value;
    case 'lte':
      return total <= value;
    case 'equals':
      return total === value;
    case 'notEquals':
      return total !== value;
    case 'between': {
      const hi = value2 ?? value;
      return total >= Math.min(value, hi) && total <= Math.max(value, hi);
    }
    default:
      return true;
  }
}

function asNumber(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

const SEP = '\u0001';

function applyFilter<T>(
  rows: GridRow<T>[],
  colMap: Map<ColumnKey, ColumnDef<T>>,
  dims: ColumnKey[],
  level: number,
  filter: PivotFilter,
  pivot: PivotConfig,
  aggregate: PivotAggregate
): GridRow<T>[] {
  const cols = dims.slice(0, level + 1).map((k) => colMap.get(k));
  const entryOf: string[] = new Array(rows.length);
  interface Entry {
    prefix: string;
    label: string;
    rows: GridRow<T>[];
    keep: boolean;
  }
  const entries = new Map<string, Entry>();
  for (let r = 0; r < rows.length; r++) {
    let prefix = '';
    for (let i = 0; i < level; i++) prefix += labelOf(rows[r], cols[i]) + SEP;
    const label = labelOf(rows[r], cols[level]);
    const id = prefix + label;
    entryOf[r] = id;
    let e = entries.get(id);
    if (!e) {
      e = { prefix, label, rows: [], keep: true };
      entries.set(id, e);
    }
    e.rows.push(rows[r]);
  }

  const wanted = filter.values ? new Set(filter.values) : null;
  const valueAt = (by: number | undefined) => pivot.valueColumns[by ?? 0] ?? pivot.valueColumns[0];
  const totalOf = (e: Entry, by: number | undefined): number | null => {
    const vc = valueAt(by);
    if (!vc) return null;
    const src = colMap.get(vc.colKey);
    const vals = src ? e.rows.map((r) => getCellValue(r, src)) : [];
    return asNumber(aggregate(vc.aggFunc, vals, e.rows as GridRow<never>[]));
  };

  for (const e of entries.values()) {
    if (filter.label && !labelPasses(filter.label.operator, e.label, filter.label.value)) e.keep = false;
    if (wanted && !wanted.has(e.label)) e.keep = false;
    if (e.keep && filter.total) {
      const t = totalOf(e, filter.total.by);
      if (t === null || !totalPasses(filter.total.operator, t, filter.total.value, filter.total.value2)) e.keep = false;
    }
  }

  if (filter.top) {
    const byPrefix = new Map<string, Array<{ e: Entry; total: number }>>();
    for (const e of entries.values()) {
      if (!e.keep) continue;
      const t = totalOf(e, filter.top.by);
      if (t === null) {
        e.keep = false;
        continue;
      }
      let list = byPrefix.get(e.prefix);
      if (!list) byPrefix.set(e.prefix, (list = []));
      list.push({ e, total: t });
    }
    const n = Math.max(0, Math.floor(filter.top.n));
    const dir = filter.top.bottom ? 1 : -1;
    for (const list of byPrefix.values()) {
      // A stable sort keeps the first seen of two equal totals
      list.sort((a, b) => dir * (a.total - b.total));
      for (let i = n; i < list.length; i++) list[i].e.keep = false;
    }
  }

  const out: GridRow<T>[] = [];
  for (let r = 0; r < rows.length; r++) if (entries.get(entryOf[r])!.keep) out.push(rows[r]);
  return out.length === rows.length ? rows : out;
}

/** The last answer of `filterPivotRows`. One per grid, so grids do not share it or keep each other's rows alive. */
export interface PivotFilterCache {
  memo: {
    rows: GridRow<never>[];
    columns: ColumnDef<never>[];
    filters: PivotFilter[];
    rowGroupColumns: ColumnKey[];
    pivotColumns: ColumnKey[];
    filterColumns: ColumnKey[] | undefined;
    valueColumns: PivotConfig['valueColumns'];
    result: GridRow<never>[];
  } | null;
}

/**
 * The rows a pivot is made from once its `filters` have been applied. Without filters it is `rows`
 * itself. With a `cache`, the last answer is kept, so building the rows and the columns of one pivot filters once.
 */
export function filterPivotRows<T>(
  rows: GridRow<T>[],
  columns: ColumnDef<T>[],
  pivot: PivotConfig,
  aggregate: PivotAggregate,
  cache?: PivotFilterCache
): GridRow<T>[] {
  const filters = pivot.filters;
  if (!filters || filters.length === 0) return rows;
  const m = cache?.memo;
  if (
    m &&
    m.rows === (rows as unknown) &&
    m.columns === (columns as unknown) &&
    m.filters === filters &&
    m.rowGroupColumns === pivot.rowGroupColumns &&
    m.pivotColumns === pivot.pivotColumns &&
    m.filterColumns === pivot.filterColumns &&
    m.valueColumns === pivot.valueColumns
  ) {
    return m.result as unknown as GridRow<T>[];
  }
  const colMap = new Map<ColumnKey, ColumnDef<T>>();
  for (const c of columns) colMap.set(c.key, c);
  let cur = rows;
  for (const f of filters) {
    let dims = pivot.rowGroupColumns;
    let level = dims.indexOf(f.colKey);
    if (level < 0) {
      dims = pivot.pivotColumns;
      level = dims.indexOf(f.colKey);
    }
    // A report filter field is neither a row nor a column, and holds its own labels
    if (level < 0 && pivot.filterColumns?.includes(f.colKey)) {
      dims = [f.colKey];
      level = 0;
    }
    if (level < 0) continue;
    cur = applyFilter(cur, colMap, dims, level, f, pivot, aggregate);
  }
  if (cache) {
    cache.memo = {
      rows: rows as never,
      columns: columns as never,
      filters,
      rowGroupColumns: pivot.rowGroupColumns,
      pivotColumns: pivot.pivotColumns,
      filterColumns: pivot.filterColumns,
      valueColumns: pivot.valueColumns,
      result: cur as never,
    };
  }
  return cur;
}

// ---------- The records behind a cell ----------

/** What a pivot row remembers of the rows it was made from */
interface PivotRowInfo {
  items: GridRow<never>[];
  /** The rows of each pivot column group, indexed as `index` says */
  byPivot: Array<GridRow<never>[] | undefined>;
  index: Map<string, number>;
}

const rowInfo = new WeakMap<GridRow<never>, PivotRowInfo>();
/** For a column the pivot made: the ids of the pivot column groups it totals, or null for all */
const columnInfo = new WeakMap<ColumnDef<never>, string[] | null>();

export function rememberPivotRow<T>(row: GridRow<T>, info: { items: GridRow<T>[]; byPivot: Array<GridRow<T>[] | undefined>; index: Map<string, number> }): void {
  rowInfo.set(row as never, info as unknown as PivotRowInfo);
}

export function rememberPivotColumn<T>(col: ColumnDef<T>, ids: string[] | null): void {
  columnInfo.set(col as never, ids);
}

/**
 * The records a pivot row or cell was made from, in the order the pivot read them. Give a row of
 * the pivot and, for one cell, a column the pivot made. Without a pivot column, or for a column
 * that holds a row group, it is every record of the row. It is empty for a row that did not come
 * from a pivot, or one built before the pivot last changed.
 */
export function getPivotRecords<T = Record<string, unknown>>(
  row: GridRow<T> | undefined,
  column?: ColumnDef<T>
): GridRow<T>[] {
  const info = row ? rowInfo.get(row as never) : undefined;
  if (!info) return [];
  const ids = column ? columnInfo.get(column as never) : null;
  if (ids === undefined || ids === null) return info.items.slice() as unknown as GridRow<T>[];
  const out: GridRow<never>[] = [];
  for (const id of ids) {
    const i = info.index.get(id);
    const part = i === undefined ? undefined : info.byPivot[i];
    if (part) for (const r of part) out.push(r);
  }
  return out as unknown as GridRow<T>[];
}

// ---------- The outline of subtotal rows ----------

export interface OutlineLeaf<T> {
  /** The leaf's row group labels, as they are shown in ids */
  labels: string[];
  /** The same, with a missing value apart from the text "(Blank)" */
  ids: string[];
  groupVals: Record<string, unknown>;
  items: GridRow<T>[];
  byPivot: Array<GridRow<T>[] | undefined>;
  row: GridRow<T>;
}

interface OutlineNode<T> {
  labels: string[];
  groupVals: Record<string, unknown>;
  children: Map<string, OutlineNode<T>>;
  leaf?: OutlineLeaf<T>;
  items: GridRow<T>[];
  byPivot: Array<GridRow<T>[] | undefined>;
}

export interface OutlineOptions<T> {
  rowGroupColumns: ColumnKey[];
  position: 'top' | 'bottom';
  /** Fills the cells of a row from the records behind it */
  fill: (target: Record<string, unknown>, byPivot: Array<GridRow<T>[] | undefined>, items: GridRow<T>[]) => void;
  /** Escapes a label for use in an id */
  escape: (label: string) => string;
  isOpen: (groupKey: string) => boolean;
  /** Orders rows that share a parent */
  order: (rows: GridRow<T>[]) => GridRow<T>[];
  /** Called for each row made, so its records can be remembered */
  made: (row: GridRow<T>, items: GridRow<T>[], byPivot: Array<GridRow<T>[] | undefined>) => void;
  nPivot: number;
}

export { PIVOT_GROUP_PREFIX };

/**
 * Arranges the rows of a pivot as an outline: a row for each group above the last row group
 * column, placed above or below its rows. A closed group shows its own row alone.
 */
export function buildOutline<T>(leaves: OutlineLeaf<T>[], o: OutlineOptions<T>): GridRow<T>[] {
  const depth = o.rowGroupColumns.length;
  const root: OutlineNode<T> = { labels: [], groupVals: {}, children: new Map(), items: [], byPivot: [] };
  for (const leaf of leaves) {
    let node = root;
    for (let i = 0; i < depth; i++) {
      const id = leaf.ids[i];
      let next = node.children.get(id);
      if (!next) {
        const groupVals: Record<string, unknown> = {};
        for (let j = 0; j <= i; j++) groupVals[o.rowGroupColumns[j]] = leaf.groupVals[o.rowGroupColumns[j]];
        next = { labels: leaf.labels.slice(0, i + 1), groupVals, children: new Map(), items: [], byPivot: [] };
        node.children.set(id, next);
      }
      node = next;
    }
    node.leaf = leaf;
  }

  const used = new Set<string>();
  const out: GridRow<T>[] = [];

  const collect = (node: OutlineNode<T>): void => {
    if (node.leaf) {
      node.items = node.leaf.items;
      node.byPivot = node.leaf.byPivot;
      return;
    }
    const items: GridRow<T>[] = [];
    const byPivot: Array<GridRow<T>[] | undefined> = new Array(o.nPivot);
    for (const child of node.children.values()) {
      collect(child);
      for (const r of child.items) items.push(r);
      for (let pi = 0; pi < o.nPivot; pi++) {
        const part = child.byPivot[pi];
        if (!part) continue;
        const into = (byPivot[pi] ??= []);
        for (const r of part) into.push(r);
      }
    }
    node.items = items;
    node.byPivot = byPivot;
  };
  collect(root);

  const walk = (node: OutlineNode<T>, into: GridRow<T>[]): void => {
    const made = new Map<GridRow<T>, OutlineNode<T>>();
    const rows: GridRow<T>[] = [];
    for (const child of node.children.values()) {
      let row: GridRow<T>;
      if (child.leaf) {
        row = child.leaf.row;
        row.depth = depth - 1;
      } else {
        const data: Record<string, unknown> = { ...child.groupVals };
        o.fill(data, child.byPivot, child.items);
        let key = PIVOT_GROUP_PREFIX + child.labels.map(o.escape).join('::');
        if (used.has(key)) {
          let n = 2;
          while (used.has(`${key}#${n}`)) n++;
          key = `${key}#${n}`;
        }
        used.add(key);
        row = {
          id: key,
          data: data as T,
          kind: 'group',
          groupKey: key,
          groupField: o.rowGroupColumns[child.labels.length - 1],
          groupValue: child.groupVals[o.rowGroupColumns[child.labels.length - 1]],
          groupChildCount: child.items.length,
          depth: child.labels.length - 1,
          isExpanded: o.isOpen(key),
        };
        o.made(row, child.items, child.byPivot);
      }
      made.set(row, child);
      rows.push(row);
    }
    for (const row of o.order(rows)) {
      const child = made.get(row)!;
      if (child.leaf) {
        into.push(row);
        continue;
      }
      if (o.position === 'top') into.push(row);
      if (row.isExpanded) walk(child, into);
      if (o.position === 'bottom') into.push(row);
    }
  };
  walk(root, out);
  return out;
}
