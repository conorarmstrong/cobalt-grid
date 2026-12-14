import { afterEach, describe, expect, it, vi } from 'vitest';
import '@cobalt-grid/dom/late-all';
import type { ColumnDef } from '@cobalt-grid/core';
import { CobaltGridElement, defineCobaltGridElement } from '../index';
import { editingPart, gesturesPart } from '../parts';
import { S } from '../../../../e2e/element-selectors';

defineCobaltGridElement();
await gesturesPart.load();
await editingPart.load();

type Row = Record<string, unknown>;
const HEAD = 38;
const ROW = 36;

const columns: ColumnDef<Row>[] = [
  { key: 'a', title: 'A', width: 100, editable: true },
  { key: 'n', title: 'N', width: 100, dataType: 'number', editable: true },
  { key: 'b', title: 'B', width: 100, editable: true },
];
const rows = (): Row[] => Array.from({ length: 30 }, (_, i) => ({ id: i + 1, a: `a${i}`, n: i + 1, b: `b${i}` }));

/** jsdom has no layout, so the viewport is given a size */
function mount(attrs: string[] = []): CobaltGridElement<Row> {
  const el = document.createElement('cobalt-grid') as CobaltGridElement<Row>;
  for (const a of attrs) el.setAttribute(a, '');
  document.body.appendChild(el);
  el.columns = columns;
  el.rows = rows();
  const vp = el.shadowRoot!.querySelector(S.viewport) as HTMLElement;
  Object.defineProperty(vp, 'clientWidth', { configurable: true, get: () => 600 });
  Object.defineProperty(vp, 'clientHeight', { configurable: true, get: () => 400 });
  Object.defineProperty(el.shadowRoot!.querySelector(S.header), 'offsetHeight', { configurable: true, get: () => HEAD });
  vp.dispatchEvent(new Event('scroll'));
  return el;
}

const q = (el: CobaltGridElement, sel: string) => el.shadowRoot!.querySelector(sel) as HTMLElement;
const cell = (el: CobaltGridElement, ri: number, ci: number) => q(el, `${S.row}[data-ri="${ri}"] ${S.cell}[data-ci="${ci}"]`);
const at = (ri: number, ci: number) => ({ x: ci * 100 + 50, y: HEAD + ri * ROW + ROW / 2 });

/** jsdom has no PointerEvent */
function pointer(type: string, x: number, y: number, init: MouseEventInit = {}): MouseEvent {
  const e = new MouseEvent(type, { clientX: x, clientY: y, bubbles: true, cancelable: true, button: 0, ...init });
  Object.defineProperty(e, 'pointerId', { value: 1 });
  Object.defineProperty(e, 'pointerType', { value: 'mouse' });
  return e;
}

/** The pointer comes over the grid, and the gestures load */
async function hover(el: CobaltGridElement) {
  q(el, S.viewport).dispatchEvent(pointer('pointerover', 10, HEAD + 10));
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector(S.viewport)).not.toBeNull());
  await new Promise((r) => setTimeout(r, 30));
  // A frame is drawn, which installs the gestures that loaded
  el.gridEngine.setQuickSearch('');
  await new Promise((r) => setTimeout(r, 30));
}

afterEach(() => {
  document.body.innerHTML = '';
});

describe('the pointer gestures of the view in <cobalt-grid>', () => {
  it('load when a pointer first comes over the grid, and not before', async () => {
    const { gesturesPart: part } = await import('../parts');
    expect(part.get()).not.toBeNull();
    const el = mount();
    expect(el.shadowRoot!.querySelector('[data-cg-part="rowResizeEdge"]')).toBeNull();
  });

  it('a drag from a cell selects the range under the pointer', async () => {
    const el = mount();
    await hover(el);
    const start = at(2, 0);
    cell(el, 2, 0).dispatchEvent(pointer('pointerdown', start.x, start.y));
    expect(el.gridEngine.getState().activeCell).toMatchObject({ rowIndex: 2, colIndex: 0 });
    const end = at(4, 2);
    q(el, S.viewport).dispatchEvent(pointer('pointermove', end.x, end.y));
    q(el, S.viewport).dispatchEvent(pointer('pointerup', end.x, end.y));
    const range = el.gridEngine.getState().selectionRanges.at(-1)!;
    expect([range.start.rowIndex, range.start.colIndex, range.end.rowIndex, range.end.colIndex]).toEqual([2, 0, 4, 2]);
    // The press that a gesture took does not select the cell a second time
    cell(el, 2, 0).dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
    expect(el.gridEngine.getState().selectionRanges.at(-1)!.end).toMatchObject({ rowIndex: 4, colIndex: 2 });
  });

  it('shift extends from the active cell and ctrl adds a range, from the press', async () => {
    const el = mount();
    await hover(el);
    cell(el, 1, 0).dispatchEvent(pointer('pointerdown', at(1, 0).x, at(1, 0).y));
    q(el, S.viewport).dispatchEvent(pointer('pointerup', at(1, 0).x, at(1, 0).y));
    cell(el, 3, 1).dispatchEvent(pointer('pointerdown', at(3, 1).x, at(3, 1).y, { shiftKey: true }));
    q(el, S.viewport).dispatchEvent(pointer('pointerup', at(3, 1).x, at(3, 1).y));
    expect(el.gridEngine.getState().selectionRanges.at(-1)!.end).toMatchObject({ rowIndex: 3, colIndex: 1 });
    cell(el, 6, 2).dispatchEvent(pointer('pointerdown', at(6, 2).x, at(6, 2).y, { ctrlKey: true }));
    q(el, S.viewport).dispatchEvent(pointer('pointerup', at(6, 2).x, at(6, 2).y));
    expect(el.gridEngine.getState().selectionRanges).toHaveLength(2);
  });

  it('dragging the fill handle fills the cells it reaches, as one undo step', async () => {
    const el = mount();
    await hover(el);
    el.gridEngine.setSelectionRanges([{ start: { rowIndex: 0, colIndex: 1 }, end: { rowIndex: 1, colIndex: 1 } }]);
    await vi.waitFor(() => expect(q(el, S.fillHandle)).not.toBeNull());
    const handle = q(el, S.fillHandle);
    const from = at(1, 1);
    handle.dispatchEvent(pointer('pointerdown', from.x, from.y));
    const to = at(5, 1);
    q(el, S.viewport).dispatchEvent(pointer('pointermove', to.x, to.y));
    q(el, S.viewport).dispatchEvent(pointer('pointerup', to.x, to.y));
    const n = (id: number) => el.gridEngine.getRowById(id)?.data.n;
    expect([n(3), n(4), n(5), n(6)]).toEqual([3, 4, 5, 6]);
    el.undo();
    expect([n(3), n(6)]).toEqual([3, 6]);
    expect(el.gridEngine.getRowById(1)?.data.n).toBe(1);
  });

  it('a row sets its height by its edge, tells the page, and a double click clears it', async () => {
    const el = mount(['row-resize']);
    const seen: unknown[] = [];
    el.addEventListener('cobalt-row-resized', (e) => seen.push((e as CustomEvent).detail));
    await hover(el);
    const edge = q(el, `${S.row}[data-ri="1"] [data-cg-part="rowResizeEdge"]`);
    expect(edge).not.toBeNull();
    const y = HEAD + 2 * ROW - 2;
    edge.dispatchEvent(pointer('pointerdown', 20, y));
    q(el, S.viewport).dispatchEvent(pointer('pointermove', 20, y + 24));
    q(el, S.viewport).dispatchEvent(pointer('pointerup', 20, y + 24));
    expect(seen).toEqual([{ rowId: 2, height: 60 }]);
    expect(el.gridEngine.getRowHeightOverrides().get(2)).toBe(60);
    q(el, `${S.row}[data-ri="1"] [data-cg-part="rowResizeEdge"]`).dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    expect(el.gridEngine.getRowHeightOverrides().has(2)).toBe(false);
    expect(seen.at(-1)).toEqual({ rowId: 2, height: null });
  });
  it('gives focus back after a press on a cell, and not after a press in the header', async () => {
    const el = mount();
    await hover(el);
    const vp = q(el, S.viewport);
    const focus = vi.spyOn(vp, 'focus');
    cell(el, 1, 0).dispatchEvent(pointer('pointerdown', at(1, 0).x, at(1, 0).y));
    await new Promise((r) => setTimeout(r, 20));
    expect(focus).toHaveBeenCalled();
    focus.mockClear();
    const head = q(el, `${S.header} .cg-header-cell[data-col-key]`);
    head.dispatchEvent(pointer('pointerdown', 50, 10));
    await new Promise((r) => setTimeout(r, 20));
    expect(focus).not.toHaveBeenCalled();
  });
});
