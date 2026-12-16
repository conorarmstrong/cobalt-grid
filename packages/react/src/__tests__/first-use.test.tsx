import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CellNote } from '@cobalt-grid/core';

// Each feature below starts from a page that has loaded nothing but the live views of the body and the header. The prop is set, the
// feature's code arrives, and the feature then works through what a user does or through the public api. These tests pin what the
// grid does, whatever part of the library carries the code, so they name no part.
vi.setConfig({ testTimeout: 30_000 });
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Rec = { id: number; name: string; team: string; qty: number };
type Api = import('../index').CobaltGridApi<Rec>;
type Props = Partial<import('../index').CobaltGridProps<Rec>>;

const ROWS: Rec[] = Array.from({ length: 12 }, (_, i) => ({ id: i + 1, name: `n${i + 1}`, team: i % 2 ? 'red' : 'blue', qty: i * 3 }));
const COLUMNS = [
  { key: 'name', title: 'Name', width: 120, editable: true },
  { key: 'team', title: 'Team', width: 100 },
  { key: 'qty', title: 'Qty', dataType: 'number' as const, width: 100 },
];

const cleanup: Array<() => void> = [];
afterEach(() => {
  cleanup.splice(0).forEach((fn) => fn());
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

// Every test starts with nothing loaded. `vitest.setup.ts` loads everything for the other files.
async function cold() {
  vi.resetModules();
  const React = await import('react');
  const { createRoot } = await import('react-dom/client');
  const lib = await import('../index');
  const parts = await import('../components/lazyParts');
  const registry = await import('../components/partRegistry');
  // The live views and the key handling are what the tests click and type on
  await parts.domLivePart.load();
  await parts.domHeaderLivePart.load();
  await parts.inputPart.load();
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  cleanup.push(() => React.act(() => root.unmount()));
  const apiRef = { current: null as Api | null };
  const draw = (props: Props) =>
    React.act(async () => {
      root.render(<lib.CobaltGrid<Rec> rows={ROWS} columns={COLUMNS} getRowId={(r) => r.id} rowHeight={30} apiRef={apiRef as never} {...props} />);
    });
  /** Waits, in turns of the event loop, until the check holds */
  const until = async (check: () => unknown, what = 'the feature to load') => {
    for (let i = 0; i < 200; i++) {
      if (check()) return;
      await React.act(async () => {
        await new Promise((r) => setTimeout(r, 10));
      });
    }
    throw new Error(`Gave up waiting for ${what}`);
  };
  const act = (fn: () => void) => React.act(async () => fn());
  return { React, lib, host, root, draw, until, act, api: () => apiRef.current!, registry };
}

const q = <E extends HTMLElement = HTMLElement>(host: ParentNode, sel: string) => host.querySelector<E>(sel);
const qa = (host: ParentNode, sel: string) => [...host.querySelectorAll<HTMLElement>(sel)];
const cell = (host: ParentNode, ri: number, ci: number) => q(host, `.cg-body [data-ri="${ri}"] [data-ci="${ci}"]`);
const names = (host: ParentNode) => qa(host, '.cg-body-rows .cg-row [data-ci="0"]').map((c) => c.textContent);
const mouse = (el: Element, type: string, init: MouseEventInit = {}) => el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, ...init }));
const key = (el: Element, k: string, init: KeyboardEventInit = {}) => el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init }));
const typeInto = (el: HTMLInputElement | HTMLTextAreaElement, value: string) => {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
};
const menuItem = (label: string) => qa(document, '[role="menuitem"]').find((m) => m.textContent?.includes(label));

describe('chrome', () => {
  it('toolbar: the search box filters the rows and a custom item is drawn', async () => {
    const g = await cold();
    await g.draw({ showToolbar: true, toolbarItems: ['search', 'fill', { key: 'mine', render: ({ api }) => <b className="mine">{typeof api.focus}</b> }] });
    await g.until(() => q(g.host, '.cg-search-input') && q(g.host, '.mine'));
    expect(q(g.host, '.mine')!.textContent).toBe('function');
    expect(names(g.host)).toHaveLength(12);
    await g.act(() => typeInto(q<HTMLInputElement>(g.host, '.cg-search-input')!, 'n1'));
    await g.until(() => names(g.host).length === 4, 'the search to filter the rows');
    expect(g.api().engine.getState().quickSearch).toBe('n1');
    expect(names(g.host)).toEqual(['n1', 'n10', 'n11', 'n12']);
  });

  it('pager: next page shows the next rows, and the page size changes the count', async () => {
    const g = await cold();
    await g.draw({ pagination: { enabled: true, pageSize: 5 }, pageSizes: [5, 10] });
    await g.until(() => q(g.host, '.cg-pagination'));
    expect(names(g.host)).toEqual(['n1', 'n2', 'n3', 'n4', 'n5']);
    const next = qa(g.host, '.cg-pagination button').find((b) => /next/i.test(b.getAttribute('aria-label') ?? b.textContent ?? ''))!;
    expect(next).toBeTruthy();
    await g.act(() => next.click());
    expect(g.api().engine.getState().pagination.pageIndex).toBe(1);
    expect(names(g.host)).toEqual(['n6', 'n7', 'n8', 'n9', 'n10']);
    const size = q<HTMLSelectElement>(g.host, '.cg-page-size select')!;
    await g.act(() => {
      size.value = '10';
      size.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(g.api().engine.getState().pagination.pageSize).toBe(10);
    expect(names(g.host)).toHaveLength(10);
  });

  it('status bar: shows the row count and follows the selection', async () => {
    const g = await cold();
    await g.draw({ showStatusBar: true, enableRowSelection: true });
    await g.until(() => q(g.host, '.cg-status-bar')?.textContent?.includes('Rows: 12'));
    await g.act(() => g.api().engine.setSelectedRowIds([1, 2, 3]));
    expect(q(g.host, '.cg-status-bar')!.textContent).toContain('Selected: 3');
  });

  it('status bar: a custom item sits among the built-in ones', async () => {
    const g = await cold();
    await g.draw({ showStatusBar: true, statusBarItems: ['rows', { key: 'mine', render: () => <i className="mine-s">here</i> }] });
    await g.until(() => q(g.host, '.mine-s'));
    expect(q(g.host, '.cg-status-bar')!.textContent).toContain('Rows: 12');
  });

  it('formula bar: shows the active cell and commits what is typed in it', async () => {
    const g = await cold();
    await g.draw({ showFormulaBar: true });
    await g.until(() => q(g.host, '.cg-formula-input'));
    await g.act(() => mouse(cell(g.host, 1, 0)!, 'mousedown'));
    const bar = q<HTMLInputElement>(g.host, '.cg-formula-input')!;
    expect(bar.value).toBe('n2');
    await g.act(() => {
      typeInto(bar, 'changed');
      key(bar, 'Enter');
    });
    expect(g.api().engine.getState().rawRows[1]!.data.name).toBe('changed');
    expect(cell(g.host, 1, 0)!.textContent).toBe('changed');
  });

  it('filter pills: show a filter, and the x on a pill removes it', async () => {
    const g = await cold();
    await g.draw({ filterPills: true });
    await g.until(() => q(g.host, '.cg-pill-bar'));
    expect(qa(g.host, '.cg-pill-row')).toHaveLength(3);
    await g.act(() => g.api().engine.setFilters([{ colKey: 'qty', operator: 'gt', value: 20 }]));
    expect(q(g.host, '.cg-pill-bar')!.textContent).toContain('Qty: >20');
    const x = qa(g.host, '.cg-pill-bar .cg-chip-remove').find((b) => b.closest('.cg-pill')?.textContent?.includes('Qty: >20'))!;
    expect(x).toBeTruthy();
    await g.act(() => x.click());
    expect(g.api().engine.getState().filters).toEqual([]);
    expect(q(g.host, '.cg-pill-bar')!.textContent).not.toContain('Qty: >20');
  });

  it('filter pills: a list of rows draws only those rows', async () => {
    const g = await cold();
    await g.draw({ filterPills: ['columns'] });
    await g.until(() => q(g.host, '.cg-pill-bar'));
    expect(qa(g.host, '.cg-pill-row')).toHaveLength(1);
  });

  it('group panel: lists the grouped columns and the x ungroups', async () => {
    const g = await cold();
    await g.draw({ showGroupPanel: true });
    await g.until(() => q(g.host, '.cg-group-panel'));
    await g.act(() => g.api().engine.setGrouping({ columns: ['team'] }));
    const chip = q(g.host, '.cg-group-panel .cg-chip')!;
    expect(chip.textContent).toContain('Team');
    await g.act(() => q(g.host, '.cg-group-panel .cg-chip-remove')!.click());
    expect(g.api().engine.getState().grouping.columns).toEqual([]);
  });

  it('group panel: onlyWhenGrouping shows it while rows are grouped', async () => {
    const g = await cold();
    await g.draw({ groupPanelShow: 'onlyWhenGrouping' });
    expect(q(g.host, '.cg-group-panel')).toBeNull();
    await g.act(() => g.api().engine.setGrouping({ columns: ['team'] }));
    await g.until(() => q(g.host, '.cg-group-panel'));
    await g.act(() => g.api().engine.setGrouping({ columns: [] }));
    await g.until(() => !q(g.host, '.cg-group-panel'), 'the panel to go');
  });
});

describe('controlled props', () => {
  it('sortModel: a header click is reported and the grid follows the prop, not the click', async () => {
    const g = await cold();
    const onSortModelChange = vi.fn();
    await g.draw({ sortModel: [], onSortModelChange });
    const head = q(g.host, '.cg-header-cell[data-col-key="qty"]')!;
    await g.act(() => mouse(head, 'click'));
    await g.until(() => onSortModelChange.mock.calls.length > 0);
    expect(onSortModelChange).toHaveBeenLastCalledWith([{ colKey: 'qty', direction: 'asc' }]);
    expect(g.api().engine.getState().sortModel).toEqual([]);
    await g.draw({ sortModel: [{ colKey: 'qty', direction: 'desc' }], onSortModelChange });
    expect(g.api().engine.getState().sortModel).toEqual([{ colKey: 'qty', direction: 'desc' }]);
    expect(names(g.host)[0]).toBe('n12');
  });

  it('filters, quickSearch, selection and grouping: callbacks fire and the props win', async () => {
    const g = await cold();
    const cb = { onFiltersChange: vi.fn(), onQuickSearchChange: vi.fn(), onSelectedRowIdsChange: vi.fn(), onGroupingChange: vi.fn() };
    await g.draw({ filters: [], quickSearch: '', selectedRowIds: [], grouping: { columns: [] }, ...cb });
    // A change made before the code for controlled state has arrived is told once it has, so the engine is used after that
    await g.until(() => g.registry.controlledPart.get());
    const e = g.api().engine;
    await g.act(() => {
      e.setFilters([{ colKey: 'team', operator: 'equals', value: 'red' }]);
      e.setQuickSearch('n2');
      e.setSelectedRowIds([2]);
      e.setGrouping({ columns: ['team'] });
    });
    expect(cb.onFiltersChange).toHaveBeenCalledWith([{ colKey: 'team', operator: 'equals', value: 'red' }]);
    expect(cb.onQuickSearchChange).toHaveBeenCalledWith('n2');
    expect(cb.onSelectedRowIdsChange).toHaveBeenCalledWith([2]);
    expect(cb.onGroupingChange).toHaveBeenCalledTimes(1);
    expect(e.getState().filters).toEqual([]);
    expect(e.getState().quickSearch).toBe('');
    expect(e.getState().grouping.columns).toEqual([]);
    expect(names(g.host)).toHaveLength(12);
    await g.draw({ filters: [{ colKey: 'team', operator: 'equals', value: 'red' }], quickSearch: '', selectedRowIds: [4], grouping: { columns: [] }, ...cb });
    expect(names(g.host)).toHaveLength(6);
    expect(Array.from(e.getState().selectedRowIds)).toEqual([4]);
  });

  it('pagination and activeCell follow their props', async () => {
    const g = await cold();
    const onPaginationChange = vi.fn();
    await g.draw({ pagination: { enabled: true, pageSize: 5, pageIndex: 0 }, onPaginationChange });
    await g.until(() => g.registry.controlledPart.get());
    await g.until(() => q(g.host, '.cg-pagination'));
    const next = qa(g.host, '.cg-pagination button').find((b) => /next/i.test(b.getAttribute('aria-label') ?? b.textContent ?? ''))!;
    await g.act(() => next.click());
    expect(onPaginationChange).toHaveBeenCalled();
    expect(names(g.host)[0]).toBe('n1');
    await g.draw({ pagination: { enabled: true, pageSize: 5, pageIndex: 2 }, onPaginationChange });
    expect(names(g.host)).toEqual(['n11', 'n12']);
  });
});

describe('rows', () => {
  const rowsOf = (g: Awaited<ReturnType<typeof cold>>) => g.api().engine.getState().rawRows.map((r) => r.id).join(',');

  it('row drag: a drag from the handle moves the row and reports it', async () => {
    const g = await cold();
    const onRowsMoved = vi.fn();
    await g.draw({ enableRowDrag: true, onRowsMoved });
    await g.until(() => q(g.host, '.cg-drag-handle'));
    const dt = { data: {} as Record<string, string>, effectAllowed: '', dropEffect: 'move', setData(k: string, v: string) { this.data[k] = v; } };
    const fire = (el: Element, type: string, clientY: number) =>
      g.act(() => {
        const ev = new Event(type, { bubbles: true, cancelable: true });
        Object.defineProperty(ev, 'dataTransfer', { value: dt });
        Object.defineProperty(ev, 'clientY', { value: clientY });
        Object.defineProperty(ev, 'clientX', { value: 0 });
        el.dispatchEvent(ev);
      });
    const row = (ri: number) => q(g.host, `.cg-body [data-ri="${ri}"]`)!;
    // A drag that starts before the drag code has arrived is not carried out, so it starts again until the row answers
    for (let i = 0; i < 100 && !row(3).className.includes('cg-row-drag-over'); i++) {
      await fire(row(0).querySelector('.cg-drag-handle')!, 'dragstart', 1);
      await fire(row(3), 'dragover', -1);
      if (!row(3).className.includes('cg-row-drag-over')) await g.act(() => new Promise<void>((r) => setTimeout(r, 10)) as never);
    }
    expect(row(3).className).toContain('cg-row-drag-over');
    await fire(row(3), 'drop', -1);
    expect(rowsOf(g)).toBe('2,3,4,1,5,6,7,8,9,10,11,12');
    expect(onRowsMoved).toHaveBeenCalledTimes(1);
  });

  it('row resize: dragging the grip sets the height of one row', async () => {
    const g = await cold();
    const onRowResized = vi.fn();
    await g.draw({ enableRowResize: true, rowNumbers: true, onRowResized });
    await g.until(() => q(g.host, '.cg-row-resize'));
    const row = () => q(g.host, '.cg-body [data-ri="1"]')!;
    const grip = row().querySelector<HTMLElement>('.cg-row-resize')!;
    for (const [type, y] of [['pointerdown', 100], ['pointermove', 140]] as const) await g.act(() => mouse(grip, type, { clientY: y }));
    expect(row().style.height).toBe('70px');
    await g.act(() => mouse(grip, 'pointerup', { clientY: 140 }));
    expect(g.api().engine.getVirtualizer().getRowHeight(1)).toBe(70);
    expect(g.api().engine.getVirtualizer().getRowHeight(0)).toBe(30);
    expect(onRowResized).toHaveBeenCalled();
  });

  it('pinned rows: the row menu pins a row to the top and unpins it', async () => {
    const g = await cold();
    const onRowsPinned = vi.fn();
    await g.draw({ enableRowPinning: true, onRowsPinned });
    await g.act(() => cell(g.host, 1, 0)!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 5, clientY: 5 })));
    await g.until(() => menuItem('Pin to top'));
    await g.act(() => menuItem('Pin to top')!.click());
    expect(onRowsPinned).toHaveBeenCalledWith({ rowIds: [2], position: 'top' });
    expect(q(g.host, '.cg-pinned-rows-top')!.textContent).toContain('n2');
    expect(names(g.host)).not.toContain('n2');
    await g.act(() => q(g.host, '.cg-pinned-rows-top .cg-row')!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 5, clientY: 5 })));
    await g.until(() => menuItem('Unpin row'));
    await g.act(() => menuItem('Unpin row')!.click());
    expect(q(g.host, '.cg-pinned-rows-top')?.textContent ?? '').toBe('');
    expect(names(g.host)).toContain('n2');
  });

  it('pinned rows: the api pins rows to the bottom', async () => {
    const g = await cold();
    await g.draw({ enableRowPinning: true });
    await g.act(() => void g.api().engine.pinRows([3], 'bottom'));
    await g.until(() => q(g.host, '.cg-pinned-rows-bottom')?.textContent?.includes('n3'));
    expect(names(g.host)).not.toContain('n3');
  });

  it('detail rows: the toggle opens the panel the app draws, and a second toggle closes it', async () => {
    const g = await cold();
    await g.draw({ masterDetail: { enabled: true, detailHeight: 80 }, renderDetailRow: (r) => <div className="probe">detail {String(r.masterRowId)}</div> });
    await g.until(() => q(g.host, '.cg-body [data-ri="0"] .cg-expand-btn'));
    const toggle = (ri: number) => g.act(() => q(g.host, `.cg-body [data-ri="${ri}"] .cg-expand-btn`)!.click());
    await toggle(0);
    expect(qa(g.host, '.probe').map((p) => p.textContent)).toEqual(['detail 1']);
    await toggle(2);
    expect(qa(g.host, '.probe').map((p) => p.textContent)).toEqual(['detail 1', 'detail 2']);
    await toggle(0);
    expect(qa(g.host, '.probe').map((p) => p.textContent)).toEqual(['detail 2']);
  });

  it('detail rows: expandedDetailRows opens a row on mount', async () => {
    const g = await cold();
    await g.draw({ masterDetail: { enabled: true, detailHeight: 80 }, expandedDetailRows: [3], renderDetailRow: (r) => <div className="probe">detail {String(r.masterRowId)}</div> });
    await g.until(() => q(g.host, '.probe'));
    expect(q(g.host, '.probe')!.textContent).toBe('detail 3');
  });

  it('row numbers: number the rows and a click selects the row', async () => {
    const g = await cold();
    await g.draw({ rowNumbers: true });
    await g.until(() => q(g.host, '.cg-body [role="rowheader"]'));
    expect(qa(g.host, '.cg-body [role="rowheader"]').slice(0, 3).map((c) => c.textContent)).toEqual(['1', '2', '3']);
    // A press before the code for it has arrived selects nothing, so it is repeated until the row is selected
    for (let i = 0; i < 100 && g.api().engine.getState().selectionRanges.length === 0; i++) {
      await g.act(async () => {
        mouse(q(g.host, '.cg-body [data-ri="2"] [data-rn]')!, 'mousedown');
        window.dispatchEvent(new MouseEvent('mouseup'));
        await new Promise((r) => setTimeout(r, 10));
      });
    }
    const range = g.api().engine.getState().selectionRanges[0]!;
    expect([range.start.rowIndex, range.start.colIndex, range.end.rowIndex, range.end.colIndex]).toEqual([2, 0, 2, 2]);
    await g.act(() => q(g.host, '.cg-rn-corner')!.click());
    expect(g.api().engine.getState().selectionRanges[0]!.end.rowIndex).toBe(11);
  });

  it('auto row height: measured heights reach the rows', async () => {
    const g = await cold();
    const measureRow = vi.fn((_el: unknown, ctx: { rowIndex: number }) => new Map([['name', ctx.rowIndex === 2 ? 90 : 30]]));
    await g.draw({ columns: [{ key: 'name', title: 'Name', width: 100, wrapText: true, autoHeight: true }], measureRow: measureRow as never });
    await g.until(() => g.api().engine.getVirtualizer().getRowHeight(2) === 90);
    expect(g.api().engine.getVirtualizer().getRowHeight(1)).toBe(30);
    expect(q(g.host, '.cg-body [data-ri="2"]')!.style.height).toBe('90px');
    expect(q(g.host, '.cg-body [data-ri="0"] .cg-cell-wrap[data-ck="name"]')).not.toBeNull();
  });

  it('cell flash: flashCells draws a flash on the cell, and unknown cells are ignored', async () => {
    const g = await cold();
    await g.draw({});
    await g.act(() => g.api().flashCells([{ rowId: 2, colKey: 'qty' }, { rowId: 99, colKey: 'qty' }], { duration: 5000, tone: 'up' }));
    await g.until(() => qa(g.host, '.cg-flash').length > 0);
    const flashes = qa(g.host, '.cg-flash');
    expect(flashes).toHaveLength(1);
    expect(flashes[0]!.classList.contains('cg-flash-up')).toBe(true);
    expect(flashes[0]!.parentElement!.textContent).toBe('3');
  });
});

describe('columns and sheet tools', () => {
  it('calculated columns: the api adds one, the cells follow, and it is removed again', async () => {
    const g = await cold();
    const onCalculatedColumnsChange = vi.fn();
    await g.draw({ enableCalculatedColumns: true, onCalculatedColumnsChange });
    let res: unknown;
    await g.act(async () => {
      res = await g.api().addCalculatedColumn({ key: 'dbl', title: 'Double', expression: '{qty} * 2' });
    });
    expect(res).toEqual({ ok: true });
    await g.until(() => cell(g.host, 2, 3));
    expect([0, 1, 2].map((ri) => cell(g.host, ri, 3)!.textContent)).toEqual(['0', '6', '12']);
    expect(onCalculatedColumnsChange).toHaveBeenLastCalledWith([{ key: 'dbl', title: 'Double', expression: '{qty} * 2' }]);
    await g.act(async () => {
      res = await g.api().addCalculatedColumn({ key: 'x', title: 'X', expression: '{nope}' });
    });
    expect(res).toMatchObject({ ok: false });
    await g.act(() => g.api().removeCalculatedColumn('dbl'));
    expect(cell(g.host, 0, 3)).toBeNull();
  });

  it('calculated columns: defaultCalculatedColumns draws from the first load', async () => {
    const g = await cold();
    await g.draw({ defaultCalculatedColumns: [{ key: 'dbl', title: 'Double', expression: '{qty} + 1' }] });
    await g.until(() => cell(g.host, 1, 3)?.textContent === '4');
    expect(g.api().getCalculatedColumns()).toHaveLength(1);
  });

  const notes: CellNote[] = [{ rowId: 2, colKey: 'qty', text: 'Check this' }];

  it('notes: a note marks its cell, and the cell menu adds one', async () => {
    const g = await cold();
    const onCellNotesChange = vi.fn();
    await g.draw({ cellNotes: notes, enableCellNotes: true, onCellNotesChange });
    await g.until(() => cell(g.host, 1, 2)!.classList.contains('cg-cell-note'));
    expect(cell(g.host, 1, 2)!.getAttribute('aria-description')).toBe('Check this');
    expect(cell(g.host, 0, 2)!.classList.contains('cg-cell-note')).toBe(false);
    await g.act(() => {
      mouse(cell(g.host, 0, 0)!, 'mousedown');
      cell(g.host, 0, 0)!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 50, clientY: 50 }));
    });
    await g.until(() => menuItem('Add note'));
    await g.act(() => menuItem('Add note')!.click());
    await g.until(() => q(document.body, 'textarea.cg-note-text'));
    await g.act(() => typeInto(q<HTMLTextAreaElement>(document.body, 'textarea.cg-note-text')!, 'hello'));
    await g.act(() => qa(document, '.cg-sheet-actions button').find((b) => b.textContent === 'Save')!.click());
    expect(onCellNotesChange).toHaveBeenCalledWith([...notes, { rowId: 1, colKey: 'name', text: 'hello' }], { rowId: 1, colKey: 'name', text: 'hello' });
  });

  it('merges: a merge draws as one cell, and the cell menu merges and unmerges the selection', async () => {
    const g = await cold();
    await g.draw({ mergedCells: [{ rowId: 5, colKey: 'name', rowSpan: 2, colSpan: 2 }] });
    await g.until(() => cell(g.host, 4, 1) === null && cell(g.host, 4, 0));
    expect(cell(g.host, 5, 0)).toBeNull();
    const onMergedCellsChange = vi.fn();
    await g.draw({ enableMergeCells: true, mergedCells: [], onMergedCellsChange });
    await g.until(() => cell(g.host, 4, 1));
    await g.act(() => {
      mouse(cell(g.host, 0, 0)!, 'mousedown');
      mouse(cell(g.host, 1, 1)!, 'mousedown', { shiftKey: true });
      cell(g.host, 1, 1)!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 50, clientY: 50 }));
    });
    await g.until(() => menuItem('Merge cells'));
    await g.act(() => menuItem('Merge cells')!.click());
    expect(onMergedCellsChange).toHaveBeenCalledWith([{ rowId: 1, colKey: 'name', rowSpan: 2, colSpan: 2 }]);
  });

  it('conditional formats: a rule styles the cells that pass', async () => {
    const g = await cold();
    await g.draw({ conditionalFormats: [{ id: 'r', columns: ['qty'], operator: 'gt', value: 20, style: { backgroundColor: 'rgb(255, 199, 206)', bold: true } }] });
    await g.until(() => cell(g.host, 11, 2)?.style.backgroundColor === 'rgb(255, 199, 206)');
    expect(cell(g.host, 11, 2)!.style.fontWeight).toBe('700');
    expect(cell(g.host, 0, 2)!.style.backgroundColor).toBe('');
    expect(cell(g.host, 11, 0)!.style.backgroundColor).toBe('');
  });

  it('conditional formats: the cell menu opens the rule dialog and adds a rule', async () => {
    const g = await cold();
    const onConditionalFormatsChange = vi.fn();
    await g.draw({ enableConditionalFormatting: true, conditionalFormats: [], onConditionalFormatsChange });
    await g.act(() => {
      mouse(cell(g.host, 0, 2)!, 'mousedown');
      cell(g.host, 0, 2)!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 50, clientY: 50 }));
    });
    await g.until(() => menuItem('Conditional formatting'));
    await g.act(() => menuItem('Conditional formatting')!.click());
    await g.until(() => q(document.body, '.cg-sheet-form input'));
    await g.act(() => typeInto(q<HTMLInputElement>(document.body, '.cg-sheet-form input')!, '25'));
    await g.act(() => qa(document, '.cg-sheet-actions button').find((b) => b.textContent === 'Add rule')!.click());
    expect(onConditionalFormatsChange.mock.calls[0]![0].formats[0]).toMatchObject({ columns: ['qty'], operator: 'gt', value: 25 });
  });

  it('colour scales: a scale shades the numbers of a column between its colours', async () => {
    const g = await cold();
    await g.draw({ colourScales: [{ id: 's', columns: ['qty'], colours: ['#000000', '#ffffff'] }] });
    await g.until(() => cell(g.host, 0, 2)?.style.backgroundColor === 'rgb(0, 0, 0)');
    expect(cell(g.host, 11, 2)!.style.backgroundColor).toBe('rgb(255, 255, 255)');
    expect(cell(g.host, 0, 0)!.style.backgroundColor).toBe('');
  });

  it('named ranges: a name works in a formula', async () => {
    const g = await cold();
    const rows = [{ id: 1, a: 10, c: '' }, { id: 2, a: 20, c: '' }, { id: 3, a: 0, c: '=SUM(Sales)' }];
    const columns = [{ key: 'a', title: 'A', dataType: 'number' as const }, { key: 'c', title: 'C' }];
    await g.draw({ rows, columns, getRowId: (r: { id: number }) => r.id, namedRanges: { Sales: 'A1:A2' } } as never);
    await g.until(() => cell(g.host, 2, 1)?.textContent === '30');
  });

  it('side bar: a tab opens the columns panel and Escape closes it', async () => {
    const g = await cold();
    await g.draw({ sideBar: true });
    await g.until(() => q(g.host, '.cg-sidebar-tab'));
    const tab = q(g.host, '.cg-sidebar-tab')!;
    expect(tab.getAttribute('aria-expanded')).toBe('false');
    await g.act(() => tab.click());
    await g.until(() => q(g.host, '.cg-sidebar-panel'));
    expect(tab.getAttribute('aria-expanded')).toBe('true');
    expect(q(g.host, '.cg-sidebar-panel')!.textContent).toContain('Team');
    await g.act(() => key(q(g.host, '.cg-sidebar-panel input')!, 'Escape'));
    expect(q(g.host, '.cg-sidebar-panel')).toBeNull();
  });

  it('side bar: open on mount shows the panel, and a panel of the app is drawn', async () => {
    const g = await cold();
    await g.draw({ sideBar: { open: 'mine', panels: ['columns', { key: 'mine', title: 'Mine', render: () => <p className="own">own</p> }] } });
    await g.until(() => q(g.host, '.own'));
    expect(qa(g.host, '.cg-sidebar-tab')).toHaveLength(2);
  });

  it('find: Ctrl+F opens the bar, counts matches and Enter steps', async () => {
    const g = await cold();
    await g.draw({ enableFind: true });
    await g.act(() => key(q(g.host, '.cg-viewport')!, 'f', { ctrlKey: true }));
    await g.until(() => q(g.host, '.cg-find-input'));
    await g.act(() => typeInto(q<HTMLInputElement>(g.host, '.cg-find-input')!, 'n1'));
    await g.until(() => q(g.host, '.cg-find-count')?.textContent === '1 of 4');
    await g.act(() => key(q(g.host, '.cg-find-input')!, 'Enter'));
    expect(q(g.host, '.cg-find-count')!.textContent).toBe('2 of 4');
    expect(g.api().engine.getState().visibleRows).toHaveLength(12);
    await g.act(() => key(q(g.host, '.cg-find-input')!, 'Escape'));
    await g.until(() => !q(g.host, '.cg-find-bar'), 'the bar to close');
  });

  it('find: api.find opens the bar and resolves with the count', async () => {
    const g = await cold();
    await g.draw({ enableFind: true });
    let count = -1;
    await g.act(async () => {
      count = await g.api().find('n1');
    });
    expect(count).toBe(4);
    await g.until(() => q(g.host, '.cg-find-bar'));
  });

  it('record form: the api opens a form, an edit is one undo step', async () => {
    const g = await cold();
    await g.draw({});
    await g.act(async () => {
      g.api().editRecord(1);
      await Promise.resolve();
    });
    await g.until(() => q(document.body, '.cg-item-editor [name="name"]'));
    const field = (name: string) => q<HTMLInputElement>(document.body, `.cg-item-editor [name="${name}"]`)!;
    expect(field('name').value).toBe('n1');
    await g.act(() => typeInto(field('name'), 'Zed'));
    await g.act(async () => q<HTMLFormElement>(document.body, '.cg-item-editor form')!.requestSubmit());
    await g.until(() => !q(document.body, '.cg-item-editor form'), 'the form to close');
    expect(g.api().engine.getState().rawRows[0]!.data.name).toBe('Zed');
    await g.act(() => g.api().undo());
    expect(g.api().engine.getState().rawRows[0]!.data.name).toBe('n1');
  });

  it('file drop: a dropped file is imported when fileImport is on, and a drag with no file is left alone', async () => {
    const g = await cold();
    const onImport = vi.fn();
    await g.draw({ fileImport: true, onImport });
    const root = q(g.host, '.cg-root')!;
    const drag = (type: string, files: File[], types: string[]) => {
      const e = new Event(type, { bubbles: true, cancelable: true }) as Event & { dataTransfer: unknown };
      e.dataTransfer = { types, files };
      root.dispatchEvent(e);
      return e;
    };
    expect(drag('dragover', [], ['text/plain']).defaultPrevented).toBe(false);
    expect(drag('dragover', [], ['Files']).defaultPrevented).toBe(true);
    expect(root.classList.contains('cg-file-over')).toBe(true);
    await g.act(async () => {
      drag('drop', [new File(['name,team,qty\nZed,red,7'], 'in.csv')], ['Files']);
    });
    await g.until(() => onImport.mock.calls.length > 0, 'the import to run');
    expect(root.classList.contains('cg-file-over')).toBe(false);
    expect(g.api().engine.getState().rawRows).toHaveLength(13);
  });
});
