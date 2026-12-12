import type { ColumnDef, GridRow, GridState } from './types.js';

/**
 * Which rows sit under each group or tree parent, found without the open and closed state, so a
 * collapsed group still counts its rows. Rows of one parent are one run of `rows`, so a parent
 * costs two numbers however many rows it has.
 */
export interface GroupMembers<T> {
  rows: GridRow<T>[];
  /** The run of `rows` under a group key, or under a tree parent's id. A tree parent is in its own run. */
  runs: Map<string, [start: number, end: number]>;
}

export interface GroupMembersKey<T> {
  sorted: GridRow<T>[];
  columns: ColumnDef<T>[];
  groupColumns: GridState<T>['grouping']['columns'];
  tree: GridState<T>['treeData'];
}

/** True when the cached members were made from the same inputs. Tree expansion does not matter. */
export function sameMembersKey<T>(a: GroupMembersKey<T>, b: GroupMembersKey<T>): boolean {
  return (
    a.sorted === b.sorted &&
    a.columns === b.columns &&
    a.groupColumns === b.groupColumns &&
    a.tree.enabled === b.tree.enabled &&
    a.tree.getDataPath === b.tree.getDataPath &&
    a.tree.idField === b.tree.idField &&
    a.tree.parentIdField === b.tree.parentIdField &&
    a.tree.childrenField === b.tree.childrenField &&
    a.tree.getSubRows === b.tree.getSubRows
  );
}

/** The key a parent row is looked up by. */
export function groupMemberKey<T>(row: GridRow<T>, tree: boolean): string | null {
  if (row.total) return null;
  if (row.kind === 'group') return tree ? String(row.groupKey ?? row.id) : (row.groupKey ?? null);
  return tree && row.hasChildren ? String(row.id) : null;
}
