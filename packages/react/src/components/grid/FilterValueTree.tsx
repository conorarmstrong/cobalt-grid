import React, { useRef, useState } from 'react';
import { Icon } from './icons.js';
import { treeCheck, type ValueTreeNode } from './valueTreeLogic.js';
import type { Translate } from './locale.js';

export interface FilterValueTreeProps {
  nodes: ValueTreeNode[];
  isChecked: (value: unknown) => boolean;
  /** Ticks or unticks every value at or below a node */
  onToggle: (values: unknown[], checked: boolean) => void;
  /** Rows under a node, when counts are shown */
  countOf?: (values: unknown[]) => number;
  /** Open every node, as while a search has narrowed the list */
  openAll: boolean;
  locale?: string;
  t: Translate;
}

/** The value list of a set filter as a tree, with a three-state box on every node. */
export function FilterValueTree({ nodes, isChecked, onToggle, countOf, openAll, locale, t }: FilterValueTreeProps) {
  const [open, setOpen] = useState<Set<string>>(() => new Set());
  // The one item the Tab key reaches. Arrow keys move it, as in the ARIA tree pattern.
  const [active, setActive] = useState<string | null>(null);
  const root = useRef<HTMLUListElement | null>(null);
  const isOpen = (n: ValueTreeNode) => n.children.length > 0 && (openAll || open.has(n.id));
  /** The nodes in view, top to bottom, with the parent of each */
  const visible = (): Array<{ node: ValueTreeNode; parent: ValueTreeNode | null }> => {
    const out: Array<{ node: ValueTreeNode; parent: ValueTreeNode | null }> = [];
    const walk = (list: ValueTreeNode[], parent: ValueTreeNode | null) => {
      for (const node of list) {
        out.push({ node, parent });
        if (isOpen(node)) walk(node.children, node);
      }
    };
    walk(nodes, null);
    return out;
  };
  const focusNode = (id: string) => {
    setActive(id);
    Array.from(root.current?.querySelectorAll<HTMLElement>('[role="treeitem"]') ?? [])
      .find((el) => el.dataset.treeId === id)
      ?.focus();
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const item = (e.target as HTMLElement).closest<HTMLElement>('[role="treeitem"]');
    // A key on the box or the arrow is theirs, except the arrows that move through the tree
    const own = (e.target as HTMLElement).closest('input, button');
    if (!item || (own && e.key === ' ')) return;
    const list = visible();
    const at = list.findIndex((v) => v.node.id === item.dataset.treeId);
    if (at < 0) return;
    const { node, parent } = list[at];
    // The menu around the tree has keys of its own, and these are the tree's
    if (['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight', 'Home', 'End', ' '].includes(e.key)) e.stopPropagation();
    const move = (to: number) => {
      e.preventDefault();
      const target = list[Math.max(0, Math.min(list.length - 1, to))];
      if (target) focusNode(target.node.id);
    };
    // Right opens and Left closes, turned around when the text runs right to left
    const rtl = (e.target as HTMLElement).closest('[dir]')?.getAttribute('dir') === 'rtl';
    const key = rtl && e.key === 'ArrowRight' ? 'ArrowLeft' : rtl && e.key === 'ArrowLeft' ? 'ArrowRight' : e.key;
    switch (key) {
      case 'ArrowDown':
        return move(at + 1);
      case 'ArrowUp':
        return move(at - 1);
      case 'Home':
        return move(0);
      case 'End':
        return move(list.length - 1);
      case 'ArrowRight':
        if (node.children.length === 0) return;
        e.preventDefault();
        if (!isOpen(node)) toggleOpen(node.id);
        else focusNode(node.children[0].id);
        return;
      case 'ArrowLeft':
        if (isOpen(node) && !openAll) {
          e.preventDefault();
          toggleOpen(node.id);
        } else if (parent) {
          e.preventDefault();
          focusNode(parent.id);
        }
        return;
      case ' ':
        e.preventDefault();
        onToggle(node.values, treeCheck(node, isChecked) !== 'on');
    }
  };
  const toggleOpen = (id: string) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  const draw = (list: ValueTreeNode[], level: number): React.ReactNode => (
    <ul
      ref={level === 1 ? root : undefined}
      role={level === 1 ? 'tree' : 'group'}
      className="cg-value-tree"
      aria-label={level === 1 ? t('filterValues') : undefined}
      onKeyDown={level === 1 ? onKeyDown : undefined}
    >
      {list.map((node) => {
        const branch = node.children.length > 0;
        const expanded = branch && (openAll || open.has(node.id));
        const check = treeCheck(node, isChecked);
        return (
          <li
            key={node.id}
            role="treeitem"
            data-tree-id={node.id}
            tabIndex={(active ?? nodes[0]?.id) === node.id ? 0 : -1}
            aria-level={level}
            aria-expanded={branch ? expanded : undefined}
            aria-checked={check === 'mixed' ? 'mixed' : check === 'on'}
            onFocus={(e) => {
              if (e.target === e.currentTarget) setActive(node.id);
            }}
          >
            <div className="cg-check-row cg-tree-row" style={{ paddingInlineStart: 6 + (level - 1) * 14 }}>
              {branch ? (
                <button type="button" className="cg-tree-toggle" tabIndex={-1} aria-label={t('toggleGroup')} aria-expanded={expanded} onClick={() => toggleOpen(node.id)}>
                  <Icon name={expanded ? 'chevronDown' : 'chevronRight'} size={12} />
                </button>
              ) : (
                <span className="cg-tree-toggle" aria-hidden="true" />
              )}
              <label className="cg-tree-label">
                <input
                  type="checkbox"
                  className="cg-checkbox"
                  tabIndex={-1}
                  checked={check === 'on'}
                  aria-checked={check === 'mixed' ? 'mixed' : check === 'on'}
                  ref={(el) => {
                    if (el) el.indeterminate = check === 'mixed';
                  }}
                  onChange={(e) => onToggle(node.values, e.target.checked)}
                />
                <span className="cg-check-label">{node.label}</span>
                {countOf && <span className="cg-muted cg-check-count">{countOf(node.values).toLocaleString(locale)}</span>}
              </label>
            </div>
            {expanded && draw(node.children, level + 1)}
          </li>
        );
      })}
    </ul>
  );
  return <>{draw(nodes, 1)}</>;
}
