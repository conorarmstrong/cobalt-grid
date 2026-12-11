import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { GridRow, ServerBlockRequest, ServerRowChange } from '@cobalt-grid/core';
import { CobaltGrid, type CobaltGridApi, type CobaltGridColumn, type CobaltGridProps } from '../index';

// Features built apart, used at once.

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Rec = Record<string, unknown>;
let root: Root | null = null;
let host: HTMLDivElement;
let api: CobaltGridApi<Rec>;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = '';
});

const columns: CobaltGridColumn<Rec>[] = [
  { key: 'name', title: 'Name', width: 100, editable: true, groupHeader: ['Who', 'Names'], validators: [(v) => ({ valid: v !== '', message: 'Needed' })] },
  { key: 'qty', title: 'Qty', width: 100, dataType: 'number', editable: true, aggFunc: 'sum', groupHeader: ['Who', 'Counts'] },
  { key: 'at', title: 'At', width: 100, dataType: 'datetime', editable: true },
  { key: 'do', title: 'Do', width: 100, dataType: 'actions', actions: () => [{ key: 'x', label: 'Go', onSelect: () => undefined }] },
];
const rows = [
  { id: 1, name: 'Ann', qty: 1, at: '2026-01-01T10:00' },
  { id: 2, name: 'Bob', qty: 2, at: '2026-01-02T10:00' },
  { id: 3, name: 'Cat', qty: 3, at: '2026-01-03T10:00' },
];

async function mount(props: Partial<CobaltGridProps<Rec>>) {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => root!.render(<CobaltGrid<Rec> rows={rows} columns={columns} onGridReady={(a) => (api = a)} {...props} />));
}
const cell = (ri: number, ci: number) => host.querySelector<HTMLElement>(`.cg-body [data-ri="${ri}"] [data-ci="${ci}"]`)!;
const fire = (el: Element, type: string, init: MouseEventInit = {}) =>
  act(() => void el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, ...init })));
const key = (k: string, init: KeyboardEventInit = {}) =>
  act(() => void host.querySelector('.cg-viewport')!.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init })));
const pick = (ri: number, ci: number) => act(() => api.engine.setActiveCell({ rowIndex: ri, colIndex: ci }));
const paste = (text: string) => {
  const e = new Event('paste', { bubbles: true, cancelable: true });
  Object.assign(e, { clipboardData: { getData: () => text } });
  act(() => void host.querySelector('.cg-viewport')!.dispatchEvent(e));
};
const names = () => api.engine.getState().rawRows.map((r: GridRow<Rec>) => r.data.name);

describe('features together', () => {
  it('row numbers, checkboxes, nested bands, totals and an actions column draw in one grid', async () => {
    await mount({ rowNumbers: true, enableRowSelection: true, enableRowDrag: true, grandTotal: 'bottom', showFloatingFilters: true, getRowClass: (r) => `row-${r.id}` });
    expect(host.querySelectorAll('.cg-header-band').length).toBeGreaterThan(0);
    expect(host.querySelector('.row-2')).not.toBeNull();
    expect(host.textContent).toContain('6');
    expect(cell(0, 3).querySelector('button')).not.toBeNull();
    // Header and body agree on where rows start, past the bands
    const first = host.querySelector('.cg-body [data-ri="0"]')!.getAttribute('aria-rowindex');
    expect(first).toBe('4');
  });

  it('a paste past the end is checked, adds rows and is one undo step', async () => {
    const seen = vi.fn();
    await mount({
      invalidEdits: 'revert',
      pasteAddsRows: ({ index }) => ({ id: 100 + index }),
      onBeforeCellChange: ({ newValue }) => (newValue === 'No' ? false : newValue === 'low' ? { value: 'HIGH' } : undefined),
      onCellValueChanged: seen,
    });
    pick(2, 0);
    paste('low\t9\nDee\t4\nNo\t5');
    expect(names().slice(2)).toEqual(['HIGH', 'Dee', undefined]);
    expect(api.engine.getState().rawRows[4].data.qty).toBe(5);
    act(() => api.undo());
    expect(names()).toEqual(['Ann', 'Bob', 'Cat']);
    expect(api.engine.getState().rawRows[2].data.qty).toBe(3);
  });

  it('a paste the hooks stop never reaches the gate', async () => {
    const gate = vi.fn();
    await mount({ onBeforePaste: () => false, onBeforeCellChange: gate });
    pick(0, 0);
    paste('x');
    expect(gate).not.toHaveBeenCalled();
    expect(names()[0]).toBe('Ann');
  });

  it('row editing saves to a server through the gate, and a refusal rolls back', async () => {
    const updateRows = vi.fn(async (changes: ServerRowChange<Rec>[]) => ({ rejected: changes.map((c) => ({ id: c.id, message: 'No' })) }));
    const getRows = vi.fn(async (_r: ServerBlockRequest) => ({ rows, totalRows: 3 }));
    await mount({ rows: undefined, serverSide: { getRows, updateRows }, editMode: 'row' });
    await vi.waitFor(() => expect(cell(0, 0).textContent).toBe('Ann'));
    pick(0, 0);
    key('F2');
    const input = cell(0, 0).querySelector('input')!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'Zed');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => void input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })));
    expect(updateRows).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => expect(cell(0, 0).textContent).toContain('Ann'));
  });

  it('selecting by click, cell events and editing events all hear one click and one double click', async () => {
    const onCellClick = vi.fn();
    const onCellEditStart = vi.fn(() => false);
    const onCellDoubleClick = vi.fn();
    await mount({ selectRowOnClick: true, selectionMode: 'single', isRowSelectable: (r) => r.id !== 2, onCellClick, onCellDoubleClick, onCellEditStart });
    fire(cell(0, 0), 'mousedown');
    fire(cell(0, 0), 'click');
    fire(cell(1, 0), 'mousedown');
    fire(cell(1, 0), 'click');
    expect([...api.engine.getState().selectedRowIds]).toEqual([1]);
    expect(onCellClick).toHaveBeenCalledTimes(2);
    fire(cell(0, 0), 'dblclick');
    expect(onCellDoubleClick).toHaveBeenCalledTimes(1);
    expect(onCellEditStart).toHaveBeenCalledTimes(1);
    expect(api.engine.getState().editingCell).toBeNull();
  });

  it('a controlled active cell stays on its row through a sort cycle of the column', async () => {
    await mount({ sortCycle: ['desc', null], activeCell: { rowId: 1, colKey: 'qty' }, onActiveCellChange: () => undefined });
    act(() => api.engine.toggleSort('qty'));
    expect(api.engine.getState().activeCell).toMatchObject({ rowIndex: 2, colIndex: 1 });
    act(() => api.engine.toggleSort('qty'));
    expect(api.engine.getState().sortModel).toEqual([]);
  });

  it('attributes reach the right elements and none of the new props leak to the page', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await mount({ 'aria-label': 'Orders', id: 'orders', 'data-x': '1', rowNumbers: true, enableFind: true, pageSizes: [5, 'all'], pagination: { enabled: true, pageSize: 5 } } as never);
    expect(host.querySelector('[role="grid"]')!.getAttribute('aria-label')).toBe('Orders');
    expect(host.querySelector('#orders')!.getAttribute('data-x')).toBe('1');
    expect(error).not.toHaveBeenCalled();
    error.mockRestore();
  });

  it('Enter on a link in an actions column reaches the link', async () => {
    await mount({ columns: [{ key: 'do', title: 'Do', dataType: 'actions', actions: () => [{ key: 'x', label: 'Open', href: '/x' }] }] });
    pick(0, 0);
    const link = cell(0, 0).querySelector('a')!;
    const e = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    act(() => void link.dispatchEvent(e));
    expect(e.defaultPrevented).toBe(false);
  });

  it('a grand total goes out with every row, and not with a few', async () => {
    const texts: Blob[] = [];
    URL.createObjectURL = vi.fn((b: Blob) => (texts.push(b), 'blob:x')) as never;
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    const read = (b: Blob) =>
      new Promise<string>((done) => {
        const r = new FileReader();
        r.onload = () => done(String(r.result));
        r.readAsText(b);
      });
    await mount({ grandTotal: 'bottom', enableRowSelection: true });
    await act(() => api.exportAs('csv'));
    act(() => api.engine.setSelectedRowIds([1]));
    await act(() => api.exportAs('csv', { rows: 'selected' }));
    const lines = (t: string) => t.trim().split(/\r?\n/).length;
    expect(lines(await read(texts[0]))).toBe(5);
    expect(lines(await read(texts[1]))).toBe(2);
    vi.restoreAllMocks();
  });

  it('a formula in a CSV of some columns is worked out from the whole grid', async () => {
    const blobs: Blob[] = [];
    URL.createObjectURL = vi.fn((b: Blob) => (blobs.push(b), 'blob:x')) as never;
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    await mount({
      rows: [{ id: 1, name: 'x', n: 10 }, { id: 2, name: 'y', n: '=B1*2' }] as never,
      columns: [{ key: 'name', title: 'Name' }, { key: 'n', title: 'N', dataType: 'number' }] as never,
    });
    act(() => api.engine.setSelectedRowIds([2]));
    await act(() => api.exportAs('csv', { rows: 'selected', columns: ['n'] }));
    const text = await new Promise<string>((done) => {
      const r = new FileReader();
      r.onload = () => done(String(r.result));
      r.readAsText(blobs[0]);
    });
    expect(text.trim().split(/\r?\n/)[1]).toBe('20');
    vi.restoreAllMocks();
  });
});
