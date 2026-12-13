import type { ColumnDef, ColumnKey } from './types.js';

/**
 * Works out which columns give way to a grid `gridWidth` pixels wide, by their `responsive` rules. A column with
 * `minWidth` goes while the grid is narrower. Then columns with a `priority` go, highest number first, until the
 * columns left fit `available` pixels. `widthOf` is the width of a column and `skip` are columns already hidden.
 * `collapsed` is the part of the result whose value belongs in the row's detail, that is columns without `hide`.
 */
export function responsiveColumns<T>(
  columns: ReadonlyArray<ColumnDef<T>>,
  gridWidth: number,
  available: number,
  widthOf: (col: ColumnDef<T>) => number,
  skip: ReadonlySet<ColumnKey> = new Set()
): { left: Set<ColumnKey>; collapsed: ColumnKey[] } {
  const left = new Set<ColumnKey>();
  let total = 0;
  for (const c of columns) {
    if (skip.has(c.key)) continue;
    if (c.responsive?.minWidth !== undefined && gridWidth < c.responsive.minWidth) left.add(c.key);
    else total += widthOf(c);
  }
  const byPriority = columns
    .map((c, i) => ({ c, i }))
    .filter(({ c }) => !skip.has(c.key) && !left.has(c.key) && (c.responsive?.priority ?? 0) > 0)
    .sort((a, b) => (b.c.responsive!.priority! - a.c.responsive!.priority!) || b.i - a.i);
  for (const { c } of byPriority) {
    if (total <= available) break;
    left.add(c.key);
    total -= widthOf(c);
  }
  const collapsed = columns.filter((c) => left.has(c.key) && c.responsive?.hide !== true).map((c) => c.key);
  return { left, collapsed };
}
