import type { GridState } from '@cobalt-grid/core';
import type { ElementColumn } from './renderers.js';

/**
 * Attributes whose features live in the column extras part. The first four are watched by the grid. `user-columns` is read when the
 * menu opens, and `column-events` asks for the events of renamed, edited and dragged-out columns for changes made from code.
 */
export const EXTRAS_ATTRS = ['undo-column-changes', 'highlight-hovered-column', 'column-resize-mode', 'auto-height', 'user-columns', 'column-events'];

/**
 * The grid sets an attribute or a column option that the column extras part works. Asked once the header part has loaded, which is
 * as the grid is drawn, so the first load holds only the answer.
 */
export function extrasNeeded<T>(s: GridState<T>, host: Element): boolean {
  return Boolean((host as { columnDragImage?: unknown }).columnDragImage) || EXTRAS_ATTRS.some((a) => host.hasAttribute(a)) || s.visibleColumns.some((col) => {
    const c = col as ElementColumn<T>;
    return c.copyButton || c.longText || c.renameable || c.headerCheckAll || c.headerTooltipRenderer || c.autoHeight || c.responsive;
  });
}

/** A column has content from the app for its header cell or its floating filter, which a part draws. See `ext/header-slots.ts`. */
export function slotsNeeded<T>(s: GridState<T>): boolean {
  return s.visibleColumns.some((col) => {
    const c = col as ElementColumn<T>;
    return c.headerIcon || c.headerButtons?.length || c.headerRenderer || c.floatingFilterComponent;
  });
}
