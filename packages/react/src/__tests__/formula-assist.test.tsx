import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { CobaltGrid } from '../components/CobaltGrid.js';
import type { CobaltGridColumn } from '../components/grid/GridRow.js';

type Rec = Record<string, unknown>;

beforeAll(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

const live: Array<{ root: Root; container: HTMLDivElement }> = [];
afterEach(() => {
  for (const { root, container } of live.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
  document.body.innerHTML = '';
});

const COLUMNS: CobaltGridColumn<Rec>[] = [
  { key: 'a', title: 'A', dataType: 'number', width: 100, editable: true },
  { key: 'b', title: 'B', dataType: 'number', width: 100, editable: true },
  { key: 'c', title: 'C', width: 100, editable: true },
];
const ROWS: Rec[] = [
  { id: 1, a: 1, b: 2, c: '' },
  { id: 2, a: 3, b: 4, c: '' },
  { id: 3, a: 5, b: 6, c: '' },
];

function mount(): HTMLDivElement {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => root.render(<CobaltGrid<Rec> rows={ROWS} columns={COLUMNS} getRowId={(d) => d.id as number} />));
  live.push({ root, container });
  return container;
}

const cell = (c: HTMLElement, ri: number, ci: number) => c.querySelector<HTMLElement>(`[data-ri="${ri}"] [data-ci="${ci}"]`)!;
const editor = (c: HTMLElement) => c.querySelector<HTMLInputElement>('.cg-cell-editor')!;
const key = (el: Element, k: string) =>
  act(() => {
    el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
  });
const mouse = (el: Element, type: string, init: MouseEventInit = {}) =>
  act(() => {
    el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, ...init }));
  });

function type(input: HTMLInputElement, text: string) {
  act(() => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    set.call(input, text);
    input.setSelectionRange(text.length, text.length);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

function open(c: HTMLElement, ri: number, ci: number): HTMLInputElement {
  mouse(cell(c, ri, ci), 'mousedown');
  mouse(window as unknown as Element, 'mouseup');
  key(c.querySelector('.cg-viewport')!, 'F2');
  return editor(c);
}

describe('formula help in the cell editor', () => {
  it('suggests functions and completes one with Enter', () => {
    const c = mount();
    const input = open(c, 0, 2);
    type(input, '=SU');
    const options = [...document.querySelectorAll('[role="option"]')].map((o) => o.textContent);
    expect(options).toContain('SUM');
    expect(input.getAttribute('role')).toBe('combobox');
    key(input, 'Enter');
    expect(editor(c).value.startsWith('=SU')).toBe(true);
    expect(editor(c).value.endsWith('(')).toBe(true);
    expect(editor(c)).toBeTruthy();
  });

  it('shows the arguments of the function the caret is in', () => {
    const c = mount();
    const input = open(c, 0, 2);
    type(input, '=VLOOKUP(A1,');
    expect(document.querySelector('.cg-formula-hint')?.textContent).toContain('VLOOKUP(lookup_value, table, column_index, [range_lookup])');
    expect(document.querySelector('.cg-formula-hint strong')?.textContent).toBe('table');
  });

  it('outlines the cells a formula names', () => {
    const c = mount();
    const input = open(c, 0, 2);
    type(input, '=A1+B2');
    expect(c.querySelectorAll('.cg-ref-box').length).toBe(2);
    expect(document.querySelectorAll('.cg-formula-ref').length).toBe(2);
    type(input, 'plain');
    expect(c.querySelectorAll('.cg-ref-box').length).toBe(0);
  });

  it('puts a clicked cell into the formula and keeps the editor open', () => {
    const c = mount();
    const input = open(c, 0, 2);
    type(input, '=SUM(');
    mouse(cell(c, 1, 1), 'mousedown');
    mouse(cell(c, 2, 1), 'mouseover');
    mouse(window as unknown as Element, 'mouseup');
    expect(editor(c)).toBeTruthy();
    expect(editor(c).value).toBe('=SUM(B2:B3');
    expect(editor(c).selectionStart).toBe(10);
    expect(editor(c).selectionEnd).toBe(10);
  });

  it('commits as before when the click is not where a cell can go', () => {
    const c = mount();
    const input = open(c, 0, 2);
    type(input, 'text');
    mouse(cell(c, 1, 1), 'mousedown');
    mouse(window as unknown as Element, 'mouseup');
    expect(c.querySelector('.cg-cell-editor')).toBeNull();
  });
});
