import path from 'node:path';
import { afterEach, describe, it, expect, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import { GridEngine } from '@cobalt-grid/core';
import CobaltGrid from '../CobaltGrid.svelte';
import { reactive } from './state.svelte.js';
import Harness from './Harness.svelte';
import Cells from './Cells.svelte';
import Swap from './Swap.svelte';
import type { CobaltGridMethods } from '../CobaltGrid.svelte.js';
import type { CobaltGridProps } from '../props.js';

const columns = [
  { key: 'name', title: 'Name' },
  { key: 'qty', title: 'Qty', dataType: 'number' as const },
];
const rows = [
  { id: 1, name: 'Widgets', qty: 4 },
  { id: 2, name: 'Gadgets', qty: 9 },
];

type GridEl = HTMLElement & { rows: Array<{ id: unknown; data: Record<string, unknown> }>; columns: unknown[] };

const live: Array<Record<string, unknown>> = [];
function put<C extends typeof CobaltGrid | typeof Harness | typeof Cells | typeof Swap>(Component: C, props: CobaltGridProps) {
  const target = document.createElement('div');
  document.body.append(target);
  const app = mount(Component as typeof CobaltGrid, { target, props }) as Record<string, unknown> & CobaltGridMethods;
  live.push(app);
  return { app, target, el: () => target.querySelector('cobalt-grid') as GridEl };
}
async function ready() {
  await customElements.whenDefined('cobalt-grid');
  await vi.waitFor(() => expect(document.querySelector('cobalt-grid')).not.toBeNull());
  await new Promise((r) => setTimeout(r, 20));
  flushSync();
}

afterEach(() => {
  while (live.length) void unmount(live.pop()!);
  document.body.innerHTML = '';
});

describe('@cobalt-grid/svelte', () => {
  it('maps props to attributes and element properties', async () => {
    const { el } = put(CobaltGrid, { columns, rows, theme: 'alpine', height: '300px', editable: true, pagination: true, pageSize: 10, zoom: 1.5 });
    await ready();
    expect(el().tagName.toLowerCase()).toBe('cobalt-grid');
    expect(el().getAttribute('theme')).toBe('alpine');
    expect(el().getAttribute('height')).toBe('300px');
    expect(el().hasAttribute('editable')).toBe(true);
    expect(el().hasAttribute('pagination')).toBe(true);
    expect(el().getAttribute('page-size')).toBe('10');
    expect(el().getAttribute('zoom')).toBe('1.5');
    expect(el().columns).toHaveLength(2);
    expect(el().rows).toHaveLength(2);
    expect(el().shadowRoot?.textContent).toContain('Widgets');
  });

  it('updates the element when props change', async () => {
    const props = reactive<CobaltGridProps>({ columns, rows, theme: 'alpine', editable: true });
    const { el } = put(CobaltGrid, props);
    await ready();
    props.rows = [...rows, { id: 3, name: 'Gizmos', qty: 1 }];
    props.theme = 'obsidian';
    props.editable = false;
    flushSync();
    await vi.waitFor(() => expect(el().rows).toHaveLength(3));
    expect(el().getAttribute('theme')).toBe('obsidian');
    expect(el().hasAttribute('editable')).toBe(false);
  });

  it('calls the callback props with the event detail', async () => {
    const onSort = vi.fn();
    const onRow = vi.fn();
    const { el } = put(CobaltGrid, { columns, rows, onCobaltSortChange: onSort, onCobaltRowClick: onRow });
    await ready();
    (el().shadowRoot!.querySelector('[role="columnheader"]') as HTMLElement).click();
    expect(onSort).toHaveBeenCalledTimes(1);
    expect(onSort.mock.calls[0][0].sortModel).toHaveLength(1);
    (el().shadowRoot!.querySelector('.cg-body [role="gridcell"]') as HTMLElement).click();
    expect(onRow.mock.calls[0][0].rowId).toBe(2);
  });

  it('passes other attributes through to the element', async () => {
    const { el } = put(CobaltGrid, { columns, rows, 'data-testid': 'grid', class: 'mine' });
    await ready();
    expect(el().getAttribute('data-testid')).toBe('grid');
    expect(el().classList.contains('mine')).toBe(true);
  });

  it('re-emits every event the element fires', async () => {
    const names = [
      'CellEdit', 'SortChange', 'RowClick', 'FilterChange', 'RowsChanged', 'Export', 'ZoomChange', 'Paste', 'CellsChanged',
      'RowSelectionChange', 'SelectionChange', 'PageChange', 'ColumnChange', 'ColumnFilterChange', 'GroupOpen', 'GroupClose',
      'CellClick', 'RowDblclick', 'Copy', 'Cut', 'Scroll', 'Load', 'LoadError', 'MenuOpen', 'MenuClose', 'ColumnRenamed', 'ColumnsEdited', 'ColumnDragOutside',
      'CellClick', 'RowDblclick', 'Copy', 'Cut', 'Scroll', 'Load', 'LoadError', 'MenuOpen', 'MenuClose', 'Refresh', 'SwipeAction',
      'CellClick', 'RowDblclick', 'Copy', 'Cut', 'Scroll', 'Load', 'LoadError', 'MenuOpen', 'MenuClose', 'Refresh', 'SwipeAction', 'RowResized',
      'FilterOpened', 'FilterClosed', 'RowsMoved', 'RowsDragEnd', 'SavedFiltersChange',
    ];
    const spies = Object.fromEntries(names.map((n) => ['onCobalt' + n, vi.fn()]));
    const { el } = put(CobaltGrid, { columns, rows, ...spies });
    await ready();
    for (const n of names) {
      const event = 'cobalt-' + n.replace(/(?<=.)([A-Z])/g, '-$1').toLowerCase();
      el().dispatchEvent(new CustomEvent(event, { detail: { n } }));
      expect(spies['onCobalt' + n], n).toHaveBeenCalledWith({ n });
    }
  });

  it('passes swipeActions, onRefresh and pullToRefresh to the element', async () => {
    const swipeActions = { left: [{ key: 'del', label: 'Delete', onAction: () => undefined }] };
    const onRefresh = () => undefined;
    const { el } = put(CobaltGrid, { columns, rows, swipeActions, onRefresh, pullToRefresh: true });
    await ready();
    expect(el().swipeActions).toBe(swipeActions);
    expect(el().onRefresh).toBe(onRefresh);
    expect(el().hasAttribute('pull-to-refresh')).toBe(true);
  });

  it('passes the header, find, search and pinned area options to the element, and calls the pinned area event prop', async () => {
    const pinnedMaxWidth = { left: 200 };
    const searchOptions = { match: 'any' as const };
    const tooltips = { showDelay: 10 };
    const renderFindBar = () => null;
    const onPin = vi.fn();
    const { el: get } = put(CobaltGrid, { columns, rows, pinnedMaxWidth, searchOptions, tooltips, renderFindBar, resizablePinnedAreas: true, enableFind: true, onCobaltPinnedAreaChange: onPin });
    await ready();
    const el = get() as unknown as HTMLElement & Record<string, unknown>;
    expect(el.pinnedMaxWidth).toBe(pinnedMaxWidth);
    expect(el.searchOptions).toBe(searchOptions);
    expect(el.tooltips).toBe(tooltips);
    expect(el.renderFindBar).toBe(renderFindBar);
    for (const a of ['resizable-pinned-areas', 'enable-find']) expect(el.hasAttribute(a), a).toBe(true);
    el.dispatchEvent(new CustomEvent('cobalt-pinned-area-change', { detail: { side: 'left', width: 100, collapsed: false } }));
    expect(onPin).toHaveBeenCalledWith({ side: 'left', width: 100, collapsed: false });
  });

  it('passes the properties and flags of the lazy parts to the element, and calls their event props', async () => {
    const cellNotes = [{ rowId: 1, colKey: 'name', text: 'check' }];
    const titleBar = { title: 'Orders' };
    const onNotes = vi.fn();
    const { el: get } = put(CobaltGrid, { columns, rows, cellNotes, titleBar, enableCellNotes: true, alwaysShowScrollbars: true, stateMarks: true, tabBehavior: 'leave', onCobaltCellNotesChange: onNotes });
    await ready();
    const el = get() as unknown as HTMLElement & { cellNotes: unknown; titleBar: unknown };
    expect(el.cellNotes).toBe(cellNotes);
    expect(el.titleBar).toBe(titleBar);
    for (const a of ['enable-cell-notes', 'always-show-scrollbars', 'state-marks']) expect(el.hasAttribute(a), a).toBe(true);
    expect(el.getAttribute('tab-behavior')).toBe('leave');
    el.dispatchEvent(new CustomEvent('cobalt-cell-notes-change', { detail: { n: 1 } }));
    expect(onNotes).toHaveBeenCalledWith({ n: 1 });
  });

  it('passes the chart models and the pivot and chart flags, and calls their event props', async () => {
    const chartModels = [{ type: 'bar' as const, category: 'name', series: ['qty'] }];
    const onChart = vi.fn();
    const onDrill = vi.fn();
    const { el: get } = put(CobaltGrid, { columns, rows, chartModels, enableCharts: true, enablePivotSwitch: true, pivotPanel: true, pivotTreeMap: true, pivotDrillDown: true, onCobaltChartChange: onChart, onCobaltPivotDrillDown: onDrill });
    await ready();
    const e = get() as unknown as HTMLElement & { chartModels: unknown; createChart: unknown };
    expect(e.chartModels).toBe(chartModels);
    expect(typeof e.createChart).toBe('function');
    for (const a of ['enable-charts', 'enable-pivot-switch', 'pivot-panel', 'pivot-tree-map', 'pivot-drill-down']) expect(e.hasAttribute(a), a).toBe(true);
    e.dispatchEvent(new CustomEvent('cobalt-chart-change', { detail: { n: 1 } }));
    e.dispatchEvent(new CustomEvent('cobalt-pivot-drill-down', { detail: { n: 2 } }));
    expect(onChart).toHaveBeenCalledWith({ n: 1 });
    expect(onDrill).toHaveBeenCalledWith({ n: 2 });
  });

  it('passes the view modes, the chat and the property grid to the element', async () => {
    const cardView = { breakpoint: 500 };
    const chat = { onAsk: async () => ({}) };
    const propertyGrid = { object: { a: 1 } };
    const onProp = vi.fn();
    const { el: get } = put(CobaltGrid, { columns, rows, cardView, chat, propertyGrid, pageScroll: true, trackDataMutations: true, onCobaltPropertyChange: onProp });
    await ready();
    const el = get() as unknown as HTMLElement & Record<string, unknown>;
    expect(el.cardView).toBe(cardView);
    expect(el.chat).toBe(chat);
    expect(el.propertyGrid).toBe(propertyGrid);
    for (const a of ['page-scroll', 'track-data-mutations']) expect(el.hasAttribute(a), a).toBe(true);
    el.dispatchEvent(new CustomEvent('cobalt-property-change', { detail: { key: 'a' } }));
    expect(onProp).toHaveBeenCalledWith({ key: 'a' });
  });

  it('passes devtools to the element, which has its methods', async () => {
    const { el: get } = put(CobaltGrid, { columns, rows, devtools: true });
    await ready();
    const e = get() as unknown as HTMLElement & Record<string, unknown>;
    expect(e.devtools).toBe(true);
    for (const m of ['openDevtools', 'closeDevtools']) expect(typeof e[m], m).toBe('function');
  });

  it('passes the side bar to the element and calls the handler of its event', async () => {
    const sideBar = { open: 'columns', position: 'start' as const };
    const onBar = vi.fn();
    const { el: get } = put(CobaltGrid, { columns, rows, sideBar, onCobaltSideBarChange: onBar });
    await ready();
    const el = get() as unknown as HTMLElement & Record<string, unknown>;
    expect(el.sideBar).toBe(sideBar);
    el.dispatchEvent(new CustomEvent('cobalt-side-bar-change', { detail: { open: 'filters' } }));
    expect(onBar).toHaveBeenCalledWith({ open: 'filters' });
  });

  it('passes the Gantt view to the element and calls the handlers of its events', async () => {
    const ganttView = { titleField: 'name', startField: 'start', endField: 'end' };
    const onShift = vi.fn();
    const onPlan = vi.fn();
    const onResize = vi.fn();
    const onLink = vi.fn();
    const { el: get } = put(CobaltGrid, { columns, rows, ganttView, onCobaltGanttShift: onShift, onCobaltGanttSchedule: onPlan, onCobaltGanttResize: onResize, onCobaltGanttLink: onLink });
    await ready();
    const el = get() as unknown as HTMLElement & Record<string, unknown>;
    expect(el.ganttView).toBe(ganttView);
    el.dispatchEvent(new CustomEvent('cobalt-gantt-shift', { detail: { rowId: 1, start: '2026-12-08', end: '2026-12-09' } }));
    el.dispatchEvent(new CustomEvent('cobalt-gantt-schedule', { detail: { changes: [] } }));
    expect(onShift).toHaveBeenCalledWith({ rowId: 1, start: '2026-12-08', end: '2026-12-09' });
    expect(onPlan).toHaveBeenCalledWith({ changes: [] });
    el.dispatchEvent(new CustomEvent('cobalt-gantt-resize', { detail: { rowId: 1, edge: 'end', start: '2026-12-08', end: '2026-12-10' } }));
    el.dispatchEvent(new CustomEvent('cobalt-gantt-link', { detail: { rowId: 2, action: 'add', predecessorId: '1', type: 'FS', links: [{ id: '1', type: 'FS', lag: 0 }], value: '1' } }));
    expect(onResize).toHaveBeenCalledWith({ rowId: 1, edge: 'end', start: '2026-12-08', end: '2026-12-10' });
    expect(onLink).toHaveBeenCalledWith({ rowId: 2, action: 'add', predecessorId: '1', type: 'FS', links: [{ id: '1', type: 'FS', lag: 0 }], value: '1' });
  });

  it('calls the handler of the Gantt progress event and takes the allow option of the view', async () => {
    const ganttView = { titleField: 'name', startField: 'start', endField: 'end', allow: { progress: false, move: true } };
    const onProgress = vi.fn();
    const { el: get } = put(CobaltGrid, { columns, rows, ganttView, onCobaltGanttProgress: onProgress });
    await ready();
    const el = get() as unknown as HTMLElement & Record<string, unknown>;
    expect(el.ganttView).toBe(ganttView);
    el.dispatchEvent(new CustomEvent('cobalt-gantt-progress', { detail: { rowId: 1, progress: 55 } }));
    expect(onProgress).toHaveBeenCalledWith({ rowId: 1, progress: 55 });
  });

  it('passes the plain-language filter hook to the element', async () => {
    const naturalLanguageFilter = async () => [];
    const { el: get } = put(CobaltGrid, { columns, rows, naturalLanguageFilter, aiTimeoutMs: 5000 });
    await ready();
    expect((get() as unknown as HTMLElement & Record<string, unknown>).naturalLanguageFilter).toBe(naturalLanguageFilter);
    expect((get() as unknown as HTMLElement & Record<string, unknown>).aiTimeoutMs).toBe(5000);
  });

  it('passes the Kanban and calendar views to the element and calls the handlers of their events', async () => {
    const kanbanView = { laneField: 'stage', titleField: 'title', swimlaneField: 'team', wipLimits: { Done: 3 }, wipBlock: true, orderField: 'n', collapsible: true };
    const calendarView = { titleField: 'title', dateField: 'start' };
    const onMove = vi.fn();
    const onEdit = vi.fn();
    const onCreate = vi.fn();
    const onDelete = vi.fn();
    const { el: get } = put(CobaltGrid, { columns, rows, kanbanView, calendarView, onCobaltCardMove: onMove, onCobaltItemEdit: onEdit, onCobaltItemCreate: onCreate, onCobaltItemDelete: onDelete });
    await ready();
    const el = get() as unknown as HTMLElement & Record<string, unknown>;
    expect(el.kanbanView).toBe(kanbanView);
    expect(el.calendarView).toBe(calendarView);
    el.dispatchEvent(new CustomEvent('cobalt-card-move', { detail: { rowId: 1, lane: 'Done', index: 0, beforeId: null, swimlane: 'Red', order: 2 } }));
    el.dispatchEvent(new CustomEvent('cobalt-item-edit', { detail: { rowId: 1, changes: { title: 'x' } } }));
    el.dispatchEvent(new CustomEvent('cobalt-item-create', { detail: { values: { title: 'y' } } }));
    el.dispatchEvent(new CustomEvent('cobalt-item-delete', { detail: { rowId: 2 } }));
    expect(onMove).toHaveBeenCalledWith({ rowId: 1, lane: 'Done', index: 0, beforeId: null, swimlane: 'Red', order: 2 });
    expect(onEdit).toHaveBeenCalledWith({ rowId: 1, changes: { title: 'x' } });
    expect(onCreate).toHaveBeenCalledWith({ values: { title: 'y' } });
    expect(onDelete).toHaveBeenCalledWith({ rowId: 2 });
  });

  it('binds rows after a cell edit without resetting the grid', async () => {
    let bound: unknown[] = rows;
    const { el } = put(Harness, {
      columns,
      get rows() {
        return bound as never;
      },
      set rows(v) {
        bound = v as never;
      },
      editable: true,
    } as CobaltGridProps);
    await ready();
    const cells = el().shadowRoot!.querySelectorAll('.cg-body [role="gridcell"]');
    cells[0].dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    // The editor opens once the code that loads with the selection is in
    const input = await vi.waitFor(() => el().shadowRoot!.querySelector('.cg-cell-editor') as HTMLInputElement);
    input.value = 'Sprockets';
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    flushSync();
    await new Promise((r) => setTimeout(r, 20));
    expect((bound as Array<{ data: { name: string } }>)[0].data.name).toBe('Sprockets');
    expect(el().rows[0].data.name).toBe('Sprockets');
    // The published rows are not pushed back into the element
    const kept = el().rows;
    el().dispatchEvent(new CustomEvent('cobalt-cells-changed', { detail: { changes: [], source: 'edit' } }));
    flushSync();
    await new Promise((r) => setTimeout(r, 20));
    expect(el().rows).toBe(kept);
  });

  it('gives bind:this the element methods', async () => {
    const { app, el } = put(CobaltGrid, { columns, rows, rowSelection: true });
    await ready();
    expect(app.getElement()).toBe(el());
    expect(app.exportCSV()).toContain('Name,Qty');
    expect(JSON.parse(app.exportJSON())).toHaveLength(2);
    app.setQuickSearch('Gadgets');
    expect(app.exportCSV()).not.toContain('Widgets');
    app.setQuickSearch('');
    expect(app.exportCSV({ delimiter: ';' })).toContain('Name;Qty');
    app.setSelectedRowIds(new Set([2]));
    expect([...app.getSelectedRowIds()]).toEqual([2]);
    expect(() => {
      app.undo();
      app.redo();
    }).not.toThrow();
  });

  it('reaches the extra exports and the file import, and passes their props', async () => {
    const before = vi.fn(() => false);
    const onImport = vi.fn();
    const { app, el } = put(CobaltGrid, { columns, rows, fileImport: { mode: 'replace' }, onBeforeExport: before, onCobaltImport: onImport });
    await ready();
    await vi.waitFor(() => expect((el() as unknown as { fileImport: unknown }).fileImport).toEqual({ mode: 'replace' }));
    expect((el() as unknown as { onBeforeExport: unknown }).onBeforeExport).toBe(before);
    expect((await app.exportJSONL({ columns: ['name'] })).trim().split('\n')).toEqual(['{"name":"Widgets"}', '{"name":"Gadgets"}']);
    await app.exportAs('csv');
    expect(before).toHaveBeenCalledWith(expect.objectContaining({ format: 'csv', rowCount: 2 }));
    const result = await app.importFile(new File(['Name,Qty\nSprockets,3'], 'in.csv'));
    expect(result.imported).toBe(1);
    expect(onImport).toHaveBeenCalledWith(expect.objectContaining({ imported: 1 }));
  });

  it('draws cell and detail snippets into the element', async () => {
    const { el } = put(Cells, { columns, rows, height: '300px', masterDetail: { enabled: true } });
    await ready();
    await vi.waitFor(() => expect(el().shadowRoot?.querySelector('.cg-cell[data-ci="0"] b.pill')?.textContent).toBe('Widgets'));
    (el().shadowRoot?.querySelector('.cg-body .cg-row .cg-expand-btn') as HTMLElement).click();
    await vi.waitFor(() => expect(el().shadowRoot?.querySelector('.cg-row-detail i.more')?.textContent).toBe('Widgets'));
    expect(el().shadowRoot?.querySelector('.cg-cell[data-ci="1"]')?.textContent).toBe('4');
  });

  it('draws a changed cell snippet in mounted cells and clears the detail panel when detail is removed', async () => {
    const swap = reactive<{ cell: 'a' | 'b'; detail: boolean }>({ cell: 'a', detail: true });
    const { el } = put(Swap, { columns, rows, height: '300px', masterDetail: { enabled: true }, swap });
    await ready();
    await vi.waitFor(() => expect(el().shadowRoot?.querySelector('.cg-cell[data-ci="0"] b.pill')?.textContent).toBe('A Widgets'));
    swap.cell = 'b';
    flushSync();
    await vi.waitFor(() => expect(el().shadowRoot?.querySelector('.cg-cell[data-ci="0"] b.pill')?.textContent).toBe('B Widgets'));
    expect((el() as GridEl & { renderDetailRow: unknown }).renderDetailRow).not.toBeNull();
    swap.detail = false;
    flushSync();
    await vi.waitFor(() => expect((el() as GridEl & { renderDetailRow: unknown }).renderDetailRow).toBeNull());
  });

  it('sets read-only and row-resize', async () => {
    const { el } = put(CobaltGrid, { columns, rows, readOnly: true, rowResize: true });
    await ready();
    expect(el().hasAttribute('read-only')).toBe(true);
    expect(el().hasAttribute('row-resize')).toBe(true);
  });

  it('sets hide-header and nonce', async () => {
    const { el } = put(CobaltGrid, { columns, rows, hideHeader: true, nonce: 'abc' });
    await ready();
    expect(el().hasAttribute('hide-header')).toBe(true);
    expect(el().getAttribute('nonce')).toBe('abc');
  });

  it('passes autoMergeColumns and groupPanel to the element', async () => {
    const { el } = put(CobaltGrid, { columns, rows: [{ id: 1, name: 'A', qty: 1 }, { id: 2, name: 'A', qty: 2 }], autoMergeColumns: ['name'], groupPanel: true });
    await ready();
    expect((el() as GridEl & { autoMergeColumns: string[] }).autoMergeColumns).toEqual(['name']);
    expect(el().hasAttribute('group-panel')).toBe(true);
  });

  it('passes the column options to the element', async () => {
    const image = () => 'moving';
    const { el } = put(CobaltGrid, { columns, rows, undoColumnChanges: true, highlightHoveredColumn: true, autoHeight: true, userColumns: true, columnEvents: true, columnResizeMode: 'onRelease', columnDragImage: image });
    await ready();
    for (const name of ['undo-column-changes', 'highlight-hovered-column', 'auto-height', 'user-columns', 'column-events']) expect(el().hasAttribute(name), name).toBe(true);
    expect(el().getAttribute('column-resize-mode')).toBe('onRelease');
    expect((el() as GridEl & { columnDragImage: unknown }).columnDragImage).toBe(image);
  });

  it('shows an engine given at mount and leaves its columns and rows alone', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const made = new GridEngine({ columns: [{ key: 'only', title: 'Only' }], rows: [{ id: 7, only: 'Made' }] });
    const { el } = put(CobaltGrid, { columns, rows, engine: made });
    await ready();
    expect((el() as GridEl & { engine: unknown }).engine).toBe(made);
    expect(made.getState().columns.map((c) => c.key)).toEqual(['only']);
    expect(made.getState().rawRows).toHaveLength(1);
    expect(warn.mock.calls.some((c) => String(c[0]).includes('engine'))).toBe(true);
    warn.mockRestore();
    vi.unstubAllEnvs();
  });

  it('passes rowOptions to the element', async () => {
    const { el } = put(CobaltGrid, { columns, rows, rowOptions: { animationDuration: 100 } });
    await ready();
    expect((el() as GridEl & { rowOptions: unknown }).rowOptions).toEqual({ animationDuration: 100 });
  });

  it('shows an engine the app made, and goes back to its own when it is removed', async () => {
    const made = new GridEngine({ columns, rows: [{ id: 7, name: 'Made', qty: 1 }] });
    const props = reactive<Record<string, unknown>>({ columns, rows: [{ id: 1, name: 'Own', qty: 1 }], engine: undefined });
    const { el } = put(CobaltGrid, props as never);
    await ready();
    const own = (el() as GridEl & { gridEngine: unknown }).gridEngine;
    props.engine = made;
    await ready();
    expect((el() as GridEl & { engine: unknown }).engine).toBe(made);
    expect(el().shadowRoot?.textContent).toContain('Made');
    props.engine = undefined;
    await ready();
    expect((el() as GridEl & { engine: unknown }).engine).toBe(own);
    expect(made.getState().rawRows).toHaveLength(1);
  });

  it('throws from a method before the element exists', () => {
    const { app } = put(CobaltGrid, { columns, rows });
    expect(() => app.undo()).toThrow(/not mounted/);
    expect([...app.getSelectedRowIds()]).toEqual([]);
  });

  // The Svelte compiler loads and compiles a whole component, which is slow while other test files run
  it('compiles for the server without touching the element module', async () => {
    const { compile } = await import('svelte/compiler');
    const { readFileSync } = await import('node:fs');
    const source = readFileSync(path.resolve(__dirname, '../CobaltGrid.svelte'), 'utf8').replace(' lang="ts"', '');
    // Types are stripped by Svelte itself, so compile the real source
    const server = compile(readFileSync(path.resolve(__dirname, '../CobaltGrid.svelte'), 'utf8'), { generate: 'server', filename: 'CobaltGrid.svelte' }).js.code;
    expect(server).toContain('<cobalt-grid');
    expect(server).not.toMatch(/^import\s+['"]@cobalt-grid\/web-components['"]/m);
    expect(source).not.toMatch(/^\s*import\s+['"]@cobalt-grid\/web-components['"]/m);
    expect(source).toMatch(/import\('@cobalt-grid\/web-components'\)/);
  }, 30_000);
  it('passes the formula, overlay and group header options to the element', async () => {
    const vals = { namedRanges: { S: 'A1:A2' }, validateFormula: () => undefined, overlays: [], groupHeaders: { menu: true } } as Record<string, unknown>;
    const { el: get } = put(CobaltGrid, { columns, rows, ...vals, formulaHelp: true });
    await ready();
    const el = get() as unknown as GridEl & Record<string, unknown>;
    for (const k of ['namedRanges', 'validateFormula', 'overlays', 'groupHeaders']) expect(el[k], k).toBe(vals[k]);
    expect(el.formulaHelp).toBe(true);
  });

  it('passes the XLSX, server and pdf options of exportAs to the element', async () => {
    const before = vi.fn(() => false);
    const { app } = put(CobaltGrid, { columns, rows, onBeforeExport: before });
    await ready();
    await app.exportAs('xlsx', { table: true, pageSetup: { orientation: 'landscape' as const }, protect: true, detailRows: () => [['x']], allFromServer: true, maxRows: 5, pdf: { title: 'T' } });
    expect(before).toHaveBeenCalledWith(expect.objectContaining({ format: 'xlsx', options: expect.objectContaining({ table: true, protect: true, allFromServer: true, maxRows: 5, pdf: { title: 'T' } }) }));
  });

  it('passes the selection tools to the element and reaches the highlight methods', async () => {
    const rangeHighlights = [{ id: 'a', range: { start: { rowIndex: 0, colIndex: 0 }, end: { rowIndex: 1, colIndex: 0 } }, color: 'red' }];
    const { app, el: get } = put(CobaltGrid, { columns, rows, ...{ rangeHandle: true, copyOutline: true, pasteMode: 'insert' as const, pasteKey: 'name', pasteSkipBlanks: true, previewChanges: true, clipboardJson: true, bulkActions: true, rangeHighlights } });
    await ready();
    const el = get() as unknown as GridEl & Record<string, unknown>;
    for (const [k, v] of Object.entries({ rangeHandle: true, copyOutline: true, pasteMode: 'insert', pasteKey: 'name', pasteSkipBlanks: true, previewChanges: true, clipboardJson: true, bulkActions: true })) expect(el[k], k).toBe(v);
    expect(el.rangeHighlights).toBe(rangeHighlights);
    await vi.waitFor(() => expect(el.shadowRoot!.querySelectorAll('.cg-mark-h').length).toBe(2));
    await app.clearRangeHighlights();
    await vi.waitFor(() => expect(el.shadowRoot!.querySelectorAll('.cg-mark-h').length).toBe(2));
    await app.addRangeHighlight({ id: 'b', range: { start: { rowIndex: 0, colIndex: 1 }, end: { rowIndex: 0, colIndex: 1 } }, color: 'blue' });
    await vi.waitFor(() => expect(el.shadowRoot!.querySelectorAll('.cg-mark-h').length).toBe(3));
    await app.removeRangeHighlight('b');
    await vi.waitFor(() => expect(el.shadowRoot!.querySelectorAll('.cg-mark-h').length).toBe(2));
  });

  it('sets only the part properties that changed, so what a part wrote back stays', async () => {
    const cellNotes = [{ rowId: 1, colKey: 'name', text: 'mine' }];
    const props = reactive<CobaltGridProps>({ columns, rows, cellNotes });
    const { el } = put(CobaltGrid, props);
    await ready();
    const e = el() as GridEl & { cellNotes: unknown };
    const added = [...cellNotes, { rowId: 2, colKey: 'name', text: 'added by the user' }];
    e.cellNotes = added;
    props.pinnedMaxWidth = 300;
    flushSync();
    await ready();
    expect(e.cellNotes).toBe(added);
  });

});

describe('controlled notes, merges and chart models', () => {
  type Chart = GridEl & { chartModels: unknown[]; createChart(m: object): Promise<{ id: string }> };
  const spec = { type: 'bar' as const, category: 'name', series: ['qty'] };
  const drawer = (e: HTMLElement) => e.shadowRoot!.querySelector('.cg-chart-drawer');

  it('sets the controlled attributes only for a value with its onXChange prop, never for the plain event handler', async () => {
    const on = vi.fn();
    const a = put(CobaltGrid, { columns, rows, cellNotes: [], cellMerges: [], chartModels: [], onCellNotesChange: on, onCellMergesChange: on, onChartModelsChange: on });
    const logger = put(CobaltGrid, { columns, rows, cellNotes: [], cellMerges: [], chartModels: [], onCobaltCellNotesChange: on, onCobaltMergeChange: on, onCobaltChartChange: on });
    const b = put(CobaltGrid, { columns, rows, cellNotes: [], cellMerges: [], chartModels: [] });
    const c = put(CobaltGrid, { columns, rows, onChartModelsChange: on });
    await ready();
    for (const attr of ['controlled-cell-notes', 'controlled-cell-merges', 'controlled-chart-models']) {
      expect(a.el().hasAttribute(attr), attr).toBe(true);
      expect(b.el().hasAttribute(attr), attr).toBe(false);
      expect(c.el().hasAttribute(attr), attr).toBe(false);
      expect(logger.el().hasAttribute(attr), attr).toBe(false);
    }
  });

  it('applies a change itself when only the value is given', async () => {
    const { el } = put(CobaltGrid, { columns, rows, enableCharts: true, chartModels: [] });
    await ready();
    const e = el() as Chart;
    const made = await e.createChart(spec);
    expect(e.chartModels).toEqual([expect.objectContaining({ id: made.id })]);
    await vi.waitFor(() => expect(drawer(e)).not.toBeNull(), { timeout: 8000 });
  });

  it('keeps a logging onCobalt handler with a value uncontrolled: the grid applies the change and the handler hears it', async () => {
    const log = vi.fn();
    const { el } = put(CobaltGrid, { columns, rows, enableCharts: true, chartModels: [], onCobaltChartChange: log });
    await ready();
    const e = el() as Chart;
    const made = await e.createChart(spec);
    expect(log).toHaveBeenCalledTimes(1);
    expect(e.chartModels).toEqual([expect.objectContaining({ id: made.id })]);
  });

  it('only proposes a change when controlled, leaves the grid alone on a refusal, and applies it when passed back', async () => {
    const before: never[] = [];
    const onChart = vi.fn();
    const props = reactive<CobaltGridProps>({ columns, rows, enableCharts: true, chartModels: before, onChartModelsChange: onChart });
    const { el } = put(CobaltGrid, props);
    await ready();
    const e = el() as Chart;
    const made = await e.createChart(spec);
    expect(onChart).toHaveBeenCalledTimes(1);
    const proposed = { models: onChart.mock.calls[0][0] };
    expect(onChart.mock.calls[0][1]).toEqual({ type: 'created', id: made.id });
    expect(proposed.models).toEqual([expect.objectContaining({ id: made.id })]);
    // The app does not accept it
    await new Promise((r) => setTimeout(r, 60));
    // A reactive proxy of the list the app gave, still empty
    expect(e.chartModels).toEqual([]);
    expect(drawer(e)).toBeNull();
    // It accepts: the new value is passed
    props.chartModels = proposed.models;
    flushSync();
    await vi.waitFor(() => expect(e.chartModels).toEqual(proposed.models));
    await vi.waitFor(() => expect(drawer(e)).not.toBeNull(), { timeout: 8000 });
  });
});
