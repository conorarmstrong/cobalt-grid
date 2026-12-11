import React from 'react';
import type { ColumnDef, GridRow, RowAction } from '@cobalt-grid/core';
import { Icon, isIconName } from './icons.js';
import type { Translate } from './locale.js';
import type { MenuEntry } from './Menus.js';

/** Only these kinds of address can be followed from an action. Anything else, such as `javascript:`, is dropped. */
export function safeHref(href: string | undefined): string | undefined {
  if (!href) return undefined;
  // Browsers ignore control characters and spaces inside a scheme, so `java\tscript:` is `javascript:`
  const compact = href.replace(/[\u0000-\u0020]/g, '');
  if (/^(?:https?:|mailto:|tel:)/i.test(compact)) return href.trim();
  if (/^[a-z][a-z0-9+.-]*:/i.test(compact)) return undefined;
  return href.trim();
}

/** The actions of a row, with those a bad `actions` function or entry would break left out. */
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

const BUTTON = '[data-cg-action]:not(:disabled)';

/** Moves focus to the first enabled button of an actions cell. False when there is none. */
export function focusRowActions(cell: HTMLElement | null): boolean {
  const first = cell?.querySelector<HTMLElement>(BUTTON);
  if (!first) return false;
  first.focus({ preventScroll: true });
  return true;
}

interface ActionsCellProps<T> {
  row: GridRow<T>;
  col: ColumnDef<T>;
  t: Translate;
  openMenu?: (anchor: HTMLElement, items: MenuEntry[]) => void;
}

/**
 * Buttons for the row's actions, and a menu button for those marked `inMenu`. The buttons are not
 * in the tab order: Enter on the cell moves focus to the first, the arrow keys move between them,
 * and Escape gives focus back to the grid.
 */
export function ActionsCell<T>({ row, col, t, openMenu }: ActionsCellProps<T>) {
  const actions = rowActions(col, row);
  if (actions.length === 0) return null;
  const inline = actions.filter((a) => !a.inMenu);
  const menu = actions.filter((a) => a.inMenu);

  const run = (a: RowAction<T>) => {
    if (a.disabled) return;
    a.onSelect?.(row);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLElement>) => {
    const key = e.key;
    if (key === 'Escape') {
      if (e.defaultPrevented) return;
      e.preventDefault();
      e.stopPropagation();
      e.currentTarget.closest<HTMLElement>('[role="grid"], [role="treegrid"]')?.focus({ preventScroll: true });
      return;
    }
    // The grid would take these for the cell, and the button or link would never be pressed
    if (key === 'Enter' || key === ' ') {
      e.stopPropagation();
      return;
    }
    if (key !== 'ArrowLeft' && key !== 'ArrowRight' && key !== 'Home' && key !== 'End') return;
    const buttons = Array.from(e.currentTarget.querySelectorAll<HTMLElement>(BUTTON));
    if (buttons.length === 0) return;
    const rtl = getComputedStyle(e.currentTarget).direction === 'rtl';
    const at = buttons.indexOf(document.activeElement as HTMLElement);
    let next: number;
    if (key === 'Home') next = 0;
    else if (key === 'End') next = buttons.length - 1;
    else {
      const step = (key === 'ArrowRight') !== rtl ? 1 : -1;
      next = Math.max(0, Math.min(buttons.length - 1, at + step));
    }
    e.preventDefault();
    e.stopPropagation();
    buttons[next].focus({ preventScroll: true });
  };

  const visual = (a: RowAction<T>) => (
    <>
      {a.icon && isIconName(a.icon) ? <Icon name={a.icon} size={13} /> : a.icon ? <span aria-hidden="true">{a.icon}</span> : null}
      {!a.icon && <span className="cg-action-label">{a.label}</span>}
    </>
  );

  return (
    <span
      className="cg-actions"
      role="group"
      aria-label={col.title}
      onKeyDown={onKeyDown}
      onMouseDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      {inline.map((a) => {
        const href = a.disabled ? undefined : safeHref(a.href);
        if (href) {
          return (
            <a
              key={a.key}
              className="cg-action"
              href={href}
              tabIndex={-1}
              data-cg-action={a.key}
              aria-label={a.icon ? a.label : undefined}
              title={a.label}
              onClick={() => run(a)}
            >
              {visual(a)}
            </a>
          );
        }
        return (
          <button
            key={a.key}
            type="button"
            className="cg-action"
            tabIndex={-1}
            data-cg-action={a.key}
            disabled={a.disabled}
            aria-label={a.icon ? a.label : undefined}
            title={a.label}
            onClick={() => run(a)}
          >
            {visual(a)}
          </button>
        );
      })}
      {menu.length > 0 && (
        <button
          type="button"
          className="cg-action cg-action-more"
          tabIndex={-1}
          data-cg-action="more"
          aria-haspopup="menu"
          aria-label={t('rowActionsMore')}
          title={t('rowActionsMore')}
          onClick={(e) => {
            const items: MenuEntry[] = menu.map((a) => ({
              label: a.label,
              icon: a.icon && isIconName(a.icon) ? a.icon : undefined,
              disabled: a.disabled,
              onSelect: () => {
                run(a);
                const href = safeHref(a.href);
                if (href && !a.disabled && typeof window !== 'undefined') window.location.assign(href);
              },
            }));
            openMenu?.(e.currentTarget, items);
          }}
        >
          <span aria-hidden="true">{'⋯'}</span>
        </button>
      )}
    </span>
  );
}
