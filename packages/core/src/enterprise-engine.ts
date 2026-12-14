import { createTreeOps } from './tree-lazy.js';
import { plainText } from './dates.js';
import { getCellValue, type RowPredicate } from './data-pipeline.js';
import { applyFilters, compileColumnFilter } from './filter-apply.js';
import { sortRows } from './sort-rows.js';
import {
  type PivotAggregate,
  buildOutline,
  filterPivotRows,
  type PivotFilterCache,
  rememberPivotColumn,
  rememberPivotRow,
  type OutlineLeaf,
} from './pivot-view.js';
import { warnOnce } from './internal/dev.js';
import { withPivotDateColumns } from './pivot-dates.js';
import { applyHeatMap, effectiveRowSubtotals, layoutColumns, layoutRows } from './pivot-extras.js';
import type { RowPipelineHook } from './grid-engine.js';
import { RowKeyError } from './types.js';
import { groupByValue } from './group-by.js';
import { maskText } from './cell-content.js';
import { percentOfWhole } from './percent-totals.js';
import { computeAggregation } from './aggregation.js';
import { extremeDate, isBlank, toAggNumber } from './aggregation-helpers.js';
import { ServerGroupTree } from './server-groups.js';
import { querySignature } from './server-total.js';
import { fetchBlock, nextCacheGeneration, resolveLevelSize } from './server-blocks.js';
import { relativeFilterDay } from './relative-day.js';
import { getNestedChildren } from './internal/tree-helpers.js';
import { filterWithWorker, sortWithExtras } from './internal/search-rank.js';
import { groupInWorker } from './internal/worker-sort.js';
import type { GroupNode, GroupPlan } from './internal/worker-group.js';
import { expandTreeFilterMatches } from './internal/tree-filter.js';
import type {
  AggregationFnName,
  CellDataType,
  ColumnDef,
  ColumnKey,
  GridRow,
  GridState,
  GroupingState,
  GroupOrderEntry,
  PivotConfig,
  RowId,
  SortModelItem,
  ServerBlockRequest,
  ServerBlockResponse,
  ServerPivotColumn,
  ServerViewportPush,
  ServerDataSource,
  TotalsPosition,
  TreeDataConfig,
} from './types.js';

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
  /** The title of the one row label column of a compact pivot. Default `Row Labels`. */
  rowLabels?: string;
}

// ==================== MULTI-LEVEL ROW GROUPING ====================

const BLANK_BUCKET = Symbol('blank');

export function buildGroupedRows<T = Record<string, unknown>>(
  rows: GridRow<T>[],
  columns: ColumnDef<T>[],
  grouping: GroupingState,
  labels?: EnterpriseLabels,
  options: { totals?: TotalsPosition | null; plan?: { rows: GridRow<T>[]; plan: GroupPlan } } = {}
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

  const aggregatesOfItems = (items: GridRow<T>[]): Record<string, unknown> => {
    const data: Record<string, unknown> = {};
    for (const aggCol of aggCols) {
      const vals = new Array<unknown>(items.length);
      for (let i = 0; i < items.length; i++) vals[i] = getCellValue(items[i], aggCol);
      data[aggCol.field ?? aggCol.key] = computeAggregation(aggCol.aggFunc!, vals, items);
    }
    return data;
  };
  const tests = (grouping.groupFilter ?? []).filter((g) => colMap.has(g.colKey));
  const fn = grouping.groupFilterFn;
  const compiled = new Map<string, RowPredicate<T>>();
  const passes =
    tests.length > 0 || fn
      ? (e: { bucketId: string | symbol; bucket: { value: unknown; items: GridRow<T>[] }; summary?: Record<string, unknown> }, depth: number): boolean => {
          const items = e.bucket.items;
          for (const g of tests) {
            if (g.level !== undefined && g.level !== depth) continue;
            const col = colMap.get(g.colKey)!;
            let v: unknown;
            if (g.aggFunc !== undefined && g.aggFunc !== col.aggFunc) {
              v = computeAggregation(g.aggFunc as never, items.map((r) => getCellValue(r, col)), items);
            } else {
              e.summary ??= aggregatesOfItems(items);
              v = e.summary[col.field ?? col.key];
            }
            const type = typeof v === 'number' || typeof v === 'bigint' ? 'number' : v instanceof Date ? 'date' : 'text';
            const id = `${tests.indexOf(g)}:${type}`;
            let test = compiled.get(id);
            if (!test) {
              const probe = { key: g.colKey, field: 'v', title: '', dataType: type } as ColumnDef<T>;
              test = compileColumnFilter(g, probe);
              compiled.set(id, test);
            }
            if (!test({ id: 'group', data: { v } as T })) return false;
          }
          if (fn) {
            e.summary ??= aggregatesOfItems(items);
            const blank = e.bucketId === BLANK_BUCKET;
            return fn({
              column: groupCols[depth].key,
              label: blank ? '(Blank)' : (e.bucketId as string),
              value: blank ? null : e.bucket.value,
              count: items.length,
              depth,
              aggregates: e.summary,
            });
          }
          return true;
        }
      : null;

  const buildLevel = (
    levelRows: GridRow<T>[],
    depth: number,
    parentGroupKey: string,
    out: GridRow<T>[],
    parentAgg: Record<string, unknown> = rootAgg,
    nodes?: GroupNode[]
  ): void => {
    const groupCol = groupCols[depth];
    type Bucket = { value: unknown; items: GridRow<T>[]; node?: GroupNode };
    const buckets = new Map<string | symbol, Bucket>();
    // A plan from a worker has the groups of this level, with their rows and aggregates
    if (nodes) for (const n of nodes) buckets.set(n.id ?? BLANK_BUCKET, { value: n.value, items: options.plan!.rows.slice(n.start, n.end), node: n });
    else for (const row of levelRows) {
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
    const aggregatesOf = aggregatesOfItems;
    type Entry = { bucketId: string | symbol; bucket: Bucket; summary?: Record<string, unknown> };
    let entries: Entry[] = Array.from(buckets, ([bucketId, bucket]) => ({ bucketId, bucket, summary: bucket.node?.summary }));
    // Rows with no value here stop at this level, after the groups
    const unbalanced: GridRow<T>[] = [];
    if (grouping.allowUnbalancedGroups && buckets.has(BLANK_BUCKET)) {
      unbalanced.push(...buckets.get(BLANK_BUCKET)!.items);
      entries = entries.filter((e) => e.bucketId !== BLANK_BUCKET);
    }
    if (passes) entries = entries.filter((e) => passes(e, depth));
    const manual = grouping.groupOrder?.[groupCol.key];
    const compare = grouping.groupComparator;
    if (manual || compare) {
      const labelOf = (e: Entry): string => (e.bucketId === BLANK_BUCKET ? '(Blank)' : (e.bucketId as string));
      const rank = new Map<string, number>();
      manual?.forEach((l, i) => {
        if (!rank.has(l)) rank.set(l, i);
      });
      const asEntry = (e: Entry): GroupOrderEntry => {
        e.summary ??= aggregatesOf(e.bucket.items);
        return {
          column: groupCol.key,
          label: labelOf(e),
          value: e.bucketId === BLANK_BUCKET ? null : e.bucket.value,
          count: e.bucket.items.length,
          depth,
          aggregates: e.summary,
        };
      };
      // Array.sort is stable, so groups that tie keep the order the rows hold
      entries.sort((a, b) => {
        const ra = rank.get(labelOf(a));
        const rb = rank.get(labelOf(b));
        if (ra !== undefined || rb !== undefined) return ra === undefined ? 1 : rb === undefined ? -1 : ra - rb;
        return compare ? compare(asEntry(a), asEntry(b)) : 0;
      });
    }

    for (const { bucketId, bucket, summary } of entries) {
      if (grouping.hideSingleRowGroups && bucket.items.length === 1) {
        out.push({ ...bucket.items[0], depth });
        continue;
      }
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

      const summaryData: Record<string, unknown> = summary ? { ...summary } : aggregatesOf(bucket.items);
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
        buildLevel(bucket.items, depth + 1, groupKey, out, ownAgg, bucket.node?.kids);
      } else {
        for (const leaf of bucket.items) {
          out.push({ ...leaf, depth: depth + 1 });
        }
      }
      if (totalRow && options.totals === 'bottom') out.push(totalRow);
    }
    for (const row of unbalanced) out.push({ ...row, depth });
  };

  const result: GridRow<T>[] = [];
  buildLevel(rows, 0, '', result, rootAgg, options.plan?.plan.nodes);
  return result;
}

// ==================== TREE AGGREGATION ====================

interface TreeAggAcc {
  n: number;
  sum: number;
  min: number;
  max: number;
  count: number;
  /** How many of the `n` numeric values were bigints, with their exact totals */
  big: number;
  bSum: bigint;
  bMin: bigint;
  bMax: bigint;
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
  readonly #cols: ColumnDef<T>[];
  readonly #values: unknown[][];
  readonly #leaves: GridRow<T>[] = [];

  constructor(columns: ColumnDef<T>[]) {
    this.#cols = columns.filter((c) => c.aggFunc !== undefined);
    this.#values = this.#cols.map(() => []);
  }

  get active(): boolean {
    return this.#cols.length > 0;
  }

  pushLeaf(row: GridRow<T>): number {
    const idx = this.#leaves.length;
    this.#leaves.push(row);
    for (let c = 0; c < this.#cols.length; c++) this.#values[c].push(getCellValue(row, this.#cols[c]));
    return idx;
  }

  openNode(): TreeAggNode {
    const at = this.#leaves.length;
    return {
      start: at,
      end: at,
      acc: this.#cols.map((c) =>
        typeof c.aggFunc === 'string' && MERGEABLE_AGG.has(c.aggFunc)
          ? { n: 0, sum: 0, min: Infinity, max: -Infinity, count: 0, big: 0, bSum: 0n, bMin: 0n, bMax: 0n }
          : undefined
      ),
    };
  }

  addLeaf(node: TreeAggNode, idx: number): void {
    for (let c = 0; c < this.#cols.length; c++) {
      const a = node.acc[c];
      if (!a) continue;
      const v = this.#values[c][idx];
      const num = toAggNumber(v);
      if (num !== null) {
        a.n++;
        a.sum += num;
        if (num < a.min) a.min = num;
        if (num > a.max) a.max = num;
        if (typeof v === 'bigint') {
          if (a.big === 0 || v < a.bMin) a.bMin = v;
          if (a.big === 0 || v > a.bMax) a.bMax = v;
          a.bSum += v;
          a.big++;
        }
      }
      if (!isBlank(v)) a.count++;
    }
    if (idx + 1 > node.end) node.end = idx + 1;
  }

  addNode(parent: TreeAggNode, child: TreeAggNode): void {
    for (let c = 0; c < this.#cols.length; c++) {
      const a = parent.acc[c];
      const b = child.acc[c];
      if (!a || !b) continue;
      a.n += b.n;
      a.sum += b.sum;
      if (b.min < a.min) a.min = b.min;
      if (b.max > a.max) a.max = b.max;
      a.count += b.count;
      if (b.big > 0) {
        if (a.big === 0 || b.bMin < a.bMin) a.bMin = b.bMin;
        if (a.big === 0 || b.bMax > a.bMax) a.bMax = b.bMax;
        a.bSum += b.bSum;
        a.big += b.big;
      }
    }
    if (child.end > parent.end) parent.end = child.end;
  }

  /** Aggregate values keyed by each column's field. Call once a node has all its leaves. */
  result(node: TreeAggNode): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    let rowSlice: GridRow<T>[] | null = null;
    for (let c = 0; c < this.#cols.length; c++) {
      const col = this.#cols[c];
      const fn = col.aggFunc!;
      const a = node.acc[c];
      let v: unknown;
      if (a && typeof fn === 'string') {
        const allBig = a.n > 0 && a.big === a.n;
        if (fn === 'sum') v = allBig ? a.bSum : a.sum;
        else if (fn === 'count') v = a.count;
        else if (allBig) v = fn === 'avg' ? Number(a.bSum) / a.n : fn === 'min' ? a.bMin : a.bMax;
        else if (a.n === 0) v = fn === 'avg' ? null : extremeDate(this.#values[c].slice(node.start, node.end), fn as 'min' | 'max');
        else v = fn === 'avg' ? a.sum / a.n : fn === 'min' ? a.min : a.max;
      } else if (fn === 'first') {
        v = node.end > node.start ? this.#values[c][node.start] : undefined;
      } else if (fn === 'last') {
        v = node.end > node.start ? this.#values[c][node.end - 1] : undefined;
      } else {
        rowSlice ??= this.#leaves.slice(node.start, node.end);
        v = computeAggregation(fn, this.#values[c].slice(node.start, node.end), rowSlice);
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
      let list: Iterable<PathNode> = nodes.values();
      if (treeConfig.foldersFirst) {
        const all = Array.from(list);
        list = all.filter((n) => n.children.size > 0).concat(all.filter((n) => n.children.size === 0));
      }
      for (const node of list) {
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

  // Shared adjacency-list builder used by Mode B (parentIdField) and Mode C (nested children)
  const buildAdjacencyTree = (
    sourceRows: GridRow<T>[],
    keyOf: (row: GridRow<T>) => string,
    parentKeyOf: (row: GridRow<T>) => string | null
  ): GridRow<T>[] => {
    const byId = new Map<string, GridRow<T>>();
    for (const row of sourceRows) byId.set(keyOf(row), row);

    const childrenMap = new Map<string, GridRow<T>[]>();
    const roots: GridRow<T>[] = [];
    for (const row of sourceRows) {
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

    if (treeConfig.foldersFirst) {
      // A stable split, so the sort the user chose still orders the folders and the leaves
      const split = (list: GridRow<T>[]): GridRow<T>[] => {
        const folders = list.filter((r) => childrenMap.has(keyOf(r)));
        return folders.length === 0 || folders.length === list.length ? list : folders.concat(list.filter((r) => !childrenMap.has(keyOf(r))));
      };
      for (const [key, list] of childrenMap) childrenMap.set(key, split(list));
      const first = split(roots);
      roots.length = 0;
      roots.push(...first);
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
        // A row whose children load when it opens shows an opener until they have, and stays closed until asked
        const loadState = treeConfig.getChildren ? treeConfig.loadState?.[id] : undefined;
        const lazy = !hasChildren && treeConfig.getChildren !== undefined && loadState !== 'loaded' && (treeConfig.hasChildren ? treeConfig.hasChildren(row.data) : true);
        const isExpanded = lazy
          ? expandedIds[id] === true
          : (Object.hasOwn(expandedIds, id) ? expandedIds[id] : undefined) ?? openAt(depth);

        let outRow: GridRow<T> | null = null;
        if (visible) {
          outRow = { ...row, depth, parentId, hasChildren: hasChildren || lazy, isExpanded };
          if (lazy && isExpanded && loadState !== 'error') outRow.loadingChildren = true;
          if (lazy && loadState === 'error') outRow.childrenError = true;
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
    for (const row of sourceRows) {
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
  };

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
    return buildAdjacencyTree(rows, keyOf, parentKeyOf);
  }

  // Mode C: Nested children list (getSubRows / childrenField)
  if (treeConfig.getSubRows || treeConfig.childrenField) {
    let flatRows = rows;
    if (!rows.some((r) => r.parentId !== undefined)) {
      // Unflattened rows passed directly to buildTreeRows: expand nested children iteratively.
      const idField = treeConfig.idField;
      const seenData = new WeakSet<object>();
      let autoIdx = rows.length;
      const expanded: GridRow<T>[] = [];
      const stack: Array<{ row: GridRow<T>; parentId: RowId | null }> = [];
      for (let i = rows.length - 1; i >= 0; i--) {
        stack.push({ row: rows[i], parentId: null });
      }
      while (stack.length > 0) {
        const { row, parentId } = stack.pop()!;
        const dataObj = row.data !== null && typeof row.data === 'object' ? (row.data as object) : null;
        if (dataObj) {
          if (seenData.has(dataObj)) continue;
          seenData.add(dataObj);
        }
        const linked: GridRow<T> = { ...row, parentId };
        expanded.push(linked);
        const kids = getNestedChildren(row.data, treeConfig);
        if (kids) {
          for (let i = kids.length - 1; i >= 0; i--) {
            const childData = kids[i];
            const childObj = childData !== null && typeof childData === 'object' ? (childData as Record<string, unknown>) : null;
            const rawKey = childObj
              ? ((idField ? childObj[idField] : undefined) ?? childObj.id)
              : undefined;
            const childId: RowId =
              rawKey !== undefined && rawKey !== null && rawKey !== ''
                ? (rawKey as RowId)
                : `row-${autoIdx++}`;
            stack.push({ row: { id: childId, data: childData, kind: 'data' }, parentId: linked.id });
          }
        }
      }
      flatRows = expanded;
    }
    const keyOf = (row: GridRow<T>): string => String(row.id);
    const parentKeyOf = (row: GridRow<T>): string | null =>
      row.parentId === null || row.parentId === undefined ? null : String(row.parentId);
    return buildAdjacencyTree(flatRows, keyOf, parentKeyOf);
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
            pinned: pivot.grandTotalColumn === 'left' ? 'left' : 'right',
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

  if (pivot.grandTotalColumn === 'left' && totalKeys.length > 0) {
    // The totals sit after the row group columns, before the columns they total
    const n = pivot.rowGroupColumns.length;
    const totals = columns.splice(columns.length - totalKeys.length, totalKeys.length);
    columns.splice(n, 0, ...totals);
  }

  return { rgCols, pvCols, pivotKeys, colKeys, totalKeys, columns, subtotals };
}

function pivotIsActive(pivot: PivotConfig): boolean {
  return pivot.enabled && pivot.valueColumns.length > 0;
}

/** What one grid keeps of its pivot between recomputes, so work that did not change is not done again */
interface PivotCache<T> {
  filter: PivotFilterCache;
  /** The last two plans, one for the rows the table is built from and one for the filtered rows the columns are */
  plans: PivotPlanEntry<T>[];
  /** The columns of the last plan, handed on to a new plan that made the same ones */
  columns: ColumnDef<T>[] | null;
  /** The last columns shaped by the layout */
  layout?: { src: ColumnDef<T>[]; layout: PivotConfig['layout']; keys: ColumnKey[]; label: string | undefined; out: ColumnDef<T>[] };
}

interface PivotPlanEntry<T> {
  source: GridRow<T>[];
  sourceColumns: ColumnDef<T>[];
  pivot: PivotConfig;
  labels: EnterpriseLabels | undefined;
  plan: PivotPlan<T>;
}

function newPivotCache<T>(): PivotCache<T> {
  return { filter: { memo: null }, plans: [], columns: null };
}

const sameProps = (a: object, b: object): boolean => {
  const ka = Object.keys(a);
  if (ka.length !== Object.keys(b).length) return false;
  for (const k of ka) {
    const x = (a as Record<string, unknown>)[k];
    const y = (b as Record<string, unknown>)[k];
    if (x === y) continue;
    // `groupHeader` is a new array each plan, so a list is the same when its items are
    if (!(Array.isArray(x) && Array.isArray(y) && x.length === y.length && x.every((v, i) => v === y[i]))) return false;
  }
  return true;
};

/**
 * `planPivot`, remembered for the same rows, columns, labels and the parts of the pivot it reads.
 * A new plan that makes the same columns as the last one hands back those column objects, so a
 * change to the data that does not change the pivot's shape keeps the columns' identity.
 */
function cachedPlan<T>(
  cache: PivotCache<T>,
  source: GridRow<T>[],
  sourceColumns: ColumnDef<T>[],
  pivot: PivotConfig,
  labels?: EnterpriseLabels
): PivotPlan<T> {
  const hit = cache.plans.find(
    (e) =>
      e.source === source &&
      e.sourceColumns === sourceColumns &&
      e.labels === labels &&
      e.pivot.rowGroupColumns === pivot.rowGroupColumns &&
      e.pivot.pivotColumns === pivot.pivotColumns &&
      e.pivot.valueColumns === pivot.valueColumns &&
      e.pivot.sortColumns === pivot.sortColumns &&
      e.pivot.columnSubtotals === pivot.columnSubtotals &&
      e.pivot.processColumn === pivot.processColumn &&
      e.pivot.showRowTotals === pivot.showRowTotals &&
      e.pivot.grandTotalColumn === pivot.grandTotalColumn
  );
  if (hit) return hit.plan;
  const plan = planPivot(source, sourceColumns, pivot, labels);
  const prev = cache.columns;
  if (prev && prev.length === plan.columns.length && plan.columns.every((c, i) => sameProps(c, prev[i]))) {
    plan.columns = prev;
  } else {
    cache.columns = plan.columns;
  }
  cache.plans.unshift({ source, sourceColumns, pivot, labels, plan });
  if (cache.plans.length > 2) cache.plans.pop();
  return plan;
}

export function buildPivotTable<T = Record<string, unknown>>(
  rows: GridRow<T>[],
  sourceColumns: ColumnDef<T>[],
  pivot: PivotConfig,
  labels?: EnterpriseLabels,
  sortModel?: SortModelItem[]
): PivotResult<T> {
  return buildPivot(rows, sourceColumns, pivot, labels, sortModel);
}

/** The pivot without the columns that have `pivotable: false`, which are left out with a warning in development. */
export function withoutUnpivotable<T>(pivot: PivotConfig, columns: ColumnDef<T>[]): PivotConfig {
  const barred = new Set(columns.filter((c) => c.pivotable === false).map((c) => c.key));
  if (barred.size === 0) return pivot;
  const left: string[] = [];
  const ok = (k: string): boolean => !barred.has(k.split('::')[0]) || !left.push(k);
  const next = {
    ...pivot,
    rowGroupColumns: pivot.rowGroupColumns.filter(ok),
    pivotColumns: pivot.pivotColumns.filter(ok),
    valueColumns: pivot.valueColumns.filter((v) => ok(v.colKey)),
    ...(pivot.filterColumns && { filterColumns: pivot.filterColumns.filter(ok) }),
    ...(pivot.filters && { filters: pivot.filters.filter((f) => ok(f.colKey)) }),
  };
  if (left.length === 0) return pivot;
  warnOnce(`pivotable:${left}`, `The pivot left out ${left.map((k) => `"${k}"`).join(', ')}: the column has pivotable: false.`);
  return next;
}

function buildPivot<T>(
  rows: GridRow<T>[],
  sourceColumns: ColumnDef<T>[],
  pivot: PivotConfig,
  labels?: EnterpriseLabels,
  sortModel?: SortModelItem[],
  cache?: PivotCache<T>
): PivotResult<T> {
  if (!pivotIsActive(pivot)) {
    return { columns: sourceColumns, rows };
  }

  sourceColumns = withPivotDateColumns(sourceColumns, pivot);
  rows = filterPivotRows(rows, sourceColumns, pivot, computeAggregation as PivotAggregate, cache?.filter);
  const plan = cache ? cachedPlan(cache, rows, sourceColumns, pivot, labels) : planPivot(rows, sourceColumns, pivot, labels);
  const { rgCols, pvCols, pivotKeys, colKeys, totalKeys } = plan;
  const columns = plan.columns;
  const rowSubtotals = effectiveRowSubtotals(pivot);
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
    rowSubtotals && rgCols.length >= 2
      ? buildOutline(leaves, {
          rowGroupColumns: pivot.rowGroupColumns,
          position: rowSubtotals,
          fill: fillCells,
          escape: escapePivotSegment,
          isOpen: (key) => pivot.expandedGroups?.[key] ?? pivot.defaultExpanded ?? true,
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
    if (pivot.grandTotalRow === 'top') outRows.unshift(grand);
    else outRows.push(grand);
  }

  layoutRows(outRows, pivot);
  const shown = applyHeatMap(pivot, layoutColumns(columns, pivot, labels?.rowLabels ?? 'Row Labels'), outRows);
  return { columns: shown, rows: outRows };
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

/**
 * Combined Enterprise Pipeline Hook for GridEngine.
 * Enables Pivot Tables, Tree Data, Multi-level Row Grouping, and Master-Detail seamlessly.
 */
export function createEnterprisePipelineHook<T = Record<string, unknown>>(options: { labels?: EnterpriseLabels } = {}): RowPipelineHook<T> & {
  /** Change the labels. The engine needs `invalidateCaches()` after this to show them. */
  setLabels(labels: EnterpriseLabels | undefined): void;
} {
  let labels = options.labels;
  /** The groups made last, shown while a worker works out new ones */
  let lastGrouped: GridRow<T>[] | null = null;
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
    day: string;
    filtered: GridRow<T>[];
  } | null = null;

  const treeOps = createTreeOps<T>();
  const pivotCache = newPivotCache<T>();
  // The pivot rows of the last build. Paging or a change that leaves the rows and the pivot as they were reuses them.
  let tableMemo: {
    rows: GridRow<T>[];
    columns: ColumnDef<T>[];
    pivot: PivotConfig;
    labels: EnterpriseLabels | undefined;
    sortModel: SortModelItem[];
    result: GridRow<T>[];
  } | null = null;

  const filteredFor = (state: GridState<T>): GridRow<T>[] => {
    // A `relative` filter counts from today, so its result is good for one day only
    const day = relativeFilterDay(state.filters, state.compoundFilter, state.filterOptions);
    if (
      memo &&
      memo.day === day &&
      memo.rawRows === state.rawRows &&
      memo.columns === state.columns &&
      memo.filters === state.filters &&
      memo.compound === state.compoundFilter &&
      memo.search === state.quickSearch &&
      memo.options === state.filterOptions
    ) {
      return memo.filtered;
    }
    const filtered = applyFilters(state.rawRows, state.columns, state.filters, state.compoundFilter, state.quickSearch, undefined, state.filterOptions);
    memo = {
      rawRows: state.rawRows,
      columns: state.columns,
      filters: state.filters,
      compound: state.compoundFilter,
      search: state.quickSearch,
      options: state.filterOptions,
      day,
      filtered,
    };
    return filtered;
  };

  const handlesFilterSort = (state: GridState<T>): boolean =>
    pivotIsActive(state.pivot) || state.treeData.enabled || state.grouping.columns.length > 0 || state.masterDetail.enabled;

  return {
    setLabels(next) {
      labels = next;
      grandMemo = null;
    },
    treeFilter: expandTreeFilterMatches,
    treeOps,
    sortRows: sortWithExtras,
    // The worker's rows when it filters, else the filter code of this file, for a state this hook lays out. Other states are the page's.
    filterRows: (rows, state, options, refresh, cache) =>
      filterWithWorker(rows, state, options, refresh) ??
      (handlesFilterSort(state) ? applyFilters(rows, state.columns, state.filters, state.compoundFilter, state.quickSearch, cache, state.filterOptions) : undefined),
    handlesFilterSort,
    transformRows(rows, state, options, refresh) {
      if (pivotIsActive(state.pivot)) {
        const m = tableMemo;
        if (m && m.rows === rows && m.columns === state.columns && m.pivot === state.pivot && m.labels === labels && m.sortModel === state.sortModel) {
          return m.result;
        }
        const result = buildPivot(rows, state.columns, state.pivot, labels, state.sortModel, pivotCache).rows;
        tableMemo = { rows, columns: state.columns, pivot: state.pivot, labels, sortModel: state.sortModel, result };
        return result;
      }

      let next = rows;
      if (state.treeData.enabled) {
        next = buildTreeRows(next, state.treeData, state.columns);
      } else if (state.grouping.columns.length > 0) {
        // In a worker the groups come back later: until then the last groups stay, or the rows ungrouped
        const worked = options?.sortWorker && refresh ? groupInWorker(options.sortWorker, next, state.columns, state.grouping, refresh) : undefined;
        next = worked === null ? (lastGrouped ?? next) : buildGroupedRows(next, state.columns, state.grouping, labels, { totals: state.totals?.groupTotals, plan: worked });
        lastGrouped = next;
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
      // A server pivot's total row is where the pivot says, with a value for each column it made
      const serverPivot = state.pivot.enabled && state.serverSide.enabled && state.pivot.valueColumns.length > 0;
      const at = serverPivot ? (state.pivot.showGrandTotal === false ? null : (state.pivot.grandTotalRow ?? 'bottom')) : state.totals?.grandTotal;
      if (!at) return null;
      if (serverGrandMemo && serverGrandMemo.values === values && serverGrandMemo.columns === state.columns && serverGrandMemo.at === at) return serverGrandMemo.row;
      const data: Record<string, unknown> = {};
      if (serverPivot) {
        Object.assign(data, values);
        const first = state.pivot.rowGroupColumns[0];
        if (first) data[first] = labels?.grandTotal ?? 'Grand Total';
      } else for (const col of state.columns) if (col.key in values) data[col.field ?? col.key] = values[col.key];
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
      const sourceColumns = withPivotDateColumns(state.columns, state.pivot);
      const source = filterPivotRows(filteredFor(state), sourceColumns, state.pivot, computeAggregation as PivotAggregate, pivotCache.filter);
      const made = cachedPlan(pivotCache, source, sourceColumns, state.pivot, labels).columns;
      // The same columns come back while the layout is the same, so they keep their identity
      const m = pivotCache.layout;
      let shaped: ColumnDef<T>[];
      if (m && m.src === made && m.layout === state.pivot.layout && m.keys === state.pivot.rowGroupColumns && m.label === labels?.rowLabels) shaped = m.out;
      else {
        shaped = layoutColumns(made, state.pivot, labels?.rowLabels ?? 'Row Labels');
        pivotCache.layout = { src: made, layout: state.pivot.layout, keys: state.pivot.rowGroupColumns, label: labels?.rowLabels, out: shaped };
      }
      // The rows are built before the columns, so the heat map reads the rows just made
      return state.pivot.heatMap && tableMemo ? applyHeatMap(state.pivot, shaped, tableMemo.result) : shaped;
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

interface ServerRowModelKeyOptions<T> {
  getRowId?: (data: T, index: number) => RowId;
  strictRowKeys?: boolean;
  /** The data field a column reads, for the cells of group rows. */
  fieldFor?: (colKey: ColumnKey) => string;
  /** Lets the engine lay edits that are still waiting for the server over rows as they load. */
  decorate?: (row: GridRow<T>) => GridRow<T>;
  /** The grid's words for totals and blanks, read when rows arrive, for the subtotal rows of a server pivot */
  labels?: () => EnterpriseLabels | undefined;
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
  #blockSize: number;
  #maxCachedBlocks: number;
  #cache = new Map<number, CachedBlock<T>>();
  /** With `paging: 'cursor'`: the cursor that asks for each page, by page. Page 0 has none. */
  #cursors = new Map<number, unknown>();
  /** True once a response has said how many rows there are, for the query now in use. */
  #sized = false;
  #inflight = new Map<number, Promise<void>>();
  #totalRows = 0;
  /** True when the server gave no total and more rows follow the ones known. */
  #more = false;
  #querySignature = '';
  #listeners = new Set<() => void>();
  #epoch = 0;
  #tick = 0;
  /** Cached blocks whose rows are out of date. They stay on screen until refetched. */
  #stale = new Set<number>();
  /** Blocks marked stale while a request for them was in flight. */
  #staleInFlight = new Set<number>();
  /** Blocks of the query before the last one, shown until the new rows are in. Only with `keepPreviousRows`. */
  #previous: Map<number, CachedBlock<T>> | null = null;
  /** Blocks of the new query that have to arrive before `previous` is dropped. */
  #awaiting: Set<number> | null = null;
  /** The grand totals the server last gave for the query now in use. */
  #grandTotal: Record<ColumnKey, unknown> | null = null;
  /** Bumped by a refresh: blocks are cached under it, so entries from before the refresh are never read. 0 until the first refresh. */
  #generation = 0;
  /** With `viewport`: the blocks asked for now, and what the server was last told. */
  #window: { first: number; last: number } | null = null;
  #viewportWaiters: Array<() => void> = [];
  #viewportStop: (() => void) | null = null;
  /** With a server-side pivot: the columns the server made, from the last answer that had them. */
  #pivotColumns: ServerPivotColumn[] = [];
  /** With a server-side pivot: the columns the rows are grouped by, which make a row's key. */
  #pivotRowColumns: ColumnKey[] | null = null;
  /** Lazy groups, used when the query has group columns. Each group has its own block cache. */
  public readonly groups: ServerGroupTree<T>;

  #dataSource: ServerDataSource<T>;
  #keyOptions: ServerRowModelKeyOptions<T>;

  constructor(dataSource: ServerDataSource<T>, keyOptions: ServerRowModelKeyOptions<T> = {}) {
    this.#dataSource = dataSource;
    this.#keyOptions = keyOptions;
    const bs = dataSource.blockSize ?? 100;
    const mc = dataSource.maxCachedBlocks ?? 20;
    this.#blockSize = Number.isFinite(bs) && bs >= 1 ? Math.floor(bs) : 100;
    this.#maxCachedBlocks = Number.isFinite(mc) && mc >= 1 ? Math.floor(mc) : 20;
    this.groups = new ServerGroupTree<T>(
      dataSource,
      this.#blockSize,
      this.#maxCachedBlocks,
      (records, blockStart) => this.#normalizeBlock(records, blockStart),
      keyOptions.fieldFor
    );
    this.groups.subscribe(() => this.#notify());
    const stop = dataSource.viewport?.connect((push) => this.#receivePush(push));
    if (typeof stop === 'function') this.#viewportStop = stop;
  }

  /** Stop listening to a data source that pushes rows. */
  public disconnect(): void {
    this.#viewportStop?.();
    this.#viewportStop = null;
  }

  /** Put pushed rows in the blocks they belong to, in the window the server was last told. */
  #receivePush(push: ServerViewportPush<T>): void {
    const win = this.#window;
    if (!win) return;
    if (push.grandTotal) this.#grandTotal = push.grandTotal;
    if (typeof push.totalRows === 'number' && push.totalRows >= 0) {
      this.#totalRows = Math.floor(push.totalRows);
      this.#more = false;
    }
    this.#sized = true;
    const bs = this.#blockSize;
    this.#normalizeBlock(push.rows, push.startRow).forEach((row, i) => {
      const index = push.startRow + i;
      const b = Math.floor(index / bs);
      // Rows outside the window are from before it moved
      if (b < win.first || b > win.last) return;
      let block = this.#cache.get(b);
      if (!block) this.#cache.set(b, (block = { blockIndex: b, rows: [], lastAccessed: ++this.#tick, loadedAt: 0 }));
      block.rows[index % bs] = row;
      block.loadedAt = Date.now();
      this.#stale.delete(b);
    });
    for (const k of Array.from(this.#cache.keys())) if (k * bs >= this.#totalRows) this.#cache.delete(k);
    this.#places = null;
    // Whoever waits is let go once every block of the window has some rows, so none is left out of the draw
    let complete = true;
    for (let b = win.first; b <= Math.min(win.last, Math.ceil(this.#totalRows / bs) - 1); b++) if (!this.#cache.has(b)) complete = false;
    if (complete) this.#releaseWaiters();
    this.#notify();
  }

  #releaseWaiters(): void {
    for (const resolve of this.#viewportWaiters.splice(0)) resolve();
  }

  /**
   * With a data source that pushes rows: tell it the window these blocks make, drop the blocks outside it,
   * and wait for the server to send rows. Resolves when every block of the window has some.
   */
  #loadWindow(first: number, last: number, query: Omit<ServerBlockRequest, 'startRow' | 'endRow'>): Promise<void> {
    let missing = false;
    for (let b = first; b <= last; b++) {
      if (!this.#cache.has(b) || this.isBlockStale(b)) missing = true;
      else this.#cache.get(b)!.lastAccessed = ++this.#tick;
    }
    for (const k of Array.from(this.#cache.keys())) {
      if (k < first || k > last) {
        this.#cache.delete(k);
        this.#stale.delete(k);
        this.#places = null;
      }
    }
    const moved = this.#window?.first !== first || this.#window.last !== last;
    this.#window = { first, last };
    if (!missing && !moved) return Promise.resolve();
    const wait = missing ? new Promise<void>((resolve) => this.#viewportWaiters.push(resolve)) : Promise.resolve();
    this.#dataSource.viewport?.setViewport({ ...query, startRow: first * this.#blockSize, endRow: (last + 1) * this.#blockSize });
    return wait;
  }

  public subscribe(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  #notify(): void {
    for (const l of Array.from(this.#listeners)) l();
  }

  /** Rows known so far. The real total, unless `hasMoreRows()` says more follow. */
  public getTotalRows(): number {
    return this.#totalRows;
  }

  /** True when the server gave no total and more rows follow the known ones. */
  public hasMoreRows(): boolean {
    return this.#more;
  }

  /** A cached row by key, in a flat block or a group level. */
  public findRow(rowId: RowId): GridRow<T> | undefined {
    return this.#locate(rowId)?.row ?? this.groups.findRow(rowId);
  }

  /** Replace a cached row, found by key, with what `fn` returns. False when no block holds it. */
  public mapRow(rowId: RowId, fn: (row: GridRow<T>) => GridRow<T>): boolean {
    const found = this.#locate(rowId);
    if (!found) return this.groups.mapRow(rowId, fn);
    found.block.rows[found.at] = fn(found.row);
    this.#notify();
    return true;
  }

  /** Where each cached row is, by key. Built when first asked for, and checked when read, so a block that has gone is never used. */
  #places: Map<RowId, { block: number; at: number }> | null = null;

  #locate(rowId: RowId): { block: { rows: GridRow<T>[] }; at: number; row: GridRow<T> } | null {
    if (!this.#places) {
      this.#places = new Map();
      for (const [b, block] of this.#cache) {
        block.rows.forEach((r, at) => {
          if (!this.#places!.has(r.id)) this.#places!.set(r.id, { block: b, at });
        });
      }
    }
    const place = this.#places.get(rowId);
    const block = place && this.#cache.get(place.block);
    const row = block?.rows[place!.at];
    return block && row && row.id === rowId ? { block, at: place!.at, row } : null;
  }

  public getBlockSize(): number {
    return this.#blockSize;
  }

  /** With a server-side pivot: the columns the server made. */
  public getPivotColumns(): ServerPivotColumn[] {
    return this.#pivotColumns;
  }

  /** Change the rows in a block, for pages. Everything cached is dropped. Does not notify: the caller recomputes. */
  public resize(blockSize: number): void {
    const next = Number.isFinite(blockSize) && blockSize >= 1 ? Math.floor(blockSize) : this.#blockSize;
    if (next === this.#blockSize) return;
    this.#blockSize = next;
    // Rows of the old size cannot stand in for rows of the new
    this.#cache.clear();
    this.#previous = null;
    this.#reset();
  }

  /** True once a response has said how many rows there are, for the query now in use. */
  public isSized(): boolean {
    return this.#sized;
  }

  /** With cursor paging: the last page that can be asked for, which is the next after the last seen. */
  public lastReachableBlock(): number {
    let last = 0;
    for (const b of this.#cursors.keys()) if (b > last) last = b;
    return last;
  }

  public getCachedBlockCount(): number {
    return this.#cache.size + this.groups.getCachedBlockCount();
  }

  public getRow(index: number): GridRow<T> | null {
    if (!Number.isInteger(index) || index < 0) return null;
    const block = this.#cache.get(Math.floor(index / this.#blockSize));
    if (!block) return null;
    block.lastAccessed = ++this.#tick;
    return block.rows[index % this.#blockSize] ?? null;
  }

  #reset(): void {
    this.#epoch++;
    // The server is told the window again with the first blocks of the new query
    this.#window = null;
    this.#releaseWaiters();
    if (this.#dataSource.keepPreviousRows) {
      // Rows of a query that has not finished loading are not worth showing in place of older, fuller ones
      if (this.#cache.size > 0 && (this.#awaiting === null || this.#awaiting.size === 0)) this.#previous = new Map(this.#cache);
    } else {
      this.#previous = null;
    }
    this.#awaiting = null;
    this.#cursors.clear();
    this.#sized = false;
    this.#cache.clear();
    this.#places = null;
    this.#inflight.clear();
    this.#stale.clear();
    this.#staleInFlight.clear();
    this.#more = false;
    this.groups.reset();
  }

  /** True while rows of the last query stand in for rows of the new one that have not arrived. */
  public isShowingPrevious(): boolean {
    return this.#previous !== null;
  }

  /** A row of the last query, by index. Null once the new rows are in, or when it was not loaded. */
  public getPreviousRow(index: number): GridRow<T> | null {
    if (!this.#previous || !Number.isInteger(index) || index < 0) return null;
    return this.#previous.get(Math.floor(index / this.#blockSize))?.rows[index % this.#blockSize] ?? null;
  }

  /** Indexes of the blocks `getPreviousRow` can answer for. */
  public getPreviousBlocks(): number[] {
    return this.#previous ? [...this.#previous.keys()] : [];
  }

  /** Set the query the rows are for. A change drops the cache, keeping its rows on show when asked. */
  public setQuery(query: Omit<ServerBlockRequest, 'startRow' | 'endRow'>): void {
    this.#pivotRowColumns = query.pivot ? query.pivot.rowColumns : null;
    if (!query.pivot) this.#pivotColumns = [];
    const sig = querySignature(query);
    if (sig === this.#querySignature) return;
    this.#querySignature = sig;
    // Totals of the last query would be wrong for the new one. With old rows on show they stay with them.
    if (!this.#dataSource.keepPreviousRows) this.#grandTotal = null;
    this.#reset();
  }

  /** The grand totals the server gave for the current query, flat or grouped, by column key. */
  public getGrandTotal(): Record<ColumnKey, unknown> | null {
    return this.groups.getGrandTotal() ?? this.#grandTotal;
  }

  /** True when the block was marked stale, or has outlived `cacheTtl`. */
  public isBlockStale(blockIndex: number): boolean {
    if (this.#stale.has(blockIndex)) return true;
    const ttl = this.#dataSource.cacheTtl;
    const block = this.#cache.get(blockIndex);
    if (block && typeof ttl === 'number' && ttl >= 0 && Date.now() - block.loadedAt > ttl) {
      this.#stale.add(blockIndex);
      return true;
    }
    return false;
  }

  public getStaleBlockCount(): number {
    return this.#stale.size + this.groups.getStaleBlockCount();
  }

  /**
   * Mark cached blocks stale, all of them when `blocks` is omitted. Their rows stay in
   * the cache and keep showing until `ensureRangeLoaded` next covers the block and the
   * new response arrives. A block that is in flight is marked too, so a response that was
   * requested before the change is shown but still counts as stale.
   */
  public markStale(blocks?: number[]): void {
    if (!blocks) this.groups.markStale();
    const targets = blocks ?? [...this.#cache.keys(), ...this.#inflight.keys()];
    for (const b of targets) {
      if (this.#cache.has(b)) this.#stale.add(b);
      if (this.#inflight.has(b)) this.#staleInFlight.add(b);
    }
  }

  /** Mark the blocks being fetched now, so they are fetched again once shown. */
  public markInFlightStale(): void {
    for (const b of this.#inflight.keys()) this.#staleInFlight.add(b);
  }

  /**
   * Replace the data of a cached row, found by key. `patch` is merged into the row's data.
   * Returns false when no cached block holds the row. Notifies listeners on success.
   */
  public updateRow(rowId: RowId, patch: Partial<T>): boolean {
    const found = this.#locate(rowId);
    if (!found) return this.groups.updateRow(rowId, patch);
    found.block.rows[found.at] = { ...found.row, data: { ...found.row.data, ...patch } };
    this.#notify();
    return true;
  }

  /** Set the total row count. Blocks that start past the new total are dropped. */
  public setTotalRows(total: number): void {
    if (!Number.isFinite(total) || total < 0) return;
    const next = Math.floor(total);
    if (next === this.#totalRows && !this.#more) return;
    this.#totalRows = next;
    this.#more = false;
    for (const k of Array.from(this.#cache.keys())) {
      if (k * this.#blockSize >= next) {
        this.#cache.delete(k);
        this.#places = null;
        this.#stale.delete(k);
      }
    }
    this.#notify();
  }

  public invalidate(): void {
    this.#generation = nextCacheGeneration();
    this.groups.bypassCache(this.#generation);
    this.#reset();
    this.#notify();
  }

  public async ensureRangeLoaded(
    startRow: number,
    endRow: number,
    query: Omit<ServerBlockRequest, 'startRow' | 'endRow'>
  ): Promise<void> {
    if (!Number.isFinite(startRow) || !Number.isFinite(endRow)) return;
    this.setQuery(query);
    if (this.#dataSource.viewport && !this.#dataSource.paging && !query.pivot) {
      const lo = Math.min(startRow, endRow);
      const hi = Math.max(startRow, endRow);
      const firstBlock = Math.max(0, Math.floor(lo / this.#blockSize));
      return this.#loadWindow(firstBlock, Math.max(firstBlock, Math.floor(hi / this.#blockSize)), query);
    }

    const first = this.#previous !== null && this.#awaiting === null;
    if (first) this.#awaiting = new Set();
    const lo = Math.min(startRow, endRow);
    const hi = Math.max(startRow, endRow);
    const firstBlock = Math.max(0, Math.floor(lo / this.#blockSize));
    const lastBlock = Math.max(firstBlock, Math.floor(hi / this.#blockSize));

    const promises: Promise<void>[] = [];
    for (let b = firstBlock; b <= lastBlock; b++) {
      const cached = this.#cache.get(b);
      const pending = this.#inflight.get(b);
      if (cached) {
        cached.lastAccessed = ++this.#tick;
        // A stale block is refetched, with its old rows kept until the new ones arrive
        if (!this.isBlockStale(b)) continue;
      }
      if (pending) {
        if (first) this.#awaiting!.add(b);
        promises.push(pending);
        continue;
      }
      this.#staleInFlight.delete(b);
      const cursorMode = this.#dataSource.paging === 'cursor';
      // A page can only be asked for with the cursor the page before gave. Nothing is fetched,
      // so the old rows must not wait for it.
      if (cursorMode && b > 0 && !this.#cursors.has(b)) continue;
      if (first) this.#awaiting!.add(b);

      const epoch = this.#epoch;
      const blockStart = b * this.#blockSize;
      const blockEnd = blockStart + this.#blockSize;
      const load = (async () => {
        const res: ServerBlockResponse<T> = await fetchBlock(
          this.#dataSource,
          {
            ...query,
            startRow: blockStart,
            endRow: blockEnd,
            ...(this.#dataSource.paging ? { page: b, pageSize: this.#blockSize } : {}),
            ...(cursorMode && b > 0 ? { cursor: this.#cursors.get(b) } : {}),
          },
          Boolean(cached),
          this.#generation
        );
        if (epoch !== this.#epoch) return; // stale: invalidated or query changed while in flight
        if (res.grandTotal) this.#grandTotal = res.grandTotal;
        if (res.pivotColumns && this.#pivotRowColumns) this.#pivotColumns = res.pivotColumns;
        const hasNext = cursorMode && res.nextCursor !== undefined && res.nextCursor !== null;
        if (cursorMode) this.#takeCursor(b, hasNext ? res.nextCursor : undefined);
        this.#sized = true;
        const normalized = this.#normalizeBlock(res.rows, blockStart, res.pivotSubtotalLevels);
        ({ total: this.#totalRows, more: this.#more } = resolveLevelSize(hasNext && res.hasMore === undefined ? { ...res, hasMore: true } : res, blockStart, res.rows.length, this.#blockSize, {
          total: this.#totalRows,
          more: this.#more,
        }));
        this.#cache.set(b, { blockIndex: b, rows: normalized, lastAccessed: ++this.#tick, loadedAt: Date.now() });
        this.#places = null;
        if (this.#awaiting) {
          this.#awaiting.delete(b);
          if (this.#awaiting.size === 0) this.#previous = null;
        }
        if (this.#staleInFlight.delete(b)) this.#stale.add(b);
        else this.#stale.delete(b);
        for (const k of Array.from(this.#cache.keys())) {
          if (k * this.#blockSize >= this.#totalRows) {
            this.#cache.delete(k);
            this.#places = null;
            this.#stale.delete(k);
          }
        }
        this.#evictLRU();
        this.#notify();
      })();
      // A failed first load must not leave the old rows on show for good: the retry counts as the first
      load.catch(() => {
        if (epoch === this.#epoch) this.#awaiting = null;
      });
      const p: Promise<void> = load.finally(() => {
        if (this.#inflight.get(b) === p) {
          this.#inflight.delete(b);
          this.#staleInFlight.delete(b);
        }
      });
      this.#inflight.set(b, p);
      promises.push(p);
    }

    await Promise.all(promises);
  }

  /**
   * Note the cursor for the page after block `b`. If the page after was reached with another
   * cursor, the pages beyond it are from a chain that no longer holds, so they go.
   */
  #takeCursor(b: number, next: unknown): void {
    if (next === undefined) {
      for (const k of [...this.#cursors.keys()]) if (k > b) this.#cursors.delete(k);
      return;
    }
    if (this.#cursors.has(b + 1) && querySignature(this.#cursors.get(b + 1)) !== querySignature(next)) {
      for (const k of [...this.#cursors.keys()]) if (k > b) this.#cursors.delete(k);
      for (const k of [...this.#cache.keys()]) if (k > b) this.#cache.delete(k);
      this.#places = null;
    }
    this.#cursors.set(b + 1, next);
  }

  /** Wrap a block of records as rows. Keys come from `getRowId`, then `id`, then `ssrm-N`. */
  #normalizeBlock(records: T[], blockStart: number, levels?: number[]): GridRow<T>[] {
    const pivotRows = this.#pivotRowColumns;
    if (pivotRows) {
      // A pivoted row is a combination of values, so that is its key. The grid's own key function is for records.
      return records.map((data, i) => {
        const d = data as Record<string, unknown>;
        const level = levels?.[i] ?? 0;
        if (level > 0 && level < pivotRows.length) {
          // A subtotal row of the group that shares the first `level` row columns, shown as a totals row
          const keys = pivotRows.slice(0, level);
          const labels = this.#keyOptions.labels?.();
          const name = String(d[keys[level - 1]] ?? labels?.blank ?? '(Blank)');
          const sub: GridRow<T> = { id: `pivot-sub::${JSON.stringify(keys.map((k) => d[k] ?? null))}`, data, kind: 'group', total: 'group', depth: level - 1, groupValue: labels?.total ? labels.total(name) : `Total ${name}` };
          return this.#keyOptions.decorate ? this.#keyOptions.decorate(sub) : sub;
        }
        const row: GridRow<T> = { id: `pivot-row::${JSON.stringify(pivotRows.map((k) => d[k] ?? null))}`, data, kind: 'data' };
        return this.#keyOptions.decorate ? this.#keyOptions.decorate(row) : row;
      });
    }
    const { getRowId, strictRowKeys } = this.#keyOptions;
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
      return this.#keyOptions.decorate ? this.#keyOptions.decorate(row) : row;
    });
  }

  #evictLRU(): void {
    while (this.#cache.size > this.#maxCachedBlocks) {
      let oldestKey: number | null = null;
      let oldest = Infinity;
      for (const [k, v] of this.#cache) {
        if (v.lastAccessed < oldest) {
          oldest = v.lastAccessed;
          oldestKey = k;
        }
      }
      if (oldestKey === null) break;
      this.#cache.delete(oldestKey);
      this.#places = null;
      this.#stale.delete(oldestKey);
    }
  }
}
