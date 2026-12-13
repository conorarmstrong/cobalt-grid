import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { CobaltGridElement, defineCobaltGridElement } from '../index';
import { S } from '../../../../e2e/element-selectors';

defineCobaltGridElement();

type Row = Record<string, unknown>;

function sizeViewport(el: CobaltGridElement, width: number, height: number) {
  const vp = el.shadowRoot!.querySelector(`${S.viewport}`) as HTMLElement;
  Object.defineProperty(vp, 'clientWidth', { configurable: true, get: () => width });
  Object.defineProperty(vp, 'clientHeight', { configurable: true, get: () => height });
  const header = el.shadowRoot!.querySelector('.header') as HTMLElement;
  Object.defineProperty(header, 'offsetHeight', { configurable: true, get: () => 38 });
  vp.dispatchEvent(new Event('scroll'));
}

function mount(): CobaltGridElement<Row> {
  const el = document.createElement('cobalt-grid') as CobaltGridElement<Row>;
  el.setAttribute('editable', '');
  document.body.appendChild(el);
  el.columns = [
    { key: 'a', title: 'A', dataType: 'number', width: 100 },
    { key: 'b', title: 'B', dataType: 'number', width: 100 },
    { key: 'c', title: 'C', dataType: 'number', width: 100 },
  ];
  // Column A sums to 17. The last row holds the formulas, loaded as A1 text.
  el.rows = [
    { id: 'r1', a: 5 },
    { id: 'r2', a: 3 },
    { id: 'r3', a: 8 },
    { id: 'r4', a: 1 },
    { id: 'tot', b: '=SUM(A:A)', c: '=A1+A2' },
  ];
  sizeViewport(el, 800, 300);
  return el;
}

const q = (el: CobaltGridElement, sel: string) => el.shadowRoot!.querySelector(sel) as HTMLElement;
const cellFor = (el: CobaltGridElement, rowId: string, ci: number) => {
  const ri = el.gridEngine.getState().visibleRows.findIndex((r) => r.id === rowId);
  return q(el, `${S.row}[data-ri="${ri}"] ${S.cell}[data-ci="${ci}"]`);
};
const mouseDown = (target: HTMLElement) =>
  target.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }));
const press = (el: CobaltGridElement, key: string, init: KeyboardEventInit = {}) =>
  q(el, '.grid').dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }));

beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
});

afterEach(() => {
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

describe('custom element stable references', () => {
  it('keeps formula results when the grid is sorted', () => {
    const el = mount();
    expect(cellFor(el, 'tot', 1).textContent).toContain('17');
    expect(cellFor(el, 'tot', 2).textContent).toContain('8');
    el.gridEngine.setSortModel([{ colKey: 'a', direction: 'desc' }]);
    expect(cellFor(el, 'tot', 1).textContent).toContain('17');
    // =A1+A2 was loaded against the first two records in data order: 5 and 3
    expect(cellFor(el, 'tot', 2).textContent).toContain('8');
    el.gridEngine.setSortModel([{ colKey: 'a', direction: 'asc' }]);
    expect(cellFor(el, 'tot', 1).textContent).toContain('17');
    expect(cellFor(el, 'tot', 2).textContent).toContain('8');
  });

  it('copies computed values after a sort', () => {
    const el = mount();
    el.gridEngine.setSortModel([{ colKey: 'a', direction: 'asc' }]);
    const ri = el.gridEngine.getState().visibleRows.findIndex((r) => r.id === 'tot');
    mouseDown(cellFor(el, 'tot', 1));
    press(el, 'ArrowRight', { shiftKey: true });
    expect(ri).toBeGreaterThan(-1);
    expect(el.copySelection()).toBe('17\t8');
  });

  it('shows A1 text for the view in the editor and binds a typed formula on commit', () => {
    const el = mount();
    el.gridEngine.setSortModel([{ colKey: 'a', direction: 'asc' }]);
    // Ascending: r4 (1), r2 (3), r1 (5), r3 (8), then the total row
    const order = el.gridEngine.getState().visibleRows.map((r) => String(r.id));
    const at = (id: string) => order.indexOf(id) + 1;
    mouseDown(cellFor(el, 'tot', 2));
    press(el, 'Enter');
    let input = q(el, `input${S.cellInput}`) as HTMLInputElement;
    expect(input.value).toBe(`=A${at('r1')}+A${at('r2')}`);
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));

    mouseDown(cellFor(el, 'r1', 1));
    press(el, 'Enter');
    input = q(el, `input${S.cellInput}`) as HTMLInputElement;
    input.value = '=A1*10';
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    // A1 in the sorted view is r4, whose value is 1
    expect(String(el.gridEngine.getRowById('r1')?.data.b)).toBe('=[r4|a]*10');
    expect(cellFor(el, 'r1', 1).textContent).toContain('10');

    el.gridEngine.setSortModel([{ colKey: 'a', direction: 'desc' }]);
    expect(cellFor(el, 'r1', 1).textContent).toContain('10');
    mouseDown(cellFor(el, 'r1', 1));
    press(el, 'Enter');
    input = q(el, `input${S.cellInput}`) as HTMLInputElement;
    const desc = el.gridEngine.getState().visibleRows.map((r) => String(r.id));
    expect(input.value).toBe(`=A${desc.indexOf('r4') + 1}*10`);
  });

  it('never exports bound text', () => {
    const el = mount();
    el.gridEngine.setSortModel([{ colKey: 'a', direction: 'asc' }]);
    mouseDown(cellFor(el, 'r2', 1));
    press(el, 'Enter');
    const input = q(el, `input${S.cellInput}`) as HTMLInputElement;
    input.value = '=SUM(A:A)';
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    expect(String(el.gridEngine.getRowById('r2')?.data.b)).toBe('=SUM([*|a]:[*|a])');
    const csv = el.exportCSV();
    expect(csv).toContain('=SUM(A:A)');
    expect(csv).not.toContain('|');
    expect(el.exportJSON()).not.toContain('|');
  });

  it('refreshes formulas after invalidateCaches', () => {
    const el = mount();
    let factor = 1;
    el.columns = [
      { key: 'a', title: 'A', dataType: 'number', width: 100, valueGetter: (row) => Number(row.data.a ?? 0) * factor },
      { key: 'b', title: 'B', dataType: 'number', width: 100 },
      { key: 'c', title: 'C', dataType: 'number', width: 100 },
    ];
    expect(cellFor(el, 'tot', 1).textContent).toContain('17');
    factor = 2;
    el.gridEngine.invalidateCaches();
    expect(cellFor(el, 'tot', 1).textContent).toContain('34');
  });
});
