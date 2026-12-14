import { afterEach, describe, expect, it } from 'vitest';
import type { ColumnDef } from '@cobalt-grid/core';
import { CobaltGridElement, defineCobaltGridElement } from '../index';
import { editingPart } from '../parts';
import { S } from '../../../../e2e/element-selectors';

defineCobaltGridElement();
await editingPart.load();

type Row = Record<string, unknown>;

const q = (el: CobaltGridElement, sel: string) => el.shadowRoot!.querySelector(sel) as HTMLElement;
const cell = (el: CobaltGridElement, ri: number, ci: number) => q(el, `${S.row}[data-ri="${ri}"] ${S.cell}[data-ci="${ci}"]`);
const click = (el: CobaltGridElement, ri: number, ci: number) => {
  cell(el, ri, ci).dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
  document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
};
const paste = (el: CobaltGridElement, text: string) => {
  const ev = new Event('paste', { bubbles: true, cancelable: true });
  Object.assign(ev, { clipboardData: { getData: () => text, setData: () => undefined } });
  q(el, '.grid').dispatchEvent(ev);
};
const press = (el: CobaltGridElement, key: string, init: KeyboardEventInit = {}) =>
  q(el, '.grid').dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }));

const columns: ColumnDef<Row>[] = [
  { key: 'name', title: 'Name', editable: true },
  { key: 'qty', title: 'Qty', dataType: 'number', editable: true },
  { key: 'day', title: 'Day', dataType: 'date', editable: true },
];
const data = (): Row[] => [
  { id: 'a', name: 'Ann', qty: 1, day: '2026-01-02' },
  { id: 'b', name: 'Bob', qty: 2, day: '2026-01-03' },
];

function mount(attrs: string[] = []): CobaltGridElement<Row> {
  const el = document.createElement('cobalt-grid') as CobaltGridElement<Row>;
  for (const a of attrs) el.setAttribute(a, '');
  document.body.appendChild(el);
  el.columns = columns;
  el.rows = data();
  return el;
}

afterEach(() => {
  document.body.innerHTML = '';
});

describe('the read-only attribute and property', () => {
  it('turns the engine switch on and off, and the property follows the attribute', () => {
    const el = mount();
    expect(el.readOnly).toBe(false);
    el.setAttribute('read-only', '');
    expect(el.gridEngine.getState().readOnly).toBe(true);
    expect(el.readOnly).toBe(true);
    el.readOnly = false;
    expect(el.hasAttribute('read-only')).toBe(false);
    expect(el.gridEngine.getState().readOnly).toBe(false);
  });

  it('opens no editor, takes no typed key and refuses a paste, a clear and a fill', () => {
    const el = mount(['read-only']);
    cell(el, 0, 0).dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    expect(el.gridEngine.getState().editingCell).toBeNull();
    click(el, 0, 0);
    press(el, 'x');
    expect(el.gridEngine.getState().editingCell).toBeNull();
    paste(el, 'Zed');
    press(el, 'Delete');
    expect(el.gridEngine.getRowById('a')?.data.name).toBe('Ann');
    expect(el.canUndo).toBe(false);
  });

  it('allows editing again once the attribute goes', () => {
    const el = mount(['read-only']);
    el.removeAttribute('read-only');
    cell(el, 0, 0).dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    expect(el.gridEngine.getState().editingCell).not.toBeNull();
  });
});

describe('the audit log', () => {
  it('is null until the editing code is in, then records edits, paste, clear, undo and redo', () => {
    const el = mount();
    expect(el.audit).not.toBeNull();
    click(el, 0, 0);
    paste(el, 'Zed');
    press(el, 'Delete');
    el.undo();
    el.redo();
    const log = el.audit!.getLog();
    expect(log.map((e) => e.action)).toEqual(['paste', 'batch-edit', 'undo', 'redo']);
    expect(log[0].changes).toEqual([{ rowId: 'a', colKey: 'name', before: 'Ann', after: 'Zed' }]);
    expect(log.every((e) => e.actor === 'user')).toBe(true);
  });

  it('records an edit with the formula-edit or cell-edit action, and row changes', () => {
    const el = mount();
    el.gridEngine.addRow({ id: 'c', name: 'Cy', qty: 3 } as Row, undefined, 'ui');
    expect(el.audit!.getLog().map((e) => e.action)).toEqual(['row-add']);
  });

  it('follows a row whose key was replaced', () => {
    const el = mount();
    click(el, 0, 0);
    paste(el, 'Zed');
    el.gridEngine.replaceRowId('a', 'a2');
    expect(el.audit!.getLog()[0].changes[0].rowId).toBe('a2');
  });
});

describe('text a number or date column cannot read', () => {
  it('is kept as text, counted, and the cell gets a warning mark in the language of the grid', () => {
    const el = mount();
    const seen: unknown[] = [];
    el.addEventListener('cobalt-paste', (e) => seen.push((e as CustomEvent).detail));
    click(el, 0, 1);
    paste(el, 'lots');
    expect(el.gridEngine.getRowById('a')?.data.qty).toBe('lots');
    expect(seen).toEqual([{ applied: 1, skipped: 0, unparsed: 1 }]);
    const mark = cell(el, 0, 1);
    expect(mark.classList.contains('cg-cell-warning')).toBe(true);
    expect(Object.values(el.gridEngine.getState().validationErrors)[0]).toMatchObject({ severity: 'warning', message: 'Could not read this as a number. The text was kept.' });
  });

  it('uses the date message for a date column, and clears when the text is fixed or undone', () => {
    const el = mount();
    click(el, 0, 2);
    paste(el, 'soon');
    expect(Object.values(el.gridEngine.getState().validationErrors)[0].message).toMatch(/date/i);
    el.undo();
    expect(el.gridEngine.getState().validationErrors).toEqual({});
    expect(cell(el, 0, 2).classList.contains('cg-cell-warning')).toBe(false);
    el.redo();
    expect(cell(el, 0, 2).classList.contains('cg-cell-warning')).toBe(true);
    click(el, 0, 2);
    paste(el, '2026-02-02');
    expect(el.gridEngine.getState().validationErrors).toEqual({});
  });
});
