import path from 'node:path';
import { describe, it, expect, vi } from 'vitest';
import { defineComponent, h, nextTick, reactive, ref, toRaw } from 'vue';
import { FormulaEngine, FormulaSheet, GridEngine } from '@cobalt-grid/core';
import { mount, flushPromises } from '@vue/test-utils';
import { renderToString } from 'vue/server-renderer';
import { createSSRApp } from 'vue';
import { CobaltGrid, type CobaltGridHandle } from '../index';

const columns = [
  { key: 'name', title: 'Name' },
  { key: 'qty', title: 'Qty', dataType: 'number' as const },
];
const rows = [
  { id: 1, name: 'Widgets', qty: 4 },
  { id: 2, name: 'Gadgets', qty: 9 },
];

async function ready() {
  await flushPromises();
  await customElements.whenDefined('cobalt-grid');
  await flushPromises();
}

type GridEl = HTMLElement & { rows: Array<{ id: unknown; data: Record<string, unknown> }>; columns: unknown[] };

describe('@cobalt-grid/vue', () => {
  it('maps props to attributes and element properties', async () => {
    const w = mount(CobaltGrid, {
      props: { columns, rows, theme: 'alpine', height: '300px', editable: true, pagination: true, pageSize: 10 },
      attachTo: document.body,
    });
    await ready();
    const el = w.element as GridEl;
    expect(el.tagName.toLowerCase()).toBe('cobalt-grid');
    expect(el.getAttribute('theme')).toBe('alpine');
    expect(el.getAttribute('height')).toBe('300px');
    expect(el.hasAttribute('editable')).toBe(true);
    expect(el.hasAttribute('pagination')).toBe(true);
    expect(el.getAttribute('page-size')).toBe('10');
    expect(el.columns).toHaveLength(2);
    expect(el.rows).toHaveLength(2);
    expect(el.shadowRoot?.textContent).toContain('Widgets');

    await w.setProps({ rows: [...rows, { id: 3, name: 'Gizmos', qty: 1 }], theme: 'obsidian', editable: false });
    await ready();
    expect(el.rows).toHaveLength(3);
    expect(el.getAttribute('theme')).toBe('obsidian');
    expect(el.hasAttribute('editable')).toBe(false);
    w.unmount();
  });

  it('emits typed events with the detail as payload', async () => {
    const w = mount(CobaltGrid, { props: { columns, rows }, attachTo: document.body });
    await ready();
    const el = w.element as GridEl;
    const th = el.shadowRoot!.querySelector('[role="columnheader"]') as HTMLElement;
    th.click();
    const sort = w.emitted('cobalt-sort-change');
    expect(sort).toHaveLength(1);
    expect((sort![0][0] as { sortModel: unknown[] }).sortModel).toHaveLength(1);
    (el.shadowRoot!.querySelector('.cg-body [role="gridcell"]') as HTMLElement).click();
    expect((w.emitted('cobalt-row-click')![0][0] as { rowId: unknown }).rowId).toBe(2);
    w.unmount();
  });

  it('passes unknown listeners and attributes through to the element', async () => {
    const onFuture = vi.fn();
    const w = mount(CobaltGrid, {
      props: { columns, rows },
      attrs: { onCobaltFutureThing: onFuture, 'data-testid': 'grid' },
      attachTo: document.body,
    });
    await ready();
    expect(w.element.getAttribute('data-testid')).toBe('grid');
    w.element.dispatchEvent(new CustomEvent('cobalt-future-thing', { detail: { a: 1 } }));
    expect(onFuture).toHaveBeenCalledTimes(1);
    w.unmount();
  });

  it('supports v-model:rows for cell edits without resetting the grid', async () => {
    const model = ref<unknown[]>(rows);
    const App = defineComponent({
      setup: () => () =>
        h(CobaltGrid, {
          columns,
          rows: model.value as typeof rows,
          editable: true,
          'onUpdate:rows': (next: unknown[]) => {
            model.value = next;
          },
        }),
    });
    const w = mount(App, { attachTo: document.body });
    await ready();
    const el = w.element as GridEl;
    const cells = el.shadowRoot!.querySelectorAll('.cg-body [role="gridcell"]');
    cells[0].dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    // The editor opens once the code that loads with the selection is in
    const input = await vi.waitFor(() => el.shadowRoot!.querySelector('.cg-cell-editor') as HTMLInputElement);
    input.value = 'Sprockets';
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    await nextTick();
    await ready();
    expect((model.value as Array<{ data: { name: string } }>)[0].data.name).toBe('Sprockets');
    expect(el.rows[0].data.name).toBe('Sprockets');
    expect(el.shadowRoot?.textContent).toContain('Sprockets');
    w.unmount();
  });

  it('exposes element methods through a ref', async () => {
    const handle = ref<CobaltGridHandle | null>(null);
    const App = defineComponent({
      setup: () => () => h(CobaltGrid, { ref: handle, columns, rows }),
    });
    const w = mount(App, { attachTo: document.body });
    await ready();
    expect(handle.value!.element).toBe(w.element);
    expect(handle.value!.exportCSV()).toContain('Name,Qty');
    expect(JSON.parse(handle.value!.exportJSON())).toHaveLength(2);
    handle.value!.setQuickSearch('Gadgets');
    expect(handle.value!.exportCSV()).not.toContain('Widgets');
    handle.value!.setQuickSearch('');
    expect(handle.value!.exportCSV({ delimiter: ';' })).toContain('Name;Qty');
    expect(JSON.parse(handle.value!.exportJSON({ skipRow: ({ rowIndex }) => rowIndex > 0 }))).toHaveLength(1);
    w.unmount();
  });

  it('reaches the extra exports and the file import, and passes their props', async () => {
    const handle = ref<CobaltGridHandle | null>(null);
    const before = vi.fn(() => false);
    const onImport = vi.fn();
    const App = defineComponent({
      setup: () => () => h(CobaltGrid, { ref: handle, columns, rows, fileImport: { mode: 'replace' }, onBeforeExport: before, onCobaltImport: onImport }),
    });
    const w = mount(App, { attachTo: document.body });
    await ready();
    const el = w.element as unknown as { fileImport: unknown; onBeforeExport: unknown };
    expect(el.fileImport).toEqual({ mode: 'replace' });
    expect(el.onBeforeExport).toBe(before);
    expect((await handle.value!.exportJSONL({ columns: ['name'] })).trim().split('\n')).toEqual(['{"name":"Widgets"}', '{"name":"Gadgets"}']);
    await handle.value!.exportAs('csv');
    expect(before).toHaveBeenCalledWith(expect.objectContaining({ format: 'csv', rowCount: 2 }));
    const result = await handle.value!.importFile(new File(['Name,Qty\nSprockets,3'], 'in.csv'));
    expect(result.imported).toBe(1);
    expect(onImport).toHaveBeenCalledWith(expect.objectContaining({ imported: 1 }));
    w.unmount();
  });

  it('maps the editing props, forwards the events and reaches undo and redo', async () => {
    const items = vi.fn((_p: unknown, defaults: unknown[]) => defaults.slice(0, 1));
    const w = mount(CobaltGrid, {
      props: {
        columns: [{ key: 'name', title: 'Name', editable: true }],
        rows,
        rowSelection: true,
        contextMenu: true,
        formulaBar: true,
        exportMenu: true,
        undoButtons: true,
        noFillHandle: true,
        contextMenuItems: items,
      },
      attachTo: document.body,
    });
    await ready();
    const el = w.element as GridEl & { contextMenuItems: unknown };
    for (const name of ['row-selection', 'context-menu', 'formula-bar', 'export-menu', 'undo-buttons', 'no-fill-handle']) {
      expect(el.hasAttribute(name), name).toBe(true);
    }
    expect(el.contextMenuItems).toBe(items);

    const handle = w.vm as unknown as { undo(): void; redo(): void };
    el.dispatchEvent(new CustomEvent('cobalt-paste', { detail: { applied: 2, skipped: 1, unparsed: 0 } }));
    el.dispatchEvent(new CustomEvent('cobalt-row-selection-change', { detail: { selectedRowIds: [1] } }));
    expect(w.emitted('cobalt-paste')![0]).toEqual([{ applied: 2, skipped: 1, unparsed: 0 }]);
    expect(w.emitted('cobalt-row-selection-change')![0]).toEqual([{ selectedRowIds: [1] }]);

    // A change from the grid goes out through v-model:rows
    el.dispatchEvent(new CustomEvent('cobalt-cells-changed', { detail: { changes: [], source: 'paste' } }));
    expect(w.emitted('update:rows')).toHaveLength(1);
    expect(() => {
      handle.undo();
      handle.redo();
    }).not.toThrow();
    w.unmount();
  });

  it('renders on the server without touching HTMLElement', async () => {
    const saved = (globalThis as { HTMLElement?: unknown }).HTMLElement;
    const savedCE = (globalThis as { customElements?: unknown }).customElements;
    // Simulate a server: no DOM globals while rendering.
    (globalThis as { HTMLElement?: unknown }).HTMLElement = undefined;
    (globalThis as { customElements?: unknown }).customElements = undefined;
    try {
      const html = await renderToString(
        createSSRApp({ render: () => h(CobaltGrid, { columns, rows, theme: 'alpine', height: '200px', editable: true }) }),
      );
      expect(html).toContain('<cobalt-grid');
      expect(html).toContain('theme="alpine"');
      expect(html).toContain('editable');
    } finally {
      (globalThis as { HTMLElement?: unknown }).HTMLElement = saved;
      (globalThis as { customElements?: unknown }).customElements = savedCE;
    }
  });

  it('shows an engine the app made, and goes back to its own when it is removed', async () => {
    const engine = new GridEngine({ columns, rows: [{ id: 7, name: 'Made', qty: 1 }] });
    const w = mount(CobaltGrid, { props: { columns, rows: [{ id: 1, name: 'Own', qty: 1 }] }, attachTo: document.body });
    await ready();
    const el = w.element as GridEl & { engine: unknown; gridEngine: unknown };
    const own = el.gridEngine;
    await w.setProps({ engine });
    await ready();
    expect(el.engine).toBe(engine);
    expect(el.shadowRoot?.textContent).toContain('Made');
    await w.setProps({ engine: undefined });
    await ready();
    expect(el.engine).toBe(own);
    expect(el.shadowRoot?.textContent).toContain('Own');
    expect(engine.getState().rawRows).toHaveLength(1);
    w.unmount();
  });

  it('shows an engine given at mount and leaves its columns and rows alone', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const engine = new GridEngine({ columns: [{ key: 'only', title: 'Only' }], rows: [{ id: 7, only: 'Made' }] });
    const w = mount(CobaltGrid, { props: { columns, rows, engine }, attachTo: document.body });
    await ready();
    const el = w.element as GridEl & { engine: unknown };
    expect(el.engine).toBe(engine);
    expect(engine.getState().columns.map((c) => c.key)).toEqual(['only']);
    expect(engine.getState().rawRows).toHaveLength(1);
    expect(warn.mock.calls.some((c) => String(c[0]).includes('engine'))).toBe(true);
    w.unmount();
    warn.mockRestore();
    vi.unstubAllEnvs();
  });

  it('takes an engine held in a ref, which is a reactive proxy', async () => {
    const engine = ref(new GridEngine({ columns, rows: [{ id: 7, name: 'Made', qty: 1 }] }));
    const w = mount(CobaltGrid, { props: { engine: engine.value }, attachTo: document.body });
    await ready();
    const el = w.element as GridEl & { engine: unknown };
    expect(el.engine).toBe(toRaw(engine.value));
    expect(el.shadowRoot?.textContent).toContain('Made');
    w.unmount();
  });

  it('passes rowOptions to the element', async () => {
    const w = mount(CobaltGrid, { props: { columns, rows, rowOptions: { animationDuration: 100 } }, attachTo: document.body });
    await ready();
    expect((w.element as GridEl & { rowOptions: unknown }).rowOptions).toEqual({ animationDuration: 100 });
    w.unmount();
  });

  it('does not import the element module at load', async () => {
    // The wrapper source must only reference the element package as a type or a dynamic import.
    const { readFileSync } = await import('node:fs');
    const src = readFileSync(path.resolve(__dirname, '../index.ts'), 'utf8');
    expect(src).not.toMatch(/^import\s+['"]@cobalt-grid\/web-components['"]/m);
    expect(src).not.toMatch(/^import\s+\{[^}]*\}\s+from\s+['"]@cobalt-grid\/web-components['"]/m);
  });
});

describe('@cobalt-grid/vue slots', () => {
  it('draws a cell-<key> slot into the cells and a detail slot into expanded rows', async () => {
    const w = mount(CobaltGrid, {
      props: { columns, rows, height: '300px', masterDetail: { enabled: true } },
      slots: {
        'cell-name': ({ value }: { value: unknown }) => h('b', { class: 'slotted' }, `v:${String(value)}`),
        detail: ({ row }: { row: { data: { name: string } } }) => h('i', { class: 'detail' }, `d:${row.data.name}`),
      },
      attachTo: document.body,
    });
    await ready();
    const el = w.element as GridEl;
    await vi.waitFor(() => expect(el.shadowRoot?.querySelector('.cg-cell[data-ci="0"] b.slotted')?.textContent).toBe('v:Widgets'));
    (el.shadowRoot?.querySelector('.cg-body .cg-row .cg-expand-btn') as HTMLElement).click();
    await vi.waitFor(() => expect(el.shadowRoot?.querySelector('.cg-row-detail i.detail')?.textContent).toBe('d:Widgets'));
    // Other columns stay plain
    expect(el.shadowRoot?.querySelector('.cg-cell[data-ci="1"]')?.textContent).toBe('4');
    w.unmount();
  });

  it('passes the column options to the element', async () => {
    const image = () => 'moving';
    const w = mount(CobaltGrid, {
      props: { columns, rows, undoColumnChanges: true, highlightHoveredColumn: true, autoHeight: true, userColumns: true, columnEvents: true, columnResizeMode: 'onRelease', columnDragImage: image },
      attachTo: document.body,
    });
    await ready();
    const el = w.element as GridEl & { columnDragImage: unknown };
    for (const name of ['undo-column-changes', 'highlight-hovered-column', 'auto-height', 'user-columns', 'column-events']) expect(el.hasAttribute(name), name).toBe(true);
    expect(el.getAttribute('column-resize-mode')).toBe('onRelease');
    expect(el.columnDragImage).toBe(image);
    w.unmount();
  });

  it('passes autoMergeColumns and groupPanel to the element', async () => {
    const w = mount(CobaltGrid, {
      props: { columns, rows: [{ id: 1, name: 'A', qty: 1 }, { id: 2, name: 'A', qty: 2 }], autoMergeColumns: ['name'], groupPanel: true },
      attachTo: document.body,
    });
    await ready();
    const el = w.element as GridEl & { autoMergeColumns: string[] };
    expect(el.autoMergeColumns).toEqual(['name']);
    expect(el.hasAttribute('group-panel')).toBe(true);
    w.unmount();
  });
});

describe('grid objects in Vue state', () => {
  it('are left unwrapped, so their private fields keep working', () => {
    const engine = ref(new GridEngine({ rows: [{ id: 'a', data: { name: 'A', qty: 1 } }], columns }));
    expect(engine.value.getState().visibleRows).toHaveLength(1);
    const state = reactive({ sheet: new FormulaSheet(new FormulaEngine()) });
    expect(state.sheet.engine).not.toBeNull();
  });
});

describe('@cobalt-grid/vue v-model, props and events', () => {
  it('does not reset the grid when the emitted rows come back through a ref', async () => {
    const Parent = defineComponent({
      setup() {
        const data = ref<unknown[]>(rows.map((r) => ({ id: r.id, data: r })));
        return () => h(CobaltGrid, { columns, rows: data.value as never, 'onUpdate:rows': (v: unknown[]) => (data.value = v) });
      },
    });
    const w = mount(Parent, { attachTo: document.body });
    await ready();
    const el = w.element as GridEl;
    const before = el.rows;
    el.dispatchEvent(new CustomEvent('cobalt-cells-changed', { detail: { changes: [], source: 'edit' } }));
    await ready();
    expect(el.rows).toBe(before);
    w.unmount();
  });

  it('declares readOnly and rowResize', async () => {
    const w = mount(CobaltGrid, { props: { columns, rows, readOnly: true, rowResize: true }, attachTo: document.body });
    await ready();
    expect(w.element.hasAttribute('read-only')).toBe(true);
    expect(w.element.hasAttribute('row-resize')).toBe(true);
    await w.setProps({ readOnly: false });
    expect(w.element.hasAttribute('read-only')).toBe(false);
    w.unmount();
  });

  it('declares hideHeader and nonce', async () => {
    const w = mount(CobaltGrid, { props: { columns, rows, hideHeader: true, nonce: 'abc' }, attachTo: document.body });
    await ready();
    expect(w.element.hasAttribute('hide-header')).toBe(true);
    expect(w.element.getAttribute('nonce')).toBe('abc');
    await w.setProps({ hideHeader: false });
    expect(w.element.hasAttribute('hide-header')).toBe(false);
    w.unmount();
  });

  it('declares locale, currency, dir, floatingFilters, rowHeight and localeText', async () => {
    const w = mount(CobaltGrid, {
      props: { columns, rows, locale: 'de-DE', currency: 'EUR', dir: 'rtl', floatingFilters: false, rowHeight: 40, localeText: { undo: 'Zurueck' } },
      attachTo: document.body,
    });
    await ready();
    const el = w.element as GridEl & { localeText: unknown };
    expect(el.getAttribute('locale')).toBe('de-DE');
    expect(el.getAttribute('currency')).toBe('EUR');
    expect(el.getAttribute('dir')).toBe('rtl');
    expect(el.getAttribute('row-height')).toBe('40');
    expect(el.localeText).toEqual({ undo: 'Zurueck' });
    // false is absence, not the string "false"
    expect(el.hasAttribute('floating-filters')).toBe(false);
    await w.setProps({ floatingFilters: true });
    expect(el.hasAttribute('floating-filters')).toBe(true);
    await w.setProps({ floatingFilters: false });
    expect(el.hasAttribute('floating-filters')).toBe(false);
    w.unmount();
  });

  it('exposes selectedRowIds on the handle', async () => {
    const w = mount(CobaltGrid, { props: { columns, rows: rows.map((r) => ({ id: r.id, data: r })), rowSelection: true }, attachTo: document.body });
    await ready();
    const handle = w.vm as unknown as CobaltGridHandle;
    handle.selectedRowIds = new Set([2]);
    expect([...handle.selectedRowIds]).toEqual([2]);
    w.unmount();
  });

  it('reads selectedRowIds as empty when there is no element', () => {
    const w = mount(CobaltGrid, { props: { columns, rows } });
    const handle = w.vm as unknown as CobaltGridHandle;
    w.unmount();
    expect([...handle.selectedRowIds]).toEqual([]);
  });

  it('passes swipeActions, onRefresh and pullToRefresh to the element', async () => {
    const swipeActions = { left: [{ key: 'del', label: 'Delete', onAction: () => undefined }] };
    const onRefresh = () => undefined;
    const w = mount(CobaltGrid, { props: { columns, rows, swipeActions, onRefresh, pullToRefresh: true }, attachTo: document.body });
    await ready();
    const el = w.element as GridEl & { swipeActions: unknown; onRefresh: unknown };
    expect(el.swipeActions).toBe(swipeActions);
    expect(el.onRefresh).toBe(onRefresh);
    expect(el.hasAttribute('pull-to-refresh')).toBe(true);
    w.unmount();
  });

  it('passes the header, find, search and pinned area options to the element, and re-emits the pinned area event', async () => {
    const pinnedMaxWidth = { left: 200 };
    const searchOptions = { match: 'any' as const };
    const tooltips = { showDelay: 10 };
    const renderFindBar = () => null;
    const w = mount(CobaltGrid, { props: { columns, rows, pinnedMaxWidth, searchOptions, tooltips, renderFindBar, resizablePinnedAreas: true, enableFind: true }, attachTo: document.body });
    await ready();
    const el = w.element as GridEl & Record<string, unknown>;
    expect(el.pinnedMaxWidth).toBe(pinnedMaxWidth);
    expect(el.searchOptions).toBe(searchOptions);
    expect(el.tooltips).toBe(tooltips);
    expect(el.renderFindBar).toBe(renderFindBar);
    for (const a of ['resizable-pinned-areas', 'enable-find']) expect(el.hasAttribute(a), a).toBe(true);
    for (const m of ['setPinnedArea', 'find', 'findNext', 'findPrevious', 'closeFind']) expect(typeof (w.vm as unknown as Record<string, unknown>)[m], m).toBe('function');
    el.dispatchEvent(new CustomEvent('cobalt-pinned-area-change', { detail: { side: 'left', width: 100, collapsed: false } }));
    expect(w.emitted('cobalt-pinned-area-change')).toHaveLength(1);
    w.unmount();
  });

  it('passes the properties and flags of the lazy parts to the element, and re-emits their events', async () => {
    const cellNotes = [{ rowId: 1, colKey: 'name', text: 'check' }];
    const titleBar = { title: 'Orders' };
    const w = mount(CobaltGrid, { props: { columns, rows, cellNotes, titleBar, enableCellNotes: true, alwaysShowScrollbars: true, stateMarks: true, tabBehavior: 'leave' }, attachTo: document.body });
    await ready();
    const el = w.element as GridEl & { cellNotes: unknown; titleBar: unknown };
    expect(el.cellNotes).toBe(cellNotes);
    expect(el.titleBar).toBe(titleBar);
    for (const a of ['enable-cell-notes', 'always-show-scrollbars', 'state-marks']) expect(el.hasAttribute(a), a).toBe(true);
    expect(el.getAttribute('tab-behavior')).toBe('leave');
    expect(typeof (w.vm as unknown as CobaltGridHandle).showPopup).toBe('function');
    el.dispatchEvent(new CustomEvent('cobalt-cell-notes-change', { detail: { notes: [], change: { rowId: 1, colKey: 'name', text: null } } }));
    el.dispatchEvent(new CustomEvent('cobalt-merge-change', { detail: { merges: [] } }));
    expect(w.emitted('cobalt-cell-notes-change')).toHaveLength(1);
    expect(w.emitted('cobalt-merge-change')).toHaveLength(1);
    w.unmount();
  });

  it('passes the chart models and the pivot and chart flags, re-emits their events and has the methods on the handle', async () => {
    const chartModels = [{ type: 'bar' as const, category: 'name', series: ['qty'] }];
    const w = mount(CobaltGrid, { props: { columns, rows, chartModels, enableCharts: true, enablePivotSwitch: true, pivotPanel: true, pivotTreeMap: true, pivotDrillDown: true }, attachTo: document.body });
    await ready();
    const e = w.element as GridEl & { chartModels: unknown };
    expect(e.chartModels).toBe(chartModels);
    for (const a of ['enable-charts', 'enable-pivot-switch', 'pivot-panel', 'pivot-tree-map', 'pivot-drill-down']) expect(e.hasAttribute(a), a).toBe(true);
    for (const m of ['createChart', 'updateChart', 'removeChart', 'openChartBuilder', 'showPivotRecords']) expect(typeof (w.vm as unknown as Record<string, unknown>)[m], m).toBe('function');
    e.dispatchEvent(new CustomEvent('cobalt-chart-change', { detail: { models: [], change: { type: 'restored' } } }));
    e.dispatchEvent(new CustomEvent('cobalt-pivot-drill-down', { detail: { records: [] } }));
    e.dispatchEvent(new CustomEvent('cobalt-pivot-tree-map-click', { detail: { path: ['a'] } }));
    expect(w.emitted('cobalt-chart-change')).toHaveLength(1);
    expect(w.emitted('cobalt-pivot-drill-down')).toHaveLength(1);
    expect(w.emitted('cobalt-pivot-tree-map-click')).toHaveLength(1);
    w.unmount();
  });

  it('passes the view modes, the chat and the property grid to the element, and re-emits the property event', async () => {
    const cardView = { breakpoint: 500 };
    const chat = { onAsk: async () => ({}) };
    const propertyGrid = { object: { a: 1 } };
    const w = mount(CobaltGrid, { props: { columns, rows, cardView, chat, propertyGrid, pageScroll: true, trackDataMutations: true }, attachTo: document.body });
    await ready();
    const el = w.element as GridEl & Record<string, unknown>;
    expect(el.cardView).toBe(cardView);
    expect(el.chat).toBe(chat);
    expect(el.propertyGrid).toBe(propertyGrid);
    for (const a of ['page-scroll', 'track-data-mutations']) expect(el.hasAttribute(a), a).toBe(true);
    expect(typeof (w.vm as unknown as CobaltGridHandle).openChat).toBe('function');
    el.dispatchEvent(new CustomEvent('cobalt-property-change', { detail: { key: 'a' } }));
    expect(w.emitted('cobalt-property-change')).toHaveLength(1);
    w.unmount();
  });

  it('passes the side bar to the element, re-emits its event, and gives the handle its methods', async () => {
    const sideBar = { open: 'columns', position: 'start' as const };
    const w = mount(CobaltGrid, { props: { columns, rows, sideBar }, attachTo: document.body });
    await ready();
    const el = w.element as GridEl & Record<string, unknown>;
    expect(el.sideBar).toBe(sideBar);
    const handle = w.vm as unknown as CobaltGridHandle;
    for (const m of ['openSideBar', 'closeSideBar', 'getSideBarPanel'] as const) expect(typeof handle[m], m).toBe('function');
    el.dispatchEvent(new CustomEvent('cobalt-side-bar-change', { detail: { open: 'filters' } }));
    expect(w.emitted('cobalt-side-bar-change')).toEqual([[{ open: 'filters' }]]);
    w.unmount();
  });

  it('passes the Gantt view to the element and re-emits its events', async () => {
    const ganttView = { titleField: 'name', startField: 'start', endField: 'end' };
    const w = mount(CobaltGrid, { props: { columns, rows, ganttView }, attachTo: document.body });
    await ready();
    const el = w.element as GridEl & Record<string, unknown>;
    expect(el.ganttView).toBe(ganttView);
    el.dispatchEvent(new CustomEvent('cobalt-gantt-shift', { detail: { rowId: 1, start: '2026-12-08', end: '2026-12-09' } }));
    el.dispatchEvent(new CustomEvent('cobalt-gantt-schedule', { detail: { changes: [] } }));
    expect(w.emitted('cobalt-gantt-shift')).toEqual([[{ rowId: 1, start: '2026-12-08', end: '2026-12-09' }]]);
    expect(w.emitted('cobalt-gantt-schedule')).toEqual([[{ changes: [] }]]);
    el.dispatchEvent(new CustomEvent('cobalt-gantt-resize', { detail: { rowId: 1, edge: 'end', start: '2026-12-08', end: '2026-12-10' } }));
    el.dispatchEvent(new CustomEvent('cobalt-gantt-link', { detail: { rowId: 2, action: 'add', predecessorId: '1', type: 'FS', links: [{ id: '1', type: 'FS', lag: 0 }], value: '1' } }));
    expect(w.emitted('cobalt-gantt-resize')).toEqual([[{ rowId: 1, edge: 'end', start: '2026-12-08', end: '2026-12-10' }]]);
    expect(w.emitted('cobalt-gantt-link')).toEqual([[{ rowId: 2, action: 'add', predecessorId: '1', type: 'FS', links: [{ id: '1', type: 'FS', lag: 0 }], value: '1' }]]);
    w.unmount();
  });

  it('re-emits the Gantt progress event and takes the allow option of the view', async () => {
    const ganttView = { titleField: 'name', startField: 'start', endField: 'end', allow: { progress: false, move: true } };
    const w = mount(CobaltGrid, { props: { columns, rows, ganttView }, attachTo: document.body });
    await ready();
    const el = w.element as GridEl & Record<string, unknown>;
    expect(el.ganttView).toBe(ganttView);
    el.dispatchEvent(new CustomEvent('cobalt-gantt-progress', { detail: { rowId: 1, progress: 55 } }));
    expect(w.emitted('cobalt-gantt-progress')).toEqual([[{ rowId: 1, progress: 55 }]]);
    w.unmount();
  });

  it('passes the plain-language filter hook to the element', async () => {
    const naturalLanguageFilter = async () => [];
    const w = mount(CobaltGrid, { props: { columns, rows, naturalLanguageFilter, aiTimeoutMs: 5000 }, attachTo: document.body });
    await ready();
    expect((w.element as GridEl & Record<string, unknown>).naturalLanguageFilter).toBe(naturalLanguageFilter);
    expect((w.element as GridEl & Record<string, unknown>).aiTimeoutMs).toBe(5000);
    w.unmount();
  });

  it('reads a bare devtools attribute as on', async () => {
    const w = mount(CobaltGrid, { props: { columns, rows, devtools: '' as unknown as boolean }, attachTo: document.body });
    await ready();
    expect((w.element as GridEl & { devtools: unknown }).devtools).toBe(true);
    w.unmount();
  });

  it('passes devtools to the element, and gives the handle its methods', async () => {
    const w = mount(CobaltGrid, { props: { columns, rows, devtools: true }, attachTo: document.body });
    await ready();
    const el = w.element as GridEl & Record<string, unknown>;
    expect(el.devtools).toBe(true);
    const handle = w.vm as unknown as CobaltGridHandle;
    for (const m of ['openDevtools', 'closeDevtools'] as const) expect(typeof handle[m], m).toBe('function');
    w.unmount();
  });

  it('passes the Kanban and calendar views to the element and re-emits their events', async () => {
    const kanbanView = { laneField: 'stage', titleField: 'title', swimlaneField: 'team', wipLimits: { Done: 3 }, wipBlock: true, orderField: 'n', collapsible: true };
    const calendarView = { titleField: 'title', dateField: 'start' };
    const w = mount(CobaltGrid, { props: { columns, rows, kanbanView, calendarView }, attachTo: document.body });
    await ready();
    const el = w.element as GridEl & Record<string, unknown>;
    expect(el.kanbanView).toBe(kanbanView);
    expect(el.calendarView).toBe(calendarView);
    el.dispatchEvent(new CustomEvent('cobalt-card-move', { detail: { rowId: 1, lane: 'Done', index: 0, beforeId: null, swimlane: 'Red', order: 2 } }));
    el.dispatchEvent(new CustomEvent('cobalt-item-edit', { detail: { rowId: 1, changes: { title: 'x' } } }));
    el.dispatchEvent(new CustomEvent('cobalt-item-create', { detail: { values: { title: 'y' } } }));
    el.dispatchEvent(new CustomEvent('cobalt-item-delete', { detail: { rowId: 2 } }));
    expect(w.emitted('cobalt-card-move')).toEqual([[{ rowId: 1, lane: 'Done', index: 0, beforeId: null, swimlane: 'Red', order: 2 }]]);
    expect(w.emitted('cobalt-item-edit')).toEqual([[{ rowId: 1, changes: { title: 'x' } }]]);
    expect(w.emitted('cobalt-item-create')).toEqual([[{ values: { title: 'y' } }]]);
    expect(w.emitted('cobalt-item-delete')).toEqual([[{ rowId: 2 }]]);
    w.unmount();
  });

  it('re-emits every event the element fires', async () => {
    const w = mount(CobaltGrid, { props: { columns, rows }, attachTo: document.body });
    await ready();
    const el = w.element as GridEl;
    const names = [
      'cobalt-selection-change', 'cobalt-page-change', 'cobalt-column-change', 'cobalt-column-filter-change',
      'cobalt-group-open', 'cobalt-group-close', 'cobalt-cell-click', 'cobalt-row-dblclick', 'cobalt-copy',
      'cobalt-cut', 'cobalt-scroll', 'cobalt-load', 'cobalt-load-error', 'cobalt-menu-open', 'cobalt-menu-close', 'cobalt-column-renamed', 'cobalt-columns-edited', 'cobalt-column-drag-outside',
      'cobalt-cut', 'cobalt-scroll', 'cobalt-load', 'cobalt-load-error', 'cobalt-menu-open', 'cobalt-menu-close', 'cobalt-refresh', 'cobalt-swipe-action',
      'cobalt-cut', 'cobalt-scroll', 'cobalt-load', 'cobalt-load-error', 'cobalt-menu-open', 'cobalt-menu-close', 'cobalt-refresh', 'cobalt-swipe-action', 'cobalt-row-resized',
      'cobalt-filter-opened', 'cobalt-filter-closed', 'cobalt-rows-moved', 'cobalt-rows-drag-end', 'cobalt-saved-filters-change',
    ];
    for (const name of names) el.dispatchEvent(new CustomEvent(name, { detail: { name } }));
    for (const name of names) expect(w.emitted(name)!.at(-1), name).toEqual([{ name }]);
    w.unmount();
  });
  it('passes the formula, overlay and group header options to the element', async () => {
    const vals = { namedRanges: { S: 'A1:A2' }, validateFormula: () => undefined, overlays: [], groupHeaders: { menu: true } } as Record<string, unknown>;
    const w = mount(CobaltGrid, { props: { columns, rows, ...vals, formulaHelp: true }, attachTo: document.body });
    await ready();
    const el = w.element as GridEl & Record<string, unknown>;
    for (const k of ['namedRanges', 'validateFormula', 'overlays', 'groupHeaders']) expect(el[k], k).toBe(vals[k]);
    expect(el.formulaHelp).toBe(true);
    w.unmount();
  });

  it('passes the XLSX, server and pdf options of exportAs to the element', async () => {
    const handle = ref<CobaltGridHandle | null>(null);
    const before = vi.fn(() => false);
    const App = defineComponent({ setup: () => () => h(CobaltGrid, { ref: handle, columns, rows, onBeforeExport: before }) });
    const w = mount(App, { attachTo: document.body });
    await ready();
    await handle.value!.exportAs('xlsx', { table: true, pageSetup: { orientation: 'landscape' as const }, protect: true, detailRows: () => [['x']], allFromServer: true, maxRows: 5, pdf: { title: 'T' } });
    expect(before).toHaveBeenCalledWith(expect.objectContaining({ format: 'xlsx', options: expect.objectContaining({ table: true, protect: true, allFromServer: true, maxRows: 5, pdf: { title: 'T' } }) }));
    w.unmount();
  });

  it('passes the selection tools to the element and reaches the highlight methods', async () => {
    const rangeHighlights = [{ id: 'a', range: { start: { rowIndex: 0, colIndex: 0 }, end: { rowIndex: 1, colIndex: 0 } }, color: 'red' }];
    const w = mount(CobaltGrid, { props: { columns, rows, ...{ rangeHandle: true, copyOutline: true, pasteMode: 'insert' as const, pasteKey: 'name', pasteSkipBlanks: true, previewChanges: true, clipboardJson: true, bulkActions: true, rangeHighlights } }, attachTo: document.body });
    await ready();
    const el = w.element as GridEl & Record<string, unknown>;
    for (const [k, v] of Object.entries({ rangeHandle: true, copyOutline: true, pasteMode: 'insert', pasteKey: 'name', pasteSkipBlanks: true, previewChanges: true, clipboardJson: true, bulkActions: true })) expect(el[k], k).toBe(v);
    expect(el.rangeHighlights).toBe(rangeHighlights);
    await vi.waitFor(() => expect(el.shadowRoot!.querySelectorAll('.cg-mark-h').length).toBe(2));
    const handle = w.vm as unknown as CobaltGridHandle;
    await handle.clearRangeHighlights();
    await handle.addRangeHighlight({ id: 'b', range: { start: { rowIndex: 0, colIndex: 1 }, end: { rowIndex: 0, colIndex: 1 } }, color: 'blue' });
    await handle.removeRangeHighlight('b');
    expect(typeof handle.addRangeHighlight).toBe('function');
    w.unmount();
  });

  it('sets only the part properties that changed, so what a part wrote back stays', async () => {
    const cellNotes = [{ rowId: 1, colKey: 'name', text: 'mine' }];
    const w = mount(CobaltGrid, { props: { columns, rows, cellNotes }, attachTo: document.body });
    await ready();
    const el = w.element as GridEl & { cellNotes: unknown };
    const added = [...cellNotes, { rowId: 2, colKey: 'name', text: 'added by the user' }];
    el.cellNotes = added;
    await w.setProps({ pinnedMaxWidth: 300 });
    await ready();
    expect(el.cellNotes).toBe(added);
    w.unmount();
  });

});

describe('controlled notes, merges and chart models', () => {
  type Chart = GridEl & { chartModels: unknown[]; createChart(m: object): Promise<{ id: string }> };
  const spec = { type: 'bar' as const, category: 'name', series: ['qty'] };
  const drawer = (e: HTMLElement) => e.shadowRoot!.querySelector('.cg-chart-drawer');
  const attrs = ['controlled-cell-notes', 'controlled-cell-merges', 'controlled-chart-models'];

  it('sets the controlled attributes for a value with v-model only, not for a value alone or with the plain event listener', async () => {
    const on = vi.fn();
    const model = mount(CobaltGrid, { props: { columns, rows, cellNotes: [], cellMerges: [], chartModels: [], 'onUpdate:cellNotes': on, 'onUpdate:cellMerges': on, 'onUpdate:chartModels': on }, attachTo: document.body });
    const listener = mount(CobaltGrid, { props: { columns, rows, cellNotes: [], cellMerges: [], chartModels: [], onCobaltCellNotesChange: on, onCobaltMergeChange: on, onCobaltChartChange: on }, attachTo: document.body });
    const alone = mount(CobaltGrid, { props: { columns, rows, cellNotes: [], cellMerges: [], chartModels: [] }, attachTo: document.body });
    const handlerOnly = mount(CobaltGrid, { props: { columns, rows, onCobaltChartChange: on }, attachTo: document.body });
    await ready();
    for (const a of attrs) {
      expect((model.element as GridEl).hasAttribute(a), a).toBe(true);
      expect((listener.element as GridEl).hasAttribute(a), a).toBe(false);
      expect((alone.element as GridEl).hasAttribute(a), a).toBe(false);
      expect((handlerOnly.element as GridEl).hasAttribute(a), a).toBe(false);
    }
    for (const w of [model, listener, alone, handlerOnly]) w.unmount();
  });

  it('keeps a logging event listener with a value uncontrolled: the grid applies the change and the listener hears it', async () => {
    const log = vi.fn();
    const w = mount(CobaltGrid, { props: { columns, rows, enableCharts: true, chartModels: [], onCobaltChartChange: log }, attachTo: document.body });
    await ready();
    const e = w.element as Chart;
    const made = await e.createChart(spec);
    expect(log).toHaveBeenCalledTimes(1);
    expect(e.chartModels).toEqual([expect.objectContaining({ id: made.id })]);
    w.unmount();
  });

  it('applies a change itself when only the value is given', async () => {
    const w = mount(CobaltGrid, { props: { columns, rows, enableCharts: true, chartModels: [] }, attachTo: document.body });
    await ready();
    const e = w.element as Chart;
    const made = await e.createChart(spec);
    expect(e.chartModels).toEqual([expect.objectContaining({ id: made.id })]);
    await vi.waitFor(() => expect(drawer(e)).not.toBeNull(), { timeout: 8000 });
    w.unmount();
  });

  it('proposes through update:chartModels when controlled, leaves the grid alone on a refusal, and applies it when passed back', async () => {
    const before: never[] = [];
    const update = vi.fn();
    const w = mount(CobaltGrid, { props: { columns, rows, enableCharts: true, chartModels: before, 'onUpdate:chartModels': update }, attachTo: document.body });
    await ready();
    const e = w.element as Chart;
    const made = await e.createChart(spec);
    expect(update).toHaveBeenCalledTimes(1);
    const proposed = update.mock.calls[0][0];
    expect(proposed).toEqual([expect.objectContaining({ id: made.id })]);
    // The app does not accept it
    await new Promise((r) => setTimeout(r, 60));
    expect(e.chartModels).toBe(before);
    expect(drawer(e)).toBeNull();
    // It accepts, as v-model does
    await w.setProps({ chartModels: proposed });
    await vi.waitFor(() => expect(e.chartModels).toEqual(proposed));
    await vi.waitFor(() => expect(drawer(e)).not.toBeNull(), { timeout: 8000 });
    w.unmount();
  });
});
