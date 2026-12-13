import React, { useState } from 'react';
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
  const toggleOpen = (id: string) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  const draw = (list: ValueTreeNode[], level: number): React.ReactNode => (
    <ul role={level === 1 ? 'tree' : 'group'} className="cg-value-tree" aria-label={level === 1 ? t('filterValues') : undefined}>
      {list.map((node) => {
        const branch = node.children.length > 0;
        const expanded = branch && (openAll || open.has(node.id));
        const check = treeCheck(node, isChecked);
        return (
          <li key={node.id} role="treeitem" aria-level={level} aria-expanded={branch ? expanded : undefined} aria-selected={undefined}>
            <div className="cg-check-row cg-tree-row" style={{ paddingInlineStart: 6 + (level - 1) * 14 }}>
              {branch ? (
                <button type="button" className="cg-tree-toggle" aria-label={t('toggleGroup')} aria-expanded={expanded} onClick={() => toggleOpen(node.id)}>
                  <Icon name={expanded ? 'chevronDown' : 'chevronRight'} size={12} />
                </button>
              ) : (
                <span className="cg-tree-toggle" aria-hidden="true" />
              )}
              <label className="cg-tree-label">
                <input
                  type="checkbox"
                  className="cg-checkbox"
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
