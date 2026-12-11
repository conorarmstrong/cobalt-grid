import type { ColumnFilter, CompoundFilter, FilterCondition } from '@cobalt-grid/core';

/** A group of conditions joined by AND or OR, as the filter builder edits it. */
export interface BuilderGroup {
  id: number;
  kind: 'group';
  logic: 'AND' | 'OR';
  children: BuilderNode[];
}

/** One condition on one column, with its boxes as text. */
export interface BuilderCondition {
  id: number;
  kind: 'cond';
  colKey: string;
  op: string;
  v1: string;
  v2: string;
}

/** A filter the builder cannot edit, such as a value list. It is kept as it is. */
export interface BuilderRaw {
  id: number;
  kind: 'raw';
  filter: ColumnFilter;
}

export type BuilderNode = BuilderGroup | BuilderCondition | BuilderRaw;

let nextId = 1;
export const newId = () => nextId++;

export const emptyGroup = (logic: 'AND' | 'OR' = 'AND'): BuilderGroup => ({ id: newId(), kind: 'group', logic, children: [] });

/** The text a value has in a box. */
export type ValueText = (colKey: string, value: unknown) => string;

function conditionNode(colKey: string, c: FilterCondition, text: ValueText): BuilderNode {
  const op = String(c.operator);
  if (op === 'in' || op === 'notIn') return { id: newId(), kind: 'raw', filter: { ...c, colKey } };
  return { id: newId(), kind: 'cond', colKey, op, v1: c.value == null ? '' : text(colKey, c.value), v2: c.valueTo == null ? '' : text(colKey, c.valueTo) };
}

function nodeFrom(item: ColumnFilter | CompoundFilter, text: ValueText): BuilderNode {
  if ('logic' in item) return { id: newId(), kind: 'group', logic: item.logic === 'OR' ? 'OR' : 'AND', children: item.conditions.map((c) => nodeFrom(c, text)) };
  if (item.extraConditions?.length) {
    // A column filter with several conditions is a group of its own
    const { extraConditions, extraLogic, ...first } = item;
    return {
      id: newId(),
      kind: 'group',
      logic: extraLogic === 'OR' ? 'OR' : 'AND',
      children: [conditionNode(item.colKey, first, text), ...extraConditions.map((c) => conditionNode(item.colKey, c, text))],
    };
  }
  return conditionNode(item.colKey, item, text);
}

/** The builder's tree for a compound filter. No filter is an empty group. */
export function treeFromCompound(compound: CompoundFilter | null | undefined, text: ValueText): BuilderGroup {
  if (!compound || compound.conditions.length === 0) return emptyGroup();
  const root = nodeFrom(compound, text);
  return root.kind === 'group' ? root : { id: newId(), kind: 'group', logic: 'AND', children: [root] };
}

/**
 * The compound filter for a tree. `toFilter` makes the filter of one condition, or null while it
 * is not filled in. Such conditions and groups left empty by that are dropped. No conditions is null.
 */
export function compoundFromTree(root: BuilderGroup, toFilter: (c: BuilderCondition) => ColumnFilter | null): CompoundFilter | null {
  const walk = (g: BuilderGroup): CompoundFilter | null => {
    const conditions: Array<ColumnFilter | CompoundFilter> = [];
    for (const child of g.children) {
      if (child.kind === 'group') {
        const sub = walk(child);
        if (sub) conditions.push(sub);
      } else if (child.kind === 'raw') conditions.push(child.filter);
      else {
        const f = toFilter(child);
        if (f) conditions.push(f);
      }
    }
    return conditions.length > 0 ? { logic: g.logic, conditions } : null;
  };
  return walk(root);
}

/** A new tree with the node of this id replaced by `fn`'s answer, or removed when it answers null. */
export function updateNode(root: BuilderGroup, id: number, fn: (n: BuilderNode) => BuilderNode | null): BuilderGroup {
  const walk = (n: BuilderNode): BuilderNode | null => {
    if (n.id === id) return fn(n);
    if (n.kind !== 'group') return n;
    const children: BuilderNode[] = [];
    for (const c of n.children) {
      const next = walk(c);
      if (next) children.push(next);
    }
    return { ...n, children };
  };
  return walk(root) as BuilderGroup;
}
