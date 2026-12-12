import type { ColumnFilter, ColumnKey, GridState } from '../types.js';

/** A group or tree node that was opened or closed. `level` is its depth, 0 for the outermost. */
export interface GroupToggle {
  groupKey: string;
  level: number | undefined;
  open: boolean;
}

/** The open state of every group and tree node on show, by group key or row id */
export type GroupSnapshot = Map<string, { open: boolean; level: number | undefined }>;

const NO_GROUPS: GroupSnapshot = new Map();
const snapshots = new WeakMap<object, GroupSnapshot>();

/**
 * The groups and tree nodes on show and whether each is open. The engine changes its state in place,
 * so keep this, not the state. It covers row groups, tree data, and their server-side forms.
 */
export function groupSnapshot<T>(s: GridState<T>): GroupSnapshot {
  if (s.grouping.columns.length === 0 && !s.treeData.enabled) return NO_GROUPS;
  const cached = snapshots.get(s.visibleRows);
  if (cached) return cached;
  const out: GroupSnapshot = new Map();
  for (const r of s.visibleRows) {
    // Server-side rows that are not loaded yet are holes
    if (!r || r.isExpanded === undefined) continue;
    if (r.kind === 'group' && r.groupKey !== undefined) out.set(r.groupKey, { open: r.isExpanded, level: r.depth });
    else if (r.kind !== 'group' && r.hasChildren) out.set(String(r.id), { open: r.isExpanded, level: r.depth });
  }
  snapshots.set(s.visibleRows, out);
  return out;
}

/**
 * The groups whose open state differs between two snapshots, when they were on show in both. That
 * covers a click, a key, `toggleGroupExpanded`, `expandToLevel` and a server-side group or tree.
 * A group that comes into view or leaves it, as its parent opens or closes, is not reported.
 */
export function groupToggles(prev: GroupSnapshot, next: GroupSnapshot): GroupToggle[] {
  if (prev === next) return [];
  const out: GroupToggle[] = [];
  for (const [groupKey, now] of next) {
    const was = prev.get(groupKey);
    if (was && was.open !== now.open) out.push({ groupKey, level: now.level, open: now.open });
  }
  return out;
}

export interface FilterChange {
  colKey: ColumnKey;
  /** The column's filter now, or `null` once it is cleared */
  filter: ColumnFilter | null;
}

/** The columns whose filter was set, changed or cleared between two lists. */
export function columnFilterChanges(prev: ColumnFilter[], next: ColumnFilter[]): FilterChange[] {
  if (prev === next) return [];
  const before = new Map(prev.map((f) => [f.colKey, f]));
  const after = new Map(next.map((f) => [f.colKey, f]));
  const out: FilterChange[] = [];
  for (const [colKey, filter] of after) if (before.get(colKey) !== filter) out.push({ colKey, filter });
  for (const colKey of before.keys()) if (!after.has(colKey)) out.push({ colKey, filter: null });
  return out;
}
