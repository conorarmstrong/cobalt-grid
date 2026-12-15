import path from 'node:path';
import { afterEach, describe, it, expect, vi } from 'vitest';
import { createComponent, createSignal } from 'solid-js';
import { render } from 'solid-js/web';
import { GridEngine } from '@cobalt-grid/core';
import { CobaltGrid, type CellComponent, type CobaltGridProps, type DetailComponent } from '../index';
import type { CobaltGridHandle } from '../events';

const columns = [
  { key: 'name', title: 'Name' },
  { key: 'qty', title: 'Qty', dataType: 'number' as const },
];
const rows = [
  { id: 1, name: 'Widgets', qty: 4 },
  { id: 2, name: 'Gadgets', qty: 9 },
];

type GridEl = HTMLElement & { rows: Array<{ id: unknown; data: Record<string, unknown> }>; columns: unknown[] };

const disposers: Array<() => void> = [];
function put(props: CobaltGridProps) {
  const target = document.createElement('div');
  document.body.append(target);
  disposers.push(render(() => createComponent(CobaltGrid, props), target));
  return { el: () => target.querySelector('cobalt-grid') as GridEl };
}
async function ready() {
  await customElements.whenDefined('cobalt-grid');
  await new Promise((r) => setTimeout(r, 30));
}

afterEach(() => {
  while (disposers.length) disposers.pop()!();
  document.body.innerHTML = '';
});

describe('@cobalt-grid/solid', () => {
  it('maps props to attributes and element properties', async () => {
    const { el } = put({ columns, rows, theme: 'alpine', height: '300px', editable: true, pagination: true, pageSize: 10, zoom: 1.5, class: 'mine' });
    await ready();
    expect(el().tagName.toLowerCase()).toBe('cobalt-grid');
    expect(el().getAttribute('theme')).toBe('alpine');
    expect(el().getAttribute('height')).toBe('300px');
    expect(el().hasAttribute('editable')).toBe(true);
    expect(el().getAttribute('page-size')).toBe('10');
    expect(el().getAttribute('zoom')).toBe('1.5');
    expect(el().className).toBe('mine');
    expect(el().columns).toHaveLength(2);
    expect(el().rows).toHaveLength(2);
    expect(el().shadowRoot?.textContent).toContain('Widgets');
  });

  it('passes ariaLabel and ariaLabelledby to the element as attributes', async () => {
    const { el } = put({ columns, rows, ariaLabel: 'Orders', ariaLabelledby: 'title' });
    await ready();
    expect(el().getAttribute('aria-label')).toBe('Orders');
    expect(el().getAttribute('aria-labelledby')).toBe('title');
  });

  it('updates the element when signals change', async () => {
    const [data, setData] = createSignal<typeof rows>(rows);
    const [theme, setTheme] = createSignal<'alpine' | 'obsidian'>('alpine');
    const [editable, setEditable] = createSignal(true);
    const { el } = put({
      columns,
      get rows() {
        return data();
      },
      get theme() {
        return theme();
      },
      get editable() {
        return editable();
      },
    });
    await ready();
    setData([...rows, { id: 3, name: 'Gizmos', qty: 1 }]);
    setTheme('obsidian');
    setEditable(false);
    await vi.waitFor(() => expect(el().rows).toHaveLength(3));
    expect(el().getAttribute('theme')).toBe('obsidian');
    expect(el().hasAttribute('editable')).toBe(false);
  });

  it('calls the callback props with the event detail', async () => {
    const onSort = vi.fn();
    const onRow = vi.fn();
    const { el } = put({ columns, rows, onCobaltSortChange: onSort, onCobaltRowClick: onRow });
    await ready();
    (el().shadowRoot!.querySelector('[role="columnheader"]') as HTMLElement).click();
    expect(onSort.mock.calls[0][0].sortModel).toHaveLength(1);
    (el().shadowRoot!.querySelector('.cg-body [role="gridcell"]') as HTMLElement).click();
    expect(onRow.mock.calls[0][0].rowId).toBe(2);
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
    const { el } = put({ columns, rows, ...spies });
    await ready();
    for (const n of names) {
      el().dispatchEvent(new CustomEvent('cobalt-' + n.replace(/(?<=.)([A-Z])/g, '-$1').toLowerCase(), { detail: { n } }));
      expect(spies['onCobalt' + n], n).toHaveBeenCalledWith({ n });
    }
  });

  it('passes swipeActions, onRefresh and pullToRefresh to the element', async () => {
    const swipeActions = { left: [{ key: 'del', label: 'Delete', onAction: () => undefined }] };
    const onRefresh = () => undefined;
    const { el } = put({ columns, rows, swipeActions, onRefresh, pullToRefresh: true });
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
    const { el: get } = put({ columns, rows, pinnedMaxWidth, searchOptions, tooltips, renderFindBar, resizablePinnedAreas: true, enableFind: true, onCobaltPinnedAreaChange: onPin });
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
    const { el: get } = put({ columns, rows, cellNotes, titleBar, enableCellNotes: true, alwaysShowScrollbars: true, stateMarks: true, tabBehavior: 'leave', onCobaltCellNotesChange: onNotes });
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
    const { el: get } = put({ columns, rows, chartModels, enableCharts: true, enablePivotSwitch: true, pivotPanel: true, pivotTreeMap: true, pivotDrillDown: true, onCobaltChartChange: onChart, onCobaltPivotDrillDown: onDrill });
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
    const { el: get } = put({ columns, rows, cardView, chat, propertyGrid, pageScroll: true, trackDataMutations: true, onCobaltPropertyChange: onProp });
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
    const { el: get } = put({ columns, rows, devtools: true });
    await ready();
    const e = get() as unknown as HTMLElement & Record<string, unknown>;
    expect(e.devtools).toBe(true);
    for (const m of ['openDevtools', 'closeDevtools']) expect(typeof e[m], m).toBe('function');
  });

  it('passes the side bar to the element and calls the handler of its event', async () => {
    const sideBar = { open: 'columns', position: 'start' as const };
    const onBar = vi.fn();
    const { el: get } = put({ columns, rows, sideBar, onCobaltSideBarChange: onBar });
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
    const { el: get } = put({ columns, rows, ganttView, onCobaltGanttShift: onShift, onCobaltGanttSchedule: onPlan, onCobaltGanttResize: onResize, onCobaltGanttLink: onLink });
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
    const { el: get } = put({ columns, rows, ganttView, onCobaltGanttProgress: onProgress });
    await ready();
    const el = get() as unknown as HTMLElement & Record<string, unknown>;
    expect(el.ganttView).toBe(ganttView);
    el.dispatchEvent(new CustomEvent('cobalt-gantt-progress', { detail: { rowId: 1, progress: 55 } }));
    expect(onProgress).toHaveBeenCalledWith({ rowId: 1, progress: 55 });
  });

  it('passes the plain-language filter hook to the element', async () => {
    const naturalLanguageFilter = async () => [];
    const { el: get } = put({ columns, rows, naturalLanguageFilter, aiTimeoutMs: 5000 });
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
    const { el: get } = put({ columns, rows, kanbanView, calendarView, onCobaltCardMove: onMove, onCobaltItemEdit: onEdit, onCobaltItemCreate: onCreate, onCobaltItemDelete: onDelete });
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

  it('reports rows through onRowsChange without resetting the grid', async () => {
    const [data, setData] = createSignal<unknown[]>(rows);
    const { el } = put({
      columns,
      editable: true,
      get rows() {
        return data() as never;
      },
      onRowsChange: (next) => setData(next),
    });
    await ready();
    const cells = el().shadowRoot!.querySelectorAll('.cg-body [role="gridcell"]');
    cells[0].dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    // The editor opens once the code that loads with the selection is in
    const input = await vi.waitFor(() => el().shadowRoot!.querySelector('.cg-cell-editor') as HTMLInputElement);
    input.value = 'Sprockets';
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    await new Promise((r) => setTimeout(r, 20));
    expect((data() as Array<{ data: { name: string } }>)[0].data.name).toBe('Sprockets');
    const kept = el().rows;
    el().dispatchEvent(new CustomEvent('cobalt-cells-changed', { detail: { changes: [], source: 'edit' } }));
    await new Promise((r) => setTimeout(r, 20));
    expect(el().rows).toBe(kept);
  });

  it('reaches the extra exports and the file import, and passes their props', async () => {
    let handle!: CobaltGridHandle;
    const before = vi.fn(() => false);
    const onImport = vi.fn();
    const { el } = put({ columns, rows, ref: (h) => (handle = h), fileImport: { mode: 'replace' }, onBeforeExport: before, onCobaltImport: onImport });
    await ready();
    const grid = el() as unknown as { fileImport: unknown; onBeforeExport: unknown };
    expect(grid.fileImport).toEqual({ mode: 'replace' });
    expect(grid.onBeforeExport).toBe(before);
    expect((await handle.exportJSONL({ columns: ['name'] })).trim().split('\n')).toEqual(['{"name":"Widgets"}', '{"name":"Gadgets"}']);
    await handle.exportAs('csv');
    expect(before).toHaveBeenCalledWith(expect.objectContaining({ format: 'csv', rowCount: 2 }));
    const result = await handle.importFile(new File(['Name,Qty\nSprockets,3'], 'in.csv'));
    expect(result.imported).toBe(1);
    expect(onImport).toHaveBeenCalledWith(expect.objectContaining({ imported: 1 }));
  });

  it('gives ref the element methods', async () => {
    let handle!: CobaltGridHandle;
    const { el } = put({ columns, rows, rowSelection: true, ref: (h) => (handle = h) });
    await ready();
    expect(handle.element).toBe(el());
    expect(handle.exportCSV()).toContain('Name,Qty');
    expect(JSON.parse(handle.exportJSON())).toHaveLength(2);
    handle.setQuickSearch('Gadgets');
    expect(handle.exportCSV()).not.toContain('Widgets');
    handle.setQuickSearch('');
    expect(handle.exportCSV({ delimiter: ';' })).toContain('Name;Qty');
    handle.selectedRowIds = new Set([2]);
    expect([...handle.selectedRowIds]).toEqual([2]);
    expect(() => {
      handle.undo();
      handle.redo();
    }).not.toThrow();
  });

  it('draws cell and detail components into the element', async () => {
    const { el } = put({
      columns,
      rows,
      height: '300px',
      masterDetail: { enabled: true },
      cells: {
        name: (p) => {
          const b = document.createElement('b');
          b.className = 'pill';
          b.append(String(p().value));
          return b;
        },
      },
      detail: (row) => {
        const i = document.createElement('i');
        i.className = 'more';
        i.append(String(row().data.name));
        return i;
      },
    });
    await ready();
    await vi.waitFor(() => expect(el().shadowRoot?.querySelector('.cg-cell[data-ci="0"] b.pill')?.textContent).toBe('Widgets'));
    (el().shadowRoot?.querySelector('.cg-body .cg-row .cg-expand-btn') as HTMLElement).click();
    await vi.waitFor(() => expect(el().shadowRoot?.querySelector('.cg-row-detail i.more')?.textContent).toBe('Widgets'));
    expect(el().shadowRoot?.querySelector('.cg-cell[data-ci="1"]')?.textContent).toBe('4');
  });

  it('draws a changed cell component in mounted cells and clears the detail panel when detail is removed', async () => {
    const pill = (tag: string): CellComponent => (p) => {
      const b = document.createElement('b');
      b.className = 'pill';
      b.append(tag + String(p().value));
      return b;
    };
    const [tag, setTag] = createSignal('A ');
    const [detail, setDetail] = createSignal<DetailComponent | undefined>(() => document.createElement('i'));
    const { el } = put({
      columns,
      rows,
      height: '300px',
      masterDetail: { enabled: true },
      get cells() {
        return { name: pill(tag()) };
      },
      get detail() {
        return detail();
      },
    });
    await ready();
    await vi.waitFor(() => expect(el().shadowRoot?.querySelector('.cg-cell[data-ci="0"] b.pill')?.textContent).toBe('A Widgets'));
    setTag('B ');
    await vi.waitFor(() => expect(el().shadowRoot?.querySelector('.cg-cell[data-ci="0"] b.pill')?.textContent).toBe('B Widgets'));
    expect((el() as GridEl & { renderDetailRow: unknown }).renderDetailRow).not.toBeNull();
    setDetail(undefined);
    await vi.waitFor(() => expect((el() as GridEl & { renderDetailRow: unknown }).renderDetailRow).toBeNull());
  });

  it('sets read-only and row-resize', async () => {
    const { el } = put({ columns, rows, readOnly: true, rowResize: true });
    await ready();
    expect(el().hasAttribute('read-only')).toBe(true);
    expect(el().hasAttribute('row-resize')).toBe(true);
  });

  it('sets hide-header and nonce', async () => {
    const { el } = put({ columns, rows, hideHeader: true, nonce: 'abc' });
    await ready();
    expect(el().hasAttribute('hide-header')).toBe(true);
    expect(el().getAttribute('nonce')).toBe('abc');
  });

  it('passes autoMergeColumns and groupPanel to the element', async () => {
    const { el } = put({ columns, rows: [{ id: 1, name: 'A', qty: 1 }, { id: 2, name: 'A', qty: 2 }], autoMergeColumns: ['name'], groupPanel: true });
    await ready();
    expect((el() as GridEl & { autoMergeColumns: string[] }).autoMergeColumns).toEqual(['name']);
    expect(el().hasAttribute('group-panel')).toBe(true);
  });

  it('passes the column options to the element', async () => {
    const image = () => 'moving';
    const { el } = put({ columns, rows, undoColumnChanges: true, highlightHoveredColumn: true, autoHeight: true, userColumns: true, columnEvents: true, columnResizeMode: 'onRelease', columnDragImage: image });
    await ready();
    for (const name of ['undo-column-changes', 'highlight-hovered-column', 'auto-height', 'user-columns', 'column-events']) expect(el().hasAttribute(name), name).toBe(true);
    expect(el().getAttribute('column-resize-mode')).toBe('onRelease');
    expect((el() as GridEl & { columnDragImage: unknown }).columnDragImage).toBe(image);
  });

  it('shows an engine the app made, and goes back to its own when it is removed', async () => {
    const made = new GridEngine({ columns, rows: [{ id: 7, name: 'Made', qty: 1 }] });
    const [engine, setEngine] = createSignal<GridEngine<Record<string, unknown>> | undefined>(undefined);
    const { el } = put({ columns, rows: [{ id: 1, name: 'Own', qty: 1 }], get engine() { return engine(); } });
    await ready();
    const own = (el() as GridEl & { gridEngine: unknown }).gridEngine;
    setEngine(made);
    await ready();
    expect((el() as GridEl & { engine: unknown }).engine).toBe(made);
    expect(el().shadowRoot?.textContent).toContain('Made');
    setEngine(undefined);
    await ready();
    expect((el() as GridEl & { engine: unknown }).engine).toBe(own);
    expect(made.getState().rawRows).toHaveLength(1);
  });

  it('shows an engine given at mount and leaves its columns and rows alone', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const made = new GridEngine({ columns: [{ key: 'only', title: 'Only' }], rows: [{ id: 7, only: 'Made' }] });
    const { el } = put({ columns, rows, engine: made });
    await ready();
    expect((el() as GridEl & { engine: unknown }).engine).toBe(made);
    expect(made.getState().columns.map((c) => c.key)).toEqual(['only']);
    expect(made.getState().rawRows).toHaveLength(1);
    expect(warn.mock.calls.some((c) => String(c[0]).includes('engine'))).toBe(true);
    warn.mockRestore();
    vi.unstubAllEnvs();
  });

  it('passes rowOptions to the element', async () => {
    const { el } = put({ columns, rows, rowOptions: { animationDuration: 100 } });
    await ready();
    expect((el() as GridEl & { rowOptions: unknown }).rowOptions).toEqual({ animationDuration: 100 });
  });

  it('does not import the element module at load', async () => {
    const { readFileSync } = await import('node:fs');
    const src = readFileSync(path.resolve(__dirname, '../index.ts'), 'utf8');
    expect(src).not.toMatch(/^import\s+(\{[^}]*\}\s+from\s+)?['"]@cobalt-grid\/web-components['"]/m);
  });
  it('passes the formula, overlay and group header options to the element', async () => {
    const vals = { namedRanges: { S: 'A1:A2' }, validateFormula: () => undefined, overlays: [], groupHeaders: { menu: true } } as Record<string, unknown>;
    const { el: get } = put({ columns, rows, ...vals, formulaHelp: true });
    await ready();
    const el = get() as unknown as GridEl & Record<string, unknown>;
    for (const k of ['namedRanges', 'validateFormula', 'overlays', 'groupHeaders']) expect(el[k], k).toBe(vals[k]);
    expect(el.formulaHelp).toBe(true);
  });

  it('passes the XLSX, server and pdf options of exportAs to the element', async () => {
    let handle!: CobaltGridHandle;
    const before = vi.fn(() => false);
    put({ columns, rows, ref: (h) => (handle = h), onBeforeExport: before });
    await ready();
    await handle.exportAs('xlsx', { table: true, pageSetup: { orientation: 'landscape' as const }, protect: true, detailRows: () => [['x']], allFromServer: true, maxRows: 5, pdf: { title: 'T' } });
    expect(before).toHaveBeenCalledWith(expect.objectContaining({ format: 'xlsx', options: expect.objectContaining({ table: true, protect: true, allFromServer: true, maxRows: 5, pdf: { title: 'T' } }) }));
  });

  it('passes the selection tools to the element and reaches the highlight methods', async () => {
    const rangeHighlights = [{ id: 'a', range: { start: { rowIndex: 0, colIndex: 0 }, end: { rowIndex: 1, colIndex: 0 } }, color: 'red' }];
    let handle!: CobaltGridHandle;
    const { el: get } = put({ columns, rows, ref: (h) => (handle = h), ...{ rangeHandle: true, copyOutline: true, pasteMode: 'insert' as const, pasteKey: 'name', pasteSkipBlanks: true, previewChanges: true, clipboardJson: true, bulkActions: true, rangeHighlights } });
    await ready();
    const el = get() as unknown as GridEl & Record<string, unknown>;
    for (const [k, v] of Object.entries({ rangeHandle: true, copyOutline: true, pasteMode: 'insert', pasteKey: 'name', pasteSkipBlanks: true, previewChanges: true, clipboardJson: true, bulkActions: true })) expect(el[k], k).toBe(v);
    expect(el.rangeHighlights).toBe(rangeHighlights);
    await vi.waitFor(() => expect(el.shadowRoot!.querySelectorAll('.cg-mark-h').length).toBe(2));
    await handle.addRangeHighlight({ id: 'b', range: { start: { rowIndex: 0, colIndex: 1 }, end: { rowIndex: 0, colIndex: 1 } }, color: 'blue' });
    await vi.waitFor(() => expect(el.shadowRoot!.querySelectorAll('.cg-mark-h').length).toBe(3));
    await handle.removeRangeHighlight('b');
    await vi.waitFor(() => expect(el.shadowRoot!.querySelectorAll('.cg-mark-h').length).toBe(2));
    await handle.clearRangeHighlights();
  });

  it('sets only the part properties that changed, so what a part wrote back stays', async () => {
    const cellNotes = [{ rowId: 1, colKey: 'name', text: 'mine' }];
    const [width, setWidth] = createSignal<number | undefined>(undefined);
    const { el } = put({
      columns,
      rows,
      cellNotes,
      get pinnedMaxWidth() {
        return width();
      },
    });
    await ready();
    const e = el() as GridEl & { cellNotes: unknown };
    const added = [...cellNotes, { rowId: 2, colKey: 'name', text: 'added by the user' }];
    e.cellNotes = added;
    setWidth(300);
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
    const a = put({ columns, rows, cellNotes: [], cellMerges: [], chartModels: [], onCellNotesChange: on, onCellMergesChange: on, onChartModelsChange: on });
    const logger = put({ columns, rows, cellNotes: [], cellMerges: [], chartModels: [], onCobaltCellNotesChange: on, onCobaltMergeChange: on, onCobaltChartChange: on });
    const b = put({ columns, rows, cellNotes: [], cellMerges: [], chartModels: [] });
    const c = put({ columns, rows, onChartModelsChange: on });
    await ready();
    for (const attr of ['controlled-cell-notes', 'controlled-cell-merges', 'controlled-chart-models']) {
      expect(a.el().hasAttribute(attr), attr).toBe(true);
      expect(b.el().hasAttribute(attr), attr).toBe(false);
      expect(c.el().hasAttribute(attr), attr).toBe(false);
      expect(logger.el().hasAttribute(attr), attr).toBe(false);
    }
  });

  it('applies a change itself when only the value is given', async () => {
    const { el } = put({ columns, rows, enableCharts: true, chartModels: [] });
    await ready();
    const e = el() as Chart;
    const made = await e.createChart(spec);
    expect(e.chartModels).toEqual([expect.objectContaining({ id: made.id })]);
    await vi.waitFor(() => expect(drawer(e)).not.toBeNull(), { timeout: 8000 });
  });

  it('keeps a logging onCobalt handler with a value uncontrolled: the grid applies the change and the handler hears it', async () => {
    const log = vi.fn();
    const { el } = put({ columns, rows, enableCharts: true, chartModels: [], onCobaltChartChange: log });
    await ready();
    const e = el() as Chart;
    const made = await e.createChart(spec);
    expect(log).toHaveBeenCalledTimes(1);
    expect(e.chartModels).toEqual([expect.objectContaining({ id: made.id })]);
  });

  it('only proposes a change when controlled, leaves the grid alone on a refusal, and applies it when passed back', async () => {
    const before: never[] = [];
    const onChart = vi.fn();
    const [models, setModels] = createSignal<unknown[]>(before);
    const { el } = put({
      columns,
      rows,
      enableCharts: true,
      get chartModels() {
        return models() as never;
      },
      onChartModelsChange: onChart,
    });
    await ready();
    const e = el() as Chart;
    const made = await e.createChart(spec);
    expect(onChart).toHaveBeenCalledTimes(1);
    const proposed = { models: onChart.mock.calls[0][0] };
    expect(onChart.mock.calls[0][1]).toEqual({ type: 'created', id: made.id });
    expect(proposed.models).toEqual([expect.objectContaining({ id: made.id })]);
    // The app does not accept it
    await new Promise((r) => setTimeout(r, 60));
    expect(e.chartModels).toBe(before);
    expect(drawer(e)).toBeNull();
    // It accepts: the new value is passed
    setModels(proposed.models);
    await new Promise((r) => setTimeout(r, 30));
    expect(e.chartModels).toBe(proposed.models);
    await vi.waitFor(() => expect(drawer(e)).not.toBeNull(), { timeout: 8000 });
  });
});
