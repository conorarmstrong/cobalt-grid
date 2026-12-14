import { buildValueTree, datePath, searchValueTree, treeCheck, type ValueTreeNode } from '@cobalt-grid/dom/row-extras';
import { toISODate } from '@cobalt-grid/core';
import { el } from './dom.js';
import type { Translate } from './locale.js';

export interface ValueTreeInput {
  values: unknown[];
  /** The search text, lower case */
  search: string;
  /** `true` for a date column's year, month and day, or a function that gives the path of a value */
  spec: boolean | ((value: unknown) => string[] | null);
  locale?: string;
  label: (value: unknown) => string;
  isChecked: (value: unknown) => boolean;
  /** Ticks or unticks every value at or below a node */
  onToggle: (values: unknown[], checked: boolean) => void;
  /** The nodes that are open, which the caller keeps between draws */
  open: Set<string>;
  t: Translate;
}

const isBlank = (v: unknown) => v === null || v === undefined || v === '';

/** The value list of a set filter as a tree, with a three-state box on every node. A search opens every node it leaves. */
export function drawValueTree(input: ValueTreeInput): HTMLElement {
  const { values, spec, locale, label, isChecked, onToggle, open, t } = input;
  const path = typeof spec === 'function' ? (v: unknown) => (isBlank(v) ? null : spec(v)) : (v: unknown) => datePath(v, locale);
  // Dates run oldest first, so the months stay in order
  const list = typeof spec === 'function' ? values : [...values].sort((a, b) => (toISODate(a) ?? '￿').localeCompare(toISODate(b) ?? '￿'));
  const nodes = searchValueTree(buildValueTree(list, path, label), input.search);
  const openAll = input.search !== '';
  const root = el('ul', 'vtree', { role: 'tree', 'aria-label': t('filterValues') });
  const isOpen = (n: ValueTreeNode) => n.children.length > 0 && (openAll || open.has(n.id));
  const redraw = () => {
    const keep = (root.getRootNode() as Document | ShadowRoot).activeElement?.getAttribute('data-tree-id');
    root.replaceChildren(...draw(nodes, 1));
    if (keep) Array.from(root.querySelectorAll<HTMLElement>('[role=treeitem]')).find((n) => n.dataset.treeId === keep)?.focus();
  };
  const draw = (level: ValueTreeNode[], depth: number): HTMLElement[] =>
    level.map((node) => {
      const branch = node.children.length > 0;
      const expanded = isOpen(node);
      const check = treeCheck(node, isChecked);
      const item = el('li', undefined, { role: 'treeitem', 'data-tree-id': node.id, 'aria-level': String(depth), 'aria-checked': check === 'mixed' ? 'mixed' : String(check === 'on'), tabindex: '-1' });
      if (branch) item.setAttribute('aria-expanded', String(expanded));
      const row = el('div', 'vrow');
      row.style.paddingInlineStart = `${6 + (depth - 1) * 14}px`;
      const toggle = el('button', 'vtoggle', { type: 'button', tabindex: '-1', 'aria-label': t('toggleGroup') });
      if (branch) {
        toggle.textContent = expanded ? '▾' : '▸';
        toggle.addEventListener('click', () => {
          if (!open.delete(node.id)) open.add(node.id);
          redraw();
        });
      } else toggle.disabled = true;
      const box = el('label', 'ck');
      const check1 = el('input', undefined, { type: 'checkbox', tabindex: '-1' });
      check1.checked = check === 'on';
      check1.indeterminate = check === 'mixed';
      check1.addEventListener('change', () => onToggle(node.values, check1.checked));
      const text = el('span');
      text.textContent = node.label;
      box.append(check1, text);
      row.append(toggle, box);
      item.appendChild(row);
      if (expanded) {
        const group = el('ul', 'vtree', { role: 'group' });
        group.append(...draw(node.children, depth + 1));
        item.appendChild(group);
      }
      item.addEventListener('keydown', (e) => {
        if (e.target !== item || e.altKey || e.ctrlKey || e.metaKey) return;
        const items = Array.from(root.querySelectorAll<HTMLElement>('[role=treeitem]'));
        const at = items.indexOf(item);
        const go = (i: number) => {
          e.preventDefault();
          e.stopPropagation();
          items[Math.max(0, Math.min(items.length - 1, i))]?.focus();
        };
        if (e.key === 'ArrowDown') go(at + 1);
        else if (e.key === 'ArrowUp') go(at - 1);
        else if (e.key === 'Home') go(0);
        else if (e.key === 'End') go(items.length - 1);
        else if (e.key === ' ') {
          e.preventDefault();
          e.stopPropagation();
          onToggle(node.values, check !== 'on');
        } else if ((e.key === 'ArrowRight' || e.key === 'ArrowLeft') && branch) {
          // Right opens and Left closes, turned around when the text runs right to left
          const rtl = item.closest('[dir]')?.getAttribute('dir') === 'rtl';
          const opens = (e.key === 'ArrowRight') !== rtl;
          if (opens !== expanded && !openAll) {
            e.preventDefault();
            e.stopPropagation();
            if (opens) open.add(node.id);
            else open.delete(node.id);
            redraw();
          }
        }
      });
      return item;
    });
  redraw();
  const first = root.querySelector<HTMLElement>('[role=treeitem]');
  if (first) first.tabIndex = 0;
  return root;
}
