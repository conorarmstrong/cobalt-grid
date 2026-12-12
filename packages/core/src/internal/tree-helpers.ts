import type { GridRow, TreeDataConfig } from '../types.js';

/** True when `treeConfig` is configured to read hierarchy from nested child arrays. */
export function hasNestedTreeSource<T>(
  treeConfig: Pick<TreeDataConfig<T>, 'enabled' | 'getDataPath' | 'parentIdField' | 'childrenField' | 'getSubRows'> | undefined
): boolean {
  return Boolean(
    treeConfig &&
      treeConfig.enabled &&
      !treeConfig.getDataPath &&
      !treeConfig.parentIdField &&
      (treeConfig.getSubRows || treeConfig.childrenField)
  );
}

/** Reads the direct child items of a row's data object when nested-list tree mode is configured. */
export function getNestedChildren<T>(
  data: T,
  treeConfig: Pick<TreeDataConfig<T>, 'childrenField' | 'getSubRows'>
): readonly T[] | null {
  if (data === null || data === undefined || typeof data !== 'object') return null;
  const raw = treeConfig.getSubRows
    ? treeConfig.getSubRows(data)
    : treeConfig.childrenField
      ? (data as Record<string, unknown>)[treeConfig.childrenField]
      : undefined;
  return Array.isArray(raw) && raw.length > 0 ? (raw as readonly T[]) : null;
}

/**
 * Expands a set of filter-matched rows according to `treeConfig.filterMode`.
 * Preserves the relative order of `allRows` and never duplicates rows.
 */
export function expandTreeFilterMatches<T>(
  allRows: GridRow<T>[],
  matchedRows: GridRow<T>[],
  treeConfig: TreeDataConfig<T>
): GridRow<T>[] {
  const mode = treeConfig.filterMode;
  if (!treeConfig.enabled || !mode || mode === 'strict') return matchedRows;
  if (matchedRows.length === 0 || matchedRows.length === allRows.length) return matchedRows;

  const keepParents = mode === 'includeParents' || mode === 'includeBoth';
  const keepChildren = mode === 'includeChildren' || mode === 'includeBoth';

  // Mode A: Path-based tree (getDataPath)
  if (treeConfig.getDataPath) {
    interface TrieNode {
      parent: TrieNode | null;
      rows: GridRow<T>[];
      children: Map<string, TrieNode>;
    }

    const root: TrieNode = { parent: null, rows: [], children: new Map() };
    const matchedSet = new Set<GridRow<T>>(matchedRows);
    const matchedNodes = new Set<TrieNode>();

    for (const row of allRows) {
      const rawPath = treeConfig.getDataPath(row.data);
      if (!Array.isArray(rawPath) || rawPath.length === 0) continue;
      let cur = root;
      for (let i = 0; i < rawPath.length; i++) {
        const seg = String(rawPath[i]);
        let next = cur.children.get(seg);
        if (!next) {
          next = { parent: cur, rows: [], children: new Map() };
          cur.children.set(seg, next);
        }
        cur = next;
      }
      cur.rows.push(row);
      if (matchedSet.has(row)) matchedNodes.add(cur);
    }

    const kept = new Set<GridRow<T>>(matchedRows);

    if (keepParents) {
      const walkedUp = new Set<TrieNode>();
      for (const node of matchedNodes) {
        let cur = node.parent;
        while (cur && cur !== root && !walkedUp.has(cur)) {
          walkedUp.add(cur);
          for (const r of cur.rows) kept.add(r);
          cur = cur.parent;
        }
      }
    }

    if (keepChildren) {
      const walkedDown = new Set<TrieNode>();
      const stack: TrieNode[] = [];
      for (const node of matchedNodes) {
        for (const child of node.children.values()) {
          if (!walkedDown.has(child)) {
            walkedDown.add(child);
            stack.push(child);
          }
        }
      }
      while (stack.length > 0) {
        const cur = stack.pop()!;
        for (const r of cur.rows) kept.add(r);
        for (const child of cur.children.values()) {
          if (!walkedDown.has(child)) {
            walkedDown.add(child);
            stack.push(child);
          }
        }
      }
    }

    return allRows.filter((r) => kept.has(r));
  }

  // Mode B (parentIdField) or Mode C (nested lists flattened with GridRow.parentId)
  let keyOf: ((row: GridRow<T>) => string) | null = null;
  let parentKeyOf: ((row: GridRow<T>) => string | null) | null = null;

  if (treeConfig.parentIdField) {
    const idField = treeConfig.idField;
    const parentField = treeConfig.parentIdField;
    keyOf = (row) => String(idField ? (row.data as Record<string, unknown>)[idField] : row.id);
    parentKeyOf = (row) => {
      const parentVal = (row.data as Record<string, unknown>)[parentField];
      return parentVal === null || parentVal === undefined || parentVal === '' ? null : String(parentVal);
    };
  } else if (treeConfig.getSubRows || treeConfig.childrenField) {
    keyOf = (row) => String(row.id);
    parentKeyOf = (row) => (row.parentId === null || row.parentId === undefined ? null : String(row.parentId));
  }

  if (!keyOf || !parentKeyOf) return matchedRows;

  const byKey = new Map<string, GridRow<T>>();
  for (const row of allRows) byKey.set(keyOf(row), row);

  const kept = new Set<GridRow<T>>(matchedRows);

  if (keepParents) {
    const walkedUp = new Set<GridRow<T>>();
    for (const row of matchedRows) {
      let cur: GridRow<T> | undefined = row;
      while (cur) {
        const pk = parentKeyOf(cur);
        if (pk === null || pk === keyOf(cur)) break;
        const parent = byKey.get(pk);
        if (!parent || walkedUp.has(parent)) break;
        walkedUp.add(parent);
        kept.add(parent);
        cur = parent;
      }
    }
  }

  if (keepChildren) {
    const childrenByKey = new Map<string, GridRow<T>[]>();
    for (const row of allRows) {
      const pk = parentKeyOf(row);
      if (pk === null || pk === keyOf(row) || !byKey.has(pk)) continue;
      const list = childrenByKey.get(pk);
      if (list) list.push(row);
      else childrenByKey.set(pk, [row]);
    }

    const walkedDown = new Set<GridRow<T>>();
    const stack: GridRow<T>[] = [...matchedRows];
    while (stack.length > 0) {
      const cur = stack.pop()!;
      const kids = childrenByKey.get(keyOf(cur));
      if (!kids) continue;
      for (const child of kids) {
        if (!walkedDown.has(child)) {
          walkedDown.add(child);
          kept.add(child);
          stack.push(child);
        }
      }
    }
  }

  return allRows.filter((r) => kept.has(r));
}
