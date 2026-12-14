import type { GridRow, GridVirtualizer } from '@cobalt-grid/core';

/** The letter a value is filed under in the index bar: A to Z, or # for anything else. */
export function indexLetter(value: unknown): string {
  const first = String(value ?? '').trim().charAt(0).toUpperCase();
  return first >= 'A' && first <= 'Z' ? first : '#';
}

/**
 * The row to scroll to for a letter: the first row filed under it, or under the next letter that has
 * rows when it has none. Null when no row is at or after it.
 */
export function indexTarget(firstRows: ReadonlyMap<string, number>, letter: string): number | null {
  if (firstRows.has(letter)) return firstRows.get(letter)!;
  let best: number | null = null;
  for (const [l, at] of firstRows) if (l > letter && l !== '#' && (best === null || at < best)) best = at;
  return best;
}


interface GroupIndex {
  /** The nearest open group above each row, or -1 */
  parent: Int32Array;
  /** The index of the totals row of a group, by the index of the group row */
  totalOf: Map<number, number>;
}
const groupIndexes = new WeakMap<object, GroupIndex>();

/** Which group each row belongs to, and where each group's totals row is. Worked out once for each set of rows. */
function groupIndex<T>(rows: GridRow<T>[]): GroupIndex {
  const known = groupIndexes.get(rows);
  if (known) return known;
  const parent = new Int32Array(rows.length).fill(-1);
  const totalOf = new Map<number, number>();
  const stack: number[] = [];
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (row.kind === 'detail') {
      parent[i] = i > 0 ? parent[i - 1] : -1;
      continue;
    }
    const depth = row.depth ?? 0;
    while (stack.length > 0 && (rows[stack[stack.length - 1]].depth ?? 0) >= depth) stack.pop();
    parent[i] = stack.length > 0 ? stack[stack.length - 1] : -1;
    if (row.kind === 'group' && !row.total) stack.push(i);
    else if (row.total === 'group' && parent[i] >= 0) totalOf.set(parent[i], i);
  }
  const made = { parent, totalOf };
  groupIndexes.set(rows, made);
  return made;
}

export interface StickyEntry {
  index: number;
  /** From the top of the block, for the top group rows. From the top of the group rows, for the bottom totals. */
  offset: number;
  size: number;
}

/**
 * The group rows to hold under the header, and the totals rows to hold above the foot. The top ones are the
 * groups the first row in view belongs to, outermost first. The bottom ones are the totals of the groups the
 * last row in view belongs to, innermost first. Each stack covers rows, so the rows it hides are found again
 * with the height of the stack taken off the view.
 */
export function stickyGroups<T>(o: {
  rows: GridRow<T>[];
  virtualizer: GridVirtualizer<unknown>;
  top: number;
  bodyHeight: number;
  frozenHeight: number;
  groups: boolean;
  totals: boolean;
}): { top: StickyEntry[]; topHeight: number; bottom: StickyEntry[]; bottomHeight: number } {
  const { rows, virtualizer: v } = o;
  const none = { top: [], topHeight: 0, bottom: [], bottomHeight: 0 };
  if (rows.length === 0 || o.bodyHeight <= 0) return none;
  const { parent, totalOf } = groupIndex(rows);
  const stack = (chain: number[]): StickyEntry[] => {
    let offset = 0;
    return chain.map((index) => {
      const size = v.getRowHeight(index);
      const entry = { index, offset, size };
      offset += size;
      return entry;
    });
  };
  const sum = (list: StickyEntry[]) => (list.length > 0 ? list[list.length - 1].offset + list[list.length - 1].size : 0);
  // Each level is found under the levels above it: the row left in view decides what the next one is
  let top: StickyEntry[] = [];
  if (o.groups) {
    for (let k = 0; ; k++) {
      const at = Math.min(rows.length - 1, Math.max(0, v.getRowIndexAtOffset(o.top + o.frozenHeight + sum(top))));
      const chain: number[] = [];
      for (let g = parent[at]; g >= 0; g = parent[g]) chain.unshift(g);
      if (chain.length <= k) break;
      top = stack(chain.slice(0, k + 1));
    }
  }
  let bottom: StickyEntry[] = [];
  if (o.totals && totalOf.size > 0) {
    for (let k = 0; ; k++) {
      const at = Math.min(rows.length - 1, Math.max(0, v.getRowIndexAtOffset(o.top + o.bodyHeight - sum(bottom) - 1)));
      const chain: number[] = [];
      for (let g = rows[at].kind === 'group' && !rows[at].total ? at : parent[at]; g >= 0; g = parent[g]) {
        const end = totalOf.get(g);
        if (end !== undefined && end > at) chain.push(end);
      }
      if (chain.length <= k) break;
      bottom = stack(chain.slice(chain.length - k - 1));
    }
  }
  return { top, topHeight: sum(top), bottom, bottomHeight: sum(bottom) };
}

