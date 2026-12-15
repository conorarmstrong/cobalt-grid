import { nothing, render, type TemplateResult } from 'lit';
import type { GridRow } from '@cobalt-grid/core';
import type { ElementColumn } from '@cobalt-grid/web-components';
import type { CellRendererParams, CobaltGridElement, Data, EventDetails } from './events.js';

export type { CellRendererParams, ContextMenuParams, GridImportOptions, LocaleText, MenuEntry, PasteResult, WebComponentTheme, CobaltGridElement, CellEditDetail, SortChangeDetail, RowClickDetail, FilterChangeDetail, ZoomChangeDetail, CellsChangedDetail, RowSelectionChangeDetail, ExportDetail, ImportDetail, CellClickDetail, RowDblClickDetail, SelectionChangeDetail, PageChangeDetail, ColumnChangeDetail, ColumnFilterChangeDetail, GroupToggleDetail, ClipboardDetail, ScrollDetail, LoadDetail, LoadErrorDetail, MenuOpenDetail, SwipeActions, RefreshDetail, SwipeActionDetail, CellNotesChangeDetail, ChartChangeDetail, MergeChangeDetail, PivotDrillDownDetail, PivotTreeMapClickDetail, EventDetails as CobaltGridEventDetails, RowOptions, RowResizedDetail, FilterBoxDetail, RowsMovedDetail, RowsDragEndDetail, SavedFiltersChangeDetail, ColumnRenamedDetail, ColumnsEditedDetail, ColumnDragOutsideDetail, PropertyChangeDetail, SideBarChangeDetail, GanttShiftDetail, GanttScheduleDetail, GanttResizeDetail, GanttLinkDetail, GanttProgressDetail, ElementGanttAllow, PinnedAreaChangeDetail, CardMoveDetail, ItemEditDetail, ItemCreateDetail, ItemDeleteDetail } from './events.js';
export type { ElementColumn } from '@cobalt-grid/web-components';


/** What a Lit `@cobalt-*` listener gets: `@cobalt-cell-edit=${(e: CobaltGridEvent<'cobalt-cell-edit'>) => ...}`. */
export type CobaltGridEvent<K extends keyof EventDetails> = CustomEvent<EventDetails[K]>;

declare global {
  interface HTMLElementTagNameMap {
    'cobalt-grid': CobaltGridElement<Data>;
  }
  interface HTMLElementEventMap {
    'cobalt-cell-edit': CobaltGridEvent<'cobalt-cell-edit'>;
    'cobalt-sort-change': CobaltGridEvent<'cobalt-sort-change'>;
    'cobalt-row-click': CobaltGridEvent<'cobalt-row-click'>;
    'cobalt-filter-change': CobaltGridEvent<'cobalt-filter-change'>;
    'cobalt-rows-changed': CobaltGridEvent<'cobalt-rows-changed'>;
    'cobalt-export': CobaltGridEvent<'cobalt-export'>;
    'cobalt-import': CobaltGridEvent<'cobalt-import'>;
    'cobalt-zoom-change': CobaltGridEvent<'cobalt-zoom-change'>;
    'cobalt-paste': CobaltGridEvent<'cobalt-paste'>;
    'cobalt-cells-changed': CobaltGridEvent<'cobalt-cells-changed'>;
    'cobalt-row-selection-change': CobaltGridEvent<'cobalt-row-selection-change'>;
    'cobalt-selection-change': CobaltGridEvent<'cobalt-selection-change'>;
    'cobalt-page-change': CobaltGridEvent<'cobalt-page-change'>;
    'cobalt-column-change': CobaltGridEvent<'cobalt-column-change'>;
    'cobalt-column-filter-change': CobaltGridEvent<'cobalt-column-filter-change'>;
    'cobalt-group-open': CobaltGridEvent<'cobalt-group-open'>;
    'cobalt-group-close': CobaltGridEvent<'cobalt-group-close'>;
    'cobalt-cell-click': CobaltGridEvent<'cobalt-cell-click'>;
    'cobalt-row-dblclick': CobaltGridEvent<'cobalt-row-dblclick'>;
    'cobalt-copy': CobaltGridEvent<'cobalt-copy'>;
    'cobalt-cut': CobaltGridEvent<'cobalt-cut'>;
    'cobalt-scroll': CobaltGridEvent<'cobalt-scroll'>;
    'cobalt-load': CobaltGridEvent<'cobalt-load'>;
    'cobalt-load-error': CobaltGridEvent<'cobalt-load-error'>;
    'cobalt-menu-open': CobaltGridEvent<'cobalt-menu-open'>;
    'cobalt-menu-close': CobaltGridEvent<'cobalt-menu-close'>;
    'cobalt-filter-opened': CobaltGridEvent<'cobalt-filter-opened'>;
    'cobalt-filter-closed': CobaltGridEvent<'cobalt-filter-closed'>;
    'cobalt-rows-moved': CobaltGridEvent<'cobalt-rows-moved'>;
    'cobalt-rows-drag-end': CobaltGridEvent<'cobalt-rows-drag-end'>;
    'cobalt-saved-filters-change': CobaltGridEvent<'cobalt-saved-filters-change'>;
    'cobalt-column-renamed': CobaltGridEvent<'cobalt-column-renamed'>;
    'cobalt-columns-edited': CobaltGridEvent<'cobalt-columns-edited'>;
    'cobalt-column-drag-outside': CobaltGridEvent<'cobalt-column-drag-outside'>;
    'cobalt-row-resized': CobaltGridEvent<'cobalt-row-resized'>;
    'cobalt-refresh': CobaltGridEvent<'cobalt-refresh'>;
    'cobalt-swipe-action': CobaltGridEvent<'cobalt-swipe-action'>;
    'cobalt-cell-notes-change': CobaltGridEvent<'cobalt-cell-notes-change'>;
    'cobalt-merge-change': CobaltGridEvent<'cobalt-merge-change'>;
    'cobalt-chart-change': CobaltGridEvent<'cobalt-chart-change'>;
    'cobalt-pivot-drill-down': CobaltGridEvent<'cobalt-pivot-drill-down'>;
    'cobalt-pivot-tree-map-click': CobaltGridEvent<'cobalt-pivot-tree-map-click'>;
    'cobalt-pinned-area-change': CobaltGridEvent<'cobalt-pinned-area-change'>;
    'cobalt-property-change': CobaltGridEvent<'cobalt-property-change'>;
    'cobalt-side-bar-change': CobaltGridEvent<'cobalt-side-bar-change'>;
    'cobalt-gantt-shift': CobaltGridEvent<'cobalt-gantt-shift'>;
    'cobalt-gantt-schedule': CobaltGridEvent<'cobalt-gantt-schedule'>;
    'cobalt-gantt-resize': CobaltGridEvent<'cobalt-gantt-resize'>;
    'cobalt-gantt-link': CobaltGridEvent<'cobalt-gantt-link'>;
    'cobalt-gantt-progress': CobaltGridEvent<'cobalt-gantt-progress'>;
    'cobalt-card-move': CobaltGridEvent<'cobalt-card-move'>;
    'cobalt-item-edit': CobaltGridEvent<'cobalt-item-edit'>;
    'cobalt-item-create': CobaltGridEvent<'cobalt-item-create'>;
    'cobalt-item-delete': CobaltGridEvent<'cobalt-item-delete'>;
  }
}

/**
 * Loads and registers `<cobalt-grid>`. The element module extends `HTMLElement` when it loads, so a Lit app that
 * renders on the server calls this from `connectedCallback` or `firstUpdated`, which only run in a browser.
 */
export async function defineCobaltGrid(): Promise<void> {
  await import('@cobalt-grid/web-components');
  await customElements.whenDefined('cobalt-grid');
}

/**
 * Draws a column's cells with a Lit template. Spread it into the column:
 * `{ key: 'status', title: 'Status', ...litCell(({ value }) => html\`<b>\${value}</b>\`) }`.
 * The cell is drawn again when it shows new data, and cleared when it stops showing this column.
 */
export function litCell(draw: (params: CellRendererParams) => TemplateResult): Pick<ElementColumn, 'mountCell' | 'unmountCell'> {
  return {
    mountCell: (host, params) => render(draw(params), host),
    unmountCell: (host) => render(nothing, host),
  };
}

/** Draws the panel of an expanded master-detail row with a Lit template. Assign it to `grid.renderDetailRow`. */
export function litDetail(draw: (row: GridRow<Data>) => TemplateResult): (row: GridRow<Data>, host: HTMLElement) => () => void {
  return (row, host) => {
    render(draw(row), host);
    return () => render(nothing, host);
  };
}
