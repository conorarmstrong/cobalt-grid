import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ColumnDef } from '@cobalt-grid/core';
import { CobaltGridElement, defineCobaltGridElement } from '../index';
import { editingPart, extrasPart } from '../parts';
import { parseFloatingFilter, filterToText } from '../filters';
import { S } from '../../../../e2e/element-selectors';

defineCobaltGridElement();

// The editing code loads on demand, so it is loaded first to keep the tests in step
await editingPart.load();

type Row = Record<string, unknown>;

const q = (el: CobaltGridElement, sel: string) => el.shadowRoot!.querySelector(sel) as HTMLElement;
const qa = (el: CobaltGridElement, sel: string) => Array.from(el.shadowRoot!.querySelectorAll(sel)) as HTMLElement[];
const cell = (el: CobaltGridElement, ri: number, ci: number) => q(el, `${S.row}[data-ri="${ri}"] ${S.cell}[data-ci="${ci}"]`);
const press = (el: CobaltGridElement, key: string, init: KeyboardEventInit = {}) =>
  q(el, '.grid').dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }));
const click = (el: CobaltGridElement, ri: number, ci: number) => {
  cell(el, ri, ci).dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
  document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
};
const paste = (el: CobaltGridElement, text: string) => {
  const ev = new Event('paste', { bubbles: true, cancelable: true });
  Object.assign(ev, { clipboardData: { getData: () => text, setData: () => undefined } });
  q(el, '.grid').dispatchEvent(ev);
  return ev;
};
const copyEvent = (el: CobaltGridElement, type: 'copy' | 'cut') => {
  const data: Record<string, string> = {};
  const ev = new Event(type, { bubbles: true, cancelable: true });
  Object.assign(ev, { clipboardData: { setData: (k: string, v: string) => (data[k] = v), getData: () => '' } });
  q(el, '.grid').dispatchEvent(ev);
  return data;
};
const select = (el: CobaltGridElement, r0: number, c0: number, r1: number, c1: number) =>
  el.gridEngine.setSelectionRanges([{ start: { rowIndex: r0, colIndex: c0 }, end: { rowIndex: r1, colIndex: c1 } }]);

const columns: ColumnDef<Row>[] = [
  { key: 'name', title: 'Name', editable: true },
  { key: 'qty', title: 'Qty', dataType: 'number', editable: true },
  { key: 'rate', title: 'Rate', dataType: 'percent', editable: true },
  { key: 'locked', title: 'Locked', dataType: 'number' },
];
const data = (): Row[] => [
  { id: 'a', name: 'Ann', qty: 1, rate: 0.1, locked: 5 },
  { id: 'b', name: 'Bob', qty: 2, rate: 0.2, locked: 6 },
  { id: 'c', name: 'Cy', qty: 3, rate: 0.3, locked: 7 },
  { id: 'd', name: 'Di', qty: 4, rate: 0.4, locked: 8 },
];

function mount(attrs: string[] = []): CobaltGridElement<Row> {
  const el = document.createElement('cobalt-grid') as CobaltGridElement<Row>;
  for (const a of attrs) el.setAttribute(a, '');
  document.body.appendChild(el);
  el.columns = columns;
  el.rows = data();
  return el;
}

const value = (el: CobaltGridElement, id: string, key: string) => (el.gridEngine.getRowById(id)!.data as Row)[key];

afterEach(() => {
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

describe('undo and redo', () => {
  it('reverses an edit, a paste, a clear and a fill, and does them again', () => {
    const el = mount();
    click(el, 0, 1);
    paste(el, '10\n20');
    expect([value(el, 'a', 'qty'), value(el, 'b', 'qty')]).toEqual([10, 20]);
    el.undo();
    expect([value(el, 'a', 'qty'), value(el, 'b', 'qty')]).toEqual([1, 2]);
    expect(el.canUndo).toBe(false);
    expect(el.canRedo).toBe(true);
    el.redo();
    expect(value(el, 'b', 'qty')).toBe(20);

    select(el, 0, 0, 1, 1);
    press(el, 'Delete');
    expect(value(el, 'a', 'name')).toBeNull();
    expect(value(el, 'b', 'qty')).toBeNull();
    el.undo();
    expect(value(el, 'a', 'name')).toBe('Ann');
    expect(value(el, 'b', 'qty')).toBe(20);

    select(el, 0, 1, 3, 1);
    press(el, 'd', { ctrlKey: true });
    expect(value(el, 'd', 'qty')).toBe(10);
    el.undo();
    expect(value(el, 'd', 'qty')).toBe(4);
  });

  it('reverses rows added, removed and moved', () => {
    const el = mount();
    const engine = el.gridEngine;
    engine.addRow({ id: 'e', name: 'Ed' } as Row);
    expect(engine.getState().rawRows).toHaveLength(5);
    el.undo();
    expect(engine.getState().rawRows).toHaveLength(4);
    el.redo();
    expect(engine.getState().rawRows).toHaveLength(5);
    el.undo();
    engine.removeRows(['b']);
    expect(engine.getRowById('b')).toBeUndefined();
    el.undo();
    expect(engine.getRowById('b')).toBeDefined();
    engine.moveRow('a', 'c');
    const moved = engine.getState().rawRows.map((r) => r.id);
    el.undo();
    expect(engine.getState().rawRows.map((r) => r.id)).not.toEqual(moved);
    expect(engine.getState().rawRows.map((r) => r.id)).toEqual(['a', 'b', 'c', 'd']);
  });

  it('answers Ctrl+Z, Ctrl+Shift+Z and Ctrl+Y', () => {
    const el = mount();
    click(el, 0, 0);
    press(el, 'Delete');
    expect(value(el, 'a', 'name')).toBeNull();
    press(el, 'z', { ctrlKey: true });
    expect(value(el, 'a', 'name')).toBe('Ann');
    press(el, 'z', { ctrlKey: true, shiftKey: true });
    expect(value(el, 'a', 'name')).toBeNull();
    press(el, 'z', { metaKey: true });
    press(el, 'y', { ctrlKey: true });
    expect(value(el, 'a', 'name')).toBeNull();
  });

  it('draws the buttons only when asked, and keeps them current', () => {
    const el = mount();
    expect(qa(el, '.toolbar button').map((b) => b.textContent)).not.toContain('Undo');
    el.setAttribute('undo-buttons', '');
    const [undo, redo] = qa(el, '.toolbar button') as HTMLButtonElement[];
    expect([undo.textContent, redo.textContent]).toEqual(['Undo', 'Redo']);
    expect(undo.disabled).toBe(true);
    click(el, 0, 0);
    press(el, 'Delete');
    expect(undo.disabled).toBe(false);
    undo.click();
    expect(value(el, 'a', 'name')).toBe('Ann');
    expect(redo.disabled).toBe(false);
    el.localeText = { undo: 'Rückgängig' };
    expect(undo.textContent).toBe('Rückgängig');
  });
});

describe('paste, cut and clear', () => {
  it('counts what it pasted and skipped, and shows a notice', () => {
    const el = mount();
    const seen: unknown[] = [];
    el.addEventListener('cobalt-paste', (e) => seen.push((e as CustomEvent).detail));
    click(el, 3, 2);
    // Row 4 is the last row, the locked column cannot be changed, and "x" is not a number
    paste(el, 'x\t9\n1\t2');
    expect(seen).toEqual([{ applied: 1, skipped: 3, unparsed: 1 }]);
    expect(value(el, 'd', 'rate')).toBe('x');
    expect(value(el, 'd', 'locked')).toBe(8);
    expect(q(el, '.notice').hidden).toBe(false);
    expect(q(el, '.notice').textContent).toContain('Pasted 1 cells. 3 skipped, 1 kept as text');
  });

  it('shows no notice when every cell was applied', () => {
    const el = mount();
    click(el, 0, 0);
    paste(el, 'Zed');
    expect(value(el, 'a', 'name')).toBe('Zed');
    expect(q(el, '.notice').hidden).toBe(true);
  });

  it('fills a range with one value', () => {
    const el = mount();
    select(el, 0, 1, 2, 1);
    paste(el, '7');
    expect([value(el, 'a', 'qty'), value(el, 'b', 'qty'), value(el, 'c', 'qty')]).toEqual([7, 7, 7]);
  });

  it('turns typed text into the column type and binds formulas', () => {
    const el = mount();
    click(el, 0, 1);
    paste(el, '1.5');
    expect(value(el, 'a', 'qty')).toBe(1.5);
    click(el, 1, 2);
    paste(el, '25%');
    expect(value(el, 'b', 'rate')).toBe(0.25);
    click(el, 2, 0);
    paste(el, '=B1+1');
    const stored = value(el, 'c', 'name');
    expect(typeof stored).toBe('string');
    expect(String(stored).startsWith('=')).toBe(true);
  });

  it('cuts', () => {
    const el = mount();
    click(el, 1, 0);
    const data = copyEvent(el, 'cut');
    expect(data['text/plain']).toBe('Bob');
    expect(value(el, 'b', 'name')).toBeNull();
    el.undo();
    expect(value(el, 'b', 'name')).toBe('Bob');
  });

  it('leaves read-only and server cells alone when clearing', () => {
    const el = mount();
    select(el, 0, 3, 1, 3);
    press(el, 'Delete');
    expect(value(el, 'a', 'locked')).toBe(5);
    expect(el.canUndo).toBe(false);
  });

  it('quotes copied text that looks like a formula', () => {
    const el = mount();
    el.rows = [{ id: 'x', name: "'=SUM(1)", qty: 1 }];
    click(el, 0, 0);
    const data = copyEvent(el, 'copy');
    expect(data['text/plain']).toBe("''=SUM(1)");
    // Pasting it back takes one quote off again
    paste(el, data['text/plain']);
    expect(value(el, 'x', 'name')).toBe("'=SUM(1)");
    el.rows = [{ id: 'z', name: '@home', qty: 1 }];
    click(el, 0, 0);
    expect(copyEvent(el, 'copy')['text/html']).toContain('mso-number-format');
    // A real formula is copied as its result, with no quote
    el.rows = [{ id: 'y', name: '=1+2', qty: 1 }];
    click(el, 0, 0);
    expect(copyEvent(el, 'copy')['text/plain']).toBe('3');
  });
});

describe('fill', () => {
  it('draws a handle on the last selected cell and fills by dragging', () => {
    const el = mount();
    click(el, 0, 1);
    el.gridEngine.setSelectionRanges([{ start: { rowIndex: 0, colIndex: 1 }, end: { rowIndex: 1, colIndex: 1 } }]);
    const handle = q(el, `${S.fillHandle}`);
    expect(handle.parentElement).toBe(cell(el, 1, 1));
    handle.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
    cell(el, 3, 1).dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    expect([value(el, 'c', 'qty'), value(el, 'd', 'qty')]).toEqual([3, 4]);
    el.undo();
    expect(value(el, 'd', 'qty')).toBe(4);
  });

  it('can be turned off, and is absent on a grid with nothing to edit', () => {
    const el = mount(['no-fill-handle']);
    click(el, 0, 1);
    expect(el.shadowRoot!.querySelector(`${S.fillHandle}`)).toBeNull();
    const plain = document.createElement('cobalt-grid') as CobaltGridElement<Row>;
    document.body.appendChild(plain);
    plain.columns = [{ key: 'a', title: 'A' }];
    plain.rows = [{ id: 1, a: 'x' }];
    click(plain, 0, 0);
    expect(plain.shadowRoot!.querySelector(`${S.fillHandle}`)).toBeNull();
  });

  it('continues a series with Ctrl+D', () => {
    const el = mount();
    click(el, 0, 0);
    select(el, 0, 0, 2, 0);
    press(el, 'd', { ctrlKey: true });
    expect([value(el, 'b', 'name'), value(el, 'c', 'name')]).toEqual(['Ann', 'Ann']);
  });
});

describe('row selection', () => {
  const ticks = (el: CobaltGridElement) => qa(el, `${S.body} ${S.row} ${S.rowSelect} input`) as HTMLInputElement[];

  it('draws no checkboxes unless asked', () => {
    expect(mount().shadowRoot!.querySelector(`${S.rowSelect}`)).toBeNull();
  });

  it('selects with checkboxes, the header box and Space, and reports it', () => {
    const el = mount(['row-selection']);
    const seen: string[][] = [];
    el.addEventListener('cobalt-row-selection-change', (e) => seen.push((e as CustomEvent).detail.selectedRowIds));
    ticks(el)[1].click();
    expect([...el.selectedRowIds]).toEqual(['b']);
    expect(seen.at(-1)).toEqual(['b']);
    expect(cell(el, 1, 0).closest(`${S.row}`)!.getAttribute('aria-selected')).toBe('true');
    expect(ticks(el)[1].checked).toBe(true);
    const head = q(el, `${S.headerRow} ${S.headerRowSelect} input`) as HTMLInputElement;
    expect(head.indeterminate).toBe(true);
    head.checked = true;
    head.dispatchEvent(new Event('change'));
    expect(el.selectedRowIds.size).toBe(4);
    expect((q(el, `${S.headerRow} ${S.headerRowSelect} input`) as HTMLInputElement).checked).toBe(true);
    head.checked = false;
    head.dispatchEvent(new Event('change'));
    expect(el.selectedRowIds.size).toBe(0);

    click(el, 2, 0);
    press(el, ' ');
    expect([...el.selectedRowIds]).toEqual(['c']);
    press(el, 'ArrowDown');
    press(el, ' ');
    expect(el.selectedRowIds.size).toBe(2);
    expect(q(el, '.status').textContent).toContain('Selected: 2');
  });

  it('takes a range with Shift', () => {
    const el = mount(['row-selection']);
    ticks(el)[0].click();
    ticks(el)[2].dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }));
    expect([...el.selectedRowIds].sort()).toEqual(['a', 'b', 'c']);
  });

  it('is set from code', () => {
    const el = mount(['row-selection']);
    el.selectedRowIds = ['a', 'd'];
    expect(ticks(el).map((b) => b.checked)).toEqual([true, false, false, true]);
  });

  it('leaves the space to an editable boolean cell', () => {
    const el = mount(['row-selection']);
    el.columns = [{ key: 'ok', title: 'OK', dataType: 'boolean', editable: true }];
    el.rows = [{ id: 1, ok: false }];
    click(el, 0, 0);
    press(el, ' ');
    expect(el.selectedRowIds.size).toBe(0);
    expect((el.gridEngine.getRowById(1)!.data as Row).ok).toBe(true);
  });

  it('shifts the columns right and removes the column when the attribute goes', () => {
    const el = mount(['row-selection']);
    expect(q(el, `${S.row}`).firstElementChild!.matches(S.rowSelect)).toBe(true);
    el.removeAttribute('row-selection');
    expect(el.shadowRoot!.querySelector(`${S.rowSelect}`)).toBeNull();
  });
});

describe('context menu', () => {
  const menuLabels = (el: CobaltGridElement) => qa(el, '.popover .mi').map((b) => b.querySelector('span:nth-child(2)')!.textContent);

  it('is off by default', () => {
    const el = mount();
    const ev = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    cell(el, 0, 0).dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(false);
  });

  it('opens on right click with the default entries', async () => {
    await extrasPart.load();
    const el = mount(['context-menu']);
    cell(el, 1, 0).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 10, clientY: 10 }));
    await vi.waitFor(() => expect(q(el, '.popover')).not.toBeNull());
    expect(menuLabels(el)).toEqual([
      'Copy',
      'Copy with headers',
      'Cut',
      'Paste',
      'Clear cells',
      'Insert row above',
      'Insert row below',
      'Delete rows',
      'Export XLSX',
      'Export CSV',
    ]);
    // The right-clicked cell is selected
    expect(el.gridEngine.getState().activeCell).toMatchObject({ rowIndex: 1, colIndex: 0 });
  });

  it('lists the swipe actions of the row, and choosing one runs the action and fires cobalt-swipe-action', async () => {
    await extrasPart.load();
    const el = mount(['context-menu']);
    const onAction = vi.fn();
    el.swipeActions = {
      left: [{ key: 'del', label: 'Delete it', tone: 'danger', onAction }, { key: 'no', label: 'Hidden', visible: () => false }],
      right: [{ key: 'star', label: 'Star it' }],
    };
    const seen: unknown[] = [];
    el.addEventListener('cobalt-swipe-action', (e) => seen.push((e as CustomEvent).detail));
    click(el, 1, 0);
    press(el, 'F10', { shiftKey: true });
    await vi.waitFor(() => expect(q(el, '.popover')).not.toBeNull());
    expect(menuLabels(el)).toEqual(expect.arrayContaining(['Delete it', 'Star it']));
    expect(menuLabels(el)).not.toContain('Hidden');
    expect(qa(el, '.popover .mgrp').map((g) => g.textContent)).toContain('Row actions');
    const del = qa(el, '.popover .mi').find((b) => b.textContent!.includes('Delete it'))!;
    expect(del.classList.contains('danger')).toBe(true);
    del.click();
    expect(onAction).toHaveBeenCalledTimes(1);
    expect(onAction.mock.calls[0]![0]).toMatchObject({ rowIndex: 1, row: { id: 'b' } });
    expect(seen).toEqual([{ key: 'del', rowId: 'b', row: expect.objectContaining({ id: 'b' }), rowIndex: 1 }]);
  });

  it('has no swipe entries without swipeActions', async () => {
    await extrasPart.load();
    const el = mount(['context-menu']);
    click(el, 1, 0);
    press(el, 'ContextMenu');
    await vi.waitFor(() => expect(q(el, '.popover')).not.toBeNull());
    expect(qa(el, '.popover .mgrp')).toHaveLength(0);
  });

  it('inserts and deletes rows, and undoes them', async () => {
    await extrasPart.load();
    const el = mount(['context-menu']);
    click(el, 1, 0);
    press(el, 'F10', { shiftKey: true });
    await vi.waitFor(() => expect(q(el, '.popover')).not.toBeNull());
    qa(el, '.popover .mi').find((b) => b.textContent!.includes('Insert row above'))!.click();
    expect(el.gridEngine.getState().rawRows).toHaveLength(5);
    expect(el.gridEngine.getState().rawRows[1].id).not.toBe('b');
    el.undo();
    expect(el.gridEngine.getState().rawRows).toHaveLength(4);
    press(el, 'ContextMenu');
    await vi.waitFor(() => expect(q(el, '.popover')).not.toBeNull());
    qa(el, '.popover .mi').find((b) => b.textContent!.includes('Delete rows'))!.click();
    expect(el.gridEngine.getRowById('b')).toBeUndefined();
  });

  it('clears the selection from the menu', async () => {
    await extrasPart.load();
    const el = mount(['context-menu']);
    click(el, 0, 0);
    press(el, 'ContextMenu');
    await vi.waitFor(() => expect(q(el, '.popover')).not.toBeNull());
    qa(el, '.popover .mi').find((b) => b.textContent!.includes('Clear cells'))!.click();
    expect(value(el, 'a', 'name')).toBeNull();
  });

  it('is replaced by contextMenuItems, which also turns it on', async () => {
    await extrasPart.load();
    const el = mount();
    const calls: unknown[] = [];
    el.contextMenuItems = (params, defaults) => {
      calls.push([params.rowIndex, params.colIndex, params.column?.key, defaults.length]);
      return [{ label: 'Mine', onSelect: () => calls.push('picked') }, { kind: 'separator' }, { label: 'Group', items: [{ label: 'Inner' }] }];
    };
    cell(el, 2, 1).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    await vi.waitFor(() => expect(q(el, '.popover')).not.toBeNull());
    expect(calls[0]).toEqual([2, 1, 'qty', 12]);
    expect(menuLabels(el)).toEqual(['Mine', 'Inner']);
    qa(el, '.popover .mi')[0].click();
    expect(calls.at(-1)).toBe('picked');
    expect(q(el, '.popover')).toBeNull();
  });
});

describe('change sources', () => {
  const sources = (el: CobaltGridElement<Row>) => {
    const seen: string[] = [];
    el.addEventListener('cobalt-cells-changed', (e) => seen.push((e as CustomEvent).detail.source));
    return seen;
  };

  it('reports cut as cut, and Delete as clear', () => {
    const el = mount();
    const seen = sources(el);
    click(el, 1, 0);
    copyEvent(el, 'cut');
    click(el, 2, 0);
    press(el, 'Delete');
    expect(seen).toEqual(['cut', 'clear']);
  });

  it('reports a formula bar edit as formulaBar', async () => {
    await extrasPart.load();
    const el = mount(['formula-bar']);
    await vi.waitFor(() => expect(q(el, '.fbar')).not.toBeNull());
    const seen = sources(el);
    click(el, 0, 2);
    const input = q(el, '.fbar input') as HTMLInputElement;
    input.value = '50%';
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    expect(seen).toEqual(['formulaBar']);
  });
});

describe('formula bar', () => {
  it('shows the address and the raw value, and commits on Enter', async () => {
    await extrasPart.load();
    const el = mount(['formula-bar']);
    await vi.waitFor(() => expect(q(el, '.fbar')).not.toBeNull());
    click(el, 0, 2);
    const input = q(el, '.fbar input') as HTMLInputElement;
    expect(q(el, '.fbar .fa').textContent).toBe('C1');
    expect(input.value).toBe('10%');
    input.value = '50%';
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    expect(value(el, 'a', 'rate')).toBe(0.5);
    el.undo();
    expect(value(el, 'a', 'rate')).toBe(0.1);
  });

  it('ignores a read-only cell, and Escape puts the cell value back', async () => {
    await extrasPart.load();
    const el = mount(['formula-bar']);
    await vi.waitFor(() => expect(q(el, '.fbar')).not.toBeNull());
    click(el, 0, 3);
    const input = q(el, '.fbar input') as HTMLInputElement;
    input.value = '99';
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    expect(value(el, 'a', 'locked')).toBe(5);
    input.value = 'junk';
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    expect(input.value).toBe('5');
  });

  it('goes away with the attribute', async () => {
    await extrasPart.load();
    const el = mount(['formula-bar']);
    await vi.waitFor(() => expect(q(el, '.fbar')).not.toBeNull());
    el.removeAttribute('formula-bar');
    expect(q(el, '.fbar').hidden).toBe(true);
  });
});

describe('export menu and status bar', () => {
  it('replaces the three buttons with a menu', async () => {
    await extrasPart.load();
    const el = mount(['export-menu']);
    const labels = qa(el, '.toolbar button').map((b) => b.textContent);
    expect(labels).toEqual(['Clear filters', 'Columns', 'CSV', 'XLSX', 'PDF', 'Export']);
    expect(qa(el, '.toolbar button').filter((b) => b.hidden && b.textContent !== 'Clear filters').map((b) => b.textContent)).toEqual(['CSV', 'XLSX', 'PDF']);
    (qa(el, '.toolbar button').at(-1) as HTMLElement).click();
    await vi.waitFor(() => expect(q(el, '.popover')).not.toBeNull());
    expect(qa(el, '.popover .mi').map((b) => b.querySelector('span:nth-child(2)')!.textContent)).toEqual([
      'XLSX',
      'CSV',
      'JSON',
      'PDF',
      'Copy as Markdown table',
    ]);
  });

  it('exports JSON and copies Markdown', async () => {
    await extrasPart.load();
    const el = mount(['export-menu']);
    const seen: unknown[] = [];
    el.addEventListener('cobalt-export', (e) => seen.push((e as CustomEvent).detail));
    const written: string[] = [];
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (t: string) => void written.push(t) } });
    (qa(el, '.toolbar button').at(-1) as HTMLElement).click();
    await vi.waitFor(() => expect(q(el, '.popover')).not.toBeNull());
    qa(el, '.popover .mi')[2].click();
    expect(seen[0]).toMatchObject({ format: 'json' });
    (qa(el, '.toolbar button').at(-1) as HTMLElement).click();
    await vi.waitFor(() => expect(q(el, '.popover')).not.toBeNull());
    qa(el, '.popover .mi')[4].click();
    await vi.waitFor(() => expect(written).toHaveLength(1));
    expect(written[0]).toContain('| Name |');
  });

  it('shows min and max of a number selection', () => {
    const el = mount();
    select(el, 0, 1, 3, 1);
    expect(q(el, '.status').textContent).toContain('Min: 1');
    expect(q(el, '.status').textContent).toContain('Max: 4');
  });
});

describe('percent filters', () => {
  const rate = columns[2];
  it('store a ratio, as the React grid does', () => {
    expect(parseFloatingFilter('>10', rate)).toMatchObject({ operator: 'gt', value: 0.1 });
    expect(parseFloatingFilter('>=12.5%', rate)).toMatchObject({ operator: 'gte', value: 0.125 });
    expect(parseFloatingFilter('10..20', rate)).toMatchObject({ operator: 'between', value: 0.1, valueTo: 0.2 });
    expect(parseFloatingFilter('0.5', rate)).toMatchObject({ operator: 'equals', value: 0.5 });
    expect(parseFloatingFilter('5%', rate)).toMatchObject({ operator: 'equals', value: 0.05 });
    expect(parseFloatingFilter('abc', rate)).toMatchObject({ operator: 'contains', value: 'abc' });
  });

  it('show as a percentage again', () => {
    expect(filterToText({ colKey: 'rate', operator: 'gt', value: 0.125 }, rate)).toBe('>12.5');
    expect(filterToText({ colKey: 'rate', operator: 'between', value: 0.1, valueTo: 0.2 }, rate)).toBe('10..20');
    expect(filterToText({ colKey: 'qty', operator: 'gt', value: 5 }, columns[1])).toBe('>5');
  });

  it('filter rows from the floating filter', () => {
    const el = mount(['floating-filters']);
    // Name, Qty, then Rate
    const input = qa(el, `${S.filterRow} ${S.filterCell} input`)[2] as HTMLInputElement;
    input.value = '>25';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    expect(el.gridEngine.getState().visibleRows.map((r) => r.id)).toEqual(['c', 'd']);
  });

  it('filter rows from the column menu', async () => {
    const el = mount();
    el.openColumnMenu('rate');
    const box = qa(el, '.popover .fp input[type=text]').find((i) => (i as HTMLInputElement).placeholder === 'Filter') as HTMLInputElement | undefined;
    const select = q(el, '.popover .fp select') as HTMLSelectElement;
    select.value = 'gt';
    select.dispatchEvent(new Event('change'));
    const first = qa(el, '.popover .fp input').find((i) => (i as HTMLInputElement).placeholder === 'Filter') as HTMLInputElement;
    expect(box ?? first).toBeTruthy();
    first.value = '25%';
    first.dispatchEvent(new Event('input'));
    expect(el.gridEngine.getState().filters[0]).toMatchObject({ operator: 'gt', value: 0.25 });
  });
});

describe('history after a parent key swap', () => {
  it('redo puts a child back under the new parent key held in its data', () => {
    defineCobaltGridElement();
    const el = document.createElement('cobalt-grid') as CobaltGridElement;
    document.body.appendChild(el);
    el.columns = [{ key: 'name', title: 'Name', editable: true }];
    el.rows = [];
    expect(el.canUndo).toBe(false);
    el.gridEngine.setTreeData({ enabled: true, parentIdField: 'parent' });
    el.gridEngine.insertRows(
      [
        { row: { id: 'p', kind: 'data', data: { name: 'P', parent: null } }, index: 0 },
        { row: { id: 'c', kind: 'data', data: { name: 'C', parent: 'p' } }, index: 1 },
      ],
      'ui'
    );
    el.gridEngine.replaceRowId('p', 'srv');
    el.undo();
    expect(el.gridEngine.getRowById('c')).toBeUndefined();
    el.redo();
    expect((el.gridEngine.getRowById('c')?.data as Row).parent).toBe('srv');
  });
});

describe('element undo listeners', () => {
  it('hear an undo only after it is applied', () => {
    const el = mount();
    click(el, 0, 1);
    paste(el, '10');
    const history = (el as unknown as { edit: { history: { onUndo: (fn: () => void) => void } } }).edit.history;
    let seen: unknown;
    history.onUndo(() => (seen = value(el, 'a', 'qty')));
    el.undo();
    expect(seen).toBe(1);
  });
});

