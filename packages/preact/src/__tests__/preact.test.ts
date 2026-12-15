import path from 'node:path';
import { afterEach, describe, it, expect, vi } from 'vitest';
import { h, render, createRef } from 'preact';
import { act } from 'preact/test-utils';
import { useState } from 'preact/hooks';
import { CobaltGrid, type CobaltGridProps } from '../index';
import type { CobaltGridHandle } from '../events';
import { GridEngine } from '@cobalt-grid/core';

const columns = [
  { key: 'name', title: 'Name' },
  { key: 'qty', title: 'Qty', dataType: 'number' as const },
];
const rows = [
  { id: 1, name: 'Widgets', qty: 4 },
  { id: 2, name: 'Gadgets', qty: 9 },
];

type GridEl = HTMLElement & { rows: Array<{ id: unknown; data: Record<string, unknown> }>; columns: unknown[] };

const targets: HTMLElement[] = [];
function target() {
  const t = document.createElement('div');
  document.body.append(t);
  targets.push(t);
  return t;
}
const el = (t: HTMLElement) => t.querySelector('cobalt-grid') as GridEl;
async function ready() {
  await act(async () => {
    await customElements.whenDefined('cobalt-grid');
    await new Promise((r) => setTimeout(r, 30));
  });
}
function put(props: CobaltGridProps & { gridRef?: ReturnType<typeof createRef<CobaltGridHandle>> }) {
  const t = target();
  const { gridRef, ...rest } = props;
  act(() => render(h(CobaltGrid, { ...rest, ref: gridRef }), t));
  return t;
}

afterEach(() => {
  while (targets.length) render(null, targets.pop()!);
  document.body.innerHTML = '';
});

describe('@cobalt-grid/preact', () => {
  it('maps props to attributes and element properties', async () => {
    const t = put({ columns, rows, theme: 'alpine', height: '300px', editable: true, pagination: true, pageSize: 10, zoom: 1.5, class: 'mine', 'data-testid': 'grid' });
    await ready();
    expect(el(t).getAttribute('theme')).toBe('alpine');
    expect(el(t).getAttribute('height')).toBe('300px');
    expect(el(t).hasAttribute('editable')).toBe(true);
    expect(el(t).getAttribute('page-size')).toBe('10');
    expect(el(t).getAttribute('zoom')).toBe('1.5');
    expect(el(t).className).toBe('mine');
    expect(el(t).getAttribute('data-testid')).toBe('grid');
    expect(el(t).columns).toHaveLength(2);
    expect(el(t).rows).toHaveLength(2);
    expect(el(t).shadowRoot?.textContent).toContain('Widgets');
  });

  it('updates the element when props change', async () => {
    const t = put({ columns, rows, theme: 'alpine', editable: true });
    await ready();
    await act(() => render(h(CobaltGrid, { columns, rows: [...rows, { id: 3, name: 'Gizmos', qty: 1 }], theme: 'obsidian', editable: false }), t));
    await ready();
    expect(el(t).rows).toHaveLength(3);
    expect(el(t).getAttribute('theme')).toBe('obsidian');
    expect(el(t).hasAttribute('editable')).toBe(false);
  });

  it('calls the callback props with the event detail', async () => {
    const onSort = vi.fn();
    const onRow = vi.fn();
    const t = put({ columns, rows, onCobaltSortChange: onSort, onCobaltRowClick: onRow });
    await ready();
    (el(t).shadowRoot!.querySelector('[role="columnheader"]') as HTMLElement).click();
    expect(onSort.mock.calls[0][0].sortModel).toHaveLength(1);
    (el(t).shadowRoot!.querySelector('.cg-body [role="gridcell"]') as HTMLElement).click();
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
    const t = put({ columns, rows, ...spies });
    await ready();
    for (const n of names) {
      el(t).dispatchEvent(new CustomEvent('cobalt-' + n.replace(/(?<=.)([A-Z])/g, '-$1').toLowerCase(), { detail: { n } }));
      expect(spies['onCobalt' + n], n).toHaveBeenCalledWith({ n });
    }
  });

  it('passes swipeActions, onRefresh and pullToRefresh to the element', async () => {
    const swipeActions = { left: [{ key: 'del', label: 'Delete', onAction: () => undefined }] };
    const onRefresh = () => undefined;
    const t = put({ columns, rows, swipeActions, onRefresh, pullToRefresh: true });
    await ready();
    expect(el(t).swipeActions).toBe(swipeActions);
    expect(el(t).onRefresh).toBe(onRefresh);
    expect(el(t).hasAttribute('pull-to-refresh')).toBe(true);
  });

  it('passes the header, find, search and pinned area options to the element, and calls the pinned area event prop', async () => {
    const pinnedMaxWidth = { left: 200 };
    const searchOptions = { match: 'any' as const };
    const renderFindBar = () => null;
    const onPin = vi.fn();
    const t = put({ columns, rows, pinnedMaxWidth, searchOptions, renderFindBar, resizablePinnedAreas: true, enableFind: true, onCobaltPinnedAreaChange: onPin });
    await ready();
    const e = el(t) as unknown as HTMLElement & Record<string, unknown>;
    expect(e.pinnedMaxWidth).toBe(pinnedMaxWidth);
    expect(e.searchOptions).toBe(searchOptions);
    expect(e.renderFindBar).toBe(renderFindBar);
    for (const a of ['resizable-pinned-areas', 'enable-find']) expect(e.hasAttribute(a), a).toBe(true);
    e.dispatchEvent(new CustomEvent('cobalt-pinned-area-change', { detail: { side: 'left', width: 100, collapsed: false } }));
    expect(onPin).toHaveBeenCalledWith({ side: 'left', width: 100, collapsed: false });
  });

  it('passes the properties and flags of the lazy parts to the element, and calls their event props', async () => {
    const cellNotes = [{ rowId: 1, colKey: 'name', text: 'check' }];
    const titleBar = { title: 'Orders' };
    const onNotes = vi.fn();
    const t = put({ columns, rows, cellNotes, titleBar, enableCellNotes: true, alwaysShowScrollbars: true, stateMarks: true, tabBehavior: 'leave', onCobaltCellNotesChange: onNotes });
    await ready();
    const e = el(t) as unknown as HTMLElement & { cellNotes: unknown; titleBar: unknown };
    expect(e.cellNotes).toBe(cellNotes);
    expect(e.titleBar).toBe(titleBar);
    for (const a of ['enable-cell-notes', 'always-show-scrollbars', 'state-marks']) expect(e.hasAttribute(a), a).toBe(true);
    expect(e.getAttribute('tab-behavior')).toBe('leave');
    e.dispatchEvent(new CustomEvent('cobalt-cell-notes-change', { detail: { n: 1 } }));
    expect(onNotes).toHaveBeenCalledWith({ n: 1 });
  });

  it('passes the chart models and the pivot and chart flags, and calls their event props', async () => {
    const chartModels = [{ type: 'bar' as const, category: 'name', series: ['qty'] }];
    const onChart = vi.fn();
    const onDrill = vi.fn();
    const t = put({ columns, rows, chartModels, enableCharts: true, enablePivotSwitch: true, pivotPanel: true, pivotTreeMap: true, pivotDrillDown: true, onCobaltChartChange: onChart, onCobaltPivotDrillDown: onDrill });
    await ready();
    const e = el(t) as unknown as HTMLElement & { chartModels: unknown; createChart: unknown };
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
    const t = put({ columns, rows, cardView, chat, propertyGrid, pageScroll: true, trackDataMutations: true, onCobaltPropertyChange: onProp });
    await ready();
    const e = el(t) as unknown as HTMLElement & Record<string, unknown>;
    expect(e.cardView).toBe(cardView);
    expect(e.chat).toBe(chat);
    expect(e.propertyGrid).toBe(propertyGrid);
    for (const a of ['page-scroll', 'track-data-mutations']) expect(e.hasAttribute(a), a).toBe(true);
    e.dispatchEvent(new CustomEvent('cobalt-property-change', { detail: { key: 'a' } }));
    expect(onProp).toHaveBeenCalledWith({ key: 'a' });
  });

  it('passes devtools to the element, which has its methods', async () => {
    const t = put({ columns, rows, devtools: true });
    await ready();
    const e = el(t) as unknown as HTMLElement & Record<string, unknown>;
    expect(e.devtools).toBe(true);
    for (const m of ['openDevtools', 'closeDevtools']) expect(typeof e[m], m).toBe('function');
  });

  it('passes the side bar to the element and calls the handler of its event', async () => {
    const sideBar = { open: 'columns', position: 'start' as const };
    const onBar = vi.fn();
    const t = put({ columns, rows, sideBar, onCobaltSideBarChange: onBar });
    await ready();
    const e = el(t) as unknown as HTMLElement & Record<string, unknown>;
    expect(e.sideBar).toBe(sideBar);
    e.dispatchEvent(new CustomEvent('cobalt-side-bar-change', { detail: { open: 'filters' } }));
    expect(onBar).toHaveBeenCalledWith({ open: 'filters' });
  });

  it('passes the plain-language filter timeout to the element', async () => {
    const t = put({ columns, rows, aiTimeoutMs: 5000 });
    await ready();
    expect((el(t) as unknown as HTMLElement & Record<string, unknown>).aiTimeoutMs).toBe(5000);
  });

  it('passes the Gantt view to the element and calls the handlers of its events', async () => {
    const ganttView = { titleField: 'name', startField: 'start', endField: 'end' };
    const onShift = vi.fn();
    const onPlan = vi.fn();
    const onResize = vi.fn();
    const onLink = vi.fn();
    const t = put({ columns, rows, ganttView, onCobaltGanttShift: onShift, onCobaltGanttSchedule: onPlan, onCobaltGanttResize: onResize, onCobaltGanttLink: onLink });
    await ready();
    const e = el(t) as unknown as HTMLElement & Record<string, unknown>;
    expect(e.ganttView).toBe(ganttView);
    e.dispatchEvent(new CustomEvent('cobalt-gantt-shift', { detail: { rowId: 1, start: '2026-12-08', end: '2026-12-09' } }));
    e.dispatchEvent(new CustomEvent('cobalt-gantt-schedule', { detail: { changes: [] } }));
    expect(onShift).toHaveBeenCalledWith({ rowId: 1, start: '2026-12-08', end: '2026-12-09' });
    expect(onPlan).toHaveBeenCalledWith({ changes: [] });
    e.dispatchEvent(new CustomEvent('cobalt-gantt-resize', { detail: { rowId: 1, edge: 'end', start: '2026-12-08', end: '2026-12-10' } }));
    e.dispatchEvent(new CustomEvent('cobalt-gantt-link', { detail: { rowId: 2, action: 'add', predecessorId: '1', type: 'FS', links: [{ id: '1', type: 'FS', lag: 0 }], value: '1' } }));
    expect(onResize).toHaveBeenCalledWith({ rowId: 1, edge: 'end', start: '2026-12-08', end: '2026-12-10' });
    expect(onLink).toHaveBeenCalledWith({ rowId: 2, action: 'add', predecessorId: '1', type: 'FS', links: [{ id: '1', type: 'FS', lag: 0 }], value: '1' });
  });

  it('calls the handler of the Gantt progress event and takes the allow option of the view', async () => {
    const ganttView = { titleField: 'name', startField: 'start', endField: 'end', allow: { progress: false, move: true } };
    const onProgress = vi.fn();
    const t = put({ columns, rows, ganttView, onCobaltGanttProgress: onProgress });
    await ready();
    const e = el(t) as unknown as HTMLElement & Record<string, unknown>;
    expect(e.ganttView).toBe(ganttView);
    e.dispatchEvent(new CustomEvent('cobalt-gantt-progress', { detail: { rowId: 1, progress: 55 } }));
    expect(onProgress).toHaveBeenCalledWith({ rowId: 1, progress: 55 });
  });

  it('passes the plain-language filter hook to the element', async () => {
    const naturalLanguageFilter = async () => [];
    const t = put({ columns, rows, naturalLanguageFilter });
    await ready();
    expect((el(t) as unknown as HTMLElement & Record<string, unknown>).naturalLanguageFilter).toBe(naturalLanguageFilter);
  });

  it('passes the Kanban and calendar views to the element and calls the handlers of their events', async () => {
    const kanbanView = { laneField: 'stage', titleField: 'title', swimlaneField: 'team', wipLimits: { Done: 3 }, wipBlock: true, orderField: 'n', collapsible: true };
    const calendarView = { titleField: 'title', dateField: 'start' };
    const onMove = vi.fn();
    const onEdit = vi.fn();
    const onCreate = vi.fn();
    const onDelete = vi.fn();
    const t = put({ columns, rows, kanbanView, calendarView, onCobaltCardMove: onMove, onCobaltItemEdit: onEdit, onCobaltItemCreate: onCreate, onCobaltItemDelete: onDelete });
    await ready();
    const e = el(t) as unknown as HTMLElement & Record<string, unknown>;
    expect(e.kanbanView).toBe(kanbanView);
    expect(e.calendarView).toBe(calendarView);
    e.dispatchEvent(new CustomEvent('cobalt-card-move', { detail: { rowId: 1, lane: 'Done', index: 0, beforeId: null, swimlane: 'Red', order: 2 } }));
    e.dispatchEvent(new CustomEvent('cobalt-item-edit', { detail: { rowId: 1, changes: { title: 'x' } } }));
    e.dispatchEvent(new CustomEvent('cobalt-item-create', { detail: { values: { title: 'y' } } }));
    e.dispatchEvent(new CustomEvent('cobalt-item-delete', { detail: { rowId: 2 } }));
    expect(onMove).toHaveBeenCalledWith({ rowId: 1, lane: 'Done', index: 0, beforeId: null, swimlane: 'Red', order: 2 });
    expect(onEdit).toHaveBeenCalledWith({ rowId: 1, changes: { title: 'x' } });
    expect(onCreate).toHaveBeenCalledWith({ values: { title: 'y' } });
    expect(onDelete).toHaveBeenCalledWith({ rowId: 2 });
  });

  it('reports rows through onRowsChange without resetting the grid', async () => {
    let publish: (rows: unknown[]) => void = () => {};
    const App = () => {
      const [data, setData] = useState<unknown[]>(rows);
      publish = setData;
      return h(CobaltGrid, { columns, rows: data as never, editable: true, onRowsChange: (next) => setData(next) });
    };
    const t = target();
    act(() => render(h(App, null), t));
    await ready();
    const cells = el(t).shadowRoot!.querySelectorAll('.cg-body [role="gridcell"]');
    cells[0].dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    // The editor opens once the code that loads with the selection is in
    const input = await vi.waitFor(() => el(t).shadowRoot!.querySelector('.cg-cell-editor') as HTMLInputElement);
    input.value = 'Sprockets';
    await act(() => {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    });
    await ready();
    expect(el(t).rows[0].data.name).toBe('Sprockets');
    const kept = el(t).rows;
    await act(() => {
      el(t).dispatchEvent(new CustomEvent('cobalt-cells-changed', { detail: { changes: [], source: 'edit' } }));
    });
    await ready();
    expect(el(t).rows).toBe(kept);
    expect(typeof publish).toBe('function');
  });

  it('gives ref the element methods', async () => {
    const gridRef = createRef<CobaltGridHandle>();
    const t = put({ columns, rows, rowSelection: true, gridRef });
    await ready();
    const handle = gridRef.current!;
    expect(handle.element).toBe(el(t));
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

  it('reaches the extra exports and the file import, and passes their props', async () => {
    const gridRef = createRef<CobaltGridHandle>();
    const before = vi.fn(() => false);
    const onImport = vi.fn();
    const t = put({ columns, rows, gridRef, fileImport: { mode: 'replace' }, onBeforeExport: before, onCobaltImport: onImport });
    await ready();
    const grid = el(t) as unknown as { fileImport: unknown; onBeforeExport: unknown };
    expect(grid.fileImport).toEqual({ mode: 'replace' });
    expect(grid.onBeforeExport).toBe(before);
    const handle = gridRef.current!;
    expect((await handle.exportJSONL({ columns: ['name'] })).trim().split('\n')).toEqual(['{"name":"Widgets"}', '{"name":"Gadgets"}']);
    await handle.exportAs('csv');
    expect(before).toHaveBeenCalledWith(expect.objectContaining({ format: 'csv', rowCount: 2 }));
    const result = await handle.importFile(new File(['Name,Qty\nSprockets,3'], 'in.csv'));
    expect(result.imported).toBe(1);
    expect(onImport).toHaveBeenCalledWith(expect.objectContaining({ imported: 1 }));
  });

  it('draws cell and detail components into the element', async () => {
    const t = put({
      columns,
      rows,
      height: '300px',
      masterDetail: { enabled: true },
      cells: { name: (p) => h('b', { class: 'pill' }, String(p.value)) },
      detail: ({ row }) => h('i', { class: 'more' }, String(row.data.name)),
    });
    await ready();
    await vi.waitFor(() => expect(el(t).shadowRoot?.querySelector('.cg-cell[data-ci="0"] b.pill')?.textContent).toBe('Widgets'));
    (el(t).shadowRoot?.querySelector('.cg-body .cg-row .cg-expand-btn') as HTMLElement).click();
    await vi.waitFor(() => expect(el(t).shadowRoot?.querySelector('.cg-row-detail i.more')?.textContent).toBe('Widgets'));
    expect(el(t).shadowRoot?.querySelector('.cg-cell[data-ci="1"]')?.textContent).toBe('4');
  });

  it('draws a changed cell component in mounted cells and clears the detail panel when detail is removed', async () => {
    const props = (tag: string, detail: boolean): CobaltGridProps => ({
      columns,
      rows,
      height: '300px',
      masterDetail: { enabled: true },
      cells: { name: (p) => h('b', { class: 'pill' }, tag + String(p.value)) },
      detail: detail ? ({ row }) => h('i', { class: 'more' }, String(row.data.name)) : undefined,
    });
    const t = target();
    act(() => render(h(CobaltGrid, props('A ', true)), t));
    await ready();
    await vi.waitFor(() => expect(el(t).shadowRoot?.querySelector('.cg-cell[data-ci="0"] b.pill')?.textContent).toBe('A Widgets'));
    act(() => render(h(CobaltGrid, props('B ', true)), t));
    await vi.waitFor(() => expect(el(t).shadowRoot?.querySelector('.cg-cell[data-ci="0"] b.pill')?.textContent).toBe('B Widgets'));
    expect((el(t) as GridEl & { renderDetailRow: unknown }).renderDetailRow).not.toBeNull();
    act(() => render(h(CobaltGrid, props('B ', false)), t));
    await vi.waitFor(() => expect((el(t) as GridEl & { renderDetailRow: unknown }).renderDetailRow).toBeNull());
  });

  it('sets read-only and row-resize', async () => {
    const t = put({ columns, rows, readOnly: true, rowResize: true });
    await ready();
    expect(el(t).hasAttribute('read-only')).toBe(true);
    expect(el(t).hasAttribute('row-resize')).toBe(true);
  });

  it('sets hide-header and nonce', async () => {
    const t = put({ columns, rows, hideHeader: true, nonce: 'abc' });
    await ready();
    expect(el(t).hasAttribute('hide-header')).toBe(true);
    expect(el(t).getAttribute('nonce')).toBe('abc');
  });

  it('passes autoMergeColumns and groupPanel to the element', async () => {
    const t = put({ columns, rows: [{ id: 1, name: 'A', qty: 1 }, { id: 2, name: 'A', qty: 2 }], autoMergeColumns: ['name'], groupPanel: true });
    await ready();
    expect((el(t) as GridEl & { autoMergeColumns: string[] }).autoMergeColumns).toEqual(['name']);
    expect(el(t).hasAttribute('group-panel')).toBe(true);
  });

  it('passes the column options to the element', async () => {
    const image = () => 'moving';
    const t = put({ columns, rows, undoColumnChanges: true, highlightHoveredColumn: true, autoHeight: true, userColumns: true, columnEvents: true, columnResizeMode: 'onRelease', columnDragImage: image });
    await ready();
    for (const name of ['undo-column-changes', 'highlight-hovered-column', 'auto-height', 'user-columns', 'column-events']) expect(el(t).hasAttribute(name), name).toBe(true);
    expect(el(t).getAttribute('column-resize-mode')).toBe('onRelease');
    expect((el(t) as GridEl & { columnDragImage: unknown }).columnDragImage).toBe(image);
  });

  it('shows an engine the app made, and goes back to its own when it is removed', async () => {
    const made = new GridEngine({ columns, rows: [{ id: 7, name: 'Made', qty: 1 }] });
    const own = [{ id: 1, name: 'Own', qty: 1 }];
    const t = put({ columns, rows: own });
    await ready();
    const own0 = (el(t) as GridEl & { gridEngine: unknown }).gridEngine;
    act(() => render(h(CobaltGrid, { columns, rows: own, engine: made }), t));
    await ready();
    expect((el(t) as GridEl & { engine: unknown }).engine).toBe(made);
    expect(el(t).shadowRoot?.textContent).toContain('Made');
    act(() => render(h(CobaltGrid, { columns, rows: own }), t));
    await ready();
    expect((el(t) as GridEl & { engine: unknown }).engine).toBe(own0);
    expect(made.getState().rawRows).toHaveLength(1);
  });

  it('shows an engine given at mount and leaves its columns and rows alone', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const made = new GridEngine({ columns: [{ key: 'only', title: 'Only' }], rows: [{ id: 7, only: 'Made' }] });
    const t = put({ columns, rows, engine: made });
    await ready();
    expect((el(t) as GridEl & { engine: unknown }).engine).toBe(made);
    expect(made.getState().columns.map((c) => c.key)).toEqual(['only']);
    expect(made.getState().rawRows).toHaveLength(1);
    expect(warn.mock.calls.some((c) => String(c[0]).includes('engine'))).toBe(true);
    warn.mockRestore();
    vi.unstubAllEnvs();
  });

  it('passes rowOptions to the element', async () => {
    const t = put({ columns, rows, rowOptions: { animationDuration: 100 } });
    await ready();
    expect((el(t) as GridEl & { rowOptions: unknown }).rowOptions).toEqual({ animationDuration: 100 });
  });

  it('does not import the element module at load', async () => {
    const { readFileSync } = await import('node:fs');
    const src = readFileSync(path.resolve(__dirname, '../index.ts'), 'utf8');
    expect(src).not.toMatch(/^import\s+(\{[^}]*\}\s+from\s+)?['"]@cobalt-grid\/web-components['"]/m);
  });
  it('passes the formula, overlay and group header options to the element', async () => {
    const vals = { namedRanges: { S: 'A1:A2' }, validateFormula: () => undefined, overlays: [], groupHeaders: { menu: true } } as Record<string, unknown>;
    const t = put({ columns, rows, ...vals, formulaHelp: true });
    await ready();
    const g = el(t) as unknown as GridEl & Record<string, unknown>;
    for (const k of ['namedRanges', 'validateFormula', 'overlays', 'groupHeaders']) expect(g[k], k).toBe(vals[k]);
    expect(g.formulaHelp).toBe(true);
  });

  it('passes the XLSX, server and pdf options of exportAs to the element', async () => {
    const gridRef = createRef<CobaltGridHandle>();
    const before = vi.fn(() => false);
    put({ columns, rows, gridRef, onBeforeExport: before });
    await ready();
    await gridRef.current!.exportAs('xlsx', { table: true, pageSetup: { orientation: 'landscape' as const }, protect: true, detailRows: () => [['x']], allFromServer: true, maxRows: 5, pdf: { title: 'T' } });
    expect(before).toHaveBeenCalledWith(expect.objectContaining({ format: 'xlsx', options: expect.objectContaining({ table: true, protect: true, allFromServer: true, maxRows: 5, pdf: { title: 'T' } }) }));
  });

  it('passes the selection tools to the element and reaches the highlight methods', async () => {
    const rangeHighlights = [{ id: 'a', range: { start: { rowIndex: 0, colIndex: 0 }, end: { rowIndex: 1, colIndex: 0 } }, color: 'red' }];
    const gridRef = createRef<CobaltGridHandle>();
    const t = put({ columns, rows, gridRef, ...{ rangeHandle: true, copyOutline: true, pasteMode: 'insert' as const, pasteKey: 'name', pasteSkipBlanks: true, previewChanges: true, clipboardJson: true, bulkActions: true, rangeHighlights } });
    await ready();
    const e = el(t) as unknown as GridEl & Record<string, unknown>;
    for (const [k, v] of Object.entries({ rangeHandle: true, copyOutline: true, pasteMode: 'insert', pasteKey: 'name', pasteSkipBlanks: true, previewChanges: true, clipboardJson: true, bulkActions: true })) expect(e[k], k).toBe(v);
    expect(e.rangeHighlights).toBe(rangeHighlights);
    await vi.waitFor(() => expect(e.shadowRoot!.querySelectorAll('.cg-mark-h').length).toBe(2));
    const handle = gridRef.current!;
    await handle.addRangeHighlight({ id: 'b', range: { start: { rowIndex: 0, colIndex: 1 }, end: { rowIndex: 0, colIndex: 1 } }, color: 'blue' });
    await vi.waitFor(() => expect(e.shadowRoot!.querySelectorAll('.cg-mark-h').length).toBe(3));
    await handle.removeRangeHighlight('b');
    await vi.waitFor(() => expect(e.shadowRoot!.querySelectorAll('.cg-mark-h').length).toBe(2));
    await handle.clearRangeHighlights();
  });

  it('sets only the part properties that changed, so what a part wrote back stays', async () => {
    const cellNotes = [{ rowId: 1, colKey: 'name', text: 'mine' }];
    const t = put({ columns, rows, cellNotes });
    await ready();
    const e = el(t) as GridEl & { cellNotes: unknown };
    const added = [...cellNotes, { rowId: 2, colKey: 'name', text: 'added by the user' }];
    e.cellNotes = added;
    await act(() => render(h(CobaltGrid, { columns, rows, cellNotes, pinnedMaxWidth: 300 }), t));
    await ready();
    expect(e.cellNotes).toBe(added);
  });

});

describe('controlled notes, merges and chart models', () => {
  type Chart = HTMLElement & { chartModels: unknown[]; createChart(m: object): Promise<{ id: string }> };
  const spec = { type: 'bar' as const, category: 'name', series: ['qty'] };
  const drawer = (e: HTMLElement) => e.shadowRoot!.querySelector('.cg-chart-drawer');

  it('sets the controlled attributes only for a value with its onXChange prop, never for the plain event handler', async () => {
    const on = vi.fn();
    const t = put({ columns, rows, cellNotes: [], cellMerges: [], chartModels: [], onCellNotesChange: on, onCellMergesChange: on, onChartModelsChange: on });
    const only = put({ columns, rows, cellNotes: [], cellMerges: [], chartModels: [], onCellNotesChange: undefined });
    const handlerOnly = put({ columns, rows, onChartModelsChange: on });
    const logger = put({ columns, rows, cellNotes: [], cellMerges: [], chartModels: [], onCobaltCellNotesChange: on, onCobaltMergeChange: on, onCobaltChartChange: on });
    await ready();
    for (const a of ['controlled-cell-notes', 'controlled-cell-merges', 'controlled-chart-models']) {
      expect(el(t).hasAttribute(a), a).toBe(true);
      expect(el(only).hasAttribute(a), a).toBe(false);
      expect(el(handlerOnly).hasAttribute(a), a).toBe(false);
      expect(el(logger).hasAttribute(a), a).toBe(false);
    }
  });

  it('applies a change itself when only the value is given', async () => {
    const t = put({ columns, rows, enableCharts: true, chartModels: [] });
    await ready();
    const e = el(t) as Chart;
    const made = await e.createChart(spec);
    expect(e.chartModels).toEqual([expect.objectContaining({ id: made.id })]);
    await vi.waitFor(() => expect(drawer(e)).not.toBeNull(), { timeout: 8000 });
  });

  it('keeps a logging onCobalt handler with a value uncontrolled: the grid applies the change and the handler hears it', async () => {
    const log = vi.fn();
    const t = put({ columns, rows, enableCharts: true, chartModels: [], onCobaltChartChange: log });
    await ready();
    const e = el(t) as Chart;
    const made = await e.createChart(spec);
    expect(log).toHaveBeenCalledTimes(1);
    expect(e.chartModels).toEqual([expect.objectContaining({ id: made.id })]);
  });

  it('only proposes a change when controlled, leaves the grid alone on a refusal, and applies it when passed back', async () => {
    const before: never[] = [];
    const onChart = vi.fn();
    const props: CobaltGridProps = { columns, rows, enableCharts: true, chartModels: before, onChartModelsChange: onChart };
    const t = put(props);
    await ready();
    const e = el(t) as Chart;
    const made = await e.createChart(spec);
    expect(onChart).toHaveBeenCalledTimes(1);
    const proposed = { models: onChart.mock.calls[0][0] };
    expect(proposed.models).toEqual([expect.objectContaining({ id: made.id })]);
    expect(onChart.mock.calls[0][1]).toEqual({ type: 'created', id: made.id });
    // The app does not accept it
    await new Promise((r) => setTimeout(r, 60));
    expect(e.chartModels).toBe(before);
    expect(drawer(e)).toBeNull();
    // It accepts: the new value is passed
    await act(async () => render(h(CobaltGrid, { ...props, chartModels: proposed.models }), t));
    expect(e.chartModels).toBe(proposed.models);
    await vi.waitFor(() => expect(drawer(e)).not.toBeNull(), { timeout: 8000 });
  });
});
