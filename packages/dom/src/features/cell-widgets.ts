import { parseInlineMarkdown, safeHref, type ColumnDef, type GridRow, type MarkdownNode, type RowAction } from '@cobalt-grid/core';
import type { ContentBuilder, FeatureHooks, RenderFeature } from '../contracts/feature.js';
import type { CellContent, CellParams } from '../contracts/model.js';
import type { VNode } from '../contracts/vnode.js';
import { Dirty, type GridView } from '../contracts/view.js';
import { actionIconNode, isActionIcon } from './action-icons.js';
import { sparklineNode } from './sparkline-nodes.js';

// Cells of a column whose `dataType` runs code in the cell: sparkline, link, button, actions and markdown. They are drawn as nodes, with
// no framework. Clicks and keys in the controls are read from the view's host, so the element and the wrappers need no handler of their own.
// The address of a link, an action or a markdown link is checked with `safeHref`, and one that fails is drawn as text.

/** The data types this feature draws */
export const WIDGET_TYPES: ReadonlySet<string> = new Set(['sparkline', 'link', 'button', 'actions', 'markdown']);

/** What the `data-cg-action` of a control starts with. The key of the action follows, so an action never takes the name of one the view draws. */
const PREFIX = 'act:';
const MORE = 'more';

/** The actions of a row, with those a bad `actions` function or entry would break left out */
export function rowActions<T>(col: ColumnDef<T>, row: GridRow<T>): RowAction<T>[] {
  if (!col.actions || row.kind === 'group' || row.kind === 'detail' || row.kind === 'loading') return [];
  let list: unknown;
  try {
    list = col.actions(row);
  } catch {
    return [];
  }
  if (!Array.isArray(list)) return [];
  const seen = new Set<string>();
  return list.filter((a): a is RowAction<T> => {
    if (!a || typeof a !== 'object' || typeof a.key !== 'string' || typeof a.label !== 'string' || seen.has(a.key)) return false;
    seen.add(a.key);
    return true;
  });
}

const isEmpty = (v: unknown): boolean => v === null || v === undefined || v === '';
const EMPTY: CellContent = { kind: 'empty' };
const nodes = (...n: VNode[]): CellContent => ({ kind: 'nodes', nodes: n });
const text = (t: string): VNode => ({ tag: '#text', text: t });

function markdownNodes(list: MarkdownNode[], prefix = ''): VNode[] {
  return list.map((n, i): VNode => {
    const key = `${prefix}${i}`;
    switch (n.type) {
      case 'text':
        return { ...text(n.text), key };
      case 'code':
        return { tag: 'code', key, text: n.text };
      case 'break':
        return { tag: 'br', key };
      case 'strong':
      case 'em':
      case 'del':
        return { tag: n.type, key, children: markdownNodes(n.children, `${key}.`) };
      case 'link': {
        const href = safeHref(n.href);
        // An address the grid will not follow leaves the words of the link, as text
        if (!href) return { tag: 'span', key, children: markdownNodes(n.children, `${key}.`) };
        return { tag: 'a', key, attrs: { href, target: '_blank', rel: 'noopener noreferrer', tabindex: -1 }, children: markdownNodes(n.children, `${key}.`) };
      }
    }
  });
}

/** The buttons and links of a cell. Not in the tab order: Enter on the cell moves focus to the first, and the arrow keys move between them. */
function actionsNode<T>(col: ColumnDef<T>, list: RowAction<T>[], t: (key: string) => string): VNode | null {
  if (list.length === 0) return null;
  const visual = (a: RowAction<T>): VNode[] => [
    ...(a.icon && isActionIcon(a.icon) ? [actionIconNode(a.icon, 13)] : a.icon ? [{ tag: 'span', attrs: { 'aria-hidden': 'true' }, text: a.icon }] : []),
    ...(!a.icon ? [{ tag: 'span', cls: 'cg-action-label', text: a.label }] : []),
  ];
  const children: VNode[] = list
    .filter((a) => !a.inMenu)
    .map((a): VNode => {
      const href = a.disabled ? undefined : safeHref(a.href);
      const attrs = { tabindex: -1, 'data-cg-action': PREFIX + a.key, 'aria-label': a.icon ? a.label : undefined, title: a.label };
      return href
        ? { tag: 'a', key: a.key, cls: 'cg-action', attrs: { ...attrs, href }, children: visual(a) }
        : { tag: 'button', key: a.key, cls: 'cg-action', attrs: { ...attrs, type: 'button', disabled: a.disabled === true }, children: visual(a) };
    });
  if (list.some((a) => a.inMenu)) {
    children.push({
      tag: 'button',
      key: MORE,
      cls: 'cg-action cg-action-more',
      attrs: { type: 'button', tabindex: -1, 'data-cg-action': PREFIX + MORE, 'aria-haspopup': 'menu', 'aria-label': t('rowActionsMore'), title: t('rowActionsMore') },
      children: [{ tag: 'span', attrs: { 'aria-hidden': 'true' }, text: '⋯' }],
    });
  }
  return { tag: 'span', cls: 'cg-actions', attrs: { role: 'group', 'aria-label': col.title }, children };
}

type Build<T> = (p: CellParams<T>) => CellContent;

function build<T>(col: ColumnDef<T>, t: (key: string) => string): Build<T> | null {
  const content = col.content;
  switch (col.dataType) {
    case 'sparkline':
      return ({ value }) => {
        const node = Array.isArray(value) ? sparklineNode(value as number[], col.sparkline, t('sparklineLabel')) : null;
        return node ? nodes(node) : EMPTY;
      };
    case 'markdown':
      return ({ value }) => (isEmpty(value) ? EMPTY : nodes({ tag: 'span', cls: 'cg-cell-text cg-markdown', children: markdownNodes(parseInlineMarkdown(value)) }));
    case 'actions':
      return ({ row }) => {
        const node = actionsNode(col, rowActions(col, row), t);
        return node ? nodes(node) : EMPTY;
      };
    case 'link':
      return ({ value, row, formattedValue }) => {
        if (isEmpty(value)) return EMPTY;
        const label = content?.text?.(value, row) ?? formattedValue;
        const href = safeHref(content?.url ? content.url(value, row) : String(value));
        // An address the grid will not follow is shown as the text it is
        if (!href) return nodes({ tag: 'span', cls: 'cg-cell-text', text: label });
        return nodes({ tag: 'span', cls: 'cg-link-cell', children: [actionsNode(col, [{ key: 'link', label, href }], t)!] });
      };
    case 'button':
      return ({ value, row }) => {
        const action: RowAction<T> = { key: 'button', label: content?.text?.(value, row) ?? col.title, disabled: content?.disabled?.(value, row) ?? false };
        return nodes({ tag: 'span', cls: 'cg-button-cell', children: [actionsNode(col, [action], t)!] });
      };
    default:
      return null;
  }
}

const CONTROLS = '[data-cg-action]:not(:disabled)';
const GROUP_KEYS = new Set(['ArrowLeft', 'ArrowRight', 'Home', 'End']);

export const cellWidgets: RenderFeature<never> = {
  id: 'cellWidgets',
  part: 'content',
  cssParts: [],
  deps: Dirty.DATA | Dirty.COLUMNS,
  needed: (_options, state) => state.visibleColumns.some((c) => c.dataType !== undefined && WIDGET_TYPES.has(c.dataType)),
  install(ctx): FeatureHooks<never> {
    const made = new WeakMap<CellParams<never>, CellContent>();
    // The static body has no view, and so no controls to listen to
    const view = ctx.view as GridView<never> | undefined;
    const host = view?.dom.viewport;
    const cleanup: Array<() => void> = [];

    /** Runs the action a control stands for. The row and column come from the cell the control is in. */
    const press = (control: HTMLElement, e: Event): void => {
      const hit = view?.cellAt(control);
      const raw = control.getAttribute('data-cg-action');
      if (!hit || !hit.colKey || !raw?.startsWith(PREFIX)) return;
      const row = ctx.engine.getRowById(hit.rowId);
      const col = ctx.engine.getColumn(hit.colKey);
      if (!row || !col) return;
      const key = raw.slice(PREFIX.length);
      if (col.dataType === 'button') {
        const value = hit.zone === 'body' && ctx.options().cellValue ? ctx.options().cellValue!(hit.ri, hit.ci) : ctx.engine.getCellValue(row, col.key);
        if (!(col.content?.disabled?.(value, row) ?? false)) col.content?.onClick?.({ value, row, column: col });
        return;
      }
      if (col.dataType !== 'actions') return;
      const list = rowActions(col, row);
      if (key === MORE) {
        const items = list
          .filter((a) => a.inMenu)
          .map((a) => ({
            label: a.label,
            icon: a.icon && isActionIcon(a.icon) ? a.icon : undefined,
            disabled: a.disabled,
            onSelect: () => {
              if (a.disabled) return;
              a.onSelect?.(row);
              const href = safeHref(a.href);
              if (href && typeof window !== 'undefined') window.location.assign(href);
            },
          }));
        ctx.options().actionMenu?.(control, items);
        e.stopPropagation();
        return;
      }
      const action = list.find((a) => a.key === key);
      if (action && !action.disabled) action.onSelect?.(row);
    };

    if (host) {
      const on = <K extends keyof HTMLElementEventMap>(type: K, fn: (e: HTMLElementEventMap[K]) => void, capture = false): void => {
        host.addEventListener(type, fn as EventListener, capture);
        cleanup.push(() => host.removeEventListener(type, fn as EventListener, capture));
      };
      const inside = (e: Event): Element | null => (e.target instanceof Element ? e.target.closest('.cg-actions, .cg-markdown a') : null);
      on('click', (e) => {
        const control = e.target instanceof Element ? e.target.closest<HTMLElement>('[data-cg-action^="act:"]') : null;
        if (control && host.contains(control)) press(control, e);
      });
      // A press on a control is not a press on the cell, as in the React grid
      on('mousedown', (e) => inside(e) && e.stopPropagation(), true);
      on('dblclick', (e) => inside(e) && e.stopPropagation(), true);
      on(
        'keydown',
        (e) => {
          const group = e.target instanceof Element ? e.target.closest<HTMLElement>('.cg-actions') : null;
          if (!group) {
            // Enter on a cell with controls moves focus to the first of them
            if (e.key !== 'Enter' || e.target !== host || e.defaultPrevented) return;
            const at = ctx.engine.getState().activeCell;
            const first = at ? view?.getCellEl(at.rowIndex, at.colIndex)?.querySelector<HTMLElement>(CONTROLS) : null;
            if (!first) return;
            e.preventDefault();
            e.stopPropagation();
            first.focus({ preventScroll: true });
            return;
          }
          if (e.key === 'Escape') {
            if (e.defaultPrevented) return;
            e.preventDefault();
            e.stopPropagation();
            host.focus({ preventScroll: true });
            return;
          }
          // The grid would take these for the cell, and the button or link would never be pressed
          if (e.key === 'Enter' || e.key === ' ') {
            e.stopPropagation();
            return;
          }
          if (!GROUP_KEYS.has(e.key)) return;
          const buttons = Array.from(group.querySelectorAll<HTMLElement>(CONTROLS));
          if (buttons.length === 0) return;
          const rtl = group.ownerDocument.defaultView?.getComputedStyle(group).direction === 'rtl';
          const at = buttons.indexOf(group.ownerDocument.activeElement as HTMLElement);
          let next: number;
          if (e.key === 'Home') next = 0;
          else if (e.key === 'End') next = buttons.length - 1;
          else next = Math.max(0, Math.min(buttons.length - 1, at + ((e.key === 'ArrowRight') !== rtl ? 1 : -1)));
          e.preventDefault();
          e.stopPropagation();
          buttons[next].focus({ preventScroll: true });
        },
        true
      );
    }

    return {
      columns: (col) => col.dataType !== undefined && WIDGET_TYPES.has(col.dataType),
      cellContent(col): ContentBuilder<never> | null {
        const fn = build<never>(col, ctx.t as (key: string) => string);
        if (!fn) return null;
        const once = (p: CellParams<never>): CellContent => {
          let c = made.get(p);
          if (!c) made.set(p, (c = fn(p)));
          return c;
        };
        return {
          build: once,
          // What the cell shows is what the nodes say, so two equal outputs are the same cell
          key: (p) => {
            const c = once(p);
            return c.kind === 'nodes' ? JSON.stringify(c.nodes) : '';
          },
        };
      },
      dispose() {
        for (const off of cleanup.splice(0)) off();
      },
    };
  },
};
