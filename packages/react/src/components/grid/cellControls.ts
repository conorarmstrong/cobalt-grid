import type { ColumnDef } from '@cobalt-grid/core';

export const ACTION_BUTTON = '[data-cg-action]:not(:disabled)';

/** Moves focus to the first enabled button of an actions cell. False when there is none. */
export function focusRowActions(cell: HTMLElement | null): boolean {
  const first = cell?.querySelector<HTMLElement>(ACTION_BUTTON);
  if (!first) return false;
  first.focus({ preventScroll: true });
  return true;
}

const CONTROL = [
  '[data-cg-action]:not(:disabled)',
  'a[href]',
  'button:not(:disabled)',
  'input:not(:disabled):not([type="hidden"])',
  'select:not(:disabled)',
  'textarea:not(:disabled)',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

/**
 * Moves focus to the first control in a cell that the app drew into it: a link, a button, an input or
 * anything with a tab stop. The grid's own controls, which have `tabindex="-1"`, are left alone.
 * False when there is none.
 */
export function focusCellControl(cell: HTMLElement | null): boolean {
  if (!cell) return false;
  for (const el of cell.querySelectorAll<HTMLElement>(CONTROL)) {
    if (el.closest('[hidden], [inert]') || el.getAttribute('aria-hidden') === 'true') continue;
    if (el.getAttribute('tabindex') === '-1' && !el.hasAttribute('data-cg-action')) continue;
    el.focus({ preventScroll: true });
    if (document.activeElement === el) return true;
  }
  return false;
}

/** Whether a key came from a control inside a cell of the body, not from the grid, an editor or the header */
export function inBodyCell(target: EventTarget | null, grid: HTMLElement): boolean {
  if (!(target instanceof Element) || target === grid) return false;
  const cell = target.closest('[role="gridcell"]');
  return cell !== null && grid.contains(cell);
}

/** Types whose cell holds a button or link that Enter on the cell moves focus to. */
export function hasCellControls(col: Pick<ColumnDef<unknown>, 'dataType'> | undefined): boolean {
  return col?.dataType === 'actions' || col?.dataType === 'link' || col?.dataType === 'button';
}
