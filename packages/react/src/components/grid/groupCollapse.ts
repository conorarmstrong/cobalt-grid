import { columnsInGroup, type ColumnDef } from '@cobalt-grid/core';

const SEP = '\u0001';

/**
 * Which columns to hide or show when a group collapses or expands. A collapsed group keeps its
 * first column. On expanding, columns that another collapsed group, such as one inside it or around
 * it, still hides stay hidden. `collapsed` is the state after the change.
 */
export function columnsToToggle<T>(
  all: ColumnDef<T>[],
  collapsed: Record<string, boolean>,
  keys: string[],
  collapsing: boolean
): string[] {
  const rest = keys.slice(1);
  if (collapsing) return rest;
  const stillHidden = new Set<string>();
  for (const [groupKey, on] of Object.entries(collapsed)) {
    if (!on) continue;
    const level = groupKey.split(SEP).length - 1;
    for (const k of columnsInGroup(all, groupKey, level).slice(1)) stillHidden.add(k);
  }
  return rest.filter((k) => !stillHidden.has(k));
}
