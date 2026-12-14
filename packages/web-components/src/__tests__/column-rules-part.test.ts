/* eslint-disable @typescript-eslint/no-explicit-any -- the element is read through properties the test sets */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CobaltGridElement, defineCobaltGridElement } from '../index';
import { S } from '../../../../e2e/element-selectors';

defineCobaltGridElement();

type Row = Record<string, unknown>;
type El = CobaltGridElement<Row> & Record<string, any>;

const rows = [
  { id: 1, name: 'Anvil', status: 'open', price: 10 },
  { id: 2, name: 'Bolt', status: 'locked', price: 50 },
  { id: 3, name: 'Cog', status: 'open', price: 90 },
];

function mount(columns: unknown[], attrs: Record<string, string> = {}): El {
  const el = document.createElement('cobalt-grid') as El;
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  document.body.appendChild(el);
  el.columns = columns as never;
  el.rows = rows;
  return el;
}

const q = (el: Element, sel: string) => el.shadowRoot!.querySelector(sel) as HTMLElement;
const cell = (el: Element, ri: number, ci: number) => q(el, `${S.body} ${S.row}[data-ri="${ri}"] ${S.cell}[data-ci="${ci}"]`);

afterEach(() => document.body.replaceChildren());

describe('cellClassRules', () => {
  it('adds the class of each expression that is true for the row, with {value} as the cell', async () => {
    const el = mount([
      { key: 'name', title: 'Name', width: 100 },
      { key: 'status', title: 'Status', width: 100 },
      { key: 'price', title: 'Price', dataType: 'number', width: 100, cellClass: 'own', cellClassRules: { big: '{value} > 40', locked: '{status} = "locked"' } },
    ]);
    await vi.waitFor(() => expect(cell(el, 1, 2).classList.contains('big')).toBe(true));
    expect(cell(el, 1, 2).classList.contains('locked')).toBe(true);
    expect(cell(el, 1, 2).classList.contains('own')).toBe(true);
    expect(cell(el, 0, 2).classList.contains('big')).toBe(false);
    expect(cell(el, 2, 2).classList.contains('locked')).toBe(false);
    expect(cell(el, 2, 2).classList.contains('big')).toBe(true);
  });

  it('takes a function as a rule, and a rule that throws does not apply', async () => {
    const el = mount([
      { key: 'name', title: 'Name', width: 100, cellClassRules: { a: (v: unknown) => v === 'Bolt', bad: () => { throw new Error('no'); } } },
    ]);
    await vi.waitFor(() => expect(cell(el, 1, 0).classList.contains('a')).toBe(true));
    expect(cell(el, 1, 0).classList.contains('bad')).toBe(false);
    expect(cell(el, 0, 0).classList.contains('a')).toBe(false);
  });

  it('works for columns that are set later, and leaves other columns alone', async () => {
    const el = mount([{ key: 'name', title: 'Name', width: 100 }]);
    await new Promise((r) => setTimeout(r, 30));
    el.columns = [{ key: 'name', title: 'Name', width: 100, cellClassRules: { x: '{name} = "Cog"' } }, { key: 'status', title: 'S', width: 100 }];
    await vi.waitFor(() => expect(cell(el, 2, 0).classList.contains('x')).toBe(true));
    expect(cell(el, 0, 0).classList.contains('x')).toBe(false);
    el.columns = [{ key: 'name', title: 'Name', width: 100, cellClassRules: { y: '{name} = "Anvil"' } }];
    await vi.waitFor(() => expect(cell(el, 0, 0).classList.contains('y')).toBe(true));
    expect(cell(el, 2, 0).classList.contains('x')).toBe(false);
  });

  it('does not wrap a grid that has none, and does not change the columns the app sets', async () => {
    const el = mount([{ key: 'name', title: 'Name', width: 100 }]);
    await new Promise((r) => setTimeout(r, 30));
    expect(el.shadowRoot!.querySelectorAll('.big').length).toBe(0);
    expect(el.columns[0].cellClass).toBeUndefined();
  });
});

describe('editableWhen', () => {
  it('lets a cell be edited only while the expression is true', async () => {
    const el = mount([
      { key: 'name', title: 'Name', width: 100 },
      { key: 'status', title: 'Status', width: 100 },
      { key: 'price', title: 'Price', dataType: 'number', width: 100, editable: true, editableWhen: '{status} <> "locked"' },
    ], { editable: '' });
    await vi.waitFor(() => expect(typeof (el.columns[2] as { editable: unknown }).editable).toBe('function'));
    const col = el.gridEngine.getState().columns[2] as { editable: (row: unknown) => boolean };
    const s = el.gridEngine.getState();
    expect(col.editable(s.visibleRows[0])).toBe(true);
    expect(col.editable(s.visibleRows[1])).toBe(false);
    // The double click opens an editor only where it is allowed
    cell(el, 1, 2).dispatchEvent(new MouseEvent('dblclick', { bubbles: true, composed: true }));
    await new Promise((r) => setTimeout(r, 20));
    expect(el.shadowRoot!.querySelector(`${S.cell}[data-ci="2"] input`)).toBeNull();
    cell(el, 0, 2).dispatchEvent(new MouseEvent('dblclick', { bubbles: true, composed: true }));
    await vi.waitFor(() => expect(el.shadowRoot!.querySelector('input')).not.toBeNull());
  });

  it('adds to editable: false', async () => {
    const el = mount([{ key: 'name', title: 'Name', width: 100, editable: false, editableWhen: 'true' }], { editable: '' });
    await vi.waitFor(() => expect(typeof (el.columns[0] as { editable: unknown }).editable).toBe('function'));
    const col = el.gridEngine.getState().columns[0] as { editable: (row: unknown) => boolean };
    expect(col.editable(el.gridEngine.getState().visibleRows[0])).toBe(false);
  });
});
