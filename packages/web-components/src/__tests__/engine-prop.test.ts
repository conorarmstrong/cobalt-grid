import { afterEach, describe, expect, it, vi } from 'vitest';
import { GridEngine, type ColumnDef } from '@cobalt-grid/core';
import { createTransposedView } from '@cobalt-grid/core/link';
import { CobaltGridElement, defineCobaltGridElement } from '../index';
import { S } from '../../../../e2e/element-selectors';

defineCobaltGridElement();

type Row = Record<string, unknown>;

const q = (el: CobaltGridElement, sel: string) => el.shadowRoot!.querySelector(sel) as HTMLElement;
const cell = (el: CobaltGridElement, ri: number, ci: number) => q(el, `${S.row}[data-ri="${ri}"] ${S.cell}[data-ci="${ci}"]`);
const text = (el: CobaltGridElement, ri: number, ci: number) => cell(el, ri, ci)?.textContent?.trim();
const columns: ColumnDef<Row>[] = [
  { key: 'name', title: 'Name', editable: true },
  { key: 'qty', title: 'Qty', dataType: 'number', editable: true },
];
const make = (rows: Row[]) => new GridEngine<Row>({ columns, rows });
const A = () => make([{ id: 1, name: 'Ann', qty: 1 }, { id: 2, name: 'Bob', qty: 2 }]);
const B = () => make([{ id: 1, name: 'Zed', qty: 9 }]);

function mount(): CobaltGridElement<Row> {
  const el = document.createElement('cobalt-grid') as CobaltGridElement<Row>;
  el.setAttribute('editable', '');
  return el;
}

function edit(el: CobaltGridElement, ri: number, ci: number, value: string): void {
  cell(el, ri, ci).dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
  const input = cell(el, ri, ci).querySelector(`${S.cellInput}`) as HTMLInputElement;
  input.value = value;
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
}

const ctrl = (el: CobaltGridElement, key: string, shiftKey = false) => q(el, '.grid').dispatchEvent(new KeyboardEvent('keydown', { key, ctrlKey: true, shiftKey, bubbles: true, cancelable: true }));
const ready = (el: CobaltGridElement) => vi.waitFor(() => expect((el as unknown as { edit: unknown }).edit).toBeTruthy());

afterEach(() => {
  document.body.innerHTML = '';
});

describe('<cobalt-grid>.engine', () => {
  it('shows an engine set before the element is in the page', async () => {
    const engine = A();
    const el = mount();
    el.engine = engine;
    document.body.appendChild(el);
    expect(el.engine).toBe(engine);
    expect(el.gridEngine).toBe(engine);
    expect(text(el, 0, 0)).toBe('Ann');
    await ready(el);
    edit(el, 1, 0, 'Bea');
    expect(engine.getState().rawRows[1].data.name).toBe('Bea');
    el.undo();
    expect(engine.getState().rawRows[1].data.name).toBe('Bob');
  });

  it('takes an engine after the element is in the page, and goes back to its own on null', async () => {
    const el = mount();
    document.body.appendChild(el);
    el.columns = columns;
    el.rows = [{ id: 1, name: 'Own', qty: 0 }];
    const own = el.gridEngine;
    await ready(el);
    const engine = A();
    el.engine = engine;
    expect(text(el, 0, 0)).toBe('Ann');
    expect(el.gridEngine).toBe(engine);
    edit(el, 0, 0, 'Amy');
    expect(engine.getState().rawRows[0].data.name).toBe('Amy');
    expect(own.getState().rawRows[0].data.name).toBe('Own');
    el.engine = null;
    expect(el.gridEngine).toBe(own);
    expect(text(el, 0, 0)).toBe('Own');
    // The engine of the app is left as it was
    expect(engine.getState().rawRows[0].data.name).toBe('Amy');
  });

  it('swaps one engine for another and follows only the new one', async () => {
    const a = A();
    const b = B();
    const el = mount();
    el.engine = a;
    document.body.appendChild(el);
    await ready(el);
    edit(el, 0, 0, 'Al');
    el.engine = b;
    expect(text(el, 0, 0)).toBe('Zed');
    expect(el.canUndo).toBe(false);
    a.updateCell(1, 'name', 'Changed');
    expect(text(el, 0, 0)).toBe('Zed');
    edit(el, 0, 1, '5');
    expect(b.getState().rawRows[0].data.qty).toBe(5);
    expect(a.getState().rawRows[0].data.name).toBe('Changed');
    el.undo();
    expect(b.getState().rawRows[0].data.qty).toBe(9);
  });

  it('keeps working when the app destroys its engine and gives the element another', async () => {
    const a = A();
    const el = mount();
    el.engine = a;
    document.body.appendChild(el);
    await ready(el);
    a.destroy();
    const b = B();
    el.engine = b;
    expect(text(el, 0, 0)).toBe('Zed');
    el.engine = null;
    expect(() => el.rows).not.toThrow();
  });

  it('does not destroy an engine of the app when the element leaves the page', async () => {
    const a = A();
    const el = mount();
    el.engine = a;
    document.body.appendChild(el);
    el.remove();
    a.updateCell(1, 'name', 'Still live');
    expect(a.getState().rawRows[0].data.name).toBe('Still live');
    document.body.appendChild(el);
    expect(text(el, 0, 0)).toBe('Still live');
  });

  it('applies an attribute that is there and leaves the options of the engine otherwise', () => {
    const a = new GridEngine<Row>({ columns, rows: [{ id: 1, name: 'x', qty: 1 }], readOnly: true, density: 'compact' } as never);
    const el = mount();
    el.engine = a;
    document.body.appendChild(el);
    expect(a.getState().readOnly).toBe(true);
    el.removeAttribute('editable');
    el.setAttribute('quick-search', 'x');
    expect(a.getState().quickSearch).toBe('x');
    expect(a.getState().readOnly).toBe(true);
    const b = new GridEngine<Row>({ columns, rows: [] });
    const el2 = document.createElement('cobalt-grid') as CobaltGridElement<Row>;
    el2.setAttribute('read-only', '');
    el2.engine = b;
    document.body.appendChild(el2);
    expect(b.getState().readOnly).toBe(true);
  });
});

describe('a transposed view in the element', () => {
  async function pair() {
    const source = A();
    const view = createTransposedView(source);
    const left = mount();
    left.engine = source;
    const right = mount();
    right.engine = view.engine;
    document.body.append(left, right);
    await ready(left);
    await ready(right);
    return { source, view, left, right };
  }

  it('undoes and redoes the source edit from the keyboard, and both grids update', async () => {
    const { source, left, right } = await pair();
    // The right grid: row 0 is the Name field, column 1 is the first record
    expect(text(right, 0, 1)).toBe('Ann');
    edit(right, 0, 1, 'Anna');
    expect(source.getState().rawRows[0].data.name).toBe('Anna');
    await vi.waitFor(() => expect(text(left, 0, 0)).toBe('Anna'));
    expect(right.canUndo).toBe(true);
    ctrl(right, 'z');
    expect(source.getState().rawRows[0].data.name).toBe('Ann');
    await vi.waitFor(() => expect(text(left, 0, 0)).toBe('Ann'));
    await vi.waitFor(() => expect(text(right, 0, 1)).toBe('Ann'));
    expect(right.canRedo).toBe(true);
    ctrl(right, 'y');
    expect(source.getState().rawRows[0].data.name).toBe('Anna');
    await vi.waitFor(() => expect(text(right, 0, 1)).toBe('Anna'));
  });

  it('routes undo() and redo() to the source, and undoes a source edit made in the source grid', async () => {
    const { source, left, right } = await pair();
    edit(left, 1, 0, 'Bea');
    expect(right.canUndo).toBe(true);
    right.undo();
    expect(source.getState().rawRows[1].data.name).toBe('Bob');
    expect(left.canUndo).toBe(false);
    right.redo();
    expect(source.getState().rawRows[1].data.name).toBe('Bea');
  });
});
