/* eslint-disable @typescript-eslint/no-explicit-any -- the element is read through properties the test sets */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CobaltGridElement, defineCobaltGridElement } from '../index';
import { S } from '../../../../e2e/element-selectors';

defineCobaltGridElement();

type Row = Record<string, unknown>;
type El = CobaltGridElement<Row> & Record<string, any>;

function mount(attrs: Record<string, string> = {}): El {
  const el = document.createElement('cobalt-grid') as El;
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  document.body.appendChild(el);
  el.columns = [
    { key: 'a', title: 'A', dataType: 'number', width: 100, editable: true },
    { key: 'b', title: 'B', dataType: 'number', width: 100, editable: true },
    { key: 'c', title: 'C', width: 100, editable: true },
  ];
  el.rows = [
    { id: 1, a: 1, b: 10, c: '' },
    { id: 2, a: 2, b: 20, c: '' },
    { id: 3, a: 3, b: 30, c: '' },
  ];
  return el;
}

const q = (el: Element, sel: string) => el.shadowRoot!.querySelector(sel) as HTMLElement;
const cell = (el: Element, ri: number, ci: number) => q(el, `${S.body} ${S.row}[data-ri="${ri}"] ${S.cell}[data-ci="${ci}"]`);
const settled = (ms = 80) => new Promise<void>((r) => setTimeout(r, ms));
const ready = (el: El) => vi.waitFor(() => expect(el.edit).toBeTruthy()).then(() => settled());
const range = (r: number, c: number) => ({ start: { rowIndex: r, colIndex: c }, end: { rowIndex: r, colIndex: c } });
const select = (el: El, r: number, c: number) => {
  el.gridEngine.setActiveCell({ rowIndex: r, colIndex: c });
  el.gridEngine.setSelectionRanges([range(r, c)]);
};
const raw = (el: El, row: number, key: string) => (el.gridEngine.getState().rawRows[row] as { data: Row; formulas?: Row }).data[key];
const text = (el: El, ri: number, ci: number) => cell(el, ri, ci).textContent;
const edit = async (el: El, ri: number, ci: number) => {
  select(el, ri, ci);
  cell(el, ri, ci).dispatchEvent(new MouseEvent('dblclick', { bubbles: true, composed: true }));
  await vi.waitFor(() => expect(q(el, '.cg-cell-editor')).toBeTruthy());
  return q(el, '.cg-cell-editor') as HTMLInputElement;
};
const type = (input: HTMLInputElement, value: string) => {
  input.focus();
  input.value = value;
  input.setSelectionRange(value.length, value.length);
  input.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
};

afterEach(() => document.body.replaceChildren());

describe('namedRanges', () => {
  it('lets a formula use a name, and follows the names when they change', async () => {
    const el = mount();
    el.namedRanges = { Total: 'B1:B3' };
    await ready(el);
    el.edit.commit(el.gridEngine.getRowById(1), el.gridEngine.getState().columns[2], '=SUM(Total)');
    await vi.waitFor(() => expect(text(el, 0, 2)).toContain('60'));
    el.namedRanges = { Total: 'A1:A3' };
    await vi.waitFor(() => expect(text(el, 0, 2)).toBe('6'));
  });
});

describe('validateFormula', () => {
  it('refuses a formula, keeps the old value and shows the message', async () => {
    const el = mount();
    const check = vi.fn(({ formula }: { formula: string }) => (formula.includes('99') ? 'No 99s here' : undefined));
    el.validateFormula = check;
    await ready(el);
    const row = el.gridEngine.getRowById(1);
    const col = el.gridEngine.getState().columns[1];
    el.edit.commit(row, col, '=A1+99');
    expect(check).toHaveBeenCalledWith(expect.objectContaining({ formula: '=A1+99' }));
    expect(raw(el, 0, 'b')).toBe(10);
    await vi.waitFor(() => expect(el.shadowRoot!.textContent).toContain('No 99s here'));
    el.edit.commit(row, col, '=A1+1');
    expect(String((el.gridEngine.getRowById(1) as { formulas?: Row }).formulas?.b ?? raw(el, 0, 'b'))).toContain('+1');
  });

  it('false refuses with the standard text, a throw refuses, and plain text is not asked', async () => {
    const el = mount();
    el.validateFormula = vi.fn(() => false);
    await ready(el);
    const row = el.gridEngine.getRowById(1);
    const col = el.gridEngine.getState().columns[1];
    el.edit.commit(row, col, '=1+1');
    await vi.waitFor(() => expect(el.shadowRoot!.textContent).toContain('The formula cannot be saved.'));
    expect(el.validateFormula).toHaveBeenCalledTimes(1);
    el.edit.commit(row, col, 55);
    expect(el.validateFormula).toHaveBeenCalledTimes(1);
    expect(raw(el, 0, 'b')).toBe(55);
    el.validateFormula = () => {
      throw new Error('x');
    };
    el.edit.commit(row, col, '=2+2');
    expect(raw(el, 0, 'b')).toBe(55);
  });
});

describe('formula help', () => {
  it('lists function names for the letters typed, and Enter completes with a bracket', async () => {
    const el = mount({ 'formula-help': '' });
    await ready(el);
    const input = await edit(el, 0, 2);
    type(input, '=SU');
    await vi.waitFor(() => expect(el.shadowRoot!.querySelectorAll('.cg-formula-option').length).toBeGreaterThan(0));
    const names = [...el.shadowRoot!.querySelectorAll('.cg-formula-option')].map((o) => o.textContent);
    expect(names).toContain('SUM');
    expect(input.getAttribute('role')).toBe('combobox');
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, composed: true, cancelable: true }));
    expect(input.value).toMatch(/^=SU\w*\($/);
  });

  it('lists named ranges too', async () => {
    const el = mount({ 'formula-help': '' });
    el.namedRanges = { Sales: 'B1:B3' };
    await ready(el);
    const input = await edit(el, 0, 2);
    type(input, '=Sal');
    await vi.waitFor(() => expect([...el.shadowRoot!.querySelectorAll('.cg-formula-option')].map((o) => o.textContent)).toContain('Sales'));
  });

  it('shows the arguments of the function and the result as the formula is typed', async () => {
    const el = mount({ 'formula-help': '' });
    await ready(el);
    const input = await edit(el, 0, 2);
    type(input, '=SUM(A1:A3,');
    await vi.waitFor(() => expect(q(el, '.cg-formula-hint')?.textContent).toContain('SUM('));
    expect(q(el, '.cg-formula-hint strong')).toBeTruthy();
    type(input, '=1+2');
    await vi.waitFor(() => expect(q(el, '.cg-formula-preview')?.textContent).toBe('= 3'));
  });

  it('shows why a formula cannot be read, and draws boxes round the cells it names', async () => {
    const el = mount({ 'formula-help': '' });
    await ready(el);
    const input = await edit(el, 0, 2);
    type(input, '=(1+');
    await vi.waitFor(() => expect(q(el, '.cg-formula-preview-error')).toBeTruthy());
    type(input, '=A1+B2');
    await vi.waitFor(() => expect(el.shadowRoot!.querySelectorAll('.cg-ref-box').length).toBe(2));
  });

  it('refuses a formula that cannot be read', async () => {
    const el = mount({ 'formula-help': '' });
    await ready(el);
    el.edit.commit(el.gridEngine.getRowById(1), el.gridEngine.getState().columns[2], '=(1+');
    expect(raw(el, 0, 'c')).toBe('');
    await vi.waitFor(() => expect(el.shadowRoot!.textContent).toContain('The formula cannot be saved.'));
  });

  it('a click on a cell puts it in the formula', async () => {
    const el = mount({ 'formula-help': '' });
    await ready(el);
    const input = await edit(el, 0, 2);
    type(input, '=SUM(');
    await settled();
    cell(el, 1, 1).dispatchEvent(new MouseEvent('mousedown', { bubbles: true, composed: true, cancelable: true, button: 0 }));
    window.dispatchEvent(new MouseEvent('mouseup'));
    expect(input.value).toBe('=SUM(B2');
  });

  it('draws nothing for plain text, and nothing without the flag', async () => {
    const el = mount({ 'formula-help': '' });
    await ready(el);
    const input = await edit(el, 0, 2);
    type(input, 'hello');
    await settled();
    expect(q(el, '.cg-formula-help')?.hidden).toBe(true);
    const other = mount();
    await ready(other);
    const i2 = await edit(other, 0, 2);
    type(i2, '=SU');
    await settled();
    expect(other.shadowRoot!.querySelector('.cg-formula-help')).toBeNull();
  });
});
