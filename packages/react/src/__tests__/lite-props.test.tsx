import { createRef } from 'react';
import { act } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { CobaltGridLite, type CobaltGridLiteHandle } from '@cobalt-grid/react/lite';
import { columns, grid, mount, ready, rows } from './lite-support';

describe('CobaltGridLite props', () => {
  it('reaches the element as attributes and properties', async () => {
    const { target } = mount(
      <CobaltGridLite columns={columns} rows={rows} theme="alpine" height={300} editable pagination={{ pageSize: 10 }} zoom={1.5} enableRowSelection showFormulaBar enableFillHandle={false} className="mine" id="g1" data-testid="lite" />,
    );
    await ready();
    const el = grid(target);
    expect(el.getAttribute('theme')).toBe('alpine');
    expect(el.getAttribute('height')).toBe('300px');
    expect(el.hasAttribute('editable')).toBe(true);
    expect(el.hasAttribute('pagination')).toBe(true);
    expect(el.getAttribute('page-size')).toBe('10');
    expect(el.getAttribute('zoom')).toBe('1.5');
    expect(el.hasAttribute('row-selection')).toBe(true);
    expect(el.hasAttribute('formula-bar')).toBe(true);
    expect(el.hasAttribute('no-fill-handle')).toBe(true);
    expect(el.hasAttribute('context-menu')).toBe(false);
    expect(el.getAttribute('class')).toBe('mine');
    expect(el.id).toBe('g1');
    expect(el.getAttribute('data-testid')).toBe('lite');
    expect(el.columns).toHaveLength(2);
    expect(el.rows).toHaveLength(2);
    expect(el.shadowRoot?.textContent).toContain('Widgets');
  });

  it('does not set an attribute for a prop that is not given', async () => {
    const { target } = mount(<CobaltGridLite columns={columns} rows={rows} />);
    await ready();
    for (const name of ['theme', 'height', 'editable', 'no-fill-handle', 'pagination', 'row-selection']) expect(grid(target).hasAttribute(name)).toBe(false);
  });

  it('updates the element when a prop changes, and takes a removed prop away', async () => {
    const view = mount(<CobaltGridLite columns={columns} rows={rows} theme="alpine" editable quickSearch="gad" />);
    await ready();
    expect(grid(view.target).getAttribute('quick-search')).toBe('gad');
    view.render(<CobaltGridLite columns={columns} rows={[...rows, { id: 3, name: 'Gizmos', qty: 1 }]} theme="obsidian" quickSearch="" />);
    await ready();
    const el = grid(view.target);
    expect(el.getAttribute('theme')).toBe('obsidian');
    expect(el.hasAttribute('editable')).toBe(false);
    expect(el.getAttribute('quick-search')).toBe('');
    expect(el.rows).toHaveLength(3);
  });

  it('keeps an attribute the element changed itself until its prop changes', async () => {
    const view = mount(<CobaltGridLite columns={columns} rows={rows} zoom={1} height={200} />);
    await ready();
    grid(view.target).setAttribute('zoom', '1.25');
    view.render(<CobaltGridLite columns={columns} rows={rows} zoom={1} height={200} />);
    expect(grid(view.target).getAttribute('zoom')).toBe('1.25');
    view.render(<CobaltGridLite columns={columns} rows={rows} zoom={1.5} height={200} />);
    expect(grid(view.target).getAttribute('zoom')).toBe('1.5');
  });

  it('passes property props to the element', async () => {
    const swipeActions = { right: [{ key: 'x', label: 'X' }] };
    const localeText = { search: 'Find' } as never;
    const rowOptions = { pinnedTop: [] } as never;
    const { target } = mount(<CobaltGridLite columns={columns} rows={rows} swipeActions={swipeActions as never} localeText={localeText} rowOptions={rowOptions} autoMergeColumns={['name']} />);
    await ready();
    const el = grid(target) as unknown as Record<string, unknown>;
    expect(el.swipeActions).toBe(swipeActions);
    expect(el.localeText).toBeTruthy();
    expect(el.autoMergeColumns).toEqual(['name']);
  });

  it('shows an engine you made and leaves rows and columns to it', async () => {
    const { GridEngine } = await import('@cobalt-grid/core');
    const engine = new GridEngine({ rows: [{ id: 9, name: 'Own', qty: 1 }], columns });
    const { target } = mount(<CobaltGridLite engine={engine as never} />);
    await ready();
    expect(grid(target).gridEngine).toBe(engine);
    expect(grid(target).shadowRoot?.textContent).toContain('Own');
  });

  it('calls the callbacks of CobaltGrid and the cobalt event props', async () => {
    const onCellValueChanged = vi.fn();
    const onRowClicked = vi.fn();
    const onRowDoubleClicked = vi.fn();
    const onRowsChanged = vi.fn();
    const onZoomChange = vi.fn();
    const onCobaltSortChange = vi.fn();
    const { target } = mount(
      <CobaltGridLite columns={columns} rows={rows} editable onCellValueChanged={onCellValueChanged} onRowClicked={onRowClicked} onRowDoubleClicked={onRowDoubleClicked} onRowsChanged={onRowsChanged} onZoomChange={onZoomChange} onCobaltSortChange={onCobaltSortChange} />,
    );
    await ready();
    const el = grid(target);
    el.dispatchEvent(new CustomEvent('cobalt-row-click', { detail: { rowId: 2, row: rows[1], rowIndex: 1 } }));
    expect(onRowClicked).toHaveBeenCalledOnce();
    expect(onRowClicked.mock.calls[0]![0].id).toBe(2);
    expect(onRowClicked.mock.calls[0]![0].data.name).toBe('Gadgets');
    expect(onRowClicked.mock.calls[0]![1]).toBe(1);
    el.dispatchEvent(new CustomEvent('cobalt-row-dblclick', { detail: { rowId: 1, row: rows[0], rowIndex: 0 } }));
    expect(onRowDoubleClicked.mock.calls[0]![0].id).toBe(1);
    const changes = [{ rowId: 1, colKey: 'qty', before: 4, after: 5 }];
    el.dispatchEvent(new CustomEvent('cobalt-cells-changed', { detail: { changes, source: 'edit' } }));
    expect(onCellValueChanged).toHaveBeenCalledWith(changes, 'edit');
    el.dispatchEvent(new CustomEvent('cobalt-rows-changed', { detail: { added: [] } }));
    expect(onRowsChanged).toHaveBeenCalledWith({ added: [] });
    el.dispatchEvent(new CustomEvent('cobalt-zoom-change', { detail: { zoom: 1.2 } }));
    expect(onZoomChange).toHaveBeenCalledWith(1.2);
    el.dispatchEvent(new CustomEvent('cobalt-sort-change', { detail: { sortModel: [] } }));
    expect(onCobaltSortChange).toHaveBeenCalledWith({ sortModel: [] });
  });

  it('calls the callback of the latest render', async () => {
    const first = vi.fn();
    const second = vi.fn();
    const view = mount(<CobaltGridLite columns={columns} rows={rows} onZoomChange={first} />);
    await ready();
    view.render(<CobaltGridLite columns={columns} rows={rows} onZoomChange={second} />);
    grid(view.target).dispatchEvent(new CustomEvent('cobalt-zoom-change', { detail: { zoom: 2 } }));
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledWith(2);
  });

  it('makes a part property controlled when its change callback is given', async () => {
    const onCellNotesChange = vi.fn();
    const { target } = mount(<CobaltGridLite columns={columns} rows={rows} cellNotes={[]} onCellNotesChange={onCellNotesChange} />);
    await ready();
    expect(grid(target).hasAttribute('controlled-cell-notes')).toBe(true);
    grid(target).dispatchEvent(new CustomEvent('cobalt-cell-notes-change', { detail: { notes: [{ n: 1 }], change: 'add' } }));
    expect(onCellNotesChange).toHaveBeenCalledWith([{ n: 1 }], 'add');
  });

  it('gives the element methods and its engine through a ref', async () => {
    const ref = createRef<CobaltGridLiteHandle>();
    const { target } = mount(<CobaltGridLite ref={ref} columns={columns} rows={rows} editable />);
    await ready();
    const handle = ref.current!;
    expect(handle.element).toBe(grid(target));
    expect(handle.gridEngine).toBe(grid(target).gridEngine);
    expect(handle.exportCSV()).toContain('Widgets');
    expect(handle.exportJSON()).toContain('Gadgets');
    await act(async () => {
      handle.setQuickSearch('gad');
      await new Promise((r) => setTimeout(r, 40));
    });
    expect(grid(target).shadowRoot?.textContent).toContain('Gadgets');
    expect(grid(target).shadowRoot?.textContent).not.toContain('Widgets');
    expect(handle.selectedRowIds).toBeInstanceOf(Set);
    handle.selectedRowIds = new Set([1]);
    expect([...handle.selectedRowIds]).toEqual([1]);
    for (const name of ['undo', 'redo', 'find', 'openSideBar', 'exportAs', 'importFile', 'loadFromUrl', 'hydrateFromHtmlTable']) expect(typeof (handle as never)[name]).toBe('function');
    act(() => handle.undo());
  });

  it('throws from a method called before the element is mounted', () => {
    const ref = createRef<CobaltGridLiteHandle>();
    const view = mount(<CobaltGridLite ref={ref} />);
    const handle = ref.current!;
    view.unmount();
    expect(() => handle.undo()).toThrow(/not mounted/);
    expect(handle.element).toBeNull();
  });

  it('sends stateMarks as true, "false" or nothing, so false switches the default cues off', async () => {
    const off = mount(<CobaltGridLite columns={columns} rows={rows} stateMarks={false} />);
    const on = mount(<CobaltGridLite columns={columns} rows={rows} stateMarks />);
    const unset = mount(<CobaltGridLite columns={columns} rows={rows} />);
    await ready();
    expect(grid(off.target).getAttribute('state-marks')).toBe('false');
    expect(grid(on.target).getAttribute('state-marks')).toBe('true');
    expect(grid(unset.target).hasAttribute('state-marks')).toBe(false);
    off.unmount();
    on.unmount();
  });
});
