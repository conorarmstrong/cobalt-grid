import { plainText, toWallClockMs } from './dates.js';
import { filterRows, getCellValue, sortRows } from './data-pipeline.js';
import {
  type PivotAggregate,
  buildOutline,
  filterPivotRows,
  rememberPivotColumn,
  rememberPivotRow,
  type OutlineLeaf,
} from './pivot-view.js';
import type { RowPipelineHook } from './grid-engine.js';
import { RowKeyError } from './types.js';
import { groupByValue } from './group-by.js';
import { maskText } from './cell-content.js';
import { percentOfWhole } from './percent-totals.js';
import { computeStatAggregation, isStatAggregation } from './stat-aggregations.js';
import { ServerGroupTree } from './server-groups.js';
import { fetchBlock, querySignature, resolveLevelSize } from './server-total.js';
import type {
  AggregationFnName,
  AuditEntry,
  CellDataType,
  ColumnDef,
  ColumnKey,
  CustomAggregationFn,
  GridRow,
  GridState,
  GroupingState,
  PivotConfig,
  RowId,
  SortModelItem,
  ServerBlockRequest,
  ServerBlockResponse,
  ServerDataSource,
  TotalsPosition,
  TreeDataConfig,
} from './types.js';

// ==================== AGGREGATION ENGINE ====================

function toAggNumber(v: unknown): number | null {
  if (typeof v === 'number') return Number.isNaN(v) ? null : v;
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v);
    return Number.isNaN(n) ? null : n;
  }
  return null;
}

const ISO_LIKE = /^\d{4}-\d{2}-\d{2}(?:[T ]|$)/;

/** The earliest or latest date among the values, as it was given. Null when there are none. */
function extremeDate(values: unknown[], which: 'min' | 'max'): unknown {
  let best: unknown = null;
  let bestMs = 0;
  for (const v of values) {
    if (!(v instanceof Date) && !(typeof v === 'string' && ISO_LIKE.test(v))) continue;
    const ms = toWallClockMs(v);
    if (ms === null) continue;
    if (best === null || (which === 'min' ? ms < bestMs : ms > bestMs)) {
      best = v;
      bestMs = ms;
    }
  }
  return best;
}

function isBlank(v: unknown): boolean {
  return v === null || v === undefined || v === '';
}

/**
 * Computes one aggregate. Single pass, no spread arguments, so it is safe for
 * arbitrarily large inputs (Math.min(...arr) overflows the stack near 125k items).
 * `avg` and `min`/`max` of an input with no numeric values return null.
 */
export function computeAggregation<T = Record<string, unknown>>(
  aggFunc: AggregationFnName | CustomAggregationFn<T>,
  values: unknown[],
  rows: GridRow<T>[]
): unknown {
  if (typeof aggFunc === 'function') {
    return aggFunc(values, rows);
  }

  switch (aggFunc) {
    case 'sum':
    case 'avg':
    case 'min':
    case 'max': {
      let n = 0;
      let sum = 0;
      let min = Infinity;
      let max = -Infinity;
      for (let i = 0; i < values.length; i++) {
        const num = toAggNumber(values[i]);
        if (num === null) continue;
        n++;
        sum += num;
        if (num < min) min = num;
        if (num > max) max = num;
      }
      if (aggFunc === 'sum') return sum;
      if (n === 0) return aggFunc === 'avg' ? null : extremeDate(values, aggFunc);
      if (aggFunc === 'avg') return sum / n;
      return aggFunc === 'min' ? min : max;
    }
    case 'count': {
      let c = 0;
      for (let i = 0; i < values.length; i++) if (!isBlank(values[i])) c++;
      return c;
    }
    case 'first':
      return values[0];
    case 'last':
      return values[values.length - 1];
    case 'distinctCount': {
      const set = new Set<unknown>();
      for (let i = 0; i < values.length; i++) {
        const v = values[i];
        if (!isBlank(v)) set.add(v instanceof Date ? `\u0000d${v.getTime()}` : v);
      }
      return set.size;
    }
    default:
      return isStatAggregation(aggFunc) ? computeStatAggregation(aggFunc, values, toAggNumber) : null;
  }
}

/**
 * Words the group and pivot rows show. Group keys and pivot column keys stay English whatever
 * is set here, because saved state refers to them.
 */
export interface EnterpriseLabels {
  /** Shown for a missing value. Default `(Blank)`. */
  blank?: string;
  /** The one pivot column when no column is pivoted. Default `All`. */
  all?: string;
  /** The title of a pivot row-total column, given the value column's name. Default `Total X`. */
  total?: (name: string) => string;
  /** The pivot grand total row. Default `Grand Total`. */
  grandTotal?: string;
}

// ==================== MULTI-LEVEL ROW GROUPING ====================

const BLANK_BUCKET = Symbol('blank');

export function buildGroupedRows<T = Record<string, unknown>>(
  rows: GridRow<T>[],
  columns: ColumnDef<T>[],
  grouping: GroupingState,
  labels?: EnterpriseLabels,
  options: { totals?: TotalsPosition | null } = {}
): GridRow<T>[] {
  if (grouping.columns.length === 0) return rows;

  const colMap = new Map<ColumnKey, ColumnDef<T>>();
  for (const col of columns) colMap.set(col.key, col);

  // Unknown grouping columns are ignored instead of silently ungrouping everything below them.
  const groupCols: ColumnDef<T>[] = [];
  for (const key of grouping.columns) {
    const c = colMap.get(key);
    if (c) groupCols.push(c);
  }
  if (groupCols.length === 0) return rows;

  const aggCols = columns.filter((c) => c.aggFunc !== undefined);
  const usedKeys = new Set<string>();

  // Worked out only for columns that ask for percentages: the aggregate of every row
  const wholeOf = (items: GridRow<T>[], col: ColumnDef<T>): unknown =>
    computeAggregation(col.aggFunc!, items.map((r) => getCellValue(r, col)), items);
  const asPercent = aggCols.filter((c) => c.totalAs !== undefined);
  const rootAgg: Record<string, unknown> = {};
  for (const c of asPercent) rootAgg[c.field ?? c.key] = wholeOf(rows, c);

  const buildLevel = (
    levelRows: GridRow<T>[],
    depth: number,
    parentGroupKey: string,
    out: GridRow<T>[],
    parentAgg: Record<string, unknown> = rootAgg
  ): void => {
    const groupCol = groupCols[depth];
    const buckets = new Map<string | symbol, { value: unknown; items: GridRow<T>[] }>();
    for (const row of levelRows) {
      const val = groupCol.groupBy ? groupByValue(groupCol.groupBy, getCellValue(row, groupCol), row) : getCellValue(row, groupCol);
      const bucketId = val === null || val === undefined ? BLANK_BUCKET : plainText(val, groupCol.dataType === 'date' && !groupCol.groupBy);
      let bucket = buckets.get(bucketId);
      if (!bucket) {
        bucket = { value: val instanceof Date ? bucketId : val, items: [] };
        buckets.set(bucketId, bucket);
      }
      bucket.items.push(row);
    }

    const isLast = depth + 1 >= groupCols.length;
    for (const [bucketId, bucket] of buckets) {
      const label = bucketId === BLANK_BUCKET ? '(Blank)' : (bucketId as string);
      let groupKey = parentGroupKey ? `${parentGroupKey}::${label}` : `${groupCol.key}=${label}`;
      if (usedKeys.has(groupKey)) {
        let n = 2;
        while (usedKeys.has(`${groupKey}#${n}`)) n++;
        groupKey = `${groupKey}#${n}`;
      }
      usedKeys.add(groupKey);

      const isExpanded = grouping.expandedGroups[groupKey] ?? (grouping.expandLevel !== undefined ? depth < grouping.expandLevel : grouping.defaultExpanded ?? true);
      // A masked column groups by its real values but never shows them
      const displayValue =
        bucket.value == null
          ? (labels?.blank ?? '(Blank)')
          : groupCol.dataType === 'masked'
            ? maskText(bucket.value, groupCol.content?.keep, groupCol.content?.maskChar)
            : bucket.value;

      const summaryData: Record<string, unknown> = {};
      for (const aggCol of aggCols) {
        const vals = new Array<unknown>(bucket.items.length);
        for (let i = 0; i < bucket.items.length; i++) vals[i] = getCellValue(bucket.items[i], aggCol);
        summaryData[aggCol.field ?? aggCol.key] = computeAggregation(aggCol.aggFunc!, vals, bucket.items);
      }
      // What the children compare themselves to, before any column turns its total into a percentage
      const ownAgg: Record<string, unknown> = {};
      for (const c of asPercent) {
        const f = c.field ?? c.key;
        ownAgg[f] = summaryData[f];
        summaryData[f] = percentOfWhole(ownAgg[f], c.totalAs === 'percentOfParent' ? parentAgg[f] : rootAgg[f], c);
      }
      // The grouped column's own cell always shows the group label, even if it also has an aggFunc.
      summaryData[groupCol.field ?? groupCol.key] = displayValue;

      out.push({
        id: `group::${groupKey}`,
        data: summaryData as T,
        kind: 'group',
        depth,
        groupKey,
        groupField: groupCol.key,
        groupValue: displayValue,
        groupChildCount: bucket.items.length,
        hasChildren: true,
        isExpanded,
      });

      if (!isExpanded) continue;
      // The totals row reuses the aggregates worked out for the group row above
      let totalRow: GridRow<T> | null = null;
      if (options.totals) {
        const { [groupCol.field ?? groupCol.key]: _label, ...totals } = summaryData;
        const name = String(displayValue);
        totalRow = {
          id: `total::${groupKey}`,
          data: totals as T,
          kind: 'group',
          total: 'group',
          depth: depth + 1,
          groupValue: labels?.total ? labels.total(name) : `Total ${name}`,
        };
        if (options.totals === 'top') out.push(totalRow);
      }
      if (!isLast) {
        buildLevel(bucket.items, depth + 1, groupKey, out, ownAgg);
      } else {
        for (const leaf of bucket.items) {
          out.push({ ...leaf, depth: depth + 1 });
        }
      }
      if (totalRow && options.totals === 'bottom') out.push(totalRow);
    }
  };

  const result: GridRow<T>[] = [];
  buildLevel(rows, 0, '', result);
  return result;
}

// ==================== TREE AGGREGATION ====================

interface TreeAggAcc {
  n: number;
  sum: number;
  min: number;
  max: number;
  count: number;
}

/** Running totals for one parent. `start` and `end` bound its leaves in the shared leaf list. */
interface TreeAggNode {
  start: number;
  end: number;
  acc: Array<TreeAggAcc | undefined>;
}

const MERGEABLE_AGG: ReadonlySet<string> = new Set(['sum', 'avg', 'min', 'max', 'count']);

/**
 * Aggregates leaf values up a tree in one pass. Leaves are added in depth-first order,
 * so the leaves under any parent are one contiguous range. sum, avg, min, max and count
 * merge child totals in constant time. first and last read the range ends. distinctCount
 * and custom functions get a slice of the range, which is the cost of their contract.
 */
class TreeAggregator<T> {
  private readonly cols: ColumnDef<T>[];
  private readonly values: unknown[][];
  private readonly leaves: GridRow<T>[] = [];

  constructor(columns: ColumnDef<T>[]) {
    this.cols = columns.filter((c) => c.aggFunc !== undefined);
    this.values = this.cols.map(() => []);
  }

  get active(): boolean {
    return this.cols.length > 0;
  }

  pushLeaf(row: GridRow<T>): number {
    const idx = this.leaves.length;
    this.leaves.push(row);
    for (let c = 0; c < this.cols.length; c++) this.values[c].push(getCellValue(row, this.cols[c]));
    return idx;
  }

  openNode(): TreeAggNode {
    const at = this.leaves.length;
    return {
      start: at,
      end: at,
      acc: this.cols.map((c) =>
        typeof c.aggFunc === 'string' && MERGEABLE_AGG.has(c.aggFunc)
          ? { n: 0, sum: 0, min: Infinity, max: -Infinity, count: 0 }
          : undefined
      ),
    };
  }

  addLeaf(node: TreeAggNode, idx: number): void {
    for (let c = 0; c < this.cols.length; c++) {
      const a = node.acc[c];
      if (!a) continue;
      const v = this.values[c][idx];
      const num = toAggNumber(v);
      if (num !== null) {
        a.n++;
        a.sum += num;
        if (num < a.min) a.min = num;
        if (num > a.max) a.max = num;
      }
      if (!isBlank(v)) a.count++;
    }
    if (idx + 1 > node.end) node.end = idx + 1;
  }

  addNode(parent: TreeAggNode, child: TreeAggNode): void {
    for (let c = 0; c < this.cols.length; c++) {
      const a = parent.acc[c];
      const b = child.acc[c];
      if (!a || !b) continue;
      a.n += b.n;
      a.sum += b.sum;
      if (b.min < a.min) a.min = b.min;
      if (b.max > a.max) a.max = b.max;
      a.count += b.count;
    }
    if (child.end > parent.end) parent.end = child.end;
  }

  /** Aggregate values keyed by each column's field. Call once a node has all its leaves. */
  result(node: TreeAggNode): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    let rowSlice: GridRow<T>[] | null = null;
    for (let c = 0; c < this.cols.length; c++) {
      const col = this.cols[c];
      const fn = col.aggFunc!;
      const a = node.acc[c];
      let v: unknown;
      if (a && typeof fn === 'string') {
        if (fn === 'sum') v = a.sum;
        else if (fn === 'count') v = a.count;
        else if (a.n === 0) v = fn === 'avg' ? null : extremeDate(this.values[c].slice(node.start, node.end), fn as 'min' | 'max');
        else v = fn === 'avg' ? a.sum / a.n : fn === 'min' ? a.min : a.max;
      } else if (fn === 'first') {
        v = node.end > node.start ? this.values[c][node.start] : undefined;
      } else if (fn === 'last') {
        v = node.end > node.start ? this.values[c][node.end - 1] : undefined;
      } else {
        rowSlice ??= this.leaves.slice(node.start, node.end);
        v = computeAggregation(fn, this.values[c].slice(node.start, node.end), rowSlice);
      }
      out[col.field ?? col.key] = v;
    }
    return out;
  }
}

function withAggregates<T>(data: T, values: Record<string, unknown>): T {
  return { ...(data as Record<string, unknown>), ...values } as T;
}

// ==================== TREE DATA ENGINE ====================

export function buildTreeRows<T = Record<string, unknown>>(
  rows: GridRow<T>[],
  treeConfig: TreeDataConfig<T>,
  columns?: ColumnDef<T>[]
): GridRow<T>[] {
  if (!treeConfig.enabled) return rows;

  // Opt-in aggregation up the tree. Needs the columns for their aggFunc settings.
  // `rows` are whatever survived filtering, so only those rows are aggregated.
  const agg = treeConfig.aggregate && columns ? new TreeAggregator<T>(columns) : null;
  const aggregating = agg !== null && agg.active;

  const expandedIds = treeConfig.expandedIds ?? {};
  const defaultExpanded = treeConfig.defaultExpanded ?? true;
  const openAt = (depth: number): boolean => (treeConfig.expandLevel !== undefined ? depth < treeConfig.expandLevel : defaultExpanded);

  // Mode A: Path-based tree (getDataPath)
  if (treeConfig.getDataPath) {
    interface PathNode {
      segment: string;
      path: string[];
      depth: number;
      row?: GridRow<T>;
      /** Further rows that share exactly the same path; kept as leaf siblings so no row is lost. */
      extras: GridRow<T>[];
      children: Map<string, PathNode>;
    }

    const root = new Map<string, PathNode>();
    const pathless: GridRow<T>[] = [];

    for (const row of rows) {
      const rawPath = treeConfig.getDataPath(row.data);
      if (!Array.isArray(rawPath) || rawPath.length === 0) {
        pathless.push(row);
        continue;
      }

      let currentMap = root;
      const path: string[] = [];
      for (let idx = 0; idx < rawPath.length; idx++) {
        const segment = String(rawPath[idx]);
        path.push(segment);
        let node = currentMap.get(segment);
        if (!node) {
          node = { segment, path: path.slice(), depth: idx, extras: [], children: new Map() };
          currentMap.set(segment, node);
        }
        if (idx === rawPath.length - 1) {
          if (node.row) node.extras.push(row);
          else node.row = row;
        }
        currentMap = node.children;
      }
    }

    // One post-order pass over the whole trie, so collapsed branches still count.
    // A node with children takes the aggregate of its descendants. Its own row is not
    // included. Rows that share a node's path are leaves of the node's parent.
    const aggByNode = new Map<PathNode, Record<string, unknown>>();
    if (aggregating) {
      const visit = (node: PathNode, parent: TreeAggNode | null): void => {
        const self = node.children.size > 0 ? agg!.openNode() : null;
        if (self) {
          for (const child of node.children.values()) visit(child, self);
          aggByNode.set(node, agg!.result(self));
        }
        if (!parent) return;
        if (self) agg!.addNode(parent, self);
        else if (node.row) agg!.addLeaf(parent, agg!.pushLeaf(node.row));
        for (const extra of node.extras) agg!.addLeaf(parent, agg!.pushLeaf(extra));
      };
      for (const node of root.values()) visit(node, null);
    }

    const out: GridRow<T>[] = [];
    const traverse = (nodes: Map<string, PathNode>) => {
      for (const node of nodes.values()) {
        const nodeAgg = aggByNode.get(node);
        const hasChildren = node.children.size > 0;
        const nodeId = node.row ? String(node.row.id) : `tree::${node.path.join('/')}`;
        const isExpanded = (Object.hasOwn(expandedIds, nodeId) ? expandedIds[nodeId] : undefined) ?? openAt(node.depth);

        if (node.row) {
          out.push({
            ...node.row,
            ...(nodeAgg ? { data: withAggregates(node.row.data, nodeAgg) } : null),
            depth: node.depth,
            treePath: node.path.slice(),
            hasChildren,
            isExpanded,
          });
        } else {
          out.push({
            id: nodeId,
            data: { ...nodeAgg, name: node.segment } as unknown as T,
            kind: 'group',
            depth: node.depth,
            groupKey: nodeId,
            groupValue: node.segment,
            groupChildCount: node.children.size,
            treePath: node.path.slice(),
            hasChildren,
            isExpanded,
          });
        }

        if (hasChildren && isExpanded) {
          traverse(node.children);
        }
        for (const extra of node.extras) {
          out.push({
            ...extra,
            depth: node.depth,
            treePath: node.path.slice(),
            hasChildren: false,
            isExpanded: false,
          });
        }
      }
    };

    traverse(root);
    for (const row of pathless) {
      out.push({ ...row, depth: 0, treePath: [String(row.id)], hasChildren: false, isExpanded: false });
    }
    return out;
  }

  // Mode B: idField / parentIdField adjacency list
  if (treeConfig.parentIdField) {
    const idField = treeConfig.idField;
    const parentField = treeConfig.parentIdField;
    const keyOf = (row: GridRow<T>): string =>
      String(idField ? (row.data as Record<string, unknown>)[idField] : row.id);
    const parentKeyOf = (row: GridRow<T>): string | null => {
      const parentVal = (row.data as Record<string, unknown>)[parentField];
      return parentVal === null || parentVal === undefined || parentVal === '' ? null : String(parentVal);
    };

    const byId = new Map<string, GridRow<T>>();
    for (const row of rows) byId.set(keyOf(row), row);

    const childrenMap = new Map<string, GridRow<T>[]>();
    const roots: GridRow<T>[] = [];
    for (const row of rows) {
      const parentKey = parentKeyOf(row);
      // Orphans (unknown parent) and self-parented rows become roots.
      if (parentKey === null || parentKey === keyOf(row) || !byId.has(parentKey)) {
        roots.push(row);
      } else {
        const list = childrenMap.get(parentKey);
        if (list) list.push(row);
        else childrenMap.set(parentKey, [row]);
      }
    }

    const out: GridRow<T>[] = [];
    const visited = new Set<GridRow<T>>();

    // Iterative pre-order walk: deep chains cannot overflow the call stack and
    // the visited set makes parentId cycles terminate.
    //
    // When aggregating, the walk also enters collapsed branches (without emitting them)
    // and logs every row in visit order. Parents come before their children in that log,
    // so one reverse sweep rolls totals up the tree.
    interface Visit {
      outRow: GridRow<T> | null;
      parent: number;
      hasChildren: boolean;
      node: TreeAggNode | null;
      leaf: number;
    }
    const log: Visit[] = [];
    const walk = (start: GridRow<T>, startParentId: RowId | null) => {
      const stack: Array<{
        row: GridRow<T>;
        depth: number;
        parentId: RowId | null;
        visible: boolean;
        logParent: number;
      }> = [{ row: start, depth: 0, parentId: startParentId, visible: true, logParent: -1 }];
      while (stack.length > 0) {
        const { row, depth, parentId, visible, logParent } = stack.pop()!;
        if (visited.has(row)) continue;
        visited.add(row);

        const id = keyOf(row);
        const kids = (childrenMap.get(id) ?? []).filter((k) => !visited.has(k));
        const hasChildren = kids.length > 0;
        const isExpanded = (Object.hasOwn(expandedIds, id) ? expandedIds[id] : undefined) ?? openAt(depth);

        let outRow: GridRow<T> | null = null;
        if (visible) {
          outRow = { ...row, depth, parentId, hasChildren, isExpanded };
          out.push(outRow);
        }

        let logIndex = -1;
        if (aggregating) {
          logIndex = log.length;
          log.push({
            outRow,
            parent: logParent,
            hasChildren,
            node: hasChildren ? agg!.openNode() : null,
            leaf: hasChildren ? -1 : agg!.pushLeaf(row),
          });
        }

        if (hasChildren && (isExpanded || aggregating)) {
          for (let i = kids.length - 1; i >= 0; i--) {
            stack.push({
              row: kids[i],
              depth: depth + 1,
              parentId: row.id,
              visible: visible && isExpanded,
              logParent: logIndex,
            });
          }
        }
      }
    };

    for (const r of roots) walk(r, null);
    const rollUp = () => {
      for (let i = log.length - 1; i >= 0; i--) {
        const v = log[i];
        const up = v.parent >= 0 ? log[v.parent].node : null;
        if (v.node) {
          if (v.outRow) v.outRow.data = withAggregates(v.outRow.data, agg!.result(v.node));
          if (up) agg!.addNode(up, v.node);
        } else if (up) {
          agg!.addLeaf(up, v.leaf);
        }
      }
    };

    // Rows in a parentId cycle are unreachable from any root. Promote one member of each
    // cycle to a root so no row silently disappears.
    // Skipped when a collapsed ancestor legitimately hides descendants.
    const hidden = new Set<GridRow<T>>();
    const markHidden = (row: GridRow<T>) => {
      const stack = [row];
      while (stack.length > 0) {
        const r = stack.pop()!;
        for (const k of childrenMap.get(keyOf(r)) ?? []) {
          if (!hidden.has(k)) {
            hidden.add(k);
            stack.push(k);
          }
        }
      }
    };
    for (const r of out) {
      if (r.hasChildren && r.isExpanded === false) markHidden(r);
    }
    for (const row of rows) {
      if (visited.has(row) || hidden.has(row)) continue;
      // Walk up the parent chain until it repeats; the repeated node is on the cycle.
      const seen = new Set<GridRow<T>>();
      let cur = row;
      while (!seen.has(cur)) {
        seen.add(cur);
        const pk = parentKeyOf(cur);
        const next = pk === null ? undefined : byId.get(pk);
        if (!next) break;
        cur = next;
      }
      walk(cur, null);
    }

    if (aggregating) rollUp();
    return out;
  }

  return rows;
}

// ==================== DYNAMIC PIVOT TABLE ENGINE ====================

export interface PivotResult<T = Record<string, unknown>> {
  columns: ColumnDef<T>[];
  rows: GridRow<T>[];
}

const PIVOT_SEP = '\u0001';
const PIVOT_BLANK = '(Blank)';
const NUMERIC_TYPES: ReadonlySet<CellDataType> = new Set(['number', 'currency', 'percent', 'progress', 'rating']);
const pivotCollator = new Intl.Collator('en', { numeric: true, sensitivity: 'variant' });

/** Injective escape so generated keys cannot collide with the reserved `TOTAL` segment or with `::`. */
function escapePivotSegment(s: string): string {
  if (s === 'TOTAL') return '%54OTAL';
  return s.replace(/%/g, '%25').replace(/::/g, '%3A%3A');
}

function pivotValueDataType<T>(
  src: ColumnDef<T> | undefined,
  aggFunc: AggregationFnName
): { dataType: CellDataType; keepFormat: boolean } {
  if (aggFunc === 'count' || aggFunc === 'distinctCount' || aggFunc === 'variance') return { dataType: 'number', keepFormat: false };
  if (aggFunc === 'uniqueValues') return { dataType: 'text', keepFormat: false };
  const t = src?.dataType;
  if (aggFunc === 'sum' || aggFunc === 'avg') {
    return t && NUMERIC_TYPES.has(t) ? { dataType: t, keepFormat: true } : { dataType: 'number', keepFormat: false };
  }
  return { dataType: t ?? 'number', keepFormat: true };
}

interface PivotKeyInfo {
  id: string;
  parts: string[];
  /** Which parts are a missing value and not the text "(Blank)". */
  blanks: boolean[];
  /** English, used in column keys. Saved state depends on it. */
  label: string;
  /** What the header shows. Differs from `label` only when a blank is translated. */
  title: string;
  /** What the header shows for each part */
  titles: string[];
}

interface PivotPlan<T> {
  rgCols: Array<ColumnDef<T> | undefined>;
  pvCols: Array<ColumnDef<T> | undefined>;
  pivotKeys: PivotKeyInfo[];
  /** colKeys[pivotKeyIndex][valueColumnIndex] */
  colKeys: string[][];
  totalKeys: string[];
  columns: ColumnDef<T>[];
  /** The columns that total a group of pivot columns, for each group of `pivotKeys` */
  subtotals: Array<{ members: number[]; keys: string[]; level: number }>;
}

function pivotPartsOf<T>(
  row: GridRow<T>,
  cols: Array<ColumnDef<T> | undefined>
): { parts: string[]; blanks: boolean[]; id: string } {
  const parts = new Array<string>(cols.length);
  const blanks = new Array<boolean>(cols.length);
  let id = '';
  for (let i = 0; i < cols.length; i++) {
    const c = cols[i];
    const v = c ? getCellValue(row, c) : undefined;
    const blank = v === null || v === undefined;
    parts[i] = blank ? PIVOT_BLANK : plainText(v, c?.dataType === 'date');
    // A missing value and the text "(Blank)" share one pivot column, as they always have
    blanks[i] = parts[i] === PIVOT_BLANK;
    id += (i > 0 ? PIVOT_SEP : '') + parts[i];
  }
  return { parts, blanks, id };
}

const pivotCollators = new Map<string, Intl.Collator>();

/** Pivot headers sort in English unless the column has a locale. */
function pivotCollatorFor(locale: string | undefined): Intl.Collator {
  const key = locale ?? '';
  let c = pivotCollators.get(key);
  if (!c) {
    try {
      c = locale ? new Intl.Collator(locale, { numeric: true, sensitivity: 'variant' }) : pivotCollator;
    } catch {
      c = pivotCollator;
    }
    pivotCollators.set(key, c);
  }
  return c;
}

function comparePivotParts(a: PivotKeyInfo, b: PivotKeyInfo, locales: Array<string | undefined>, dir = 1): number {
  for (let i = 0; i < a.parts.length; i++) {
    if (a.blanks[i] !== b.blanks[i]) return a.blanks[i] ? 1 : -1;
    const c = pivotCollatorFor(locales[i]).compare(a.parts[i], b.parts[i]);
    if (c !== 0) return dir * c;
  }
  return 0;
}

function planPivot<T>(
  rows: GridRow<T>[],
  sourceColumns: ColumnDef<T>[],
  pivot: PivotConfig,
  labels?: EnterpriseLabels
): PivotPlan<T> {
  const colMap = new Map<ColumnKey, ColumnDef<T>>();
  for (const col of sourceColumns) colMap.set(col.key, col);
  const rgCols = pivot.rowGroupColumns.map((k) => colMap.get(k));
  const pvCols = pivot.pivotColumns.map((k) => colMap.get(k));
  const blankText = labels?.blank ?? PIVOT_BLANK;

  const keyMap = new Map<string, PivotKeyInfo>();
  if (pvCols.length === 0) {
    keyMap.set('All', { id: 'All', parts: ['All'], blanks: [false], label: 'All', title: labels?.all ?? 'All', titles: [labels?.all ?? 'All'] });
  } else {
    for (const row of rows) {
      const { parts, blanks, id } = pivotPartsOf(row, pvCols);
      if (!keyMap.has(id)) {
        const shown = parts.map((p, i) => (blanks[i] ? blankText : p));
        keyMap.set(id, { id, parts, blanks, label: parts.join(' / '), title: shown.join(' / '), titles: shown });
      }
    }
  }
  const pvLocales = pvCols.map((c) => c?.locale);
  const colDir = pivot.sortColumns === 'desc' ? -1 : 1;
  const pivotKeys = Array.from(keyMap.values()).sort((a, b) => comparePivotParts(a, b, pvLocales, colDir));

  const usedKeys = new Set<string>();
  const uniqueKey = (base: string): string => {
    let key = base;
    let n = 2;
    while (usedKeys.has(key)) key = `${base}#${n++}`;
    usedKeys.add(key);
    return key;
  };

  const columns: ColumnDef<T>[] = [];
  for (let i = 0; i < pivot.rowGroupColumns.length; i++) {
    const rgKey = pivot.rowGroupColumns[i];
    const srcCol = rgCols[i];
    columns.push({
      key: rgKey,
      title: srcCol?.title ?? rgKey,
      width: srcCol?.width ?? 160,
      pinned: 'left',
      sortable: true,
    });
    usedKeys.add(rgKey);
  }

  const colKeys: string[][] = [];
  const nParts = pvCols.length;
  const subtotalMode = pivot.columnSubtotals && nParts >= 2 ? pivot.columnSubtotals : null;
  const process = pivot.processColumn;
  // Gives the column to `processColumn`, then remembers what it totals for `getPivotRecords`
  const finish = (
    col: ColumnDef<T>,
    kind: 'value' | 'rowTotal' | 'subtotal',
    pivotValues: string[],
    vc: PivotConfig['valueColumns'][number],
    ids: string[] | null
  ): ColumnDef<T> => {
    let out = col;
    if (process) {
      const change = process({ column: col as ColumnDef, kind, pivotValues, valueColumn: vc.colKey, aggFunc: vc.aggFunc });
      if (change && typeof change === 'object') out = { ...col, ...(change as Partial<ColumnDef<T>>), key: col.key };
    }
    rememberPivotColumn(out, ids);
    return out;
  };
  const valueLabel = (vc: PivotConfig['valueColumns'][number]): string =>
    vc.label ?? colMap.get(vc.colKey)?.title ?? vc.colKey;
  const shape = (srcCol: ColumnDef<T> | undefined, vc: PivotConfig['valueColumns'][number]) => {
    const { dataType, keepFormat } = pivotValueDataType(srcCol, vc.aggFunc);
    return {
      dataType,
      currency: keepFormat ? srcCol?.currency : undefined,
      locale: srcCol?.locale,
      decimals: keepFormat ? srcCol?.decimals : vc.aggFunc === 'count' || vc.aggFunc === 'distinctCount' ? 0 : undefined,
    };
  };

  // Which pivot columns each subtotal covers, outer groups first
  const subtotals: PivotPlan<T>['subtotals'] = [];
  const startsAt = new Map<number, number[]>();
  const endsAt = new Map<number, number[]>();
  if (subtotalMode) {
    for (let k = 1; k < nParts; k++) {
      let from = 0;
      for (let i = 1; i <= pivotKeys.length; i++) {
        const same =
          i < pivotKeys.length &&
          pivotKeys[i].parts.slice(0, k).join(PIVOT_SEP) === pivotKeys[from].parts.slice(0, k).join(PIVOT_SEP);
        if (same) continue;
        const members: number[] = [];
        for (let j = from; j < i; j++) members.push(j);
        const idx = subtotals.push({ members, keys: [], level: k }) - 1;
        const at = subtotalMode === 'start' ? from : i - 1;
        const map = subtotalMode === 'start' ? startsAt : endsAt;
        // Outer groups start first and end last
        const list = map.get(at) ?? [];
        if (subtotalMode === 'start') list.push(idx);
        else list.unshift(idx);
        map.set(at, list);
        from = i;
      }
    }
  }
  const pushSubtotals = (list: number[] | undefined): void => {
    for (const idx of list ?? []) {
      const sub = subtotals[idx];
      const level = sub.level;
      const first = pivotKeys[sub.members[0]];
      const path = first.titles.slice(0, level);
      const labelPath = first.parts.slice(0, level).join(' / ');
      const ids = sub.members.map((j) => pivotKeys[j].id);
      pivot.valueColumns.forEach((vc) => {
        const srcCol = colMap.get(vc.colKey);
        const key = uniqueKey(`pivot::TOTAL::${escapePivotSegment(labelPath)}::${vc.colKey}::${vc.aggFunc}`);
        sub.keys.push(key);
        const name = labels?.total ? labels.total(path[level - 1]) : `Total ${path[level - 1]}`;
        columns.push(
          finish(
            {
              key,
              title: pivot.valueColumns.length === 1 ? name : `${name} (${valueLabel(vc)})`,
              groupHeader: path,
              ...shape(srcCol, vc),
              width: 130,
              align: 'right',
              sortable: true,
            },
            'subtotal',
            first.parts.slice(0, level),
            vc,
            ids
          )
        );
      });
    }
  };

  pivotKeys.forEach((pk, pi) => {
    if (subtotalMode === 'start') pushSubtotals(startsAt.get(pi));
    const keysForPivot: string[] = [];
    pivot.valueColumns.forEach((vc) => {
      const srcCol = colMap.get(vc.colKey);
      const key = uniqueKey(`pivot::${escapePivotSegment(pk.label)}::${vc.colKey}::${vc.aggFunc}`);
      keysForPivot.push(key);
      const shown = subtotalMode ? pk.titles[nParts - 1] : pk.title;
      const label = pivot.valueColumns.length === 1 ? shown : `${shown} (${valueLabel(vc)})`;
      columns.push(
        finish(
          {
            key,
            title: label,
            groupHeader: subtotalMode ? pk.titles.slice(0, nParts - 1) : pk.title,
            ...shape(srcCol, vc),
            width: 130,
            align: 'right',
            sortable: true,
          },
          'value',
          pk.parts,
          vc,
          [pk.id]
        )
      );
    });
    colKeys.push(keysForPivot);
    if (subtotalMode === 'end') pushSubtotals(endsAt.get(pi));
  });

  const totalKeys: string[] = [];
  if (pivot.showRowTotals) {
    for (const vc of pivot.valueColumns) {
      const srcCol = colMap.get(vc.colKey);
      const key = uniqueKey(`pivot::TOTAL::${vc.colKey}::${vc.aggFunc}`);
      totalKeys.push(key);
      columns.push(
        finish(
          {
            key,
            title: labels?.total ? labels.total(valueLabel(vc)) : `Total ${valueLabel(vc)}`,
            ...shape(srcCol, vc),
            width: 140,
            align: 'right',
            pinned: 'right',
            sortable: true,
          },
          'rowTotal',
          [],
          vc,
          null
        )
      );
    }
  }

  return { rgCols, pvCols, pivotKeys, colKeys, totalKeys, columns, subtotals };
}

function pivotIsActive(pivot: PivotConfig): boolean {
  return pivot.enabled && pivot.valueColumns.length > 0;
}

export function buildPivotTable<T = Record<string, unknown>>(
  rows: GridRow<T>[],
  sourceColumns: ColumnDef<T>[],
  pivot: PivotConfig,
  labels?: EnterpriseLabels,
  sortModel?: SortModelItem[]
): PivotResult<T> {
  if (!pivotIsActive(pivot)) {
    return { columns: sourceColumns, rows };
  }

  rows = filterPivotRows(rows, sourceColumns, pivot, computeAggregation as PivotAggregate);
  const plan = planPivot(rows, sourceColumns, pivot, labels);
  const { rgCols, pvCols, pivotKeys, colKeys, totalKeys, columns } = plan;
  const colMap = new Map<ColumnKey, ColumnDef<T>>();
  for (const col of sourceColumns) colMap.set(col.key, col);
  const valueSrc = pivot.valueColumns.map((vc) => colMap.get(vc.colKey));
  const pivotIndex = new Map<string, number>();
  pivotKeys.forEach((pk, i) => pivotIndex.set(pk.id, i));

  interface Bucket {
    groupVals: Record<string, unknown>;
    labelParts: string[];
    idParts: string[];
    items: GridRow<T>[];
    byPivot: Array<GridRow<T>[] | undefined>;
  }
  const buckets = new Map<string, Bucket>();
  const globalByPivot: Array<GridRow<T>[] | undefined> = new Array(pivotKeys.length);

  // Single pass over the input: O(rows), independent of the number of pivot columns.
  for (const row of rows) {
    const bucketParts: string[] = new Array(rgCols.length);
    const idParts: string[] = new Array(rgCols.length);
    const groupVals: Record<string, unknown> = {};
    let bucketId = '';
    for (let i = 0; i < rgCols.length; i++) {
      const c = rgCols[i];
      const v = c ? getCellValue(row, c) : undefined;
      const blank = v === null || v === undefined;
      bucketParts[i] = blank ? PIVOT_BLANK : plainText(v, c?.dataType === 'date');
      groupVals[pivot.rowGroupColumns[i]] = blank ? (labels?.blank ?? PIVOT_BLANK) : v instanceof Date ? bucketParts[i] : v;
      // Distinguish a real null from the literal string "(Blank)".
      idParts[i] = blank ? '\u0000' : bucketParts[i];
      bucketId += idParts[i] + PIVOT_SEP;
    }
    let bucket = buckets.get(bucketId);
    if (!bucket) {
      bucket = { groupVals, labelParts: bucketParts, idParts, items: [], byPivot: new Array(pivotKeys.length) };
      buckets.set(bucketId, bucket);
    }
    bucket.items.push(row);

    const pid = pvCols.length === 0 ? 'All' : pivotPartsOf(row, pvCols).id;
    const pi = pivotIndex.get(pid)!;
    (bucket.byPivot[pi] ??= []).push(row);
    (globalByPivot[pi] ??= []).push(row);
  }

  const fillCells = (
    target: Record<string, unknown>,
    byPivot: Array<GridRow<T>[] | undefined>,
    all: GridRow<T>[]
  ) => {
    for (let pi = 0; pi < pivotKeys.length; pi++) {
      const matching = byPivot[pi];
      for (let vi = 0; vi < pivot.valueColumns.length; vi++) {
        const vc = pivot.valueColumns[vi];
        const src = valueSrc[vi];
        if (!matching || matching.length === 0) {
          target[colKeys[pi][vi]] = null;
          continue;
        }
        const vals = src ? matching.map((r) => getCellValue(r, src)) : [];
        target[colKeys[pi][vi]] = computeAggregation(vc.aggFunc, vals, matching);
      }
    }
    if (pivot.showRowTotals) {
      for (let vi = 0; vi < pivot.valueColumns.length; vi++) {
        const vc = pivot.valueColumns[vi];
        const src = valueSrc[vi];
        const vals = src ? all.map((r) => getCellValue(r, src)) : [];
        target[totalKeys[vi]] = computeAggregation(vc.aggFunc, vals, all);
      }
    }
    for (const sub of plan.subtotals) {
      const merged: GridRow<T>[] = [];
      for (const j of sub.members) {
        const part = byPivot[j];
        if (part) for (const r of part) merged.push(r);
      }
      for (let vi = 0; vi < pivot.valueColumns.length; vi++) {
        const src = valueSrc[vi];
        target[sub.keys[vi]] =
          merged.length === 0
            ? null
            : computeAggregation(pivot.valueColumns[vi].aggFunc, src ? merged.map((r) => getCellValue(r, src)) : [], merged);
      }
    }
  };

  const flat: GridRow<T>[] = [];
  const leaves: OutlineLeaf<T>[] = [];
  const usedRowIds = new Set<string>();
  for (const bucket of buckets.values()) {
    const rowData: Record<string, unknown> = { ...bucket.groupVals };
    fillCells(rowData, bucket.byPivot, bucket.items);
    const idPart = bucket.labelParts.length === 0 ? 'all' : bucket.labelParts.map(escapePivotSegment).join('::');
    // A null and the literal "(Blank)" share a label but not a bucket, so suffix repeats.
    let rowId = `pivot-row::${idPart}`;
    if (usedRowIds.has(rowId)) {
      let n = 2;
      while (usedRowIds.has(`${rowId}#${n}`)) n++;
      rowId = `${rowId}#${n}`;
    }
    usedRowIds.add(rowId);
    const made: GridRow<T> = { id: rowId, data: rowData as T, kind: 'data' };
    rememberPivotRow(made, { items: bucket.items, byPivot: bucket.byPivot, index: pivotIndex });
    flat.push(made);
    leaves.push({ labels: bucket.labelParts, ids: bucket.idParts, groupVals: bucket.groupVals, items: bucket.items, byPivot: bucket.byPivot, row: made });
  }

  // A sort on a column the pivot made orders its rows. Sorts on the source columns were done on the records.
  const generated = new Set<string>();
  for (const c of columns) if (!pivot.rowGroupColumns.includes(c.key)) generated.add(c.key);
  const sorts = sortModel && sortModel.some((m) => generated.has(m.colKey)) ? sortModel : null;
  const order = (list: GridRow<T>[]): GridRow<T>[] => (sorts ? sortRows(list, columns, sorts) : list);

  const outRows: GridRow<T>[] =
    pivot.rowSubtotals && rgCols.length >= 2
      ? buildOutline(leaves, {
          rowGroupColumns: pivot.rowGroupColumns,
          position: pivot.rowSubtotals,
          fill: fillCells,
          escape: escapePivotSegment,
          isOpen: (key) => pivot.expandedRows?.[key] ?? pivot.defaultRowsExpanded ?? true,
          order,
          made: (row, items, byPivot) => rememberPivotRow(row, { items, byPivot, index: pivotIndex }),
          nPivot: pivotKeys.length,
        })
      : order(flat);

  if (pivot.showGrandTotal && outRows.length > 0) {
    const totalData: Record<string, unknown> = {};
    if (pivot.rowGroupColumns.length > 0) {
      totalData[pivot.rowGroupColumns[0]] = labels?.grandTotal ?? 'Grand Total';
    }
    fillCells(totalData, globalByPivot, rows);
    const grand: GridRow<T> = {
      id: 'pivot-grand-total',
      data: totalData as T,
      kind: 'group',
      groupKey: 'pivot-grand-total',
      groupValue: labels?.grandTotal ?? 'Grand Total',
    };
    rememberPivotRow(grand, { items: rows, byPivot: globalByPivot, index: pivotIndex });
    outRows.push(grand);
  }

  return { columns, rows: outRows };
}

// ==================== MASTER-DETAIL INTERLEAVING ====================

export function interleaveMasterDetailRows<T = Record<string, unknown>>(
  rows: GridRow<T>[],
  state: GridState<T>
): GridRow<T>[] {
  if (!state.masterDetail.enabled || state.expandedMasterRows.size === 0) {
    return rows;
  }

  const detailHeight = state.masterDetail.detailHeight ?? 220;
  const isRowMaster = state.masterDetail.isRowMaster;
  const getDetailHeight = state.masterDetail.getDetailHeight;
  const out: GridRow<T>[] = [];

  for (const row of rows) {
    out.push(row);
    const isDataRow = row.kind === undefined || row.kind === 'data';
    if (isDataRow && state.expandedMasterRows.has(row.id)) {
      if (!isRowMaster || isRowMaster(row)) {
        out.push({
          id: `detail::${String(row.id)}`,
          data: row.data,
          kind: 'detail',
          masterRowId: row.id,
          height: state.masterDetail.measuredHeights?.get(row.id) ?? getDetailHeight?.(row) ?? detailHeight,
        });
      }
    }
  }

  return out;
}

// ==================== CELL SPANNING RESOLVER ====================

export interface CellSpanInfo {
  colSpan: number;
  rowSpan: number;
  covered: boolean;
}

function toSpan(n: number): number {
  return Number.isFinite(n) ? Math.max(1, Math.floor(n)) : 1;
}

/**
 * Resolves colSpan/rowSpan callbacks into a `"row:col"` map.
 * Spans are clipped at the grid edges, never run across group/detail rows,
 * and never overlap a cell already covered by an earlier span.
 */
export function resolveCellSpans<T = Record<string, unknown>>(
  rows: GridRow<T>[],
  columns: ColumnDef<T>[]
): Map<string, CellSpanInfo> {
  const spans = new Map<string, CellSpanInfo>();
  const covered = new Set<string>();

  for (let r = 0; r < rows.length; r++) {
    const row = rows[r];
    for (let c = 0; c < columns.length; c++) {
      const key = `${r}:${c}`;
      if (covered.has(key)) {
        spans.set(key, { colSpan: 1, rowSpan: 1, covered: true });
        continue;
      }
      const col = columns[c];
      let cs = toSpan(col.colSpan ? col.colSpan(row, r) : 1);
      let rs = toSpan(col.rowSpan ? col.rowSpan(row, r) : 1);
      if (cs === 1 && rs === 1) continue;

      cs = Math.min(cs, columns.length - c);
      rs = Math.min(rs, rows.length - r);
      // Do not extend over structural rows or into cells another span already owns.
      for (let dc = 1; dc < cs; dc++) {
        if (covered.has(`${r}:${c + dc}`)) {
          cs = dc;
          break;
        }
      }
      for (let dr = 1; dr < rs; dr++) {
        const k = rows[r + dr].kind;
        let blocked = k === 'group' || k === 'detail';
        for (let dc = 0; dc < cs && !blocked; dc++) {
          if (covered.has(`${r + dr}:${c + dc}`)) blocked = true;
        }
        if (blocked) {
          rs = dr;
          break;
        }
      }

      if (cs > 1 || rs > 1) {
        spans.set(key, { colSpan: cs, rowSpan: rs, covered: false });
        for (let dr = 0; dr < rs; dr++) {
          for (let dc = 0; dc < cs; dc++) {
            if (dr === 0 && dc === 0) continue;
            covered.add(`${r + dr}:${c + dc}`);
          }
        }
      }
    }
  }

  return spans;
}

/**
 * Combined Enterprise Pipeline Hook for GridEngine.
 * Enables Pivot Tables, Tree Data, Multi-level Row Grouping, and Master-Detail seamlessly.
 */
export function createEnterprisePipelineHook<T = Record<string, unknown>>(options: { labels?: EnterpriseLabels } = {}): RowPipelineHook<T> & {
  /** Change the labels. The engine needs `invalidateCaches()` after this to show them. */
  setLabels(labels: EnterpriseLabels | undefined): void;
} {
  let labels = options.labels;
  let serverGrandMemo: { values: Record<string, unknown>; columns: ColumnDef<T>[]; at: TotalsPosition; row: GridRow<T> } | null = null;
  let grandMemo: { rows: GridRow<T>[]; columns: ColumnDef<T>[]; at: TotalsPosition; row: GridRow<T> } | null = null;
  // GridEngine resolves columns BEFORE rows, so pivot columns must be derived here
  // from the same filtered rows the row transform will see (not from a previous run).
  let memo: {
    rawRows: GridRow<T>[];
    columns: ColumnDef<T>[];
    filters: GridState<T>['filters'];
    compound: GridState<T>['compoundFilter'];
    search: string;
    options: GridState<T>['filterOptions'];
    filtered: GridRow<T>[];
  } | null = null;

  const filteredFor = (state: GridState<T>): GridRow<T>[] => {
    if (
      memo &&
      memo.rawRows === state.rawRows &&
      memo.columns === state.columns &&
      memo.filters === state.filters &&
      memo.compound === state.compoundFilter &&
      memo.search === state.quickSearch &&
      memo.options === state.filterOptions
    ) {
      return memo.filtered;
    }
    const filtered = filterRows(state.rawRows, state.columns, state.filters, state.compoundFilter, state.quickSearch, undefined, state.filterOptions);
    memo = {
      rawRows: state.rawRows,
      columns: state.columns,
      filters: state.filters,
      compound: state.compoundFilter,
      search: state.quickSearch,
      options: state.filterOptions,
      filtered,
    };
    return filtered;
  };

  return {
    setLabels(next) {
      labels = next;
      grandMemo = null;
    },
    transformRows(rows, state) {
      if (pivotIsActive(state.pivot)) {
        return buildPivotTable(rows, state.columns, state.pivot, labels, state.sortModel).rows;
      }

      let next = rows;
      if (state.treeData.enabled) {
        next = buildTreeRows(next, state.treeData, state.columns);
      } else if (state.grouping.columns.length > 0) {
        next = buildGroupedRows(next, state.columns, state.grouping, labels, { totals: state.totals?.groupTotals });
      }

      if (state.masterDetail.enabled) {
        next = interleaveMasterDetailRows(next, state);
      }

      return next;
    },
    grandTotal(rows, state) {
      const at = state.totals?.grandTotal;
      if (!at || pivotIsActive(state.pivot) || state.treeData.enabled) return null;
      // Group expansion, paging and edits to unrelated state do not change the rows, so keep the answer
      if (grandMemo && grandMemo.rows === rows && grandMemo.columns === state.columns && grandMemo.at === at) return grandMemo.row;
      const data: Record<string, unknown> = {};
      for (const col of state.columns) {
        if (col.aggFunc === undefined) continue;
        const vals = new Array<unknown>(rows.length);
        for (let i = 0; i < rows.length; i++) vals[i] = getCellValue(rows[i], col);
        data[col.field ?? col.key] = computeAggregation(col.aggFunc, vals, rows);
      }
      const row: GridRow<T> = {
        id: 'total::grand',
        data: data as T,
        kind: at === 'top' ? 'pinned-top' : 'pinned-bottom',
        total: 'grand',
        groupValue: labels?.grandTotal ?? 'Grand Total',
      };
      grandMemo = { rows, columns: state.columns, at, row };
      return row;
    },
    serverGrandTotal(values, state) {
      const at = state.totals?.grandTotal;
      if (!at) return null;
      if (serverGrandMemo && serverGrandMemo.values === values && serverGrandMemo.columns === state.columns && serverGrandMemo.at === at) return serverGrandMemo.row;
      const data: Record<string, unknown> = {};
      for (const col of state.columns) if (col.key in values) data[col.field ?? col.key] = values[col.key];
      const row: GridRow<T> = {
        id: 'total::grand',
        data: data as T,
        kind: at === 'top' ? 'pinned-top' : 'pinned-bottom',
        total: 'grand',
        groupValue: labels?.grandTotal ?? 'Grand Total',
      };
      serverGrandMemo = { values, columns: state.columns, at, row };
      return row;
    },
    transformColumns(columns, state) {
      if (!pivotIsActive(state.pivot)) return columns;
      const source = filterPivotRows(filteredFor(state), state.columns, state.pivot, computeAggregation as PivotAggregate);
      return planPivot(source, state.columns, state.pivot, labels).columns;
    },
  };
}

// ==================== SERVER-SIDE ROW MODEL (SSRM) ====================

interface CachedBlock<T> {
  blockIndex: number;
  rows: GridRow<T>[];
  /** Monotonic access counter (Date.now() ties made eviction order wrong). */
  lastAccessed: number;
  /** When the response arrived, for `cacheTtl`. */
  loadedAt: number;
}

/**
 * Server-Side Row Model (SSRM) with LRU block caching, in-flight request
 * deduplication, and automatic cache invalidation on sort/filter/search change.
 *
 * `ensureRangeLoaded(startRow, endRow)` treats both ends as inclusive row indexes
 * (the last visible row), and loads every block that overlaps them.
 * Responses that arrive after `invalidate()` or a query change are discarded.
 * A rejected request leaves the cache untouched and can simply be retried.
 */
export class ServerSideRowModel<T = Record<string, unknown>> {
  private blockSize: number;
  private maxCachedBlocks: number;
  private cache = new Map<number, CachedBlock<T>>();
  /** With `paging: 'cursor'`: the cursor that asks for each page, by page. Page 0 has none. */
  private cursors = new Map<number, unknown>();
  /** True once a response has said how many rows there are, for the query now in use. */
  private sized = false;
  private inflight = new Map<number, Promise<void>>();
  private totalRows = 0;
  /** True when the server gave no total and more rows follow the ones known. */
  private more = false;
  private querySignature = '';
  private listeners = new Set<() => void>();
  private epoch = 0;
  private tick = 0;
  /** Cached blocks whose rows are out of date. They stay on screen until refetched. */
  private stale = new Set<number>();
  /** Blocks marked stale while a request for them was in flight. */
  private staleInFlight = new Set<number>();
  /** Blocks of the query before the last one, shown until the new rows are in. Only with `keepPreviousRows`. */
  private previous: Map<number, CachedBlock<T>> | null = null;
  /** Blocks of the new query that have to arrive before `previous` is dropped. */
  private awaiting: Set<number> | null = null;
  /** The grand totals the server last gave for the query now in use. */
  private grandTotal: Record<ColumnKey, unknown> | null = null;
  /** Set by a refresh: blocks are fetched without asking the data source's cache, until the query changes. */
  private skipCache = false;
  /** Lazy groups, used when the query has group columns. Each group has its own block cache. */
  public readonly groups: ServerGroupTree<T>;

  constructor(
    private dataSource: ServerDataSource<T>,
    private keyOptions: {
      getRowId?: (data: T, index: number) => RowId;
      strictRowKeys?: boolean;
      /** The data field a column reads, for the cells of group rows. */
      fieldFor?: (colKey: ColumnKey) => string;
      /** Lets the engine lay edits that are still waiting for the server over rows as they load. */
      decorate?: (row: GridRow<T>) => GridRow<T>;
    } = {}
  ) {
    const bs = dataSource.blockSize ?? 100;
    const mc = dataSource.maxCachedBlocks ?? 20;
    this.blockSize = Number.isFinite(bs) && bs >= 1 ? Math.floor(bs) : 100;
    this.maxCachedBlocks = Number.isFinite(mc) && mc >= 1 ? Math.floor(mc) : 20;
    this.groups = new ServerGroupTree<T>(
      dataSource,
      this.blockSize,
      this.maxCachedBlocks,
      (records, blockStart) => this.normalizeBlock(records, blockStart),
      keyOptions.fieldFor
    );
    this.groups.subscribe(() => this.notify());
  }

  public subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify(): void {
    for (const l of Array.from(this.listeners)) l();
  }

  /** Rows known so far. The real total, unless `hasMoreRows()` says more follow. */
  public getTotalRows(): number {
    return this.totalRows;
  }

  /** True when the server gave no total and more rows follow the known ones. */
  public hasMoreRows(): boolean {
    return this.more;
  }

  /** A cached row by key, in a flat block or a group level. */
  public findRow(rowId: RowId): GridRow<T> | undefined {
    return this.locate(rowId)?.row ?? this.groups.findRow(rowId);
  }

  /** Replace a cached row, found by key, with what `fn` returns. False when no block holds it. */
  public mapRow(rowId: RowId, fn: (row: GridRow<T>) => GridRow<T>): boolean {
    const found = this.locate(rowId);
    if (!found) return this.groups.mapRow(rowId, fn);
    found.block.rows[found.at] = fn(found.row);
    this.notify();
    return true;
  }

  /** Where each cached row is, by key. Built when first asked for, and checked when read, so a block that has gone is never used. */
  private places: Map<RowId, { block: number; at: number }> | null = null;

  private locate(rowId: RowId): { block: { rows: GridRow<T>[] }; at: number; row: GridRow<T> } | null {
    if (!this.places) {
      this.places = new Map();
      for (const [b, block] of this.cache) {
        block.rows.forEach((r, at) => {
          if (!this.places!.has(r.id)) this.places!.set(r.id, { block: b, at });
        });
      }
    }
    const place = this.places.get(rowId);
    const block = place && this.cache.get(place.block);
    const row = block?.rows[place!.at];
    return block && row && row.id === rowId ? { block, at: place!.at, row } : null;
  }

  public getBlockSize(): number {
    return this.blockSize;
  }

  /** Change the rows in a block, for pages. Everything cached is dropped. Does not notify: the caller recomputes. */
  public resize(blockSize: number): void {
    const next = Number.isFinite(blockSize) && blockSize >= 1 ? Math.floor(blockSize) : this.blockSize;
    if (next === this.blockSize) return;
    this.blockSize = next;
    // Rows of the old size cannot stand in for rows of the new
    this.cache.clear();
    this.previous = null;
    this.reset();
  }

  /** True once a response has said how many rows there are, for the query now in use. */
  public isSized(): boolean {
    return this.sized;
  }

  /** With cursor paging: the last page that can be asked for, which is the next after the last seen. */
  public lastReachableBlock(): number {
    let last = 0;
    for (const b of this.cursors.keys()) if (b > last) last = b;
    return last;
  }

  public getCachedBlockCount(): number {
    return this.cache.size + this.groups.getCachedBlockCount();
  }

  public getRow(index: number): GridRow<T> | null {
    if (!Number.isInteger(index) || index < 0) return null;
    const block = this.cache.get(Math.floor(index / this.blockSize));
    if (!block) return null;
    block.lastAccessed = ++this.tick;
    return block.rows[index % this.blockSize] ?? null;
  }

  private reset(): void {
    this.epoch++;
    if (this.dataSource.keepPreviousRows) {
      // Rows of a query that has not finished loading are not worth showing in place of older, fuller ones
      if (this.cache.size > 0 && (this.awaiting === null || this.awaiting.size === 0)) this.previous = new Map(this.cache);
    } else {
      this.previous = null;
    }
    this.awaiting = null;
    this.cursors.clear();
    this.sized = false;
    this.cache.clear();
    this.places = null;
    this.inflight.clear();
    this.stale.clear();
    this.staleInFlight.clear();
    this.more = false;
    this.groups.reset();
  }

  /** True while rows of the last query stand in for rows of the new one that have not arrived. */
  public isShowingPrevious(): boolean {
    return this.previous !== null;
  }

  /** A row of the last query, by index. Null once the new rows are in, or when it was not loaded. */
  public getPreviousRow(index: number): GridRow<T> | null {
    if (!this.previous || !Number.isInteger(index) || index < 0) return null;
    return this.previous.get(Math.floor(index / this.blockSize))?.rows[index % this.blockSize] ?? null;
  }

  /** Indexes of the blocks `getPreviousRow` can answer for. */
  public getPreviousBlocks(): number[] {
    return this.previous ? [...this.previous.keys()] : [];
  }

  /** Set the query the rows are for. A change drops the cache, keeping its rows on show when asked. */
  public setQuery(query: Omit<ServerBlockRequest, 'startRow' | 'endRow'>): void {
    const sig = querySignature(query);
    if (sig === this.querySignature) return;
    this.querySignature = sig;
    this.skipCache = false;
    // Totals of the last query would be wrong for the new one. With old rows on show they stay with them.
    if (!this.dataSource.keepPreviousRows) this.grandTotal = null;
    this.reset();
  }

  /** The grand totals the server gave for the current query, flat or grouped, by column key. */
  public getGrandTotal(): Record<ColumnKey, unknown> | null {
    return this.groups.getGrandTotal() ?? this.grandTotal;
  }

  /** True when the block was marked stale, or has outlived `cacheTtl`. */
  public isBlockStale(blockIndex: number): boolean {
    if (this.stale.has(blockIndex)) return true;
    const ttl = this.dataSource.cacheTtl;
    const block = this.cache.get(blockIndex);
    if (block && typeof ttl === 'number' && ttl >= 0 && Date.now() - block.loadedAt > ttl) {
      this.stale.add(blockIndex);
      return true;
    }
    return false;
  }

  public getStaleBlockCount(): number {
    return this.stale.size + this.groups.getStaleBlockCount();
  }

  /**
   * Mark cached blocks stale, all of them when `blocks` is omitted. Their rows stay in
   * the cache and keep showing until `ensureRangeLoaded` next covers the block and the
   * new response arrives. A block that is in flight is marked too, so a response that was
   * requested before the change is shown but still counts as stale.
   */
  public markStale(blocks?: number[]): void {
    if (!blocks) this.groups.markStale();
    const targets = blocks ?? [...this.cache.keys(), ...this.inflight.keys()];
    for (const b of targets) {
      if (this.cache.has(b)) this.stale.add(b);
      if (this.inflight.has(b)) this.staleInFlight.add(b);
    }
  }

  /** Mark the blocks being fetched now, so they are fetched again once shown. */
  public markInFlightStale(): void {
    for (const b of this.inflight.keys()) this.staleInFlight.add(b);
  }

  /**
   * Replace the data of a cached row, found by key. `patch` is merged into the row's data.
   * Returns false when no cached block holds the row. Notifies listeners on success.
   */
  public updateRow(rowId: RowId, patch: Partial<T>): boolean {
    const found = this.locate(rowId);
    if (!found) return this.groups.updateRow(rowId, patch);
    found.block.rows[found.at] = { ...found.row, data: { ...found.row.data, ...patch } };
    this.notify();
    return true;
  }

  /** Set the total row count. Blocks that start past the new total are dropped. */
  public setTotalRows(total: number): void {
    if (!Number.isFinite(total) || total < 0) return;
    const next = Math.floor(total);
    if (next === this.totalRows && !this.more) return;
    this.totalRows = next;
    this.more = false;
    for (const k of Array.from(this.cache.keys())) {
      if (k * this.blockSize >= next) {
        this.cache.delete(k);
        this.places = null;
        this.stale.delete(k);
      }
    }
    this.notify();
  }

  public invalidate(): void {
    this.skipCache = true;
    this.groups.bypassCache();
    this.reset();
    this.notify();
  }

  public async ensureRangeLoaded(
    startRow: number,
    endRow: number,
    query: Omit<ServerBlockRequest, 'startRow' | 'endRow'>
  ): Promise<void> {
    if (!Number.isFinite(startRow) || !Number.isFinite(endRow)) return;
    this.setQuery(query);

    const first = this.previous !== null && this.awaiting === null;
    if (first) this.awaiting = new Set();
    const lo = Math.min(startRow, endRow);
    const hi = Math.max(startRow, endRow);
    const firstBlock = Math.max(0, Math.floor(lo / this.blockSize));
    const lastBlock = Math.max(firstBlock, Math.floor(hi / this.blockSize));

    const promises: Promise<void>[] = [];
    for (let b = firstBlock; b <= lastBlock; b++) {
      const cached = this.cache.get(b);
      const pending = this.inflight.get(b);
      if (cached) {
        cached.lastAccessed = ++this.tick;
        // A stale block is refetched, with its old rows kept until the new ones arrive
        if (!this.isBlockStale(b)) continue;
      }
      if (pending) {
        if (first) this.awaiting!.add(b);
        promises.push(pending);
        continue;
      }
      this.staleInFlight.delete(b);
      if (first) this.awaiting!.add(b);
      const cursorMode = this.dataSource.paging === 'cursor';
      // A page can only be asked for with the cursor the page before gave
      if (cursorMode && b > 0 && !this.cursors.has(b)) continue;

      const epoch = this.epoch;
      const blockStart = b * this.blockSize;
      const blockEnd = blockStart + this.blockSize;
      const load = (async () => {
        const res: ServerBlockResponse<T> = await fetchBlock(
          this.dataSource,
          {
            ...query,
            startRow: blockStart,
            endRow: blockEnd,
            ...(this.dataSource.paging ? { page: b, pageSize: this.blockSize } : {}),
            ...(cursorMode && b > 0 ? { cursor: this.cursors.get(b) } : {}),
          },
          Boolean(cached) || this.skipCache
        );
        if (epoch !== this.epoch) return; // stale: invalidated or query changed while in flight
        if (res.grandTotal) this.grandTotal = res.grandTotal;
        const hasNext = cursorMode && res.nextCursor !== undefined && res.nextCursor !== null;
        if (cursorMode) this.takeCursor(b, hasNext ? res.nextCursor : undefined);
        this.sized = true;
        const normalized = this.normalizeBlock(res.rows, blockStart);
        ({ total: this.totalRows, more: this.more } = resolveLevelSize(hasNext && res.hasMore === undefined ? { ...res, hasMore: true } : res, blockStart, res.rows.length, this.blockSize, {
          total: this.totalRows,
          more: this.more,
        }));
        this.cache.set(b, { blockIndex: b, rows: normalized, lastAccessed: ++this.tick, loadedAt: Date.now() });
        this.places = null;
        if (this.awaiting) {
          this.awaiting.delete(b);
          if (this.awaiting.size === 0) this.previous = null;
        }
        if (this.staleInFlight.delete(b)) this.stale.add(b);
        else this.stale.delete(b);
        for (const k of Array.from(this.cache.keys())) {
          if (k * this.blockSize >= this.totalRows) {
            this.cache.delete(k);
            this.places = null;
            this.stale.delete(k);
          }
        }
        this.evictLRU();
        this.notify();
      })();
      // A failed first load must not leave the old rows on show for good: the retry counts as the first
      load.catch(() => {
        if (epoch === this.epoch) this.awaiting = null;
      });
      const p: Promise<void> = load.finally(() => {
        if (this.inflight.get(b) === p) {
          this.inflight.delete(b);
          this.staleInFlight.delete(b);
        }
      });
      this.inflight.set(b, p);
      promises.push(p);
    }

    await Promise.all(promises);
  }

  /**
   * Note the cursor for the page after block `b`. If the page after was reached with another
   * cursor, the pages beyond it are from a chain that no longer holds, so they go.
   */
  private takeCursor(b: number, next: unknown): void {
    if (next === undefined) {
      for (const k of [...this.cursors.keys()]) if (k > b) this.cursors.delete(k);
      return;
    }
    if (this.cursors.has(b + 1) && querySignature(this.cursors.get(b + 1)) !== querySignature(next)) {
      for (const k of [...this.cursors.keys()]) if (k > b) this.cursors.delete(k);
      for (const k of [...this.cache.keys()]) if (k > b) this.cache.delete(k);
      this.places = null;
    }
    this.cursors.set(b + 1, next);
  }

  /** Wrap a block of records as rows. Keys come from `getRowId`, then `id`, then `ssrm-N`. */
  private normalizeBlock(records: T[], blockStart: number): GridRow<T>[] {
    const { getRowId, strictRowKeys } = this.keyOptions;
    const seen = strictRowKeys ? new Set<RowId>() : null;
    return records.map((data, i) => {
      const index = blockStart + i;
      const key = getRowId ? getRowId(data, index) : (data as Record<string, unknown>).id as RowId | undefined;
      if (strictRowKeys && (key === undefined || key === null || key === '')) {
        throw new RowKeyError(
          'missing-key',
          `Server row ${index} has no key. Strict row keys are on, so set getRowId or send an id field.`,
          undefined,
          index
        );
      }
      const id: RowId = key ?? `ssrm-${index}`;
      if (seen) {
        if (seen.has(id)) {
          throw new RowKeyError(
            'duplicate-key',
            `Server row ${index} repeats the key ${String(id)} within one block.`,
            id,
            index
          );
        }
        seen.add(id);
      }
      const row: GridRow<T> = { id, data, kind: 'data' };
      return this.keyOptions.decorate ? this.keyOptions.decorate(row) : row;
    });
  }

  private evictLRU(): void {
    while (this.cache.size > this.maxCachedBlocks) {
      let oldestKey: number | null = null;
      let oldest = Infinity;
      for (const [k, v] of this.cache) {
        if (v.lastAccessed < oldest) {
          oldest = v.lastAccessed;
          oldestKey = k;
        }
      }
      if (oldestKey === null) break;
      this.cache.delete(oldestKey);
      this.places = null;
      this.stale.delete(oldestKey);
    }
  }
}

// ==================== AUDIT & AI GOVERNANCE ENGINE ====================

export interface GovernedProposal {
  id: string;
  actorLabel: string;
  summary: string;
  changes: Array<{ rowId: RowId; colKey: ColumnKey; before: unknown; after: unknown }>;
  status: 'pending' | 'approved' | 'rejected' | 'rolled-back';
  createdAt: number;
}

type ProposalChange = GovernedProposal['changes'][number];

function cloneChanges(changes: ProposalChange[]): ProposalChange[] {
  return changes.map((c) => ({ ...c }));
}

function cloneEntry(e: AuditEntry): AuditEntry {
  return { ...e, changes: cloneChanges(e.changes) };
}

function cloneProposal(p: GovernedProposal): GovernedProposal {
  return { ...p, changes: cloneChanges(p.changes) };
}

/**
 * Audit Trail & Governed AI Mutation Manager.
 * Records every user/AI/system change and supports human-in-the-loop
 * dry-run proposals, approval, rejection, and one-click rollback.
 * Everything handed out (log entries, proposals) is a copy, so callers cannot
 * rewrite history by mutating what they receive.
 */
export class AuditGovernanceManager {
  private log: AuditEntry[] = [];
  private proposals = new Map<string, GovernedProposal>();
  private seq = 0;

  private nextId(prefix: string): string {
    return `${prefix}-${Date.now()}-${++this.seq}-${Math.random().toString(36).slice(2, 7)}`;
  }

  public record(entry: Omit<AuditEntry, 'id' | 'timestamp'>): AuditEntry {
    const full: AuditEntry = {
      ...entry,
      changes: cloneChanges(entry.changes ?? []),
      id: this.nextId('audit'),
      timestamp: Date.now(),
    };
    this.log.push(full);
    return cloneEntry(full);
  }

  public getLog(): AuditEntry[] {
    return this.log.map(cloneEntry);
  }

  /**
   * Point every logged change and every proposal at a new row key, so rollback and
   * approval still find the row after `GridEngine.replaceRowId`. Returns how many
   * changes were rewritten.
   */
  public replaceRowId(oldId: RowId, newId: RowId): number {
    let count = 0;
    const swap = (changes: ProposalChange[]) => {
      for (const c of changes) {
        if (c.rowId === oldId) {
          c.rowId = newId;
          count++;
        }
      }
    };
    for (const entry of this.log) swap(entry.changes);
    for (const prop of this.proposals.values()) swap(prop.changes);
    return count;
  }

  public createAIProposal(
    actorLabel: string,
    summary: string,
    changes: GovernedProposal['changes']
  ): GovernedProposal {
    const proposal: GovernedProposal = {
      id: this.nextId('prop'),
      actorLabel,
      summary,
      changes: cloneChanges(changes),
      status: 'pending',
      createdAt: Date.now(),
    };
    this.proposals.set(proposal.id, proposal);
    this.record({
      actor: 'ai',
      actorLabel,
      action: 'ai-proposal',
      summary,
      changes: proposal.changes,
      approved: false,
    });
    return cloneProposal(proposal);
  }

  public getProposals(): GovernedProposal[] {
    return Array.from(this.proposals.values()).map(cloneProposal);
  }

  /** Applies changes in order. If one throws, already-applied ones are undone and the error is rethrown. */
  private applyAll(
    changes: ProposalChange[],
    pick: 'after' | 'before',
    applyChange: (rowId: RowId, colKey: ColumnKey, value: unknown) => void
  ): void {
    const other = pick === 'after' ? 'before' : 'after';
    const done: ProposalChange[] = [];
    try {
      for (const ch of changes) {
        applyChange(ch.rowId, ch.colKey, ch[pick]);
        done.push(ch);
      }
    } catch (err) {
      for (let i = done.length - 1; i >= 0; i--) {
        try {
          applyChange(done[i].rowId, done[i].colKey, done[i][other]);
        } catch {
          // best effort revert
        }
      }
      throw err;
    }
  }

  public approveProposal(
    proposalId: string,
    applyChange: (rowId: RowId, colKey: ColumnKey, value: unknown) => void
  ): boolean {
    const prop = this.proposals.get(proposalId);
    if (!prop || prop.status !== 'pending') return false;

    this.applyAll(prop.changes, 'after', applyChange);
    prop.status = 'approved';
    this.record({
      actor: 'user',
      actorLabel: `Approved ${prop.actorLabel}`,
      action: 'ai-approved',
      summary: `Approved: ${prop.summary}`,
      changes: prop.changes,
      approved: true,
    });
    return true;
  }

  /** Rejects a pending proposal without applying anything. */
  public rejectProposal(proposalId: string): boolean {
    const prop = this.proposals.get(proposalId);
    if (!prop || prop.status !== 'pending') return false;
    prop.status = 'rejected';
    this.record({
      actor: 'user',
      actorLabel: `Rejected ${prop.actorLabel}`,
      action: 'ai-rejected',
      summary: `Rejected: ${prop.summary}`,
      changes: prop.changes,
      approved: false,
    });
    return true;
  }

  public rollbackProposal(
    proposalId: string,
    applyChange: (rowId: RowId, colKey: ColumnKey, value: unknown) => void
  ): boolean {
    const prop = this.proposals.get(proposalId);
    if (!prop || prop.status !== 'approved') return false;

    // Reverse order so several edits to the same cell restore the original value.
    this.applyAll(prop.changes.slice().reverse(), 'before', applyChange);
    prop.status = 'rolled-back';
    this.record({
      actor: 'user',
      actorLabel: `Rolled back ${prop.actorLabel}`,
      action: 'ai-rolled-back',
      summary: `Rolled back: ${prop.summary}`,
      changes: prop.changes,
      rolledBack: true,
    });
    return true;
  }
}
