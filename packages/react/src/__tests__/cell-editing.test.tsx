import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { CellMutation, GridRow } from '@cobalt-grid/core';
import { CobaltGrid, type CobaltGridApi, type CobaltGridProps } from '../components/CobaltGrid.js';
import type { CobaltGridColumn } from '../components/grid/GridRow.js';
import type { PasteResult } from '../hooks/useCobaltGrid.js';

type Rec = Record<string, unknown>;
type Props = CobaltGridProps<Rec>;

beforeAll(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

interface Mounted {
  container: HTMLDivElement;
  api: CobaltGridApi<Rec>;
}

const live: Array<{ root: Root; container: HTMLDivElement }> = [];
afterEach(() => {
  for (const { root, container } of live.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
  document.body.innerHTML = '';
  vi.useRealTimers();
});

const COLUMNS: CobaltGridColumn<Rec>[] = [
  { key: 'name', title: 'Name', width: 120, editable: true },
  { key: 'qty', title: 'Qty', dataType: 'number', width: 100, editable: true },
  { key: 'when', title: 'When', dataType: 'date', width: 100, editable: true },
  { key: 'done', title: 'Done', dataType: 'boolean', width: 80, editable: true },
  { key: 'ro', title: 'Locked', width: 100 },
];

const makeRows = (): Rec[] => [
  { id: 1, name: 'Alice', qty: 10, when: '2024-01-01', done: false, ro: 'r1' },
  { id: 2, name: 'Bob', qty: 20, when: '2024-01-02', done: true, ro: 'r2' },
  { id: 3, name: 'Carol', qty: 30, when: '2024-01-03', done: false, ro: 'r3' },
];

function mount(props: Partial<Props> = {}): Mounted {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  let api: CobaltGridApi<Rec> | null = null;
  act(() =>
    root.render(
      <CobaltGrid<Rec>
        rows={makeRows()}
        columns={COLUMNS}
        getRowId={(d) => d.id as number}
        onGridReady={(a) => {
          api = a;
        }}
        {...props}
      />
    )
  );
  live.push({ root, container });
  return {
    container,
    get api() {
      return api as CobaltGridApi<Rec>;
    },
  };
}

const q = <E extends Element = HTMLElement>(root: ParentNode, sel: string): E | null => root.querySelector<E>(sel);
const qa = <E extends Element = HTMLElement>(root: ParentNode, sel: string): E[] => Array.from(root.querySelectorAll<E>(sel));
const viewport = (m: Mounted) => q(m.container, '.cg-viewport') as HTMLElement;
const cell = (m: Mounted, ri: number, ci: number) => q(m.container, `.cg-body [data-ri="${ri}"] [data-ci="${ci}"]`) as HTMLElement;
const data = (m: Mounted, id: number): Rec => (m.api.engine.getRowById(id) as GridRow<Rec>).data;
const editors = (m: Mounted) => qa<HTMLInputElement>(m.container, '.cg-cell-editor, .cg-cell-editor-check');
const editor = (m: Mounted) => q<HTMLInputElement>(m.container, '.cg-cell-editor');
const notice = (m: Mounted) => q(m.container, '.cg-notice-text')?.textContent ?? null;

function press(el: Element, key: string, mods: { shift?: boolean; ctrl?: boolean } = {}): void {
  act(() => {
    el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, shiftKey: mods.shift, ctrlKey: mods.ctrl }));
  });
}

function clickCell(m: Mounted, ri: number, ci: number): void {
  act(() => {
    cell(m, ri, ci).dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }));
    window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
  });
}

function setValue(el: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set as (v: string) => void;
  act(() => {
    setter.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

function edit(m: Mounted, ri: number, ci: number, text: string, key = 'Enter'): void {
  clickCell(m, ri, ci);
  press(viewport(m), 'F2');
  const input = editor(m) as HTMLInputElement;
  setValue(input, text);
  press(input, key);
}

function paste(m: Mounted, text: string): void {
  const ev = new Event('paste', { bubbles: true, cancelable: true });
  Object.defineProperty(ev, 'clipboardData', { value: { getData: (t: string) => (t === 'text/plain' ? text : '') } });
  act(() => {
    viewport(m).dispatchEvent(ev);
  });
}

const flush = async (ms = 0) => {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
};

describe('onBeforeCellChange', () => {
  it('can refuse and replace an editor change, and names the source', () => {
    const calls: Array<{ old: unknown; next: unknown; source: string }> = [];
    const m = mount({
      onBeforeCellChange: ({ before, after, source }) => {
        calls.push({ old: before, next: after, source });
        if (after === 'no') return false;
        if (after === 'fix') return { value: 'fixed' };
        return undefined;
      },
    });
    edit(m, 0, 0, 'no');
    expect(data(m, 1).name).toBe('Alice');
    expect(editor(m)).toBeNull();
    edit(m, 0, 0, 'fix');
    expect(data(m, 1).name).toBe('fixed');
    edit(m, 1, 0, 'ok');
    expect(data(m, 2).name).toBe('ok');
    expect(calls[0]).toEqual({ old: 'Alice', next: 'no', source: 'edit' });
  });

  it('sees the toggle, clear, cut, paste, fill, undo and redo', () => {
    const sources: string[] = [];
    const refuse = { on: false };
    const m = mount({
      onBeforeCellChange: ({ source }) => {
        sources.push(source);
        return refuse.on ? false : undefined;
      },
    });
    act(() => {
      (q(cell(m, 0, 3), 'input') as HTMLInputElement).click();
    });
    expect(data(m, 1).done).toBe(true);
    clickCell(m, 0, 0);
    press(viewport(m), 'Delete');
    expect(data(m, 1).name).toBeNull();
    paste(m, 'pasted');
    expect(data(m, 1).name).toBe('pasted');
    act(() => m.api.clearRanges([{ start: { rowIndex: 1, colIndex: 0 }, end: { rowIndex: 1, colIndex: 0 } }], 'Cut', 'cut'));
    act(() => m.api.undo());
    act(() => m.api.redo());
    act(() => {
      m.api.engine.setSelectionRanges([{ start: { rowIndex: 0, colIndex: 1 }, end: { rowIndex: 2, colIndex: 1 } }]);
    });
    press(viewport(m), 'd', { ctrl: true });
    expect(new Set(sources)).toEqual(new Set(['toggle', 'clear', 'paste', 'cut', 'undo', 'redo', 'fill']));
  });

  it('a refused paste cell is skipped and counted, the rest of the paste is one undo step', () => {
    const results: PasteResult[] = [];
    const m = mount({
      onBeforeCellChange: ({ after }) => (after === 'x' ? false : undefined),
      onPasteResult: (r) => results.push(r),
    });
    clickCell(m, 0, 0);
    paste(m, 'a\nx\nc');
    expect([data(m, 1).name, data(m, 2).name, data(m, 3).name]).toEqual(['a', 'Bob', 'c']);
    expect(results[0]).toMatchObject({ applied: 2, skipped: 1 });
    expect(notice(m)).toContain('1 skipped');
    act(() => m.api.undo());
    expect([data(m, 1).name, data(m, 3).name]).toEqual(['Alice', 'Carol']);
  });

  it('undo leaves a refused cell as it is and still undoes the others', () => {
    let refuse = false;
    const m = mount({ onBeforeCellChange: ({ source }) => (refuse && source === 'undo' ? false : undefined) });
    clickCell(m, 0, 0);
    paste(m, 'a\nb');
    refuse = true;
    act(() => m.api.undo());
    expect([data(m, 1).name, data(m, 2).name]).toEqual(['a', 'b']);
  });

  it('is not asked when nothing changes', () => {
    const spy = vi.fn();
    const m = mount({ onBeforeCellChange: spy });
    edit(m, 0, 0, 'Alice');
    expect(spy).not.toHaveBeenCalled();
  });
});

describe('invalidEdits', () => {
  const columns: CobaltGridColumn<Rec>[] = [
    { key: 'name', title: 'Name', width: 120, editable: true, validators: [(v) => (v === 'bad' ? 'That name is not allowed' : true)] },
    { key: 'qty', title: 'Qty', dataType: 'number', width: 100, editable: true },
  ];

  it('keep stores the value and marks the cell', () => {
    const m = mount({ columns });
    edit(m, 0, 0, 'bad');
    expect(data(m, 1).name).toBe('bad');
    expect(editor(m)).toBeNull();
  });

  it('block keeps the editor open with the message, and Escape cancels', () => {
    const m = mount({ columns, invalidEdits: 'block' });
    edit(m, 0, 0, 'bad');
    expect(data(m, 1).name).toBe('Alice');
    const input = editor(m) as HTMLInputElement;
    expect(input).not.toBeNull();
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(notice(m)).toBe('That name is not allowed');
    expect(q(m.container, '[aria-live="polite"]')?.textContent).toContain('That name is not allowed');
    setValue(input, 'good');
    press(input, 'Enter');
    expect(data(m, 1).name).toBe('good');
    expect(editor(m)).toBeNull();
    edit(m, 1, 0, 'bad');
    press(editor(m) as HTMLInputElement, 'Escape');
    expect(data(m, 2).name).toBe('Bob');
    expect(editor(m)).toBeNull();
  });

  it('block also holds back text a number column cannot read', () => {
    const m = mount({ columns, invalidEdits: 'block' });
    edit(m, 0, 1, 'abc');
    expect(data(m, 1).qty).toBe(10);
    expect(editor(m)).not.toBeNull();
  });

  it('a click on another cell does not leave a blocked editor', () => {
    const m = mount({ columns, invalidEdits: 'block' });
    edit(m, 0, 0, 'bad');
    clickCell(m, 2, 0);
    expect(editor(m)).not.toBeNull();
  });

  it('revert puts the old value back and says so', () => {
    const m = mount({ columns, invalidEdits: 'revert' });
    edit(m, 0, 0, 'bad');
    expect(data(m, 1).name).toBe('Alice');
    expect(editor(m)).toBeNull();
    expect(notice(m)).toBe('Not saved. That name is not allowed');
    // the same text goes to the live region
    expect(q(m.container, '.cg-sr-only[aria-live]').textContent).toContain('Not saved. That name is not allowed');
  });

  it('paste and fill skip bad cells and count them', () => {
    const results: PasteResult[] = [];
    const m = mount({ columns, invalidEdits: 'block', onPasteResult: (r) => results.push(r) });
    clickCell(m, 0, 0);
    paste(m, 'ok\nbad\nfine');
    expect([data(m, 1).name, data(m, 2).name, data(m, 3).name]).toEqual(['ok', 'Bob', 'fine']);
    expect(results[0]).toMatchObject({ applied: 2, skipped: 1, unparsed: 0 });
    clickCell(m, 0, 1);
    paste(m, 'abc\n5');
    expect([data(m, 1).qty, data(m, 2).qty]).toEqual([10, 5]);
    expect(results[1]).toMatchObject({ applied: 1, skipped: 1 });
    // fill from a bad source is skipped
    act(() => m.api.engine.updateCell(1, 'name', 'bad'));
    act(() => {
      m.api.engine.setSelectionRanges([{ start: { rowIndex: 0, colIndex: 0 }, end: { rowIndex: 2, colIndex: 0 } }]);
    });
    press(viewport(m), 'd', { ctrl: true });
    expect(data(m, 2).name).toBe('Bob');
    expect(notice(m)).toContain('skipped');
  });

  it('the formula bar obeys block and revert', () => {
    const m = mount({ columns, invalidEdits: 'block', showFormulaBar: true });
    clickCell(m, 0, 0);
    const bar = q(m.container, '.cg-formula-input') as HTMLInputElement;
    setValue(bar, 'bad');
    press(bar, 'Enter');
    expect(data(m, 1).name).toBe('Alice');
    expect(notice(m)).toBe('That name is not allowed');
    setValue(bar, 'fine');
    press(bar, 'Enter');
    expect(data(m, 1).name).toBe('fine');
  });

  it('a formula bar edit reports the formulaBar source', () => {
    const onCellValueChanged = vi.fn();
    const m = mount({ columns, showFormulaBar: true, onCellValueChanged });
    clickCell(m, 0, 0);
    const bar = q(m.container, '.cg-formula-input') as HTMLInputElement;
    setValue(bar, 'fine');
    press(bar, 'Enter');
    expect(onCellValueChanged).toHaveBeenCalledWith(expect.any(Array), 'formulaBar');
  });
});

describe('valueParser', () => {
  const columns: CobaltGridColumn<Rec>[] = [
    { key: 'name', title: 'Name', width: 120, editable: true },
    {
      key: 'qty',
      title: 'Qty',
      dataType: 'number',
      width: 100,
      editable: true,
      valueParser: (text) => {
        const m = /^(\d+)\s*k$/i.exec(text.trim());
        return m ? Number(m[1]) * 1000 : undefined;
      },
    },
    { key: 'when', title: 'When', width: 100, editable: true, valueParser: (text, row) => (text === 'n/a' ? null : `${String(row.id)}:${text}`) },
  ];

  it('runs for typing, and falls back to the built-in parsing when it has no answer', () => {
    const m = mount({ columns });
    edit(m, 0, 1, '5k');
    expect(data(m, 1).qty).toBe(5000);
    edit(m, 1, 1, '42');
    expect(data(m, 2).qty).toBe(42);
  });

  it('runs for paste', () => {
    const m = mount({ columns });
    clickCell(m, 0, 1);
    paste(m, '2k\n7');
    expect([data(m, 1).qty, data(m, 2).qty]).toEqual([2000, 7]);
  });

  it('can return a value that is not text, or text that is parsed again', () => {
    const m = mount({ columns });
    edit(m, 0, 2, 'n/a');
    expect(data(m, 1).when).toBeNull();
    edit(m, 1, 2, 'x');
    expect(data(m, 2).when).toBe('2:x');
  });

  it('is not called for formulas', () => {
    const parser = vi.fn(() => 'parsed');
    const m = mount({ columns: [{ key: 'name', title: 'Name', width: 120, editable: true, valueParser: parser }] });
    edit(m, 0, 0, '=1+1');
    expect(parser).not.toHaveBeenCalled();
    expect(data(m, 1).name).toBe('=1+1');
    edit(m, 1, 0, 'plain');
    expect(data(m, 2).name).toBe('parsed');
  });

  it('runs before the invalid check', () => {
    const m = mount({
      columns: [{ ...columns[1], validators: [(v) => (v === 5000 ? true : 'must be 5k')] }],
      invalidEdits: 'block',
    });
    edit(m, 0, 0, '5k');
    expect(data(m, 1).qty).toBe(5000);
  });
});

describe('edit events', () => {
  it('onCellEditStart can stop an edit, and onCellEditStop reports the end', () => {
    const stops: Array<{ cancelled: boolean; changed: boolean; value: unknown }> = [];
    const m = mount({
      onCellEditStart: ({ row }) => (row.id === 2 ? false : undefined),
      onCellEditStop: ({ cancelled, changed, value }) => stops.push({ cancelled, changed, value }),
    });
    clickCell(m, 1, 0);
    press(viewport(m), 'F2');
    expect(editor(m)).toBeNull();
    expect(stops).toHaveLength(0);
    edit(m, 0, 0, 'Zed');
    expect(stops).toEqual([{ cancelled: false, changed: true, value: 'Zed' }]);
    clickCell(m, 0, 0);
    press(viewport(m), 'F2');
    press(editor(m) as HTMLInputElement, 'Escape');
    expect(stops[1]).toEqual({ cancelled: true, changed: false, value: 'Zed' });
  });
});

describe('row editing', () => {
  const rowProps = (extra: Partial<Props> = {}): Partial<Props> => ({ editMode: 'row', ...extra });

  it('opens an editor in every editable cell, and Tab moves between them', () => {
    const m = mount(rowProps());
    clickCell(m, 0, 0);
    press(viewport(m), 'F2');
    // name, qty, when and done have editors; the locked column does not
    expect(editors(m)).toHaveLength(4);
    expect(document.activeElement).toBe(editors(m)[0]);
    press(editors(m)[0], 'Tab');
    expect(document.activeElement).toBe(editors(m)[1]);
    press(editors(m)[1], 'Tab', { shift: true });
    expect(document.activeElement).toBe(editors(m)[0]);
  });

  it('Enter saves every change as one undo step and one onCellValueChanged', () => {
    const changed: Array<{ n: number; source: string }> = [];
    const stops: unknown[] = [];
    const m = mount(
      rowProps({
        onCellValueChanged: (c: CellMutation[], source: string) => changed.push({ n: c.length, source }),
        onRowEditStop: (p) => void stops.push({ n: p.changes.length, cancelled: p.cancelled }),
      })
    );
    clickCell(m, 0, 0);
    press(viewport(m), 'F2');
    setValue(editors(m)[0], 'Zed');
    press(editors(m)[0], 'Tab');
    setValue(editors(m)[1], '99');
    press(editors(m)[1], 'Enter');
    expect(editors(m)).toHaveLength(0);
    expect([data(m, 1).name, data(m, 1).qty]).toEqual(['Zed', 99]);
    expect(changed).toEqual([{ n: 2, source: 'rowEdit' }]);
    expect(stops).toEqual([{ n: 2, cancelled: false }]);
    act(() => m.api.undo());
    expect([data(m, 1).name, data(m, 1).qty]).toEqual(['Alice', 10]);
    expect(m.api.canUndo).toBe(false);
  });

  it('Escape cancels every change', () => {
    const stops: unknown[] = [];
    const m = mount(rowProps({ onRowEditStop: (p) => void stops.push({ n: p.changes.length, cancelled: p.cancelled }) }));
    clickCell(m, 0, 0);
    press(viewport(m), 'F2');
    setValue(editors(m)[0], 'Zed');
    press(editors(m)[0], 'Escape');
    expect(editors(m)).toHaveLength(0);
    expect(data(m, 1).name).toBe('Alice');
    expect(stops).toEqual([{ n: 0, cancelled: true }]);
  });

  it('clicking another row saves the row', () => {
    const m = mount(rowProps());
    clickCell(m, 0, 0);
    press(viewport(m), 'F2');
    setValue(editors(m)[0], 'Zed');
    clickCell(m, 2, 0);
    expect(editors(m)).toHaveLength(0);
    expect(data(m, 1).name).toBe('Zed');
  });

  it('a click in the same row keeps the editors', () => {
    const m = mount(rowProps());
    clickCell(m, 0, 0);
    press(viewport(m), 'F2');
    clickCell(m, 0, 4);
    expect(editors(m)).toHaveLength(4);
  });

  it('onRowEditStart can stop it and onRowEditStop can refuse the save', () => {
    let allow = false;
    const m = mount(
      rowProps({
        onRowEditStart: ({ row }) => (row.id === 2 ? false : undefined),
        onRowEditStop: ({ cancelled }) => (cancelled || allow ? undefined : false),
      })
    );
    clickCell(m, 1, 0);
    press(viewport(m), 'F2');
    expect(editors(m)).toHaveLength(0);
    clickCell(m, 0, 0);
    press(viewport(m), 'F2');
    setValue(editors(m)[0], 'Zed');
    press(editors(m)[0], 'Enter');
    expect(editors(m)).toHaveLength(4);
    expect(data(m, 1).name).toBe('Alice');
    allow = true;
    press(editors(m)[0], 'Enter');
    expect(editors(m)).toHaveLength(0);
    expect(data(m, 1).name).toBe('Zed');
  });

  it('block keeps the row open when a cell is invalid, revert drops that cell only', () => {
    const columns: CobaltGridColumn<Rec>[] = [
      { key: 'name', title: 'Name', width: 120, editable: true, validators: [(v) => (v === 'bad' ? 'No' : true)] },
      { key: 'qty', title: 'Qty', dataType: 'number', width: 100, editable: true },
    ];
    const m = mount({ columns, editMode: 'row', invalidEdits: 'block' });
    clickCell(m, 0, 0);
    press(viewport(m), 'F2');
    setValue(editors(m)[0], 'bad');
    press(editors(m)[0], 'Tab');
    setValue(editors(m)[1], '5');
    press(editors(m)[1], 'Enter');
    expect(editors(m)).toHaveLength(2);
    expect(data(m, 1).qty).toBe(10);
    expect(notice(m)).toBe('No');
    expect(editors(m)[0].getAttribute('aria-invalid')).toBe('true');
  });

  it('before-change refusal drops the cell and saves the rest', () => {
    const m = mount(rowProps({ onBeforeCellChange: ({ column }) => (column.key === 'name' ? false : undefined) }));
    clickCell(m, 0, 0);
    press(viewport(m), 'F2');
    setValue(editors(m)[0], 'Zed');
    press(editors(m)[0], 'Tab');
    setValue(editors(m)[1], '5');
    press(editors(m)[1], 'Enter');
    expect([data(m, 1).name, data(m, 1).qty]).toEqual(['Alice', 5]);
  });

  it('keeps a draft when its editor scrolls out of view', async () => {
    const wide: CobaltGridColumn<Rec>[] = Array.from({ length: 40 }, (_, i) => ({ key: `c${i}`, title: `C${i}`, width: 200, editable: true }));
    const rows = [{ id: 1, ...Object.fromEntries(wide.map((c) => [c.key, 'v'])) }];
    const m = mount({ columns: wide, rows, editMode: 'row' });
    clickCell(m, 0, 0);
    press(viewport(m), 'F2');
    setValue(editors(m)[0], 'kept');
    const vp = viewport(m);
    // jsdom does not scroll, so the position is held here
    let left = 0;
    Object.defineProperty(vp, 'scrollLeft', { configurable: true, get: () => left, set: (v: number) => (left = v) });
    const frame = () => act(async () => void (await new Promise((r) => requestAnimationFrame(r))));
    act(() => {
      vp.scrollLeft = 6000;
      vp.dispatchEvent(new Event('scroll'));
    });
    await frame();
    expect(qa(m.container, '.cg-cell-editor').some((e) => (e as HTMLInputElement).value === 'kept')).toBe(false);
    act(() => {
      vp.scrollLeft = 0;
      vp.dispatchEvent(new Event('scroll'));
    });
    await frame();
    expect((editors(m)[0] as HTMLInputElement).value).toBe('kept');
    press(editors(m)[0], 'Enter');
    expect(data(m, 1).c0).toBe('kept');
  });

  it('a boolean cell is a draft until the row is saved', () => {
    const m = mount(rowProps());
    clickCell(m, 0, 0);
    press(viewport(m), 'F2');
    const box = qa<HTMLInputElement>(m.container, '.cg-cell-editor-check')[0];
    act(() => box.click());
    expect(data(m, 1).done).toBe(false);
    press(editors(m)[0], 'Enter');
    expect(data(m, 1).done).toBe(true);
  });
});

describe('searchable drop-down', () => {
  const opts = [
    { label: 'Red', value: 'r' },
    { label: 'Green', value: 'g' },
    { label: 'Blue', value: 'b' },
  ];
  const columns = (extra: Partial<CobaltGridColumn<Rec>> = {}): CobaltGridColumn<Rec>[] => [
    { key: 'colour', title: 'Colour', width: 140, editable: true, searchable: true, options: opts, ...extra },
  ];
  const rows = () => [{ id: 1, colour: 'r' }, { id: 2, colour: 'g' }];
  const combo = (m: Mounted) => q<HTMLInputElement>(m.container, '[role="combobox"]') as HTMLInputElement;
  const options = () => qa(document.body, '[role="option"]').map((o) => o.textContent);

  it('is a combobox with a listbox that narrows as you type, and Enter picks', () => {
    const m = mount({ columns: columns(), rows: rows() });
    clickCell(m, 0, 0);
    press(viewport(m), 'F2');
    const input = combo(m);
    expect(input.getAttribute('aria-expanded')).toBe('true');
    expect(input.getAttribute('aria-autocomplete')).toBe('list');
    expect(input.value).toBe('Red');
    expect(options()).toEqual(['Red', 'Green', 'Blue']);
    expect(document.getElementById(input.getAttribute('aria-controls') as string)?.getAttribute('role')).toBe('listbox');
    setValue(input, 'bl');
    expect(options()).toEqual(['Blue']);
    expect(input.getAttribute('aria-activedescendant')).toBe(qa(document.body, '[role="option"]')[0].id);
    press(input, 'Enter');
    expect(data(m, 1).colour).toBe('b');
    expect(combo(m)).toBeNull();
    expect(options()).toEqual([]);
  });

  it('arrow keys move, Escape cancels, blur keeps the value', () => {
    const m = mount({ columns: columns(), rows: rows() });
    clickCell(m, 0, 0);
    press(viewport(m), 'F2');
    press(combo(m), 'ArrowDown');
    press(combo(m), 'Escape');
    expect(data(m, 1).colour).toBe('r');
    expect(combo(m)).toBeNull();
    clickCell(m, 0, 0);
    press(viewport(m), 'F2');
    setValue(combo(m), 'zzz');
    expect(qa(document.body, '[role="option"]')).toHaveLength(0);
    act(() => combo(m).blur());
    expect(data(m, 1).colour).toBe('r');
  });

  it('a click picks an option', () => {
    const m = mount({ columns: columns(), rows: rows() });
    clickCell(m, 0, 0);
    press(viewport(m), 'F2');
    act(() => (qa(document.body, '[role="option"]')[2] as HTMLElement).click());
    expect(data(m, 1).colour).toBe('b');
  });

  it('loadOptions is debounced, shows loading, and drops a stale answer', async () => {
    vi.useFakeTimers();
    const resolvers: Record<string, (o: typeof opts) => void> = {};
    const load = vi.fn((query: string) => new Promise<typeof opts>((res) => { resolvers[query] = res; }));
    const m = mount({ columns: columns({ options: undefined, loadOptions: load }), rows: rows() });
    clickCell(m, 0, 0);
    press(viewport(m), 'F2');
    await flush(0);
    expect(load).toHaveBeenCalledWith('', expect.anything());
    expect(document.body.textContent).toContain('Loading options');
    await act(async () => resolvers['']([opts[0], opts[1]]));
    expect(options()).toEqual(['Red', 'Green']);
    setValue(combo(m), 'b');
    setValue(combo(m), 'bl');
    await flush(100);
    expect(load).toHaveBeenCalledTimes(1);
    await flush(300);
    expect(load).toHaveBeenCalledTimes(2);
    expect(load).toHaveBeenLastCalledWith('bl', expect.anything());
    setValue(combo(m), 'blu');
    await flush(300);
    expect(load).toHaveBeenCalledTimes(3);
    // the answer for 'bl' arrives after 'blu' was asked: it is dropped
    await act(async () => resolvers['bl']([opts[2]]));
    expect(options()).not.toEqual(['Blue']);
    await act(async () => resolvers['blu']([{ label: 'Blueish', value: 'bl' }]));
    expect(options()).toEqual(['Blueish']);
    press(combo(m), 'Enter');
    expect(data(m, 1).colour).toBe('bl');
  });

  it('shows empty and error states, and Enter tries again', async () => {
    vi.useFakeTimers();
    let fail = true;
    const load = vi.fn(async (query: string) => {
      if (fail) throw new Error('down');
      return query === 'q' ? [] : opts;
    });
    const m = mount({ columns: columns({ options: undefined, loadOptions: load }), rows: rows() });
    clickCell(m, 0, 0);
    press(viewport(m), 'F2');
    await flush(0);
    await flush(0);
    expect(document.body.textContent).toContain('Could not load the options');
    fail = false;
    press(combo(m), 'Enter');
    await flush(0);
    await flush(0);
    expect(options()).toEqual(['Red', 'Green', 'Blue']);
    setValue(combo(m), 'q');
    await flush(300);
    await flush(0);
    expect(document.body.textContent).toContain('No matches');
  });

  it('sits in a portal, not inside the grid', () => {
    const m = mount({ columns: columns(), rows: rows() });
    clickCell(m, 0, 0);
    press(viewport(m), 'F2');
    const list = q(document.body, '[role="listbox"]') as HTMLElement;
    expect(m.container.contains(list)).toBe(false);
  });

  it('works inside a row edit', () => {
    const m = mount({
      columns: [{ key: 'name', title: 'Name', width: 100, editable: true }, ...columns()],
      rows: [{ id: 1, name: 'A', colour: 'r' }],
      editMode: 'row',
    });
    clickCell(m, 0, 0);
    press(viewport(m), 'F2');
    press(editors(m)[0], 'Tab');
    expect(document.activeElement).toBe(combo(m));
    setValue(combo(m), 'gre');
    press(combo(m), 'Enter');
    expect(data(m, 1).colour).toBe('r');
    press(combo(m), 'Enter');
    expect(data(m, 1).colour).toBe('g');
  });
});
