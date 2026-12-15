import path from 'node:path';
import { afterEach, describe, it, expect, vi } from 'vitest';
import { html, render } from 'lit';
import { GridEngine } from '@cobalt-grid/core';
import { defineCobaltGrid, litCell, litDetail, type CobaltGridEvent } from '../index';

const rows = [
  { id: 1, name: 'Widgets', qty: 4 },
  { id: 2, name: 'Gadgets', qty: 9 },
];

afterEach(() => {
  document.body.innerHTML = '';
});

describe('@cobalt-grid/lit', () => {
  it('defineCobaltGrid registers the element once and resolves', async () => {
    await defineCobaltGrid();
    await defineCobaltGrid();
    expect(customElements.get('cobalt-grid')).toBeDefined();
  });

  it('works in a Lit template with typed events', async () => {
    await defineCobaltGrid();
    const target = document.createElement('div');
    document.body.append(target);
    const onSort = vi.fn((e: CobaltGridEvent<'cobalt-sort-change'>) => e.detail.sortModel);
    render(
      html`<cobalt-grid
        .columns=${[{ key: 'name', title: 'Name' }]}
        .rows=${rows}
        theme="alpine"
        @cobalt-sort-change=${onSort}
      ></cobalt-grid>`,
      target,
    );
    const grid = target.querySelector('cobalt-grid')!;
    expect(grid.shadowRoot?.textContent).toContain('Widgets');
    (grid.shadowRoot!.querySelector('[role="columnheader"]') as HTMLElement).click();
    expect(onSort).toHaveBeenCalledTimes(1);
    expect(onSort.mock.results[0].value).toHaveLength(1);
  });

  it('types readOnly and the row-resized event on the element', async () => {
    await defineCobaltGrid();
    const target = document.createElement('div');
    document.body.append(target);
    const seen: Array<{ rowId: unknown; height: number | null }> = [];
    render(html`<cobalt-grid .columns=${[{ key: 'name', title: 'Name' }]} .rows=${rows} .readOnly=${true} @cobalt-row-resized=${(e: CustomEvent<{ rowId: unknown; height: number | null }>) => seen.push(e.detail)}></cobalt-grid>`, target);
    const grid = target.querySelector('cobalt-grid')!;
    const ro: boolean = grid.readOnly;
    expect(ro).toBe(true);
    expect(grid.hasAttribute('read-only')).toBe(true);
    grid.dispatchEvent(new CustomEvent('cobalt-row-resized', { detail: { rowId: 1, height: 50 } }));
    expect(seen).toEqual([{ rowId: 1, height: 50 }]);
  });

  it('types the import event and the extra element methods', async () => {
    await defineCobaltGrid();
    const target = document.createElement('div');
    document.body.append(target);
    const onImport = vi.fn((e: CobaltGridEvent<'cobalt-import'>) => e.detail.imported);
    render(
      html`<cobalt-grid .columns=${[{ key: 'name', title: 'Name' }]} .rows=${rows} @cobalt-import=${onImport}></cobalt-grid>`,
      target,
    );
    const grid = target.querySelector('cobalt-grid')!;
    expect((await grid.exportJSONL()).trim().split('\n')).toHaveLength(rows.length);
    await grid.importFile(new File(['Name\nSprockets'], 'in.csv'));
    expect(onImport.mock.results[0].value).toBe(1);
  });

  it('types the swipe action and refresh events and the element properties', async () => {
    await defineCobaltGrid();
    const grid = document.createElement('cobalt-grid');
    document.body.append(grid);
    const seen: string[] = [];
    grid.addEventListener('cobalt-swipe-action', (e) => seen.push(e.detail.key));
    grid.addEventListener('cobalt-refresh', (e) => seen.push(typeof e.detail.waitUntil));
    grid.swipeActions = { left: [{ key: 'del', label: 'Delete', onAction: () => undefined }] };
    grid.onRefresh = () => undefined;
    expect(grid.swipeActions?.left?.[0]?.key).toBe('del');
    grid.dispatchEvent(new CustomEvent('cobalt-swipe-action', { detail: { key: 'del', rowId: 1, row: {}, rowIndex: 0 } }));
    grid.dispatchEvent(new CustomEvent('cobalt-refresh', { detail: { waitUntil: () => undefined } }));
    expect(seen).toEqual(['del', 'function']);
  });

  it('types the lazy part properties, methods and events on the element', async () => {
    await defineCobaltGrid();
    const grid = document.createElement('cobalt-grid');
    document.body.append(grid);
    const seen: string[] = [];
    grid.addEventListener('cobalt-cell-notes-change', (e) => seen.push(String(e.detail.change.text)));
    grid.addEventListener('cobalt-merge-change', (e) => seen.push(String(e.detail.merges.length)));
    grid.cellNotes = [{ rowId: 1, colKey: 'name', text: 'x' }];
    grid.titleBar = { title: 'T' };
    expect(grid.cellNotes[0]?.text).toBe('x');
    expect(typeof grid.showPopup).toBe('function');
    grid.dispatchEvent(new CustomEvent('cobalt-cell-notes-change', { detail: { notes: [], change: { rowId: 1, colKey: 'name', text: null } } }));
    grid.dispatchEvent(new CustomEvent('cobalt-merge-change', { detail: { merges: [] } }));
    expect(seen).toEqual(['null', '0']);
  });

  it('types the chart and pivot properties, methods and events on the element', async () => {
    await defineCobaltGrid();
    const grid = document.createElement('cobalt-grid');
    document.body.append(grid);
    const seen: string[] = [];
    grid.addEventListener('cobalt-chart-change', (e) => seen.push(e.detail.change.type));
    grid.addEventListener('cobalt-pivot-drill-down', (e) => seen.push(String(e.detail.records.length)));
    grid.addEventListener('cobalt-pivot-tree-map-click', (e) => seen.push(e.detail.path.join('/')));
    grid.chartModels = [{ type: 'pie' }];
    expect(grid.chartModels[0]?.type).toBe('pie');
    for (const m of ['createChart', 'updateChart', 'removeChart', 'openChartBuilder', 'showPivotRecords'] as const) expect(typeof grid[m], m).toBe('function');
    grid.dispatchEvent(new CustomEvent('cobalt-chart-change', { detail: { models: [], change: { type: 'restored' } } }));
    grid.dispatchEvent(new CustomEvent('cobalt-pivot-drill-down', { detail: { row: {}, column: {}, records: [] } }));
    grid.dispatchEvent(new CustomEvent('cobalt-pivot-tree-map-click', { detail: { path: ['a', 'b'] } }));
    expect(seen).toEqual(['restored', '0', 'a/b']);
  });

  it('types the header, find, search and pinned area options, methods and event on the element', async () => {
    await defineCobaltGrid();
    const grid = document.createElement('cobalt-grid');
    document.body.append(grid);
    const seen: string[] = [];
    grid.addEventListener('cobalt-pinned-area-change', (e) => seen.push(`${e.detail.side}:${e.detail.width}`));
    grid.pinnedMaxWidth = { left: 200 };
    grid.searchOptions = { match: 'any' };
    grid.renderFindBar = () => null;
    grid.renderFloatingFilter = () => null;
    expect(grid.pinnedMaxWidth).toEqual({ left: 200 });
    for (const m of ['setPinnedArea', 'find', 'findNext', 'findPrevious', 'closeFind'] as const) expect(typeof grid[m], m).toBe('function');
    grid.dispatchEvent(new CustomEvent('cobalt-pinned-area-change', { detail: { side: 'left', width: 100, collapsed: false } }));
    expect(seen).toEqual(['left:100']);
  });

  it('types the view modes, the chat, the property grid and their method and event on the element', async () => {
    await defineCobaltGrid();
    const grid = document.createElement('cobalt-grid');
    document.body.append(grid);
    const seen: string[] = [];
    grid.addEventListener('cobalt-property-change', (e) => seen.push(`${e.detail.key}=${String(e.detail.value)}`));
    grid.cardView = { breakpoint: 500 };
    grid.alignedGrids = [];
    grid.chat = { onAsk: async () => ({}) };
    grid.propertyGrid = { object: { a: 1 } };
    expect(grid.cardView).toEqual({ breakpoint: 500 });
    expect(typeof grid.openChat).toBe('function');
    expect(typeof grid.closeChat).toBe('function');
    grid.dispatchEvent(new CustomEvent('cobalt-property-change', { detail: { object: { a: 2 }, key: 'a', value: 2, previous: 1 } }));
    expect(seen).toEqual(['a=2']);
  });

  it('types the side bar, its methods and its event on the element', async () => {
    await defineCobaltGrid();
    const grid = document.createElement('cobalt-grid');
    document.body.append(grid);
    const seen: Array<string | null> = [];
    grid.addEventListener('cobalt-side-bar-change', (e) => seen.push(e.detail.open));
    grid.sideBar = { open: 'columns', position: 'start' };
    expect(grid.sideBar).toEqual({ open: 'columns', position: 'start' });
    for (const m of ['openSideBar', 'closeSideBar', 'getSideBarPanel'] as const) expect(typeof grid[m], m).toBe('function');
    grid.dispatchEvent(new CustomEvent('cobalt-side-bar-change', { detail: { open: 'filters' } }));
    expect(seen).toEqual(['filters']);
  });

  it('types the Gantt view and its events on the element', async () => {
    await defineCobaltGrid();
    const grid = document.createElement('cobalt-grid');
    document.body.append(grid);
    const seen: string[] = [];
    grid.addEventListener('cobalt-gantt-shift', (e) => seen.push(`${e.detail.rowId}:${e.detail.start}`));
    grid.addEventListener('cobalt-gantt-schedule', (e) => seen.push(`plan:${e.detail.changes.length}`));
    grid.addEventListener('cobalt-gantt-resize', (e) => seen.push(`resize:${e.detail.rowId}:${e.detail.edge}:${e.detail.end}`));
    grid.addEventListener('cobalt-gantt-link', (e) => seen.push(`link:${e.detail.action}:${e.detail.predecessorId}>${e.detail.rowId}:${e.detail.value}`));
    grid.ganttView = { titleField: 'name', startField: 'start', endField: 'end' };
    expect(grid.ganttView).toEqual({ titleField: 'name', startField: 'start', endField: 'end' });
    grid.dispatchEvent(new CustomEvent('cobalt-gantt-shift', { detail: { rowId: 1, start: '2026-12-08', end: '2026-12-09' } }));
    grid.dispatchEvent(new CustomEvent('cobalt-gantt-schedule', { detail: { changes: [] } }));
    grid.dispatchEvent(new CustomEvent('cobalt-gantt-resize', { detail: { rowId: 1, edge: 'end', start: '2026-12-08', end: '2026-12-10' } }));
    grid.dispatchEvent(new CustomEvent('cobalt-gantt-link', { detail: { rowId: 2, action: 'add', predecessorId: '1', type: 'FS', links: [{ id: '1', type: 'FS', lag: 0 }], value: '1' } }));
    expect(seen).toEqual(['1:2026-12-08', 'plan:0', 'resize:1:end:2026-12-10', 'link:add:1>2:1']);
  });

  it('types the Gantt progress event and the allow option of the view', async () => {
    await defineCobaltGrid();
    const grid = document.createElement('cobalt-grid');
    document.body.append(grid);
    const seen: string[] = [];
    grid.addEventListener('cobalt-gantt-progress', (e) => seen.push(`progress:${e.detail.rowId}:${e.detail.progress}`));
    grid.ganttView = { titleField: 'name', startField: 'start', endField: 'end', allow: { progress: false, move: true, resize: false, link: false } };
    expect(grid.ganttView.allow).toEqual({ progress: false, move: true, resize: false, link: false });
    grid.dispatchEvent(new CustomEvent('cobalt-gantt-progress', { detail: { rowId: 1, progress: 55 } }));
    expect(seen).toEqual(['progress:1:55']);
  });

  it('types the plain-language filter hook on the element', async () => {
    await defineCobaltGrid();
    const grid = document.createElement('cobalt-grid');
    document.body.append(grid);
    const hook = async (_text: string, schema: { columns: unknown[] }, call: { signal: AbortSignal }) => {
      void schema.columns;
      void call.signal;
      return [{ colKey: 'name', operator: 'contains', value: 'a' }];
    };
    grid.naturalLanguageFilter = hook;
    expect(grid.naturalLanguageFilter).toBe(hook);
    grid.naturalLanguageFilter = true;
    expect(grid.naturalLanguageFilter).toBe(true);
    grid.aiTimeoutMs = 5000;
    expect(grid.aiTimeoutMs).toBe(5000);
  });

  it('types devtools and its methods on the element', async () => {
    await defineCobaltGrid();
    const grid = document.createElement('cobalt-grid');
    document.body.append(grid);
    grid.devtools = true;
    expect(grid.devtools).toBe(true);
    for (const m of ['openDevtools', 'closeDevtools'] as const) expect(typeof grid[m], m).toBe('function');
  });

  it('types the Kanban and calendar views and their events on the element', async () => {
    await defineCobaltGrid();
    const grid = document.createElement('cobalt-grid');
    document.body.append(grid);
    const seen: string[] = [];
    grid.addEventListener('cobalt-card-move', (e) => seen.push(`move ${e.detail.rowId} ${e.detail.lane}`));
    grid.addEventListener('cobalt-item-edit', (e) => seen.push(`edit ${e.detail.rowId} ${Object.keys(e.detail.changes)}`));
    grid.addEventListener('cobalt-item-create', (e) => seen.push(`create ${Object.keys(e.detail.values)}`));
    grid.addEventListener('cobalt-item-delete', (e) => seen.push(`delete ${e.detail.rowId}`));
    grid.kanbanView = { laneField: 'stage', titleField: 'title', swimlaneField: 'team', wipLimits: { Done: 3 }, wipBlock: true, orderField: 'n', collapsible: true };
    expect(grid.kanbanView).toEqual({ laneField: 'stage', titleField: 'title', swimlaneField: 'team', wipLimits: { Done: 3 }, wipBlock: true, orderField: 'n', collapsible: true });
    grid.calendarView = { titleField: 'title', dateField: 'start', view: 'week' };
    expect(grid.calendarView?.view).toBe('week');
    for (const [n, detail] of [['cobalt-card-move', { rowId: 1, lane: 'Done', index: 0, beforeId: null, swimlane: 'Red', order: 2 }], ['cobalt-item-edit', { rowId: 2, changes: { title: 'x' } }], ['cobalt-item-create', { values: { title: 'y' } }], ['cobalt-item-delete', { rowId: 3 }]] as const) grid.dispatchEvent(new CustomEvent(n, { detail }));
    expect(seen).toEqual(['move 1 Done', 'edit 2 title', 'create title', 'delete 3']);
  });

  it('types hideHeader and nonce on the element', async () => {
    await defineCobaltGrid();
    const target = document.createElement('div');
    document.body.append(target);
    render(html`<cobalt-grid .columns=${[{ key: 'name', title: 'Name' }]} .rows=${rows} .hideHeader=${true} nonce="abc"></cobalt-grid>`, target);
    const grid = target.querySelector('cobalt-grid')!;
    const hidden: boolean = grid.hideHeader;
    expect(hidden).toBe(true);
    expect(grid.hasAttribute('hide-header')).toBe(true);
    expect(grid.getAttribute('nonce')).toBe('abc');
  });

  it('litCell draws a template into the cells and litDetail into expanded rows', async () => {
    await defineCobaltGrid();
    const target = document.createElement('div');
    document.body.append(target);
    render(
      html`<cobalt-grid
        height="300px"
        .columns=${[
          { key: 'name', title: 'Name', ...litCell(({ value }) => html`<b class="pill">${value}</b>`) },
          { key: 'qty', title: 'Qty' },
        ]}
        .rows=${rows}
        .masterDetail=${{ enabled: true }}
        .renderDetailRow=${litDetail((row) => html`<i class="more">${row.data.name}</i>`)}
      ></cobalt-grid>`,
      target,
    );
    const grid = target.querySelector('cobalt-grid')!;
    await vi.waitFor(() => expect(grid.shadowRoot?.querySelector('.cg-cell[data-ci="0"] b.pill')?.textContent).toBe('Widgets'));
    (grid.shadowRoot?.querySelector('.cg-body .cg-row .cg-expand-btn') as HTMLElement).click();
    await vi.waitFor(() => expect(grid.shadowRoot?.querySelector('.cg-row-detail i.more')?.textContent).toBe('Widgets'));
    expect(grid.shadowRoot?.querySelector('.cg-cell[data-ci="1"]')?.textContent).toBe('4');
  });

  it('litCell clears the cell when it is unmounted', () => {
    const host = document.createElement('div');
    const cell = litCell(() => html`<b>x</b>`);
    cell.mountCell!(host, {} as never);
    expect(host.querySelector('b')).not.toBeNull();
    cell.unmountCell!(host);
    expect(host.querySelector('b')).toBeNull();
  });

  it('does not import the element module at load', async () => {
    const { readFileSync } = await import('node:fs');
    const src = readFileSync(path.resolve(__dirname, '../index.ts'), 'utf8');
    expect(src).not.toMatch(/^import\s+(\{[^}]*\}\s+from\s+)?['"]@cobalt-grid\/web-components['"]/m);
  });
  it('takes the selection tools as properties and has the highlight methods', async () => {
    await defineCobaltGrid();
    const target = document.createElement('div');
    document.body.append(target);
    const rangeHighlights = [{ id: 'a', range: { start: { rowIndex: 0, colIndex: 0 }, end: { rowIndex: 0, colIndex: 0 } }, color: 'red' }];
    render(html`<cobalt-grid .columns=${[{ key: 'name', title: 'Name' }]} .rows=${rows} .rangeHighlights=${rangeHighlights} .rangeHandle=${true} .copyOutline=${true} .pasteMode=${'update' as const} .pasteKey=${'name'} .pasteSkipBlanks=${true} .previewChanges=${true} .clipboardJson=${true} .bulkActions=${true}></cobalt-grid>`, target);
    const grid = target.querySelector('cobalt-grid')!;
    expect(grid.rangeHighlights).toBe(rangeHighlights);
    expect(grid.pasteMode).toBe('update');
    expect(grid.bulkActions).toBe(true);
    await vi.waitFor(() => expect(grid.shadowRoot!.querySelectorAll('.cg-mark-h').length).toBe(1));
    await grid.addRangeHighlight({ id: 'b', range: { start: { rowIndex: 0, colIndex: 0 }, end: { rowIndex: 0, colIndex: 0 } }, color: 'blue' });
    await vi.waitFor(() => expect(grid.shadowRoot!.querySelectorAll('.cg-mark-h').length).toBe(2));
    await grid.removeRangeHighlight('b');
    await grid.clearRangeHighlights();
    await vi.waitFor(() => expect(grid.shadowRoot!.querySelectorAll('.cg-mark-h').length).toBe(1));
  });

  it('takes the formula, overlay and group header options as properties', async () => {
    await defineCobaltGrid();
    const target = document.createElement('div');
    document.body.append(target);
    const overlays: never[] = [];
    const groupHeaders = { menu: true };
    const validateFormula = () => undefined;
    render(html`<cobalt-grid .columns=${[{ key: 'name', title: 'Name' }]} .rows=${rows} .namedRanges=${{ S: 'A1:A2' }} .validateFormula=${validateFormula} .formulaHelp=${true} .overlays=${overlays} .groupHeaders=${groupHeaders}></cobalt-grid>`, target);
    const grid = target.querySelector('cobalt-grid')!;
    expect(grid.namedRanges).toEqual({ S: 'A1:A2' });
    expect(grid.validateFormula).toBe(validateFormula);
    expect(grid.formulaHelp).toBe(true);
    expect(grid.overlays).toBe(overlays);
    expect(grid.groupHeaders).toBe(groupHeaders);
  });

  it('types the XLSX, server and pdf options of exportAs', async () => {
    await defineCobaltGrid();
    const target = document.createElement('div');
    document.body.append(target);
    const before = vi.fn(() => false);
    render(html`<cobalt-grid .columns=${[{ key: 'name', title: 'Name' }]} .rows=${rows} .onBeforeExport=${before}></cobalt-grid>`, target);
    const grid = target.querySelector('cobalt-grid')!;
    await grid.exportAs('xlsx', { table: true, pageSetup: { orientation: 'landscape' as const }, protect: true, detailRows: () => [['x']], allFromServer: true, maxRows: 5, pdf: { title: 'T' } });
    expect(before).toHaveBeenCalledWith(expect.objectContaining({ format: 'xlsx', options: expect.objectContaining({ table: true, protect: true, allFromServer: true, maxRows: 5, pdf: { title: 'T' } }) }));
  });

  it('is controlled with the controlled-chart-models attribute: the element proposes and the template applies', async () => {
    await defineCobaltGrid();
    const target = document.createElement('div');
    document.body.append(target);
    const columns = [{ key: 'name', title: 'Name' }, { key: 'qty', title: 'Qty', dataType: 'number' as const }];
    const spec = { type: 'bar' as const, category: 'name', series: ['qty'] };
    const before: never[] = [];
    const proposals: Array<{ models: unknown[] }> = [];
    const draw = (models: unknown[]) =>
      render(html`<cobalt-grid controlled-chart-models enable-charts .columns=${columns} .rows=${rows} .chartModels=${models} @cobalt-chart-change=${(e: CobaltGridEvent<'cobalt-chart-change'>) => proposals.push(e.detail)}></cobalt-grid>`, target);
    draw(before);
    const grid = target.querySelector('cobalt-grid')!;
    const drawer = () => grid.shadowRoot!.querySelector('.cg-chart-drawer');
    const made = await grid.createChart(spec);
    expect(proposals).toHaveLength(1);
    expect(proposals[0].models).toEqual([expect.objectContaining({ id: made.id })]);
    // Not applied until the template passes it back
    await new Promise((r) => setTimeout(r, 60));
    expect(grid.chartModels).toBe(before);
    expect(drawer()).toBeNull();
    draw(proposals[0].models);
    expect(grid.chartModels).toBe(proposals[0].models);
    await vi.waitFor(() => expect(drawer()).not.toBeNull(), { timeout: 8000 });
  });

  it('applies a change itself without the attribute', async () => {
    await defineCobaltGrid();
    const target = document.createElement('div');
    document.body.append(target);
    render(html`<cobalt-grid enable-charts .columns=${[{ key: 'name', title: 'Name' }, { key: 'qty', title: 'Qty', dataType: 'number' as const }]} .rows=${rows} .chartModels=${[]}></cobalt-grid>`, target);
    const grid = target.querySelector('cobalt-grid')!;
    const made = await grid.createChart({ type: 'bar', category: 'name', series: ['qty'] });
    expect(grid.chartModels).toEqual([expect.objectContaining({ id: made.id })]);
  });

  it('shows an engine the app made with the engine property, and goes back to its own', async () => {
    await defineCobaltGrid();
    const target = document.createElement('div');
    document.body.append(target);
    const made = new GridEngine<Record<string, unknown>>({ columns: [{ key: 'name', title: 'Name' }], rows: [{ id: 7, name: 'Made' }] });
    const draw = (engine: GridEngine<Record<string, unknown>> | undefined) => render(html`<cobalt-grid .engine=${engine}></cobalt-grid>`, target);
    draw(made);
    const grid = target.querySelector('cobalt-grid')!;
    expect(grid.engine).toBe(made);
    expect(grid.shadowRoot?.textContent).toContain('Made');
    draw(undefined);
    expect(grid.engine).not.toBe(made);
    expect(grid.engine).toBe(grid.gridEngine);
    expect(grid.shadowRoot?.textContent).not.toContain('Made');
    expect(made.getState().rawRows).toHaveLength(1);
  });
});
