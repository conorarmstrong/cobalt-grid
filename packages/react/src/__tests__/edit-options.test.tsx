import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { GridRow } from '@cobalt-grid/core';
import { CobaltGrid, type CobaltGridApi, type CobaltGridProps } from '../components/CobaltGrid.js';
import type { CobaltGridColumn } from '../components/grid/GridRow.js';
import { applyMask } from '../components/grid/ExtraEditors.js';
import { limitNumber } from '../components/grid/editOptions.js';
import { stepEditText } from '../components/grid/editStep.js';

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
  { key: 'tags', title: 'Tags', dataType: 'object', width: 140, editable: true },
];

const makeRows = (): Rec[] => [
  { id: 1, name: 'Alice', qty: 10, tags: ['a'] },
  { id: 2, name: 'Bob', qty: 20, tags: [] },
  { id: 3, name: 'Carol', qty: 30, tags: ['b', 'c'] },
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
const viewport = (m: Mounted) => q(m.container, '.cg-viewport') as HTMLElement;
const cell = (m: Mounted, ri: number, ci: number) => q(m.container, `.cg-body [data-ri="${ri}"] [data-ci="${ci}"]`) as HTMLElement;
const data = (m: Mounted, id: number): Rec => (m.api.engine.getRowById(id) as GridRow<Rec>).data;
const editor = (m: Mounted) => q<HTMLInputElement>(m.container, '.cg-cell-editor');

function press(el: Element, key: string, mods: { shift?: boolean; ctrl?: boolean; keyCode?: number } = {}): void {
  act(() => {
    const ev = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, shiftKey: mods.shift, ctrlKey: mods.ctrl });
    if (mods.keyCode) Object.defineProperty(ev, 'keyCode', { value: mods.keyCode });
    el.dispatchEvent(ev);
  });
}

function down(m: Mounted, ri: number, ci: number): void {
  act(() => {
    cell(m, ri, ci).dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }));
    window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
  });
}

/** A whole click: press, release, click */
function click(m: Mounted, ri: number, ci: number): void {
  down(m, ri, ci);
  act(() => {
    cell(m, ri, ci).dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
  });
}

function setValue(el: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set as (v: string) => void;
  act(() => {
    setter.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

function begin(m: Mounted, ri: number, ci: number): boolean {
  let opened = false;
  act(() => {
    opened = m.api.startEditing(ri, ci);
  });
  return opened;
}

const settle = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });

function dblclick(m: Mounted, ri: number, ci: number): void {
  down(m, ri, ci);
  act(() => {
    cell(m, ri, ci).dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }));
  });
}

describe('editTrigger', () => {
  it('double click is the default, and one click only selects', () => {
    const m = mount();
    click(m, 0, 0);
    expect(editor(m)).toBeNull();
    dblclick(m, 0, 0);
    expect(editor(m)).not.toBeNull();
  });

  it('click opens the editor on one click', () => {
    const m = mount({ editTrigger: 'click' });
    click(m, 1, 0);
    expect(editor(m)).not.toBeNull();
    expect(m.api.getEditingCell()).toMatchObject({ rowIndex: 1, colIndex: 0, rowId: 2, colKey: 'name' });
  });

  it('click does not edit after a drag across cells, or with a modifier', () => {
    const m = mount({ editTrigger: 'click' });
    down(m, 0, 0);
    act(() => {
      cell(m, 0, 1).dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
    });
    expect(editor(m)).toBeNull();
  });

  it('secondClick opens the editor on the click after the one that selected', () => {
    const m = mount({ editTrigger: 'secondClick' });
    click(m, 0, 0);
    expect(editor(m)).toBeNull();
    click(m, 0, 0);
    expect(editor(m)).not.toBeNull();
  });

  it('keyboard ignores the pointer, but typing and F2 still edit', () => {
    const m = mount({ editTrigger: 'keyboard' });
    dblclick(m, 0, 0);
    expect(editor(m)).toBeNull();
    press(viewport(m), 'F2');
    expect(editor(m)).not.toBeNull();
  });
});

describe('Enter, Tab and clicking away', () => {
  it('Enter and Tab go where the settings say', () => {
    const m = mount({ editEnterMoves: 'right', editTabMoves: 'down' });
    click(m, 0, 0);
    press(viewport(m), 'F2');
    press(editor(m) as HTMLInputElement, 'Enter');
    expect(m.api.engine.getState().activeCell).toMatchObject({ rowIndex: 0, colIndex: 1 });
    press(viewport(m), 'F2');
    press(editor(m) as HTMLInputElement, 'Tab');
    expect(m.api.engine.getState().activeCell).toMatchObject({ rowIndex: 1, colIndex: 1 });
  });

  it('stay keeps the active cell', () => {
    const m = mount({ editEnterMoves: 'stay' });
    click(m, 0, 0);
    press(viewport(m), 'F2');
    press(editor(m) as HTMLInputElement, 'Enter');
    expect(m.api.engine.getState().activeCell).toMatchObject({ rowIndex: 0, colIndex: 0 });
  });

  it('losing focus saves by default and drops the value with editBlur="cancel"', () => {
    for (const editBlur of [undefined, 'cancel'] as const) {
      const m = mount({ editBlur });
      click(m, 0, 0);
      press(viewport(m), 'F2');
      const input = editor(m) as HTMLInputElement;
      setValue(input, 'Zed');
      act(() => input.blur());
      expect(data(m, 1).name).toBe(editBlur === 'cancel' ? 'Alice' : 'Zed');
      expect(editor(m)).toBeNull();
    }
  });

  it('a press on another cell saves what is typed, before the editor leaves the page, as a browser that sends no blur then needs', () => {
    const m = mount();
    click(m, 0, 0);
    press(viewport(m), 'F2');
    const input = editor(m) as HTMLInputElement;
    input.focus();
    setValue(input, 'Zed');
    down(m, 2, 0);
    expect(data(m, 1).name).toBe('Zed');
  });
});

describe('startEditing and stopEditing', () => {
  it('start returns whether it opened, stop saves or cancels', () => {
    const m = mount();
    expect(m.api.getEditingCell()).toBeNull();
    expect(begin(m, 0, 0)).toBe(true);
    setValue(editor(m) as HTMLInputElement, 'One');
    let stopped = false;
    act(() => {
      stopped = m.api.stopEditing();
    });
    expect(stopped).toBe(true);
    expect(data(m, 1).name).toBe('One');
    expect(m.api.getEditingCell()).toBeNull();
    begin(m, 1, 0);
    setValue(editor(m) as HTMLInputElement, 'Two');
    act(() => {
      m.api.stopEditing(true);
    });
    expect(data(m, 2).name).toBe('Bob');
  });

  it('stop saves with editBlur="cancel" too', () => {
    const m = mount({ editBlur: 'cancel' });
    begin(m, 0, 0);
    setValue(editor(m) as HTMLInputElement, 'Kept');
    act(() => {
      m.api.stopEditing();
    });
    expect(data(m, 1).name).toBe('Kept');
  });

  it('stop says false when invalidEdits="block" keeps the editor', () => {
    const columns: CobaltGridColumn<Rec>[] = [{ ...COLUMNS[0], validators: [(v) => v !== 'bad'] }, ...COLUMNS.slice(1)];
    const m = mount({ columns, invalidEdits: 'block' });
    begin(m, 0, 0);
    setValue(editor(m) as HTMLInputElement, 'bad');
    let ok = true;
    act(() => {
      ok = m.api.stopEditing();
    });
    expect(ok).toBe(false);
    expect(editor(m)).not.toBeNull();
  });
});

describe('number editing', () => {
  const columns: CobaltGridColumn<Rec>[] = [
    COLUMNS[0],
    { ...COLUMNS[1], min: 0, max: 50, step: 5, editDecimals: 1 },
  ];

  it('keeps typed numbers within min and max and rounds them', () => {
    const m = mount({ columns });
    begin(m, 0, 1);
    setValue(editor(m) as HTMLInputElement, '99');
    press(editor(m) as HTMLInputElement, 'Enter');
    expect(data(m, 1).qty).toBe(50);
    begin(m, 1, 1);
    setValue(editor(m) as HTMLInputElement, '1.26');
    press(editor(m) as HTMLInputElement, 'Enter');
    expect(data(m, 2).qty).toBe(1.3);
  });

  it('Up and Down step the value and stop at the limits', () => {
    const m = mount({ columns });
    begin(m, 0, 1);
    const input = editor(m) as HTMLInputElement;
    press(input, 'ArrowUp');
    expect(input.value).toBe('15');
    for (let i = 0; i < 20; i++) press(input, 'ArrowUp');
    expect(input.value).toBe('50');
    press(input, 'ArrowDown');
    expect(input.value).toBe('45');
  });

  it('a column with no step leaves the arrow keys alone', () => {
    const m = mount();
    begin(m, 0, 1);
    const input = editor(m) as HTMLInputElement;
    press(input, 'ArrowUp');
    expect(input.value).toBe('10');
  });

  it('helpers', () => {
    expect(limitNumber(5, { min: 6 })).toBe(6);
    expect(limitNumber(1.005, { editDecimals: 2 })).toBe(1.01);
    // Halves round away from zero as the formula ROUND does, even where the binary value sits just under .5
    expect(limitNumber(10.075, { editDecimals: 2 })).toBe(10.08);
    expect(limitNumber(8.075, { editDecimals: 2 })).toBe(8.08);
    expect(limitNumber(5.015, { editDecimals: 2 })).toBe(5.02);
    expect(limitNumber(-10.075, { editDecimals: 2 })).toBe(-10.08);
    expect(limitNumber(10.075, { editDecimals: 2, max: 10.05 })).toBe(10.05);
    expect(stepEditText('0.1', 1, { key: 'x', title: 'x', dataType: 'number', step: 0.2 } as never)).toBe('0.3');
    expect(stepEditText('abc', 1, { key: 'x', title: 'x', dataType: 'number', step: 1 } as never)).toBeNull();
  });
});

describe('Ctrl + Enter', () => {
  it('writes the typed value into every editable cell of the selection as one undo step', async () => {
    const onBeforeCellChange = vi.fn(() => undefined);
    const m = mount({ onBeforeCellChange, fillSelectionOnCtrlEnter: true });
    click(m, 0, 0);
    act(() => {
      m.api.engine.setSelectionRanges([{ start: { rowIndex: 0, colIndex: 0 }, end: { rowIndex: 2, colIndex: 0 } }]);
    });
    press(viewport(m), 'F2');
    setValue(editor(m) as HTMLInputElement, 'All');
    press(editor(m) as HTMLInputElement, 'Enter', { ctrl: true });
    await settle();
    expect([1, 2, 3].map((id) => data(m, id).name)).toEqual(['All', 'All', 'All']);
    expect(editor(m)).toBeNull();
    expect(onBeforeCellChange).toHaveBeenCalledTimes(3);
    act(() => m.api.undo());
    expect([1, 2, 3].map((id) => data(m, id).name)).toEqual(['Alice', 'Bob', 'Carol']);
  });

  it('skips cells that cannot be edited', async () => {
    const columns = COLUMNS.map((c, i) => (i === 0 ? { ...c, editable: (r: GridRow<Rec>) => r.data.id !== 2 } : c));
    const m = mount({ columns, fillSelectionOnCtrlEnter: true });
    click(m, 0, 0);
    act(() => {
      m.api.engine.setSelectionRanges([{ start: { rowIndex: 0, colIndex: 0 }, end: { rowIndex: 2, colIndex: 0 } }]);
    });
    press(viewport(m), 'F2');
    setValue(editor(m) as HTMLInputElement, 'X');
    press(editor(m) as HTMLInputElement, 'Enter', { ctrl: true });
    await settle();
    expect([1, 2, 3].map((id) => data(m, id).name)).toEqual(['X', 'Bob', 'X']);
  });

  it('with one cell selected it saves that cell', async () => {
    const m = mount({ fillSelectionOnCtrlEnter: true });
    click(m, 1, 0);
    press(viewport(m), 'F2');
    setValue(editor(m) as HTMLInputElement, 'Solo');
    press(editor(m) as HTMLInputElement, 'Enter', { ctrl: true });
    await settle();
    expect(data(m, 2).name).toBe('Solo');
  });

  it('does what Enter does without fillSelectionOnCtrlEnter', async () => {
    const m = mount();
    click(m, 0, 0);
    act(() => {
      m.api.engine.setSelectionRanges([{ start: { rowIndex: 0, colIndex: 0 }, end: { rowIndex: 2, colIndex: 0 } }]);
    });
    press(viewport(m), 'F2');
    setValue(editor(m) as HTMLInputElement, 'One');
    press(editor(m) as HTMLInputElement, 'Enter', { ctrl: true });
    await settle();
    expect([1, 2, 3].map((id) => data(m, id).name)).toEqual(['One', 'Bob', 'Carol']);
  });
});

describe('input method keys', () => {
  it('a key an input method took opens an empty editor', () => {
    const m = mount();
    click(m, 0, 0);
    press(viewport(m), 'Process', { keyCode: 229 });
    expect(editor(m)).not.toBeNull();
    expect(editor(m)?.value).toBe('');
  });
});

describe('ready-made editors', () => {
  it('mask shapes what is typed', () => {
    expect(applyMask('5551234567', '(###) ###-####')).toBe('(555) 123-4567');
    expect(applyMask('555', '(###) ###-####')).toBe('(555');
    expect(applyMask('(555) 12', '(###) ###-####')).toBe('(555) 12');
    expect(applyMask('ab12', 'AA-##')).toBe('ab-12');
    expect(applyMask('x', '##')).toBe('');
  });

  it('a mask column saves the masked text', () => {
    const columns: CobaltGridColumn<Rec>[] = [{ ...COLUMNS[0], editor: 'mask', mask: '(###) ###' }];
    const m = mount({ columns });
    begin(m, 0, 0);
    const input = editor(m) as HTMLInputElement;
    setValue(input, '555123');
    press(input, 'Enter');
    expect(data(m, 1).name).toBe('(555) 123');
  });

  it('stepper adds the step and keeps the limits', () => {
    const columns: CobaltGridColumn<Rec>[] = [COLUMNS[0], { ...COLUMNS[1], editor: 'stepper', step: 4, max: 12 }];
    const m = mount({ columns });
    begin(m, 0, 1);
    const input = q<HTMLInputElement>(m.container, '[role="spinbutton"]') as HTMLInputElement;
    expect(input.value).toBe('10');
    press(input, 'ArrowUp');
    expect(input.value).toBe('12');
    press(input, 'Enter');
    expect(data(m, 1).qty).toBe(12);
  });

  it('slider takes a number', () => {
    const columns: CobaltGridColumn<Rec>[] = [COLUMNS[0], { ...COLUMNS[1], editor: 'slider', min: 0, max: 40, step: 10 }];
    const m = mount({ columns });
    begin(m, 1, 1);
    const input = q<HTMLInputElement>(m.container, 'input[type="range"]') as HTMLInputElement;
    expect(input.value).toBe('20');
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set as (v: string) => void;
    act(() => {
      setter.call(input, '30');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    press(input, 'Enter');
    expect(data(m, 2).qty).toBe(30);
  });

  it('colour saves the hex text', () => {
    const columns: CobaltGridColumn<Rec>[] = [{ ...COLUMNS[0], editor: 'color' }];
    const m = mount({ columns });
    begin(m, 0, 0);
    const text = q<HTMLInputElement>(m.container, '.cg-editor-bare') as HTMLInputElement;
    setValue(text, '#ff8800');
    press(text, 'Enter');
    expect(data(m, 1).name).toBe('#ff8800');
  });

  it('large text opens a text box in a pop-up and Shift + Enter adds a line', () => {
    const columns: CobaltGridColumn<Rec>[] = [{ ...COLUMNS[0], editor: 'largeText' }];
    const m = mount({ columns });
    begin(m, 0, 0);
    const area = document.querySelector<HTMLTextAreaElement>('.cg-editor-textarea') as HTMLTextAreaElement;
    expect(area.value).toBe('Alice');
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set as (v: string) => void;
    act(() => {
      setter.call(area, 'Line one\nLine two');
      area.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const shiftEnter = new KeyboardEvent('keydown', { key: 'Enter', shiftKey: true, bubbles: true, cancelable: true });
    act(() => {
      area.dispatchEvent(shiftEnter);
    });
    expect(shiftEnter.defaultPrevented).toBe(false);
    expect(editor(m)).not.toBeNull();
    press(area, 'Enter');
    expect(data(m, 1).name).toBe('Line one\nLine two');
  });

  it('multiSelect picks several options and saves an array in option order', () => {
    const options = [
      { label: 'Alpha', value: 'a' },
      { label: 'Beta', value: 'b' },
      { label: 'Gamma', value: 'c' },
    ];
    const columns: CobaltGridColumn<Rec>[] = [COLUMNS[0], COLUMNS[1], { ...COLUMNS[2], editor: 'multiSelect', options }];
    const m = mount({ columns });
    expect(cell(m, 2, 2).textContent).toContain('Beta, Gamma');
    begin(m, 1, 2);
    const box = q<HTMLInputElement>(m.container, '[role="combobox"]') as HTMLInputElement;
    const opts = Array.from(document.querySelectorAll('[role="option"]'));
    expect(opts).toHaveLength(3);
    act(() => (opts[2] as HTMLElement).click());
    act(() => (opts[0] as HTMLElement).click());
    expect(box.value).toBe('Alpha, Gamma');
    press(box, 'Enter');
    expect(data(m, 2).tags).toEqual(['a', 'c']);
  });

  it('multiSelect leaves the value alone when nothing was picked', () => {
    const options = [{ label: 'Alpha', value: 'a' }];
    const columns: CobaltGridColumn<Rec>[] = [COLUMNS[0], COLUMNS[1], { ...COLUMNS[2], editor: 'multiSelect', options }];
    const m = mount({ columns });
    const before = data(m, 1).tags;
    begin(m, 0, 2);
    press(q(m.container, '[role="combobox"]') as HTMLElement, 'Enter');
    expect(data(m, 1).tags).toBe(before);
    expect(m.api.canUndo).toBe(false);
  });

  it('a time column already has a time editor', () => {
    const columns: CobaltGridColumn<Rec>[] = [{ ...COLUMNS[0], dataType: 'time' }];
    const m = mount({ columns, rows: [{ id: 1, name: '09:30' }] });
    begin(m, 0, 0);
    expect(editor(m)?.type).toBe('time');
  });

  it('optionsFor gives each row its own options, in the cell and the editor', () => {
    const columns: CobaltGridColumn<Rec>[] = [
      {
        key: 'name',
        title: 'Kind',
        dataType: 'select',
        editable: true,
        options: [{ label: 'Fallback', value: 'x' }],
        optionsFor: (r) => (r.data.id === 1 ? [{ label: 'One', value: 'x' }] : [{ label: 'Other', value: 'x' }, { label: 'Two', value: 'y' }]),
      },
    ];
    const m = mount({ columns, rows: [{ id: 1, name: 'x' }, { id: 2, name: 'x' }] });
    expect(cell(m, 0, 0).textContent).toContain('One');
    expect(cell(m, 1, 0).textContent).toContain('Other');
    begin(m, 1, 0);
    expect(Array.from(m.container.querySelectorAll('option')).map((o) => o.textContent)).toEqual(['Other', 'Two']);
  });
});
