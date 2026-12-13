import { afterEach, describe, expect, it } from 'vitest';
import { CobaltGridElement, defineCobaltGridElement } from '../index';
import { S } from '../../../../e2e/element-selectors';

defineCobaltGridElement();

type Row = Record<string, unknown>;

function mount(): CobaltGridElement<Row> {
  const el = document.createElement('cobalt-grid') as CobaltGridElement<Row>;
  el.setAttribute('editable', '');
  document.body.appendChild(el);
  el.columns = [
    { key: 'name', title: 'Name', validators: [(v) => ({ valid: v !== '', message: 'Name is required' })] },
    { key: 'qty', title: 'Qty', dataType: 'number' },
  ];
  el.rows = [
    { id: 1, name: 'Ann', qty: 1 },
    { id: 2, name: '', qty: 2 },
  ];
  return el;
}

const cell = (el: CobaltGridElement<Row>, ri: number, ci: number) =>
  el.shadowRoot!.querySelector<HTMLElement>(`${S.row}[data-ri="${ri}"] ${S.cell}[data-ci="${ci}"]`)!;

function edit(el: CobaltGridElement<Row>, ri: number, ci: number, text: string): void {
  cell(el, ri, ci).dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
  const input = cell(el, ri, ci).querySelector('input')!;
  input.value = text;
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
}

afterEach(() => {
  document.body.innerHTML = '';
});

describe('validators', () => {
  it('run when rows load and mark invalid cells', () => {
    const el = mount();
    const bad = cell(el, 1, 0);
    expect(bad.classList.contains('cg-cell-invalid')).toBe(true);
    expect(bad.getAttribute('aria-invalid')).toBe('true');
    expect(bad.title).toBe('Name is required');
    expect(cell(el, 0, 0).classList.contains('cg-cell-invalid')).toBe(false);
    expect(cell(el, 0, 0).hasAttribute('title')).toBe(false);
  });

  it('run again after an edit, setting and clearing the mark', () => {
    const el = mount();
    edit(el, 0, 0, '');
    expect(cell(el, 0, 0).classList.contains('cg-cell-invalid')).toBe(true);
    edit(el, 1, 0, 'Bob');
    expect(cell(el, 1, 0).classList.contains('cg-cell-invalid')).toBe(false);
    expect(cell(el, 1, 0).hasAttribute('title')).toBe(false);
  });

  it('keep a warning visible as a tooltip without marking it invalid', () => {
    const el = mount();
    el.columns = [{ key: 'name', title: 'Name', validators: [() => ({ valid: false, message: 'Check this', severity: 'warning' })] }];
    expect(cell(el, 0, 0).title).toBe('Check this');
    expect(cell(el, 0, 0).classList.contains('cg-cell-invalid')).toBe(false);
    expect(cell(el, 0, 0).hasAttribute('aria-invalid')).toBe(false);
  });
});
