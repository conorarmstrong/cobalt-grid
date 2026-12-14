import { toISODate } from '@cobalt-grid/core';

/** One line of a value list shown as a tree. A leaf holds one value, or several that share a path. */
export interface ValueTreeNode {
  /** Unique among all nodes: the path, joined. */
  id: string;
  label: string;
  children: ValueTreeNode[];
  /** Every value at or below this node. */
  values: unknown[];
}

/** The state of a node's box among the chosen values. */
export type TreeCheck = 'on' | 'off' | 'mixed';

/**
 * Builds the tree of a value list. `pathOf` gives the labels from the top down for a value, or null for a value
 * that sits at the top by itself, such as a blank. Siblings keep the order the values were first met in.
 */
export function buildValueTree(values: unknown[], pathOf: (value: unknown) => string[] | null, labelOf: (value: unknown) => string): ValueTreeNode[] {
  const roots: ValueTreeNode[] = [];
  const byId = new Map<string, ValueTreeNode>();
  for (const v of values) {
    const path = pathOf(v);
    const labels = path && path.length > 0 ? path.map(String) : [labelOf(v)];
    let level = roots;
    let id = '';
    for (const label of labels) {
      id = `${id}\u0001${label}`;
      let node = byId.get(id);
      if (!node) {
        node = { id, label, children: [], values: [] };
        byId.set(id, node);
        level.push(node);
      }
      node.values.push(v);
      level = node.children;
    }
  }
  return roots;
}

/** The path of a date value: year, month name and day of the month. Null when the value is not a date. Give the values oldest first, so the months run in order. */
export function datePath(value: unknown, locale?: string): string[] | null {
  const iso = toISODate(value);
  if (!iso) return null;
  const [y, m, d] = iso.split('-');
  let month: string;
  try {
    month = new Date(Date.UTC(2000, Number(m) - 1, 1)).toLocaleString(locale, { month: 'long', timeZone: 'UTC' });
  } catch {
    month = m;
  }
  return [y, month, String(Number(d))];
}

/** Keeps the nodes whose label holds `needle`, with their whole subtree, and the parents of any that deeper nodes keep. */
export function searchValueTree(nodes: ValueTreeNode[], needle: string): ValueTreeNode[] {
  if (!needle) return nodes;
  const out: ValueTreeNode[] = [];
  for (const node of nodes) {
    if (node.label.toLowerCase().includes(needle)) out.push(node);
    else {
      const kids = searchValueTree(node.children, needle);
      if (kids.length > 0) out.push({ ...node, children: kids, values: kids.flatMap((k) => k.values) });
    }
  }
  return out;
}

export function treeCheck(node: ValueTreeNode, isChecked: (v: unknown) => boolean): TreeCheck {
  let on = 0;
  for (const v of node.values) if (isChecked(v)) on++;
  return on === 0 ? 'off' : on === node.values.length ? 'on' : 'mixed';
}
