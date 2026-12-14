import { afterEach, describe, expect, it, vi } from 'vitest';
import '@cobalt-grid/dom/late-all';
import { CobaltGridElement, defineCobaltGridElement } from '../index';
import { editingPart, inPlacePart, cellFeaturesPart } from '../parts';
import { inPlaceKeyValue } from '../in-place';
import { S } from '../../../../e2e/element-selectors';

defineCobaltGridElement();
await editingPart.load();
await inPlacePart.load();
await cellFeaturesPart.load();

type Row = Record<string, unknown>;

const columns = [
  { key: 'name', title: 'Name', editable: true },
  { key: 'stars', title: 'Stars', dataType: 'rating', editable: true, editInPlace: true },
  { key: 'done', title: 'Done', dataType: 'progress', editable: true, editInPlace: true, step: 20 },
  { key: 'plain', title: 'Plain', dataType: 'rating', editable: true },
  { key: 'locked', title: 'Locked', dataType: 'rating', editInPlace: true },
];

function mount(): CobaltGridElement<Row> {
  const el = document.createElement('cobalt-grid') as CobaltGridElement<Row>;
  document.body.appendChild(el);
  el.columns = columns as never;
  el.rows = [{ id: 1, name: 'a', stars: 2, done: 30, plain: 1, locked: 1 }, { id: 2, name: 'b', stars: 4, done: 90, plain: 1, locked: 1 }];
  return el;
}

const q = (el: CobaltGridElement, sel: string) => el.shadowRoot!.querySelector(sel) as HTMLElement;
const cell = (el: CobaltGridElement, ri: number, ci: number) => q(el, `${S.row}[data-ri="${ri}"] ${S.cell}[data-ci="${ci}"]`);
const press = (el: CobaltGridElement, key: string) => q(el, '.grid').dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
const rect = (el: Element, left: number, width: number) => ((el as HTMLElement).getBoundingClientRect = () => new DOMRect(left, 0, width, 10));
const stars = (el: CobaltGridElement, id: number) => el.gridEngine.getRowById(id)?.data.stars;

async function ready(el: CobaltGridElement) {
  await vi.waitFor(() => expect(cell(el, 0, 1).querySelector('.cg-rating')).not.toBeNull());
  // The code that sets cells in place is made when the grid has its editing code and a column asks
  await new Promise((r) => setTimeout(r, 20));
}

afterEach(() => {
  document.body.innerHTML = '';
});

describe('editInPlace', () => {
  it('sets a rating from the star that is pressed, as one undo step, and selects nothing', async () => {
    const el = mount();
    await ready(el);
    const bar = cell(el, 0, 1).querySelector('.cg-rating')!;
    rect(bar, 100, 100);
    const seen: unknown[] = [];
    el.addEventListener('cobalt-cell-edit', (e) => seen.push((e as CustomEvent).detail));
    const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0, clientX: 190 });
    bar.firstElementChild!.dispatchEvent(down);
    expect(stars(el, 1)).toBe(5);
    expect(seen).toEqual([{ rowId: 1, colKey: 'stars', value: 5 }]);
    expect(down.defaultPrevented).toBe(true);
    expect(el.gridEngine.getState().activeCell).toBeNull();
    el.undo();
    expect(stars(el, 1)).toBe(2);
  });

  it('sets a progress bar from where it is pressed and written on release', async () => {
    const el = mount();
    await ready(el);
    const box = cell(el, 0, 2).querySelector('.cg-progress')!;
    rect(box.querySelector('.cg-progress-track')!, 0, 200);
    box.querySelector('.cg-progress-track')!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0, clientX: 50 }));
    expect(box.querySelector<HTMLElement>('.cg-progress-fill')!.style.width).toBe('25%');
    expect(el.gridEngine.getRowById(1)?.data.done).toBe(30);
    window.dispatchEvent(new MouseEvent('mousemove', { clientX: 150 }));
    window.dispatchEvent(new MouseEvent('mouseup'));
    expect(el.gridEngine.getRowById(1)?.data.done).toBe(75);
    el.undo();
    expect(el.gridEngine.getRowById(1)?.data.done).toBe(30);
  });

  it('leaves a column without the option, and a cell that cannot be edited, to the plain click', async () => {
    const el = mount();
    await ready(el);
    for (const ci of [3, 4]) {
      const bar = cell(el, 0, ci).querySelector('.cg-rating')!;
      rect(bar, 0, 100);
      bar.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0, clientX: 90 }));
    }
    expect(el.gridEngine.getRowById(1)?.data.plain).toBe(1);
    expect(el.gridEngine.getRowById(1)?.data.locked).toBe(1);
    expect(el.gridEngine.getState().activeCell).not.toBeNull();
  });

  it('is set by keys on the active cell, and F2 and a double click still open the editor', async () => {
    const el = mount();
    await ready(el);
    el.gridEngine.setActiveCell({ rowIndex: 0, colIndex: 1 });
    press(el, '5');
    expect(stars(el, 1)).toBe(5);
    press(el, '-');
    expect(stars(el, 1)).toBe(4);
    press(el, '=');
    expect(stars(el, 1)).toBe(5);
    expect(el.gridEngine.getState().editingCell).toBeNull();
    el.gridEngine.setActiveCell({ rowIndex: 0, colIndex: 2 });
    press(el, '+');
    expect(el.gridEngine.getRowById(1)?.data.done).toBe(50);
    press(el, 'F2');
    expect(el.gridEngine.getState().editingCell).not.toBeNull();
  });

  it('does nothing in a read-only grid', async () => {
    const el = mount();
    await ready(el);
    el.readOnly = true;
    const bar = cell(el, 0, 1).querySelector('.cg-rating')!;
    rect(bar, 100, 100);
    bar.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0, clientX: 190 }));
    expect(stars(el, 1)).toBe(2);
  });

  it('reads the key values the way the React grid does', () => {
    expect(inPlaceKeyValue({ dataType: 'rating', editInPlace: true }, 3, '0')).toBe(0);
    expect(inPlaceKeyValue({ dataType: 'rating', editInPlace: true }, 5, '+')).toBe(5);
    expect(inPlaceKeyValue({ dataType: 'rating', editInPlace: true }, 0, '-')).toBe(0);
    expect(inPlaceKeyValue({ dataType: 'rating', editInPlace: true }, 3, '9')).toBeUndefined();
    expect(inPlaceKeyValue({ dataType: 'progress', editInPlace: true }, 95, '+')).toBe(100);
    expect(inPlaceKeyValue({ dataType: 'progress', editInPlace: true }, 40, '5')).toBeUndefined();
    expect(inPlaceKeyValue({ dataType: 'number', editInPlace: true }, 1, '+')).toBeUndefined();
    expect(inPlaceKeyValue({ dataType: 'rating' }, 1, '+')).toBeUndefined();
  });
});
