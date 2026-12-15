import '@angular/compiler';
import path from 'node:path';
import { afterEach, beforeAll, describe, it, expect, vi } from 'vitest';
import { Component, PLATFORM_ID, provideZonelessChangeDetection, signal, ViewChild } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { BrowserTestingModule, platformBrowserTesting } from '@angular/platform-browser/testing';
import { GridEngine } from '@cobalt-grid/core';
import { CobaltGridComponent } from '../index';

const columns = [
  { key: 'name', title: 'Name' },
  { key: 'qty', title: 'Qty', dataType: 'number' as const },
];
const rows = [
  { id: 1, name: 'Widgets', qty: 4 },
  { id: 2, name: 'Gadgets', qty: 9 },
];

type GridEl = HTMLElement & { rows: Array<{ id: unknown; data: Record<string, unknown> }>; columns: unknown[] };

beforeAll(() => {
  TestBed.initTestEnvironment(BrowserTestingModule, platformBrowserTesting());
});
afterEach(() => TestBed.resetTestingModule());

@Component({
  selector: 'test-host',
  standalone: true,
  imports: [CobaltGridComponent],
  template: `
    <cobalt-grid-ng
      #grid
      [columns]="columns"
      [(rows)]="data"
      [theme]="theme()"
      height="300px"
      [editable]="editable()"
      pagination
      pageSize="10"
      [zoom]="1.5"
      [rowHeight]="rowHeight()"
      [hideHeader]="hideHeader()"
      [readOnly]="readOnly()"
      rowResize
      nonce="abc"
      ariaLabel="Orders"
      ariaLabelledby="title"
      undoColumnChanges
      highlightHoveredColumn
      autoHeight
      userColumns
      columnEvents
      columnResizeMode="onRelease"
      [columnDragImage]="dragImage"
      [masterDetail]="{ enabled: true }"
      [cellTemplates]="{ name: nameCell }"
      [detailTemplate]="detail"
      (cobaltSortChange)="sorts.push($event)"
      (cobaltRowClick)="clicks.push($event)"
      (cobaltMenuClose)="menuCloses.push($event)"
      (cobaltRowsMoved)="moves.push($event)"
      [rowOptions]="{ animationDuration: 100 }"
      (cobaltColumnRenamed)="renames.push($event)"
      (cobaltRowResized)="resized.push($event)"
      (cobaltImport)="imports.push($event)"
      [fileImport]="{ mode: 'replace' }"
      [onBeforeExport]="beforeExport"
      [swipeActions]="swipe"
      [onRefresh]="refresh"
      pullToRefresh
      (cobaltSwipeAction)="swipes.push($event)"
      (cobaltRefresh)="refreshes.push($event)"
      [cellNotes]="notes"
      [titleBar]="bar"
      enableCellNotes
      alwaysShowScrollbars
      stateMarks
      tabBehavior="leave"
      (cobaltCellNotesChange)="noteChanges.push($event)"
      (cobaltMergeChange)="mergeChanges.push($event)"
      [chartModels]="charts"
      enableCharts
      enablePivotSwitch
      pivotPanel
      pivotTreeMap
      pivotDrillDown
      (cobaltChartChange)="chartChanges.push($event)"
      (cobaltPivotDrillDown)="drills.push($event)"
      (cobaltPivotTreeMapClick)="mapClicks.push($event)"
      [pinnedMaxWidth]="cap"
      [searchOptions]="search"
      [tooltips]="tips"
      resizablePinnedAreas
      enableFind
      (cobaltPinnedAreaChange)="pinChanges.push($event)"
    />
    <ng-template #nameCell let-value><b class="pill">{{ value }}</b></ng-template>
    <ng-template #detail let-row><i class="more">{{ row.name }}</i></ng-template>
  `,
})
class HostComponent {
  columns = columns;
  data = signal<unknown[]>(rows);
  theme = signal('alpine');
  editable = signal(true);
  rowHeight = signal<number | undefined>(undefined);
  hideHeader = signal(false);
  readOnly = signal(false);
  menuCloses: unknown[] = [];
  moves: unknown[] = [];
  renames: unknown[] = [];
  dragImage = () => 'moving';
  resized: unknown[] = [];
  imports: Array<{ imported: number }> = [];
  beforeExport = vi.fn(() => false);
  swipe = { left: [{ key: 'del', label: 'Delete', onAction: () => undefined }] };
  refresh = () => undefined;
  swipes: unknown[] = [];
  refreshes: unknown[] = [];
  notes = [{ rowId: 1, colKey: 'name', text: 'check' }];
  bar = { title: 'Orders' };
  noteChanges: unknown[] = [];
  mergeChanges: unknown[] = [];
  charts = [{ type: 'bar' as const, category: 'name', series: ['qty'] }];
  chartChanges: unknown[] = [];
  drills: unknown[] = [];
  mapClicks: unknown[] = [];
  pinChanges: unknown[] = [];
  cap = { left: 200 };
  search = { match: 'any' as const };
  tips = { showDelay: 10 };
  sorts: Array<{ sortModel: unknown[] }> = [];
  clicks: Array<{ rowId: unknown }> = [];
  @ViewChild(CobaltGridComponent) grid!: CobaltGridComponent;
}

@Component({
  standalone: true,
  imports: [CobaltGridComponent],
  template: `<cobalt-grid-ng [columns]="columns" [rows]="rows" [engine]="engine()" />`,
})
class EngineHost {
  columns = columns;
  rows = [{ id: 1, name: 'Own', qty: 1 }];
  engine = signal<GridEngine<Record<string, unknown>> | undefined>(undefined);
}

@Component({
  standalone: true,
  imports: [CobaltGridComponent],
  template: `<cobalt-grid-ng [columns]="columns" [rows]="rows" [cardView]="cards" [chat]="chatOptions" [propertyGrid]="props" [sideBar]="bar" [ganttView]="gantt" [kanbanView]="board" [calendarView]="cal" (cobaltCardMove)="boardEvents.push(['move', $event])" (cobaltItemEdit)="boardEvents.push(['edit', $event])" (cobaltItemCreate)="boardEvents.push(['create', $event])" (cobaltItemDelete)="boardEvents.push(['delete', $event])" [devtools]="tools" [naturalLanguageFilter]="ask" [aiTimeoutMs]="5000" pageScroll trackDataMutations (cobaltPropertyChange)="propChanges.push($event)" (cobaltSideBarChange)="barChanges.push($event)" (cobaltGanttShift)="ganttShifts.push($event)" (cobaltGanttSchedule)="ganttPlans.push($event)" (cobaltGanttResize)="ganttResizes.push($event)" (cobaltGanttLink)="ganttLinks.push($event)" (cobaltGanttProgress)="ganttProgress.push($event)" />`,
})
class ModesHost {
  columns = [{ key: 'name', title: 'Name', width: 120 }];
  rows = [{ id: 1, name: 'Widgets' }];
  cards = { breakpoint: 500 };
  chatOptions = { onAsk: async () => ({}) };
  props = { object: { a: 1 } };
  propChanges: unknown[] = [];
  bar = { open: 'columns', position: 'start' as const };
  ask = async () => [];
  barChanges: unknown[] = [];
  gantt = { titleField: 'name', startField: 'start', endField: 'end' };
  ganttShifts: unknown[] = [];
  ganttPlans: unknown[] = [];
  ganttResizes: unknown[] = [];
  ganttLinks: unknown[] = [];
  ganttProgress: unknown[] = [];
  tools = true;
  board = { laneField: 'stage', titleField: 'title', swimlaneField: 'team', wipLimits: { Done: 3 }, wipBlock: true, orderField: 'n', collapsible: true };
  cal = { titleField: 'title', dateField: 'start' };
  boardEvents: unknown[] = [];
  @ViewChild(CobaltGridComponent) grid!: CobaltGridComponent;
}

@Component({
  selector: 'tools-host',
  standalone: true,
  imports: [CobaltGridComponent],
  template: `
    <cobalt-grid-ng
      [columns]="columns"
      [rows]="data"
      [rangeHighlights]="highlights"
      [rangeHandle]="true"
      [copyOutline]="true"
      pasteMode="insert"
      pasteKey="name"
      [pasteSkipBlanks]="true"
      [previewChanges]="true"
      [clipboardJson]="true"
      [bulkActions]="true"
      [namedRanges]="names"
      [validateFormula]="check"
      [formulaHelp]="true"
      [overlays]="overlays"
      [groupHeaders]="groupHeaders"
    />
  `,
})
class ToolsHost {
  names = { S: 'A1:A2' };
  check = () => undefined;
  overlays: never[] = [];
  groupHeaders = { menu: true };
  columns = columns;
  data = rows;
  highlights = [{ id: 'a', range: { start: { rowIndex: 0, colIndex: 0 }, end: { rowIndex: 1, colIndex: 0 } }, color: 'red' }];
  @ViewChild(CobaltGridComponent) grid!: CobaltGridComponent;
}

async function mountHost() {
  TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
  const fixture = TestBed.createComponent(HostComponent);
  document.body.append(fixture.nativeElement);
  fixture.detectChanges();
  await customElements.whenDefined('cobalt-grid');
  await new Promise((r) => setTimeout(r, 40));
  fixture.detectChanges();
  const el = fixture.nativeElement.querySelector('cobalt-grid') as GridEl;
  return { fixture, el, host: fixture.componentInstance };
}

describe('@cobalt-grid/angular', () => {
  it('maps inputs to attributes and element properties', async () => {
    const { el } = await mountHost();
    expect(el.getAttribute('theme')).toBe('alpine');
    expect(el.getAttribute('height')).toBe('300px');
    expect(el.hasAttribute('editable')).toBe(true);
    expect(el.hasAttribute('pagination')).toBe(true);
    expect(el.getAttribute('page-size')).toBe('10');
    expect(el.getAttribute('zoom')).toBe('1.5');
    expect(el.columns).toHaveLength(2);
    expect(el.rows).toHaveLength(2);
    // The element draws its rows on its own schedule, so wait for them under a busy test run
    await vi.waitFor(() => expect(el.shadowRoot?.textContent).toContain('Widgets'));
  });

  it('sets hide-header and nonce, and leaves unset numbers off', async () => {
    const { fixture, el, host } = await mountHost();
    expect(el.hasAttribute('hide-header')).toBe(false);
    host.hideHeader.set(true);
    fixture.detectChanges();
    expect(el.hasAttribute('hide-header')).toBe(true);
    expect(el.getAttribute('nonce')).toBe('abc');
    expect(el.getAttribute('aria-label')).toBe('Orders');
    expect(el.getAttribute('aria-labelledby')).toBe('title');
    expect(el.hasAttribute('row-height')).toBe(false);
    host.rowHeight.set(40);
    fixture.detectChanges();
    expect(el.getAttribute('row-height')).toBe('40');
    host.rowHeight.set(undefined);
    fixture.detectChanges();
    expect(el.hasAttribute('row-height')).toBe(false);
  });

  it('sets read-only and row-resize, and emits cobaltRowResized', async () => {
    const { fixture, el, host } = await mountHost();
    expect(el.hasAttribute('read-only')).toBe(false);
    host.readOnly.set(true);
    fixture.detectChanges();
    expect(el.hasAttribute('read-only')).toBe(true);
    expect(el.hasAttribute('row-resize')).toBe(true);
    el.dispatchEvent(new CustomEvent('cobalt-row-resized', { detail: { rowId: 1, height: 50 } }));
    expect(host.resized).toEqual([{ rowId: 1, height: 50 }]);
  });

  it('passes the pinned area, find and search options and emits the pinned area event', async () => {
    const { el, host } = await mountHost();
    const e = el as unknown as Record<string, unknown>;
    expect(e.pinnedMaxWidth).toBe(host.cap);
    expect(e.searchOptions).toBe(host.search);
    expect(e.tooltips).toBe(host.tips);
    for (const a of ['resizable-pinned-areas', 'enable-find']) expect(el.hasAttribute(a), a).toBe(true);
    el.dispatchEvent(new CustomEvent('cobalt-pinned-area-change', { detail: { side: 'left', width: 100, collapsed: false } }));
    expect(host.pinChanges).toEqual([{ side: 'left', width: 100, collapsed: false }]);
  });

  it('passes the properties and flags of the lazy parts and emits their events', async () => {
    const { el, host } = await mountHost();
    const e = el as unknown as { cellNotes: unknown; titleBar: unknown };
    expect(e.cellNotes).toBe(host.notes);
    expect(e.titleBar).toBe(host.bar);
    for (const a of ['enable-cell-notes', 'always-show-scrollbars', 'state-marks']) expect(el.hasAttribute(a), a).toBe(true);
    expect(el.getAttribute('tab-behavior')).toBe('leave');
    el.dispatchEvent(new CustomEvent('cobalt-cell-notes-change', { detail: { notes: [], change: { rowId: 1, colKey: 'name', text: null } } }));
    el.dispatchEvent(new CustomEvent('cobalt-merge-change', { detail: { merges: [] } }));
    expect(host.noteChanges).toHaveLength(1);
    expect(host.mergeChanges).toHaveLength(1);
  });

  it('passes the chart models and the pivot and chart flags and emits their events', async () => {
    const { el, host } = await mountHost();
    expect((el as unknown as { chartModels: unknown }).chartModels).toBe(host.charts);
    for (const a of ['enable-charts', 'enable-pivot-switch', 'pivot-panel', 'pivot-tree-map', 'pivot-drill-down']) expect(el.hasAttribute(a), a).toBe(true);
    el.dispatchEvent(new CustomEvent('cobalt-chart-change', { detail: { models: [], change: { type: 'restored' } } }));
    el.dispatchEvent(new CustomEvent('cobalt-pivot-drill-down', { detail: { records: [] } }));
    el.dispatchEvent(new CustomEvent('cobalt-pivot-tree-map-click', { detail: { path: ['a'] } }));
    expect(host.chartChanges).toHaveLength(1);
    expect(host.drills).toHaveLength(1);
    expect(host.mapClicks).toHaveLength(1);
  });

  it('passes the view modes, the chat and the property grid, and emits the property event', async () => {
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
    const fixture = TestBed.createComponent(ModesHost);
    document.body.append(fixture.nativeElement);
    fixture.detectChanges();
    await customElements.whenDefined('cobalt-grid');
    await new Promise((r) => setTimeout(r, 40));
    fixture.detectChanges();
    const host = fixture.componentInstance;
    const el = fixture.nativeElement.querySelector('cobalt-grid') as GridEl;
    const e = el as unknown as Record<string, unknown>;
    expect(e.cardView).toBe(host.cards);
    expect(e.chat).toBe(host.chatOptions);
    expect(e.propertyGrid).toBe(host.props);
    for (const a of ['page-scroll', 'track-data-mutations']) expect(el.hasAttribute(a), a).toBe(true);
    expect(typeof host.grid.openChat).toBe('function');
    expect(e.sideBar).toBe(host.bar);
    expect(e.naturalLanguageFilter).toBe(host.ask);
    expect(e.aiTimeoutMs).toBe(5000);
    for (const m of ['openSideBar', 'closeSideBar', 'getSideBarPanel'] as const) expect(typeof host.grid[m], m).toBe('function');
    el.dispatchEvent(new CustomEvent('cobalt-side-bar-change', { detail: { open: 'filters' } }));
    expect(host.barChanges).toEqual([{ open: 'filters' }]);
    expect(e.ganttView).toBe(host.gantt);
    expect(e.kanbanView).toBe(host.board);
    expect(e.calendarView).toBe(host.cal);
    el.dispatchEvent(new CustomEvent('cobalt-card-move', { detail: { rowId: 1, lane: 'Done', index: 0, beforeId: null, swimlane: 'Red', order: 2 } }));
    el.dispatchEvent(new CustomEvent('cobalt-item-edit', { detail: { rowId: 1, changes: { title: 'x' } } }));
    el.dispatchEvent(new CustomEvent('cobalt-item-create', { detail: { values: { title: 'y' } } }));
    el.dispatchEvent(new CustomEvent('cobalt-item-delete', { detail: { rowId: 2 } }));
    expect(host.boardEvents).toEqual([['move', { rowId: 1, lane: 'Done', index: 0, beforeId: null, swimlane: 'Red', order: 2 }], ['edit', { rowId: 1, changes: { title: 'x' } }], ['create', { values: { title: 'y' } }], ['delete', { rowId: 2 }]]);
    el.dispatchEvent(new CustomEvent('cobalt-gantt-shift', { detail: { rowId: 1, start: '2026-12-08', end: '2026-12-09' } }));
    el.dispatchEvent(new CustomEvent('cobalt-gantt-schedule', { detail: { changes: [] } }));
    expect(host.ganttShifts).toEqual([{ rowId: 1, start: '2026-12-08', end: '2026-12-09' }]);
    expect(host.ganttPlans).toEqual([{ changes: [] }]);
    el.dispatchEvent(new CustomEvent('cobalt-gantt-resize', { detail: { rowId: 1, edge: 'end', start: '2026-12-08', end: '2026-12-10' } }));
    el.dispatchEvent(new CustomEvent('cobalt-gantt-link', { detail: { rowId: 2, action: 'add', predecessorId: '1', type: 'FS', links: [{ id: '1', type: 'FS', lag: 0 }], value: '1' } }));
    expect(host.ganttResizes).toEqual([{ rowId: 1, edge: 'end', start: '2026-12-08', end: '2026-12-10' }]);
    el.dispatchEvent(new CustomEvent('cobalt-gantt-progress', { detail: { rowId: 1, progress: 55 } }));
    expect(host.ganttProgress).toEqual([{ rowId: 1, progress: 55 }]);
    expect(host.ganttLinks).toEqual([{ rowId: 2, action: 'add', predecessorId: '1', type: 'FS', links: [{ id: '1', type: 'FS', lag: 0 }], value: '1' }]);
    expect(e.devtools).toBe(true);
    for (const m of ['openDevtools', 'closeDevtools'] as const) expect(typeof host.grid[m], m).toBe('function');
    el.dispatchEvent(new CustomEvent('cobalt-property-change', { detail: { key: 'a' } }));
    expect(host.propChanges).toHaveLength(1);
  });

  it('passes the column options and the rename event', async () => {
    const { el, host } = await mountHost();
    for (const name of ['undo-column-changes', 'highlight-hovered-column', 'auto-height', 'user-columns', 'column-events']) expect(el.hasAttribute(name), name).toBe(true);
    expect(el.getAttribute('column-resize-mode')).toBe('onRelease');
    expect((el as GridEl & { columnDragImage: unknown }).columnDragImage).toBe(host.dragImage);
    el.dispatchEvent(new CustomEvent('cobalt-column-renamed', { detail: { colKey: 'a', title: 'B', previousTitle: 'A' } }));
    expect(host.renames).toEqual([{ colKey: 'a', title: 'B', previousTitle: 'A' }]);
  });

  it('passes swipeActions, onRefresh and pullToRefresh to the element and emits their events', async () => {
    const { el, host } = await mountHost();
    expect((el as unknown as { swipeActions: unknown }).swipeActions).toBe(host.swipe);
    expect((el as unknown as { onRefresh: unknown }).onRefresh).toBe(host.refresh);
    expect(el.hasAttribute('pull-to-refresh')).toBe(true);
    el.dispatchEvent(new CustomEvent('cobalt-swipe-action', { detail: { key: 'del', rowId: 1, row: {}, rowIndex: 0 } }));
    el.dispatchEvent(new CustomEvent('cobalt-refresh', { detail: { waitUntil: () => undefined } }));
    expect(host.swipes).toHaveLength(1);
    expect(host.refreshes).toHaveLength(1);
  });

  it('emits cobaltMenuClose', async () => {
    const { el, host } = await mountHost();
    el.dispatchEvent(new CustomEvent('cobalt-menu-close', { detail: {} }));
    expect(host.menuCloses).toEqual([{}]);
  });

  it('emits cobaltRowsMoved and passes rowOptions to the element', async () => {
    const { el, host } = await mountHost();
    expect((el as unknown as { rowOptions: unknown }).rowOptions).toEqual({ animationDuration: 100 });
    el.dispatchEvent(new CustomEvent('cobalt-rows-moved', { detail: { rowIds: [1], targetRowId: 2, position: 'after' } }));
    expect(host.moves).toEqual([{ rowIds: [1], targetRowId: 2, position: 'after' }]);
  });

  it('updates the element when inputs change', async () => {
    const { fixture, el, host } = await mountHost();
    host.data.set([...rows, { id: 3, name: 'Gizmos', qty: 1 }]);
    host.theme.set('obsidian');
    host.editable.set(false);
    fixture.detectChanges();
    expect(el.rows).toHaveLength(3);
    expect(el.getAttribute('theme')).toBe('obsidian');
    expect(el.hasAttribute('editable')).toBe(false);
  });

  it('emits typed outputs with the event detail', async () => {
    const { el, host } = await mountHost();
    (el.shadowRoot!.querySelector('[role="columnheader"]') as HTMLElement).click();
    expect(host.sorts).toHaveLength(1);
    expect(host.sorts[0].sortModel).toHaveLength(1);
    (el.shadowRoot!.querySelector('.cg-body [role="gridcell"]') as HTMLElement).click();
    expect(host.clicks[0].rowId).toBe(2);
  });

  it('supports [(rows)] without resetting the grid', async () => {
    const { fixture, el, host } = await mountHost();
    // The cells a template draws come after the plain ones in the row, so the first column is asked for by its index
    const first = await vi.waitFor(() => el.shadowRoot!.querySelector('.cg-body [data-ri="0"] [data-ci="0"]')!);
    first.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    // The editor opens once the code that loads with the selection is in
    const input = await vi.waitFor(() => el.shadowRoot!.querySelector('.cg-cell-editor') as HTMLInputElement);
    input.value = 'Sprockets';
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    fixture.detectChanges();
    expect((host.data() as Array<{ data: { name: string } }>)[0].data.name).toBe('Sprockets');
    const kept = el.rows;
    el.dispatchEvent(new CustomEvent('cobalt-cells-changed', { detail: { changes: [], source: 'edit' } }));
    fixture.detectChanges();
    expect(el.rows).toBe(kept);
  });

  it('draws cell and detail templates into the element', async () => {
    const { el } = await mountHost();
    await vi.waitFor(() => expect(el.shadowRoot?.querySelector('.cg-cell[data-ci="0"] b.pill')?.textContent).toBe('Widgets'));
    (el.shadowRoot?.querySelector('.cg-body .cg-row .cg-expand-btn') as HTMLElement).click();
    await vi.waitFor(() => expect(el.shadowRoot?.querySelector('.cg-row-detail i.more')?.textContent).toBe('Widgets'));
    expect(el.shadowRoot?.querySelector('.cg-cell[data-ci="1"]')?.textContent).toBe('4');
  });

  it('gives the component the element methods', async () => {
    const { el, host } = await mountHost();
    const grid = host.grid;
    expect(grid.element).toBe(el);
    expect(grid.exportCSV()).toContain('Name,Qty');
    expect(JSON.parse(grid.exportJSON())).toHaveLength(2);
    grid.setQuickSearch('Gadgets');
    expect(grid.exportCSV()).not.toContain('Widgets');
    grid.setQuickSearch('');
    expect(grid.exportCSV({ delimiter: ';' })).toContain('Name;Qty');
    grid.selectedRowIds = new Set([2]);
    expect([...grid.selectedRowIds]).toEqual([2]);
    expect(() => {
      grid.undo();
      grid.redo();
    }).not.toThrow();
  });

  it('reaches the extra exports and the file import, and passes their inputs', async () => {
    const { el, host } = await mountHost();
    const grid = host.grid;
    expect((el as unknown as { fileImport: unknown }).fileImport).toEqual({ mode: 'replace' });
    expect((el as unknown as { onBeforeExport: unknown }).onBeforeExport).toBe(host.beforeExport);
    expect((await grid.exportJSONL({ columns: ['name'] })).trim().split('\n')).toEqual(['{"name":"Widgets"}', '{"name":"Gadgets"}']);
    await grid.exportAs('csv');
    expect(host.beforeExport).toHaveBeenCalledWith(expect.objectContaining({ format: 'csv', rowCount: 2 }));
    const result = await grid.importFile(new File(['Name,Qty\nSprockets,3'], 'in.csv'));
    expect(result.imported).toBe(1);
    expect(host.imports).toHaveLength(1);
  });

  it('does nothing on the server and throws from methods', () => {
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection(), { provide: PLATFORM_ID, useValue: 'server' }] });
    const fixture = TestBed.createComponent(HostComponent);
    fixture.detectChanges();
    const grid = fixture.componentInstance.grid;
    expect(grid.element).toBeNull();
    expect([...grid.selectedRowIds]).toEqual([]);
    expect(() => grid.undo()).toThrow(/not ready/);
    expect(fixture.nativeElement.querySelector('cobalt-grid')).not.toBeNull();
  });

  it('does not import the element module at load', async () => {
    const { readFileSync } = await import('node:fs');
    const src = readFileSync(path.resolve(__dirname, '../component.ts'), 'utf8');
    expect(src).not.toMatch(/^import\s+(\{[^}]*\}\s+from\s+)?['"]@cobalt-grid\/web-components['"]/m);
  });
  it('passes the XLSX, server and pdf options of exportAs to the element', async () => {
    const { host } = await mountHost();
    await host.grid.exportAs('xlsx', { table: true, pageSetup: { orientation: 'landscape' as const }, protect: true, detailRows: () => [['x']], allFromServer: true, maxRows: 5, pdf: { title: 'T' } });
    expect(host.beforeExport).toHaveBeenCalledWith(expect.objectContaining({ format: 'xlsx', options: expect.objectContaining({ table: true, protect: true, allFromServer: true, maxRows: 5, pdf: { title: 'T' } }) }));
  });

  it('passes the selection tools to the element and reaches the highlight methods', async () => {
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
    const fixture = TestBed.createComponent(ToolsHost);
    document.body.append(fixture.nativeElement);
    fixture.detectChanges();
    await customElements.whenDefined('cobalt-grid');
    await new Promise((r) => setTimeout(r, 40));
    fixture.detectChanges();
    const el = fixture.nativeElement.querySelector('cobalt-grid') as GridEl & Record<string, unknown>;
    const host = fixture.componentInstance;
    for (const [k, v] of Object.entries({ rangeHandle: true, copyOutline: true, pasteMode: 'insert', pasteKey: 'name', pasteSkipBlanks: true, previewChanges: true, clipboardJson: true, bulkActions: true })) expect(el[k], k).toBe(v);
    expect(el.rangeHighlights).toBe(host.highlights);
    expect(el.namedRanges).toBe(host.names);
    expect(el.validateFormula).toBe(host.check);
    expect(el.formulaHelp).toBe(true);
    expect(el.overlays).toBe(host.overlays);
    expect(el.groupHeaders).toBe(host.groupHeaders);
    await vi.waitFor(() => expect(el.shadowRoot!.querySelectorAll('.cg-mark-h').length).toBe(2));
    await host.grid.addRangeHighlight({ id: 'b', range: { start: { rowIndex: 0, colIndex: 1 }, end: { rowIndex: 0, colIndex: 1 } }, color: 'blue' });
    await vi.waitFor(() => expect(el.shadowRoot!.querySelectorAll('.cg-mark-h').length).toBe(3));
    await host.grid.removeRangeHighlight('b');
    await vi.waitFor(() => expect(el.shadowRoot!.querySelectorAll('.cg-mark-h').length).toBe(2));
    await host.grid.clearRangeHighlights();
  });


  it('gives the element false, not undefined, when fileImport is bound to nothing', async () => {
    const { el, host } = await mountHost();
    expect((el as unknown as { fileImport: unknown }).fileImport).toEqual({ mode: 'replace' });
    host.grid.fileImport = undefined as never;
    host.grid.ngOnChanges({ fileImport: {} as never });
    expect((el as unknown as { fileImport: unknown }).fileImport).toBe(false);
  });

});

@Component({
  selector: 'controlled-host',
  standalone: true,
  imports: [CobaltGridComponent],
  template: `
    <cobalt-grid-ng [columns]="columns" [rows]="data" enableCharts [chartModels]="charts()" (chartModelsChange)="proposals.push({ models: $event })" />
    <cobalt-grid-ng [columns]="columns" [rows]="data" enableCharts [(chartModels)]="twoWay" />
    <cobalt-grid-ng [columns]="columns" [rows]="data" enableCharts [chartModels]="plain" />
    <cobalt-grid-ng [columns]="columns" [rows]="data" [cellNotes]="notes" [cellMerges]="merges" (cellNotesChange)="proposals.push({ models: $event })" (cellMergesChange)="proposals.push({ models: $event })" />
    <cobalt-grid-ng [columns]="columns" [rows]="data" enableCharts [chartModels]="logged" [cellNotes]="notes" (cobaltChartChange)="proposals.push($event)" (cobaltCellNotesChange)="proposals.push($event)" />
  `,
})
class ControlledHost {
  columns = columns;
  data = rows;
  charts = signal<unknown[]>([]);
  twoWay = signal<unknown[]>([]);
  plain: unknown[] = [];
  logged: unknown[] = [];
  notes: unknown[] = [];
  merges: unknown[] = [];
  proposals: Array<{ models: unknown[] }> = [];
}

describe('controlled notes, merges and chart models', () => {
  type Chart = GridEl & { chartModels: unknown[]; createChart(m: object): Promise<{ id: string }> };
  const spec = { type: 'bar' as const, category: 'name', series: ['qty'] };
  const drawer = (e: HTMLElement) => e.shadowRoot!.querySelector('.cg-chart-drawer');
  const mountControlled = async () => {
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
    const fixture = TestBed.createComponent(ControlledHost);
    document.body.append(fixture.nativeElement);
    fixture.detectChanges();
    await customElements.whenDefined('cobalt-grid');
    await new Promise((r) => setTimeout(r, 40));
    fixture.detectChanges();
    const els = [...fixture.nativeElement.querySelectorAll('cobalt-grid')] as Chart[];
    return { fixture, host: fixture.componentInstance, els };
  };

  it('sets the controlled attributes for a value with its two-way output subscribed, and not for a value alone or with the plain event output', async () => {
    const { els } = await mountControlled();
    const [listener, twoWay, plain, sheet, logger] = els;
    expect(listener.hasAttribute('controlled-chart-models')).toBe(true);
    expect(twoWay.hasAttribute('controlled-chart-models')).toBe(true);
    expect(plain.hasAttribute('controlled-chart-models')).toBe(false);
    expect(sheet.hasAttribute('controlled-cell-notes')).toBe(true);
    expect(sheet.hasAttribute('controlled-cell-merges')).toBe(true);
    expect(sheet.hasAttribute('controlled-chart-models')).toBe(false);
    for (const a of ['controlled-chart-models', 'controlled-cell-notes']) expect(logger.hasAttribute(a), a).toBe(false);
  });

  it('keeps a logging cobalt output with a value uncontrolled: the grid applies the change and the output fires', async () => {
    const { host, els } = await mountControlled();
    const made = await els[4].createChart(spec);
    expect(host.proposals).toHaveLength(1);
    expect(els[4].chartModels).toEqual([expect.objectContaining({ id: made.id })]);
  });

  it('applies a change itself when only the value is given', async () => {
    const { els } = await mountControlled();
    const made = await els[2].createChart(spec);
    expect(els[2].chartModels).toEqual([expect.objectContaining({ id: made.id })]);
    await vi.waitFor(() => expect(drawer(els[2])).not.toBeNull(), { timeout: 8000 });
  });

  it('only proposes a change when controlled, leaves the grid alone on a refusal, and applies it when passed back', async () => {
    const { fixture, host, els } = await mountControlled();
    const before = host.charts();
    const made = await els[0].createChart(spec);
    expect(host.proposals).toHaveLength(1);
    const proposed = host.proposals[0].models;
    expect(proposed).toEqual([expect.objectContaining({ id: made.id })]);
    await new Promise((r) => setTimeout(r, 60));
    expect(els[0].chartModels).toBe(before);
    expect(drawer(els[0])).toBeNull();
    host.charts.set(proposed);
    fixture.detectChanges();
    expect(els[0].chartModels).toBe(proposed);
    await vi.waitFor(() => expect(drawer(els[0])).not.toBeNull(), { timeout: 8000 });
  });

  it('feeds a two-way binding, which then applies the change', async () => {
    const { fixture, host, els } = await mountControlled();
    const before = host.twoWay();
    const made = await els[1].createChart(spec);
    // The two-way output assigned the proposal to the host, and the element is given it by the binding
    expect(host.twoWay()).toEqual([expect.objectContaining({ id: made.id })]);
    expect(host.twoWay()).not.toBe(before);
    fixture.detectChanges();
    await vi.waitFor(() => expect(els[1].chartModels).toBe(host.twoWay()));
    await vi.waitFor(() => expect(drawer(els[1])).not.toBeNull(), { timeout: 8000 });
  });
});

@Component({
  standalone: true,
  imports: [CobaltGridComponent],
  template: `<cobalt-grid-ng [columns]="columns" [rows]="rows" devtools />`,
})
class BareDevtoolsHost {
  columns = columns;
  rows = [{ id: 1, name: 'Own', qty: 1 }];
}

@Component({
  standalone: true,
  imports: [CobaltGridComponent],
  template: `<cobalt-grid-ng [columns]="columns" [rows]="rows" [engine]="engine" />`,
})
class EngineAtMountHost {
  columns = columns;
  rows = [{ id: 1, name: 'Own', qty: 1 }];
  engine = new GridEngine<Record<string, unknown>>({ columns: [{ key: 'only', title: 'Only' }], rows: [{ id: 7, only: 'Made' }] });
}

describe('bare devtools attribute', () => {
  it('reads as on', async () => {
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
    const fixture = TestBed.createComponent(BareDevtoolsHost);
    document.body.appendChild(fixture.nativeElement);
    fixture.detectChanges();
    await customElements.whenDefined('cobalt-grid');
    await new Promise((r) => setTimeout(r, 40));
    fixture.detectChanges();
    expect((fixture.nativeElement.querySelector('cobalt-grid') as HTMLElement & { devtools: unknown }).devtools).toBe(true);
  });
});

describe('engine input', () => {
  it('leaves the columns and rows of an engine given at mount alone', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
    const fixture = TestBed.createComponent(EngineAtMountHost);
    document.body.appendChild(fixture.nativeElement);
    fixture.detectChanges();
    await customElements.whenDefined('cobalt-grid');
    await new Promise((r) => setTimeout(r, 40));
    fixture.detectChanges();
    const el = fixture.nativeElement.querySelector('cobalt-grid') as HTMLElement & { engine: unknown };
    const made = fixture.componentInstance.engine;
    expect(el.engine).toBe(made);
    expect(made.getState().columns.map((c) => c.key)).toEqual(['only']);
    expect(made.getState().rawRows).toHaveLength(1);
    expect(warn.mock.calls.some((c) => String(c[0]).includes('engine'))).toBe(true);
    warn.mockRestore();
    vi.unstubAllEnvs();
  });


  it('shows an engine the app made and goes back to its own when it is removed', async () => {
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
    const fixture = TestBed.createComponent(EngineHost);
    document.body.appendChild(fixture.nativeElement);
    fixture.detectChanges();
    await customElements.whenDefined('cobalt-grid');
    await new Promise((r) => setTimeout(r, 40));
    fixture.detectChanges();
    const el = fixture.nativeElement.querySelector('cobalt-grid') as HTMLElement & { engine: unknown; gridEngine: unknown };
    const own = el.gridEngine;
    const made = new GridEngine<Record<string, unknown>>({ columns, rows: [{ id: 7, name: 'Made', qty: 1 }] });
    fixture.componentInstance.engine.set(made);
    fixture.detectChanges();
    await new Promise((r) => setTimeout(r, 40));
    expect(el.engine).toBe(made);
    expect(el.shadowRoot?.textContent).toContain('Made');
    fixture.componentInstance.engine.set(undefined);
    fixture.detectChanges();
    await new Promise((r) => setTimeout(r, 40));
    expect(el.engine).toBe(own);
    expect(made.getState().rawRows).toHaveLength(1);
  });
});
