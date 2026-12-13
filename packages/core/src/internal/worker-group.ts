import { computeAggregation } from '../aggregation.js';
import { getCellValue } from '../data-pipeline.js';
import { plainText } from '../dates.js';
import type { ColumnDef, GridRow } from '../types.js';

/** One group of a plan: its label (`null` for the blank group), a value, the rows it covers and its aggregates. */
export interface GroupNode {
  id: string | null;
  value: unknown;
  /** The rows of the group are `order[start]` to `order[end - 1]` of the plan. */
  start: number;
  end: number;
  summary: Record<string, unknown>;
  kids?: GroupNode[];
}

/** The groups of some rows as indices, so a worker can hand them back without copying rows. */
export interface GroupPlan {
  /** Positions of the rows, laid out so each group is a run. */
  order: Uint32Array;
  nodes: GroupNode[];
}

/**
 * Buckets `rows` by the group columns, outermost first, and works out the aggregates of each group with the
 * grid's own function. Groups come in the order their first row appears, as `buildGroupedRows` makes them.
 * For plain group columns only: no `groupBy`.
 */
export function planGroups(rows: GridRow[], groupCols: ColumnDef[], aggCols: ColumnDef[]): GroupPlan {
  const order = new Uint32Array(rows.length);
  let at = 0;
  const summaryOf = (items: number[]): Record<string, unknown> => {
    const data: Record<string, unknown> = {};
    const own = items.map((i) => rows[i]);
    for (const col of aggCols) data[col.field ?? col.key] = computeAggregation(col.aggFunc!, own.map((r) => getCellValue(r, col)), own);
    return data;
  };
  const level = (items: number[], depth: number): GroupNode[] => {
    const col = groupCols[depth];
    const buckets = new Map<string | null, { value: unknown; items: number[] }>();
    for (const i of items) {
      const val = getCellValue(rows[i], col);
      const id = val === null || val === undefined ? null : plainText(val, col.dataType === 'date');
      let b = buckets.get(id);
      if (!b) buckets.set(id, (b = { value: val instanceof Date ? id : val, items: [] }));
      b.items.push(i);
    }
    const nodes: GroupNode[] = [];
    for (const [id, b] of buckets) {
      const start = at;
      let kids: GroupNode[] | undefined;
      if (depth + 1 < groupCols.length) kids = level(b.items, depth + 1);
      else for (const i of b.items) order[at++] = i;
      nodes.push({ id, value: b.value, start, end: at, summary: summaryOf(b.items), ...(kids ? { kids } : {}) });
    }
    return nodes;
  };
  const all = new Array<number>(rows.length);
  for (let i = 0; i < all.length; i++) all[i] = i;
  return { order, nodes: level(all, 0) };
}
