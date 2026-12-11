import { buildGroupedRows, buildTreeRows } from './enterprise-engine.js';
import { groupMemberKey, type GroupMembers, type GroupMembersKey } from './group-member-key.js';
import type { GridRow } from './types.js';

export { groupMemberKey, sameMembersKey, type GroupMembers, type GroupMembersKey } from './group-member-key.js';

export function buildGroupMembers<T>(key: GroupMembersKey<T>): GroupMembers<T> {
  const { tree } = key;
  const laid = tree.enabled
    ? buildTreeRows(key.sorted, { ...tree, expandedIds: {}, defaultExpanded: true, expandLevel: undefined }, key.columns)
    : buildGroupedRows(key.sorted, key.columns, { columns: key.groupColumns, expandedGroups: {}, defaultExpanded: true }, undefined, {});
  const rows: GridRow<T>[] = [];
  const runs = new Map<string, [number, number]>();
  const open: Array<{ key: string; depth: number; start: number }> = [];
  const close = (depth: number) => {
    while (open.length > 0 && open[open.length - 1].depth >= depth) {
      const top = open.pop()!;
      runs.set(top.key, [top.start, rows.length]);
    }
  };
  for (const row of laid) {
    close(row.depth ?? 0);
    const parent = groupMemberKey(row, tree.enabled);
    if (parent !== null) open.push({ key: parent, depth: row.depth ?? 0, start: rows.length });
    if (row.kind !== 'group') rows.push(row);
  }
  close(-1);
  return { rows, runs };
}
