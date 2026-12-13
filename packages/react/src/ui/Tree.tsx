import React, { useMemo, useRef, useState } from 'react';
import { valueEqual } from '../hooks/useControlledGridState.js';
import { useValueState } from '../hooks/useValueState.js';
import { Icon } from '../components/grid/icons.js';

/** One node of a `Tree`. */
export interface TreeNode {
  /** Unique among all nodes. */
  id: string;
  label: React.ReactNode;
  /** Child nodes. A node with none is a leaf. */
  children?: TreeNode[];
  disabled?: boolean;
}

export interface TreeProps {
  nodes: TreeNode[];
  /** Ids of the open nodes. Alone, it sets them on mount and again when it changes. With `onExpandedChange`, the tree is controlled. */
  expanded?: string[];
  /** Ids of the nodes open at first, when `expanded` is not set. */
  defaultExpanded?: string[];
  onExpandedChange?: (expanded: string[]) => void;
  /** The id of the chosen node. Alone, it sets it on mount and again when it changes. With `onSelect`, the tree is controlled. */
  selected?: string | null;
  onSelect?: (id: string, node: TreeNode) => void;
  /** Accessible name of the tree. */
  label?: string;
  className?: string;
}

interface Flat {
  node: TreeNode;
  depth: number;
  parent: string | null;
  setSize: number;
  index: number;
}

function flatten(nodes: TreeNode[], open: ReadonlySet<string>, depth = 0, parent: string | null = null, out: Flat[] = []): Flat[] {
  nodes.forEach((node, index) => {
    out.push({ node, depth, parent, setSize: nodes.length, index });
    if (node.children?.length && open.has(node.id)) flatten(node.children, open, depth + 1, node.id, out);
  });
  return out;
}

/**
 * A tree in the grid's look, using the ARIA tree pattern. Arrow Up and Down move between nodes, Right opens a
 * node or moves into it, Left closes it or moves to its parent, Home and End go to the ends, and Enter or Space
 * chooses the node. Use it inside a themed element, such as `GridTheme`.
 */
export function Tree({ nodes, expanded, defaultExpanded, onExpandedChange, selected, onSelect, label, className }: TreeProps) {
  const [ownOpen, setOwnOpen] = useValueState<string[]>(expanded, defaultExpanded ?? [], expanded !== undefined && onExpandedChange !== undefined, valueEqual);
  const [ownSelected, setOwnSelected] = useValueState<string | null>(selected, null, selected !== undefined && onSelect !== undefined);
  const [focusId, setFocusId] = useState<string | null>(null);
  const open = useMemo(() => new Set(ownOpen), [ownOpen]);
  const chosen = ownSelected;
  const rows = useMemo(() => flatten(nodes, open), [nodes, open]);
  const root = useRef<HTMLUListElement | null>(null);
  const active = rows.find((r) => r.node.id === (focusId ?? chosen))?.node.id ?? rows.find((r) => !r.node.disabled)?.node.id;

  const setOpen = (id: string, on: boolean) => {
    const next = on ? [...open, id] : [...open].filter((x) => x !== id);
    setOwnOpen(next);
    onExpandedChange?.(next);
  };
  const choose = (node: TreeNode) => {
    if (node.disabled) return;
    setOwnSelected(node.id);
    onSelect?.(node.id, node);
  };
  const focusRow = (id: string) => {
    setFocusId(id);
    requestAnimationFrame(() => Array.from(root.current?.querySelectorAll<HTMLElement>('[role="treeitem"]') ?? []).find((el) => el.dataset.nodeId === id)?.focus());
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    const at = rows.findIndex((r) => r.node.id === active);
    if (at < 0) return;
    const { node, parent } = rows[at];
    const branch = Boolean(node.children?.length);
    const go = (i: number) => {
      const target = rows[Math.max(0, Math.min(rows.length - 1, i))];
      if (target) focusRow(target.node.id);
    };
    const rtl = root.current?.closest('[dir]')?.getAttribute('dir') === 'rtl';
    const openKey = rtl ? 'ArrowLeft' : 'ArrowRight';
    const closeKey = rtl ? 'ArrowRight' : 'ArrowLeft';
    if (e.key === 'ArrowDown') go(at + 1);
    else if (e.key === 'ArrowUp') go(at - 1);
    else if (e.key === 'Home') go(0);
    else if (e.key === 'End') go(rows.length - 1);
    else if (e.key === openKey) {
      if (!branch) return;
      if (!open.has(node.id)) setOpen(node.id, true);
      else go(at + 1);
    } else if (e.key === closeKey) {
      if (branch && open.has(node.id)) setOpen(node.id, false);
      else if (parent) focusRow(parent);
    } else if (e.key === 'Enter' || e.key === ' ') choose(node);
    else return;
    e.preventDefault();
  };

  return (
    <ul ref={root} role="tree" aria-label={label} className={`cg-uitree${className ? ` ${className}` : ''}`} onKeyDown={onKeyDown}>
      {rows.map(({ node, depth, setSize, index }) => {
        const branch = Boolean(node.children?.length);
        return (
          <li
            key={node.id}
            role="treeitem"
            data-node-id={node.id}
            aria-level={depth + 1}
            aria-setsize={setSize}
            aria-posinset={index + 1}
            aria-expanded={branch ? open.has(node.id) : undefined}
            aria-selected={chosen === node.id}
            aria-disabled={node.disabled || undefined}
            tabIndex={node.id === active ? 0 : -1}
            className={`cg-uitree-item${chosen === node.id ? ' cg-uitree-item-selected' : ''}`}
            style={{ paddingInlineStart: 6 + depth * 16 }}
            onClick={(e) => {
              e.stopPropagation();
              setFocusId(node.id);
              choose(node);
            }}
            onFocus={(e) => e.target === e.currentTarget && setFocusId(node.id)}
          >
            <span
              className="cg-uitree-toggle"
              aria-hidden="true"
              onClick={(e) => {
                if (!branch || node.disabled) return;
                e.stopPropagation();
                setOpen(node.id, !open.has(node.id));
              }}
            >
              {branch && <Icon name={open.has(node.id) ? 'chevronDown' : 'chevronRight'} size={11} />}
            </span>
            <span className="cg-uitree-label">{node.label}</span>
          </li>
        );
      })}
    </ul>
  );
}
