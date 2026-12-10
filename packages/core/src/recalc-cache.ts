import { getCellValue } from './data-pipeline.js';
import type { ColumnDef, GridRow } from './types.js';

/** Cells are keyed by `row * SPAN + col`, in data order. It matches the formula engine's memo key. */
export const CELL_SPAN = 67_108_864;

interface RangeEntry {
  r1: number;
  r2: number;
  c1: number;
  c2: number;
  dependents: Set<number>;
}

interface Precedents {
  cells: number[];
  ranges: string[];
}

/** A range wider than this many columns is checked for every change instead of being bucketed by column. */
const WIDE_RANGE = 64;

/**
 * Cached formula results and the graph that invalidates them. Cells are keyed by position in data
 * order, so the cache is only valid while rows and columns keep their places. Any change in
 * structure resets it. A value edit invalidates the edited cells and everything that reads them,
 * directly or through a range.
 */
export class RecalcCache {
  readonly values = new Map<number, unknown>();
  private precedents = new Map<number, Precedents>();
  private cellDependents = new Map<number, Set<number>>();
  private ranges = new Map<string, RangeEntry>();
  private rangesByCol = new Map<number, Set<RangeEntry>>();
  private wideRanges = new Set<RangeEntry>();
  /** Cells whose last evaluation reached a volatile function or a cycle. They are not cached. */
  private uncachedCells = new Set<number>();
  private rowStamps = new Map<string, number>();
  private resetStamp = 0;
  private stamp = 0;

  /** A number for a row that changes whenever a formula result in it may have changed. */
  rowVersion(rowId: unknown): number {
    const own = this.rowStamps.get(String(rowId));
    return own !== undefined && own > this.resetStamp ? own : this.resetStamp;
  }

  /** Drops everything. Every row reads as changed. */
  reset(): void {
    this.values.clear();
    this.precedents.clear();
    this.cellDependents.clear();
    this.ranges.clear();
    this.rangesByCol.clear();
    this.wideRanges.clear();
    this.uncachedCells.clear();
    this.rowStamps.clear();
    this.resetStamp = ++this.stamp;
  }

  /** Records what a cell reads, replacing any earlier record for it. */
  setPrecedents(
    cell: number,
    cells: ReadonlyArray<{ row: number; col: number }>,
    ranges: ReadonlyArray<{ r1: number; r2: number; c1: number; c2: number }>
  ): void {
    this.clearPrecedents(cell);
    const cellKeys: number[] = [];
    for (const c of cells) {
      const k = c.row * CELL_SPAN + c.col;
      cellKeys.push(k);
      let set = this.cellDependents.get(k);
      if (!set) this.cellDependents.set(k, (set = new Set()));
      set.add(cell);
    }
    const rangeKeys: string[] = [];
    for (const r of ranges) {
      const rk = `${r.r1}:${r.c1}:${r.r2}:${r.c2}`;
      rangeKeys.push(rk);
      let entry = this.ranges.get(rk);
      if (!entry) {
        entry = { ...r, dependents: new Set() };
        this.ranges.set(rk, entry);
        if (r.c2 - r.c1 >= WIDE_RANGE) this.wideRanges.add(entry);
        else {
          for (let c = r.c1; c <= r.c2; c++) {
            let bucket = this.rangesByCol.get(c);
            if (!bucket) this.rangesByCol.set(c, (bucket = new Set()));
            bucket.add(entry);
          }
        }
      }
      entry.dependents.add(cell);
    }
    this.precedents.set(cell, { cells: cellKeys, ranges: rangeKeys });
  }

  private clearPrecedents(cell: number): void {
    const old = this.precedents.get(cell);
    if (!old) return;
    this.precedents.delete(cell);
    for (const k of old.cells) {
      const set = this.cellDependents.get(k);
      if (!set) continue;
      set.delete(cell);
      if (set.size === 0) this.cellDependents.delete(k);
    }
    for (const rk of old.ranges) {
      const entry = this.ranges.get(rk);
      if (!entry) continue;
      entry.dependents.delete(cell);
      if (entry.dependents.size > 0) continue;
      this.ranges.delete(rk);
      this.wideRanges.delete(entry);
      for (let c = entry.c1; c <= entry.c2 && c - entry.c1 < WIDE_RANGE; c++) {
        const bucket = this.rangesByCol.get(c);
        bucket?.delete(entry);
        if (bucket && bucket.size === 0) this.rangesByCol.delete(c);
      }
    }
  }

  /** True when `cell` has a cached value that may stand in for evaluating it. */
  servable(cell: number): boolean {
    if (!this.values.has(cell)) return false;
    const v = this.values.get(cell);
    return !Array.isArray(v) && !(typeof v === 'string' && v.charCodeAt(0) === 61);
  }

  /**
   * Stores the results of one evaluation. With `volatile` set the evaluation reached NOW, RAND or
   * a similar function. With `unsafe` set the result depended on the path taken, as it does in a
   * circular reference. In both cases none of it is kept, and its cells are marked to be drawn
   * again after every edit, since nothing tells us when they change.
   */
  store(results: ReadonlyMap<number, unknown>, volatile: boolean, unsafe: boolean): void {
    for (const [k, v] of results) {
      if (volatile || unsafe) {
        this.values.delete(k);
        this.uncachedCells.add(k);
      } else {
        this.uncachedCells.delete(k);
        this.values.set(k, v);
      }
    }
  }

  /** Stores one result, for a formula that returned an array. */
  storeOne(cell: number, value: unknown): void {
    this.uncachedCells.delete(cell);
    this.values.set(cell, value);
  }

  /**
   * Applies a value edit. `changed` holds the edited cells, `rowIdAt` names the row at a data
   * position. Returns the number of cached results dropped.
   */
  invalidate(changed: ReadonlyArray<number>, rowIdAt: (row: number) => unknown): number {
    const dropped = new Set<number>(changed);
    for (const k of changed) {
      // A new formula reads new cells, so its old record goes
      this.clearPrecedents(k);
      this.uncachedCells.delete(k);
    }
    const queue = changed.slice();
    while (queue.length > 0) {
      const k = queue.pop() as number;
      const direct = this.cellDependents.get(k);
      if (direct) {
        for (const d of direct) {
          if (!dropped.has(d)) {
            dropped.add(d);
            queue.push(d);
          }
        }
      }
      const row = Math.floor(k / CELL_SPAN);
      const col = k - row * CELL_SPAN;
      const hit = (entry: RangeEntry): void => {
        if (row < entry.r1 || row > entry.r2 || col < entry.c1 || col > entry.c2) return;
        for (const d of entry.dependents) {
          if (!dropped.has(d)) {
            dropped.add(d);
            queue.push(d);
          }
        }
      };
      this.rangesByCol.get(col)?.forEach(hit);
      this.wideRanges.forEach(hit);
    }
    let count = 0;
    for (const k of dropped) if (this.values.delete(k)) count++;
    const stamp = ++this.stamp;
    for (const k of dropped) this.rowStamps.set(String(rowIdAt(Math.floor(k / CELL_SPAN))), stamp);
    // Cells that are not cached may change on any edit
    for (const k of this.uncachedCells) this.rowStamps.set(String(rowIdAt(Math.floor(k / CELL_SPAN))), stamp);
    return count;
  }
}

function sameValue(a: unknown, b: unknown): boolean {
  return Object.is(a, b);
}

/**
 * Compares two row arrays of the same shape and lists the cells whose input changed. Returns
 * null when rows were added, removed or moved, so positions no longer line up.
 */
export function diffCells<T>(
  prev: ReadonlyArray<GridRow<T>>,
  next: ReadonlyArray<GridRow<T>>,
  columns: ReadonlyArray<ColumnDef<T>>
): number[] | null {
  if (prev.length !== next.length) return null;
  const changed: number[] = [];
  for (let i = 0; i < next.length; i++) {
    const a = prev[i];
    const b = next[i];
    if (a === b) continue;
    if (a.id !== b.id) return null;
    // Sharing the same data object means an edit in place cannot be seen, so assume every cell moved
    const blind = a.data === b.data && a.formulas === b.formulas;
    for (let j = 0; j < columns.length; j++) {
      const col = columns[j];
      let differs = blind;
      if (!differs) {
        try {
          differs =
            !sameValue(a.formulas?.[col.key], b.formulas?.[col.key]) ||
            !sameValue(getCellValue(a, col), getCellValue(b, col));
        } catch {
          differs = true;
        }
      }
      if (differs) changed.push(i * CELL_SPAN + j);
    }
  }
  return changed;
}
