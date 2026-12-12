import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { GridEngine, type GridRow } from '@cobalt-grid/core';
import { guardEngine } from '../components/grid/beforeAction.js';
import { CobaltGrid, type CobaltGridApi, type CobaltGridProps } from '../components/CobaltGrid.js';
import type { CobaltGridColumn } from '../components/grid/GridRow.js';
import type { PasteResult } from '../hooks/useCobaltGrid.js';

type Rec = Record<string, unknown>;
type Props = CobaltGridProps<Rec>;

beforeAll(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

const live: Array<{ root: Root; container: HTMLDivElement }> = [];
afterEach(() => {
  for (const { root, container } of live.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
  vi.restoreAllMocks();
});

const COLUMNS: CobaltGridColumn<Rec>[] = [
  { key: 'name', title: 'Name', width: 120, editable: true },
  { key: 'qty', title: 'Qty', dataType: 'number', width: 100, editable: true },
  { key: 'pct', title: 'Pct', dataType: 'percent', width: 100, editable: true },
  { key: 'secret', title: 'Secret', width: 100, exportable: false },
];

const rows = (): Rec[] =>
  ['Alice', 'Bob', 'Carol'].map((name, i) => ({ id: i + 1, name, qty: (i + 1) * 10, pct: 0.1 * (i + 1), secret: `s${i}` }));

function mount(props: Partial<Props> = {}) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  let api: CobaltGridApi<Rec> | null = null;
  act(() =>
    root.render(
      <CobaltGrid<Rec>
        rows={rows()}
        columns={COLUMNS}
        getRowId={(d) => d.id as number}
        {...props}
        onGridReady={(a) => {
          api = a;
        }}
      />
    )
  );
  live.push({ root, container });
  return { container, api: () => api as CobaltGridApi<Rec> };
}
type M = ReturnType<typeof mount>;

const viewport = (m: M) => m.container.querySelector('.cg-viewport') as HTMLElement;
const cellAt = (m: M, ri: number, ci: number) => m.container.querySelector(`.cg-body [data-ri="${ri}"] [data-ci="${ci}"]`) as HTMLElement;
const select = (m: M, ri: number, ci: number, to?: [number, number]) => {
  const down = (el: Element, shiftKey: boolean) =>
    act(() => {
      el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, shiftKey }));
      window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    });
  down(cellAt(m, ri, ci), false);
  if (to) down(cellAt(m, to[0], to[1]), true);
};
const state = (m: M) => m.api().engine.getState();
const data = (m: M, id: number | string) => (m.api().engine.getRowById(id) as GridRow<Rec>).data;

function clip(el: Element, type: 'copy' | 'cut' | 'paste', initial: Record<string, string> = {}) {
  const store: Record<string, string> = { ...initial };
  const ev = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(ev, 'clipboardData', { value: { setData: (t: string, v: string) => (store[t] = v), getData: (t: string) => store[t] ?? '' } });
  act(() => {
    el.dispatchEvent(ev);
  });
  return { ev, store };
}

function key(el: Element, k: string, mods: { ctrl?: boolean } = {}) {
  act(() => {
    el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ctrlKey: mods.ctrl }));
  });
}

describe('onBeforeCopy, onBeforeCut, onBeforeDelete', () => {
  it('onBeforeCopy gets the text and range, and false stops the copy', () => {
    const onBeforeCopy = vi.fn(() => false as const);
    const m = mount({ onBeforeCopy });
    select(m, 0, 0, [1, 1]);
    const { ev, store } = clip(viewport(m), 'copy');
    expect(onBeforeCopy).toHaveBeenCalledTimes(1);
    expect(onBeforeCopy.mock.calls[0]).toMatchObject([{ text: 'Alice\t10\nBob\t20', range: { start: { rowIndex: 0, colIndex: 0 }, end: { rowIndex: 1, colIndex: 1 } } }]);
    expect(ev.defaultPrevented).toBe(false);
    expect(store['text/plain']).toBeUndefined();
  });

  it('copy goes ahead when onBeforeCopy returns nothing', () => {
    const m = mount({ onBeforeCopy: () => undefined });
    select(m, 0, 0);
    expect(clip(viewport(m), 'copy').store['text/plain']).toBe('Alice');
  });

  it('onBeforeCut false leaves the cells and the clipboard alone', () => {
    const onBeforeCut = vi.fn(() => false as const);
    const onBeforeCopy = vi.fn();
    const m = mount({ onBeforeCut, onBeforeCopy });
    select(m, 0, 1);
    const { store } = clip(viewport(m), 'cut');
    expect(onBeforeCut).toHaveBeenCalledTimes(1);
    expect(onBeforeCopy).not.toHaveBeenCalled();
    expect(store['text/plain']).toBeUndefined();
    expect(data(m, 1).qty).toBe(10);
  });

  it('onBeforeDelete false keeps the cells on Delete', () => {
    const onBeforeDelete = vi.fn(() => false as const);
    const m = mount({ onBeforeDelete });
    select(m, 0, 1, [1, 1]);
    key(viewport(m), 'Delete');
    expect(onBeforeDelete).toHaveBeenCalledTimes(1);
    expect(onBeforeDelete.mock.calls[0][0].ranges).toHaveLength(1);
    expect(data(m, 1).qty).toBe(10);
  });

  it('Delete clears when onBeforeDelete allows it', () => {
    const m = mount({ onBeforeDelete: () => true });
    select(m, 0, 1);
    key(viewport(m), 'Delete');
    expect(data(m, 1).qty).toBeNull();
  });
});

describe('processCopyValue', () => {
  it('changes the text and the HTML, and the formula guard still applies after it', () => {
    const m = mount({
      processCopyValue: ({ value, column }) => (column.key === 'name' ? `=${String(value).toUpperCase()}` : value),
    });
    select(m, 0, 0, [0, 1]);
    const { store } = clip(viewport(m), 'copy');
    expect(store['text/plain']).toBe("'=ALICE\t10");
    expect(store['text/html']).toContain('=ALICE');
  });
});

describe('onBeforePaste and processPasteValue', () => {
  it('gets the text, the rows and where the paste starts, and false stops it', () => {
    const onBeforePaste = vi.fn(() => false as const);
    const m = mount({ onBeforePaste });
    select(m, 1, 1);
    clip(viewport(m), 'paste', { 'text/plain': 'a\tb\nc\td' });
    expect(onBeforePaste).toHaveBeenCalledWith({ text: 'a\tb\nc\td', rows: [['a', 'b'], ['c', 'd']], startRow: 1, startColumn: 1 });
    expect(data(m, 2).qty).toBe(20);
  });

  it('a returned matrix is pasted in place of the clipboard rows', () => {
    const m = mount({ onBeforePaste: () => [['Zed', '99']] });
    select(m, 0, 0);
    clip(viewport(m), 'paste', { 'text/plain': 'ignored' });
    expect(data(m, 1)).toMatchObject({ name: 'Zed', qty: 99 });
  });

  it('a returned single value still fills a selected range', () => {
    const m = mount({ onBeforePaste: () => [['5']] });
    select(m, 0, 1, [2, 1]);
    clip(viewport(m), 'paste', { 'text/plain': 'x' });
    expect([1, 2, 3].map((id) => data(m, id).qty)).toEqual([5, 5, 5]);
  });

  it('processPasteValue runs per cell, and the column still reads percents and numbers', () => {
    const seen: string[] = [];
    const m = mount({
      processPasteValue: ({ value, column }) => {
        seen.push(`${column.key}:${value}`);
        return column.key === 'name' ? value.trim().toUpperCase() : undefined;
      },
    });
    select(m, 0, 0);
    clip(viewport(m), 'paste', { 'text/plain': '  zed \t$1,500\t25%' });
    expect(seen).toEqual(['name:  zed ', 'qty:$1,500', 'pct:25%']);
    expect(data(m, 1)).toMatchObject({ name: 'ZED', qty: 1500, pct: 0.25 });
  });

  it('a value other than text is stored as it is', () => {
    const m = mount({ processPasteValue: ({ column }) => (column.key === 'qty' ? 7 : undefined) });
    select(m, 0, 1);
    clip(viewport(m), 'paste', { 'text/plain': '1' });
    expect(data(m, 1).qty).toBe(7);
  });

  it('the paste hooks apply to the context menu too', async () => {
    const onBeforePaste = vi.fn(() => false as const);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { readText: () => Promise.resolve('Q') } });
    const m = mount({ onBeforePaste });
    select(m, 0, 0);
    act(() => {
      cellAt(m, 0, 0).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    });
    await act(async () => {
      await (await import('../components/lazyParts.js')).menusPart.load();
    });
    const item = Array.from(document.querySelectorAll<HTMLElement>('[role="menuitem"]')).find((e) => /^Paste/.test(e.textContent ?? ''));
    expect(item).toBeTruthy();
    await act(async () => {
      item!.click();
    });
    expect(onBeforePaste).toHaveBeenCalledTimes(1);
    expect(data(m, 1).name).toBe('Alice');
  });
});

describe('pasteAddsRows', () => {
  const paste = (m: M, text: string) => clip(viewport(m), 'paste', { 'text/plain': text });

  it('is off by default: rows past the end are skipped', () => {
    const results: PasteResult[] = [];
    const m = mount({ onPasteResult: (r) => results.push(r) });
    select(m, 2, 0);
    paste(m, 'x\t1\ny\t2');
    expect(state(m).rawRows).toHaveLength(3);
    expect(results[0]).toEqual({ applied: 2, skipped: 2, unparsed: 0 });
  });

  it('adds rows with the pasted values as one undo step, and counts them', () => {
    const results: PasteResult[] = [];
    const changed = vi.fn();
    const m = mount({ pasteAddsRows: true, onPasteResult: (r) => results.push(r), onRowsChanged: changed });
    select(m, 1, 0);
    paste(m, 'B2\t21\nC2\t31\nD\t40\nE\t50');
    expect(state(m).rawRows).toHaveLength(5);
    expect(data(m, 2)).toMatchObject({ name: 'B2', qty: 21 });
    const added = state(m).rawRows.slice(3).map((r) => r.data);
    expect(added).toEqual([{ name: 'D', qty: 40 }, { name: 'E', qty: 50 }]);
    expect(results[0]).toMatchObject({ applied: 8, skipped: 0, rowsAdded: 2 });
    expect(changed).toHaveBeenCalledTimes(1);
    expect(changed.mock.calls[0][0].source).toBe('paste');
    // one step takes back the rows and the edited cells
    key(viewport(m), 'z', { ctrl: true });
    expect(state(m).rawRows).toHaveLength(3);
    expect(data(m, 2)).toMatchObject({ name: 'Bob', qty: 20 });
    expect(m.api().canUndo).toBe(false);
    key(viewport(m), 'y', { ctrl: true });
    expect(state(m).rawRows).toHaveLength(5);
    expect(state(m).rawRows[4].data).toMatchObject({ name: 'E', qty: 50 });
    expect(data(m, 3)).toMatchObject({ name: 'C2', qty: 31 });
  });

  it('uses getRowId for the new rows', () => {
    const m = mount({ pasteAddsRows: true, getRowId: (d) => `k-${String(d.name)}` });
    select(m, 2, 0);
    paste(m, 'x\ny');
    expect(state(m).rawRows.map((r) => r.id).slice(3)).toEqual(['k-y']);
  });

  it('takes the record from a function', () => {
    const m = mount({ pasteAddsRows: ({ index }) => ({ id: 100 + index, secret: 'new' }) });
    select(m, 2, 0);
    paste(m, 'x\ny\nz');
    expect(state(m).rawRows.slice(3).map((r) => r.id)).toEqual([100, 101]);
    expect(data(m, 101)).toEqual({ id: 101, secret: 'new', name: 'z' });
  });

  it('adds no row for a paste into read-only columns alone', () => {
    const m = mount({ pasteAddsRows: ({ index }) => ({ id: 50 + index }) });
    select(m, 2, 3);
    paste(m, 'a\nb');
    expect(state(m).rawRows).toHaveLength(3);
  });

  it('refuses the whole paste when strict keys leave a new row without one', () => {
    const results: PasteResult[] = [];
    const m = mount({ pasteAddsRows: true, strictRowKeys: true, getRowId: undefined, onPasteResult: (r) => results.push(r) });
    select(m, 1, 0);
    paste(m, 'B2\nC2\nD');
    expect(state(m).rawRows).toHaveLength(3);
    expect(data(m, 2).name).toBe('Bob');
    expect(results[0].refused).toMatch(/no key/);
    expect(results[0].applied).toBe(0);
    expect(m.api().canUndo).toBe(false);
    expect(m.container.querySelector('.cg-notice')?.textContent).toContain('Nothing was pasted');
  });

  it('adds nothing in a grouped view', () => {
    const m = mount({ pasteAddsRows: true });
    act(() => m.api().engine.setGrouping({ columns: ['name'] }));
    const last = state(m).visibleRows.length - 1;
    select(m, last, 1);
    const before = state(m).rawRows.length;
    paste(m, '1\n2\n3');
    expect(state(m).rawRows).toHaveLength(before);
  });
});

describe('exportAs options', () => {
  async function run(m: M, format: 'csv' | 'json', options?: Parameters<CobaltGridApi<Rec>['exportAs']>[1]) {
    let blob: Blob | undefined;
    (URL as unknown as { createObjectURL: unknown }).createObjectURL = (b: Blob) => ((blob = b), 'blob:x');
    (URL as unknown as { revokeObjectURL: unknown }).revokeObjectURL = () => undefined;
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    await act(async () => m.api().exportAs(format, options));
    const text = blob
      ? await new Promise<string>((done) => {
          const r = new FileReader();
          r.onload = () => done(String(r.result).replace(/^\uFEFF/, ''));
          r.readAsText(blob as Blob);
        })
      : null;
    return { text, name: click.mock.contexts[0] ? (click.mock.contexts[0] as HTMLAnchorElement).download : null };
  }

  it('leaves out exportable false columns, and a string still names the file', async () => {
    const m = mount();
    const out = await run(m, 'csv', 'mine');
    expect(out.text?.split('\r\n')[0]).toBe('Name,Qty,Pct');
    expect(out.name).toBe('mine.csv');
  });

  it('exports chosen columns in the order given, hidden ones too, but never exportable false', async () => {
    const m = mount();
    act(() => m.api().engine.setColumnHidden('qty', true));
    const out = await run(m, 'csv', { columns: ['pct', 'qty', 'secret', 'nope'], filename: 'f' });
    expect(out.text?.split('\r\n')[0]).toBe('Pct,Qty');
    expect(out.name).toBe('f.csv');
  });

  it('exports the selected rows, as JSON too', async () => {
    const m = mount();
    act(() => m.api().engine.setSelectedRowIds([3, 1]));
    const csv = await run(m, 'csv', { rows: 'selected' });
    expect(csv.text?.trim().split('\r\n')).toHaveLength(3);
    expect(csv.text).toContain('Alice');
    expect(csv.text).not.toContain('Bob');
    const json = await run(m, 'json', { rows: 'selected' });
    expect(JSON.parse(json.text as string)).toHaveLength(2);
  });

  it('says so, and writes nothing, when no rows are selected', async () => {
    const m = mount();
    const out = await run(m, 'csv', { rows: 'selected' });
    expect(out.text).toBeNull();
    expect(m.container.querySelector('.cg-notice')?.textContent).toContain('Select at least one row');
  });

  it('exports only the page on show with rows page', async () => {
    const m = mount({ pagination: { enabled: true, pageIndex: 0, pageSize: 2 } } as Partial<Props>);
    const out = await run(m, 'csv', { rows: 'page' });
    expect(out.text?.trim().split('\r\n')).toHaveLength(3);
    const all = await run(m, 'csv');
    expect(all.text?.trim().split('\r\n')).toHaveLength(4);
  });
});

describe('export menu', () => {
  const openMenu = async (m: M) => {
    const button = [...m.container.querySelectorAll<HTMLButtonElement>('.cg-toolbar button')].find((b) => b.textContent?.includes('Export'))!;
    await act(async () => {
      button.click();
    });
    await act(async () => {
      await (await import('../components/lazyParts.js')).menusPart.load();
    });
    return () => Array.from(document.querySelectorAll('[role="menuitem"]')).map((e) => e.textContent ?? '');
  };

  it('offers the selected rows only when rows are selected, Markdown included', async () => {
    const none = mount();
    const labelsNone = await openMenu(none);
    expect(labelsNone().some((l) => l.includes('Export selected rows'))).toBe(false);
    const m = mount();
    act(() => m.api().engine.setSelectedRowIds([1]));
    const labels = (await openMenu(m))();
    expect(labels.filter((l) => l.startsWith('Export selected rows'))).toHaveLength(4);
    expect(labels).toContain('Copy selected rows as Markdown table');
  });

  it('copies only the selected rows and exportable columns as Markdown', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    const m = mount();
    act(() => m.api().engine.setSelectedRowIds([2]));
    await openMenu(m);
    const item = Array.from(document.querySelectorAll<HTMLElement>('[role="menuitem"]')).find((e) => e.textContent === 'Copy selected rows as Markdown table')!;
    await act(async () => {
      item.click();
    });
    const text = (writeText.mock.calls[0] as unknown as [string])[0];
    expect(text).toContain('Bob');
    expect(text).not.toContain('Alice');
    expect(text).not.toContain('Secret');
  });

  it('asks onBeforeExport and onBeforeCopy before Copy as Markdown, and a no leaves the clipboard alone', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    const copy = () => {
      const item = Array.from(document.querySelectorAll<HTMLElement>('[role="menuitem"]')).find((e) => e.textContent === 'Copy as Markdown table')!;
      return act(async () => {
        item.click();
      });
    };
    const onBeforeExport = vi.fn(() => false);
    const a = mount({ onBeforeExport });
    await openMenu(a);
    await copy();
    expect(onBeforeExport).toHaveBeenCalledTimes(1);
    expect(onBeforeExport).toHaveBeenCalledWith(expect.objectContaining({ format: 'markdown' }));
    const onBeforeCopy = vi.fn(() => false);
    const b = mount({ onBeforeCopy });
    await openMenu(b);
    await copy();
    expect(onBeforeCopy).toHaveBeenCalledWith(expect.objectContaining({ text: expect.stringContaining('Alice') }));
    expect(writeText).not.toHaveBeenCalled();
  });
});

describe('clipboardJson', () => {
  it('copies the selected rows as a JSON array of records keyed by column', () => {
    const m = mount({ clipboardJson: true });
    select(m, 0, 0, [1, 1]);
    const { store } = clip(viewport(m), 'copy');
    expect(JSON.parse(store['text/plain'])).toEqual([
      { name: 'Alice', qty: 10 },
      { name: 'Bob', qty: 20 },
    ]);
  });

  it('pastes a JSON array of records into the columns they name, from the active cell', () => {
    const m = mount({ clipboardJson: true });
    select(m, 1, 0);
    clip(viewport(m), 'paste', { 'text/plain': JSON.stringify([{ name: 'Zed', qty: 5 }, { name: 'Yan', qty: 6 }]) });
    expect(data(m, 2)).toMatchObject({ name: 'Zed', qty: 5 });
    expect(data(m, 3)).toMatchObject({ name: 'Yan', qty: 6 });
  });

  it('pastes other text as a table, and does nothing special when off', () => {
    const on = mount({ clipboardJson: true });
    select(on, 0, 0);
    clip(viewport(on), 'paste', { 'text/plain': 'Q\t1' });
    expect(data(on, 1)).toMatchObject({ name: 'Q', qty: 1 });
    const off = mount();
    select(off, 0, 0);
    expect(clip(viewport(off), 'copy').store['text/plain']).toBe('Alice');
  });
});

describe('readOnly', () => {
  const before = () => ({ name: 'Alice', qty: 10 });

  it('blocks paste, cut, delete and fill', () => {
    const m = mount({ readOnly: true });
    select(m, 0, 0, [1, 1]);
    clip(viewport(m), 'paste', { 'text/plain': 'x\t1' });
    const cut = clip(viewport(m), 'cut');
    key(viewport(m), 'Delete');
    key(viewport(m), 'd', { ctrl: true });
    key(viewport(m), 'z', { ctrl: true });
    expect(cut.store['text/plain']).toBeUndefined();
    expect(data(m, 1)).toMatchObject(before());
    expect(data(m, 2)).toMatchObject({ name: 'Bob', qty: 20 });
  });

  it('still copies, and opens no editor', () => {
    const m = mount({ readOnly: true });
    select(m, 0, 0);
    expect(clip(viewport(m), 'copy').store['text/plain']).toBe('Alice');
    key(viewport(m), 'F2');
    key(viewport(m), 'x');
    expect(state(m).editingCell).toBeNull();
    expect(m.container.querySelector('[data-fill]')).toBeNull();
  });

  it('refuses every programmatic user path, and adding or removing rows', () => {
    const m = mount({ readOnly: true, pasteAddsRows: true });
    const api = m.api();
    expect(api.commitCellEdit(1, 'name', 'Zed').status).toBe('refused');
    expect(api.commitCellEdits([{ rowId: 1, colKey: 'name', value: 'Zed' }], 'Row Edit').ok).toBe(true);
    expect(data(m, 1).name).toBe('Alice');
    api.clearRanges([{ start: { rowIndex: 0, colIndex: 0 }, end: { rowIndex: 2, colIndex: 1 } }]);
    api.deleteRows([1]);
    expect(api.insertRow()).toBeNull();
    select(m, 2, 0);
    clip(viewport(m), 'paste', { 'text/plain': 'a\t1\nb\t2' });
    expect(state(m).rawRows).toHaveLength(3);
    expect(data(m, 1).name).toBe('Alice');
    expect(data(m, 3).name).toBe('Carol');
  });

  it('stops the grid controls from moving rows, but not the engine', () => {
    const engine = new GridEngine<Rec>({ rows: rows(), columns: COLUMNS, getRowId: (d) => d.id as number, readOnly: true });
    const controls = guardEngine(engine, () => undefined);
    expect(controls.moveRow(1, 3)).toBe(false);
    expect(engine.getState().rawRows.map((r) => r.id)).toEqual([1, 2, 3]);
    expect(engine.moveRow(1, 3)).toBe(true);
    engine.setReadOnly(false);
    expect(controls.moveRow(3, 1)).toBe(true);
  });

  it('turns on and off with the prop', () => {
    const m = mount();
    select(m, 0, 0);
    clip(viewport(m), 'paste', { 'text/plain': 'A1' });
    expect(data(m, 1).name).toBe('A1');
    act(() => m.api().engine.setReadOnly(true));
    clip(viewport(m), 'paste', { 'text/plain': 'A2' });
    expect(data(m, 1).name).toBe('A1');
  });
});
