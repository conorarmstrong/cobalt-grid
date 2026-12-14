import { afterEach, describe, expect, it, vi } from 'vitest';
import '@cobalt-grid/dom/late-all';
import { CobaltGridElement, defineCobaltGridElement } from '../index';
import { editingPart, rowFeaturesPart, selectionPart } from '../parts';
import { S } from '../../../../e2e/element-selectors';

defineCobaltGridElement();
await editingPart.load();
await rowFeaturesPart.load();
await selectionPart.load();

type Row = Record<string, unknown>;

const q = (el: CobaltGridElement, sel: string) => el.shadowRoot!.querySelector(sel) as HTMLElement;
const press = (el: CobaltGridElement, key: string, init: KeyboardEventInit = {}) => q(el, '.grid').dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }));

function mount(attrs: string[] = []): CobaltGridElement<Row> {
  const el = document.createElement('cobalt-grid') as CobaltGridElement<Row>;
  for (const a of attrs) el.setAttribute(a, '');
  document.body.appendChild(el);
  el.columns = [{ key: 'a', title: 'Name', editable: true }];
  el.rows = [{ id: 1, a: 'x' }, { id: 2, a: 'y' }, { id: 3, a: 'z' }];
  return el;
}

afterEach(() => {
  document.body.innerHTML = '';
});

describe('pinned rows', () => {
  it('select by the box of their pinned row, which is not among the visible rows', async () => {
    const el = mount(['row-selection']);
    el.gridEngine.pinRows([2], 'top');
    el.gridEngine.pinRows([3], 'bottom');
    await vi.waitFor(() => expect(el.shadowRoot!.querySelectorAll('.cg-row-pinned input[data-cg-part="rowSelect"]')).toHaveLength(2));
    const boxes = el.shadowRoot!.querySelectorAll<HTMLInputElement>('.cg-row-pinned input[data-cg-part="rowSelect"]');
    boxes[0].click();
    expect([...el.gridEngine.getState().selectedRowIds]).toEqual([2]);
    boxes[1].click();
    expect([...el.gridEngine.getState().selectedRowIds]).toEqual([2, 3]);
    el.shadowRoot!.querySelector<HTMLInputElement>('.cg-row-pinned input[data-cg-part="rowSelect"]')!.click();
    expect([...el.gridEngine.getState().selectedRowIds]).toEqual([3]);
  });

  it('stay read-only, as in the React grid: they open no editor', async () => {
    const el = mount();
    el.gridEngine.pinRows([2], 'top');
    await vi.waitFor(() => expect(el.shadowRoot!.querySelector('.cg-row-pinned')).not.toBeNull());
    el.shadowRoot!.querySelector('.cg-row-pinned .cg-cell-center-zone')!.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    expect(el.gridEngine.getState().editingCell).toBeNull();
  });
});

describe('detail rows', () => {
  async function open(): Promise<CobaltGridElement<Row>> {
    const el = mount();
    el.masterDetail = { enabled: true };
    el.renderDetailRow = (row, box) => void (box.textContent = `detail ${String(row.id)}`);
    el.gridEngine.toggleMasterRowExpanded(1);
    await vi.waitFor(() => expect(q(el, S.row + '.cg-row-detail')).not.toBeNull());
    return el;
  }

  it('are reached with the arrow keys and left again, and the active cell is on them', async () => {
    const el = await open();
    el.gridEngine.setActiveCell({ rowIndex: 0, colIndex: 0 });
    press(el, 'ArrowDown');
    expect(el.gridEngine.getState().activeCell).toMatchObject({ rowIndex: 1, colIndex: 0 });
    expect(el.gridEngine.getState().visibleRows[1].kind).toBe('detail');
    press(el, 'ArrowDown');
    expect(el.gridEngine.getState().activeCell).toMatchObject({ rowIndex: 2, colIndex: 0 });
    press(el, 'ArrowUp');
    press(el, 'ArrowUp');
    expect(el.gridEngine.getState().activeCell).toMatchObject({ rowIndex: 0, colIndex: 0 });
  });

  it('open no editor from the keyboard or a double click', async () => {
    const el = await open();
    el.gridEngine.setActiveCell({ rowIndex: 1, colIndex: 0 });
    press(el, 'F2');
    press(el, 'x');
    expect(el.gridEngine.getState().editingCell).toBeNull();
    q(el, '.cg-row-detail').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    expect(el.gridEngine.getState().editingCell).toBeNull();
  });

  it('is marked as the active cell of the grid while it holds it', async () => {
    const el = await open();
    el.gridEngine.setActiveCell({ rowIndex: 1, colIndex: 0 });
    const id = q(el, S.viewport).getAttribute('aria-activedescendant');
    expect(id).toBeTruthy();
    expect(el.shadowRoot!.getElementById(id!)?.closest('.cg-row-detail')).not.toBeNull();
  });
});
