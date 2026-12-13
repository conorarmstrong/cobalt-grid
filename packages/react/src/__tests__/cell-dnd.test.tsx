import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { CobaltGrid, type CobaltGridApi, type CobaltGridProps } from '../components/CobaltGrid.js';
import { htmlToTsv, tsvToHtml } from '../components/grid/cellDnd.js';

type Rec = { id: string; a: string; b: string; n: number };

beforeAll(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

const live: Root[] = [];
afterEach(() => {
  for (const r of live.splice(0)) act(() => r.unmount());
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

async function mount(props: Partial<CobaltGridProps<Rec>> = {}) {
  const el = document.createElement('div');
  document.body.appendChild(el);
  const root = createRoot(el);
  live.push(root);
  let api: CobaltGridApi<Rec> | null = null;
  const rows: Rec[] = [1, 2, 3].map((i) => ({ id: `r${i}`, a: `a${i}`, b: `b${i}`, n: i }));
  await act(async () => {
    root.render(
      <CobaltGrid<Rec>
        rows={rows}
        getRowId={(d) => d.id}
        rowHeight={30}
        columns={[
          { key: 'a', title: 'A', editable: true },
          { key: 'b', title: 'B', editable: true },
          { key: 'n', title: 'N', dataType: 'number', editable: true },
        ]}
        onGridReady={(a) => (api = a)}
        {...props}
      />
    );
  });
  // The row part loads for the props
  await act(async () => {
    await new Promise((r) => setTimeout(r, 20));
  });
  return { el, api: () => api!, data: () => api!.engine.getState().rawRows.map((r) => r.data) };
}

const cell = (el: HTMLElement, ri: number, ci: number) => el.querySelector(`.cg-body [data-ri="${ri}"] [data-ci="${ci}"]`) as HTMLElement;
const select = (m: Awaited<ReturnType<typeof mount>>, r0: number, c0: number, r1: number, c1: number) =>
  act(() => m.api().engine.setSelectionRanges([{ start: { rowIndex: r0, colIndex: c0 }, end: { rowIndex: r1, colIndex: c1 } }]));
const press = (target: HTMLElement, init: MouseEventInit = {}) =>
  act(() => void target.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0, ...init })));
const release = () => act(() => void window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true })));

function transfer(items: Record<string, string>, files: File[] = []) {
  const store = { ...items };
  return {
    types: [...Object.keys(items), ...(files.length ? ['Files'] : [])],
    files,
    effectAllowed: '',
    dropEffect: '',
    setData: vi.fn((type: string, value: string) => void (store[type] = value)),
    getData: (type: string) => store[type] ?? '',
    store,
  };
}
function fire(target: HTMLElement, type: string, dataTransfer: unknown) {
  const e = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(e, 'dataTransfer', { value: dataTransfer });
  act(() => void target.dispatchEvent(e));
  return e;
}

describe('table text', () => {
  it('turns tab-separated text into a table, with markup escaped, and back', () => {
    expect(tsvToHtml('a<\t1\nb&\t2\n')).toBe('<table><tr><td>a&lt;</td><td>1</td></tr><tr><td>b&amp;</td><td>2</td></tr></table>');
    expect(htmlToTsv('<p>x</p><table><tr><th> A </th><th>B</th></tr><tr><td>1</td><td>2\n 3</td></tr></table>')).toBe('A\tB\n1\t2 3');
    expect(htmlToTsv('<p>no table</p>')).toBeNull();
  });
});

describe('enableCellDragOut', () => {
  it('drags a selected range out as text, tab-separated values and a table', async () => {
    const m = await mount({ enableCellDragOut: true });
    select(m, 0, 0, 1, 1);
    const target = cell(m.el, 1, 1);
    const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 });
    act(() => void target.dispatchEvent(down));
    expect(target.draggable).toBe(true);
    const dt = transfer({});
    fire(target, 'dragstart', dt);
    expect(dt.effectAllowed).toBe('copy');
    expect(dt.store['text/plain']).toBe('a1\tb1\na2\tb2');
    expect(dt.store['text/tab-separated-values']).toBe('a1\tb1\na2\tb2');
    expect(dt.store['text/html']).toBe('<table><tr><td>a1</td><td>b1</td></tr><tr><td>a2</td><td>b2</td></tr></table>');
    fire(target, 'dragend', dt);
    expect(target.draggable).toBe(false);
    // The selection was kept for the drag
    expect(m.api().engine.getState().selectionRanges).toHaveLength(1);
  });

  it('needs Alt for a single cell, and leaves a cell outside the range alone', async () => {
    const m = await mount({ enableCellDragOut: true });
    select(m, 0, 0, 0, 0);
    press(cell(m.el, 0, 0));
    expect(cell(m.el, 0, 0).draggable).toBe(false);
    press(cell(m.el, 0, 0), { altKey: true });
    expect(cell(m.el, 0, 0).draggable).toBe(true);
    release();
    expect(cell(m.el, 0, 0).draggable).toBe(false);
    select(m, 0, 0, 1, 1);
    press(cell(m.el, 2, 2));
    expect(cell(m.el, 2, 2).draggable).toBe(false);
  });

  it('selects the cell on a click that does not drag, as an ordinary press would', async () => {
    const m = await mount({ enableCellDragOut: true });
    select(m, 0, 0, 1, 1);
    press(cell(m.el, 1, 1));
    release();
    expect(m.api().engine.getState().activeCell).toMatchObject({ rowIndex: 1, colIndex: 1 });
  });

  it('does nothing when the prop is off, and onBeforeCopy can refuse', async () => {
    const off = await mount({});
    select(off, 0, 0, 1, 1);
    press(cell(off.el, 1, 1));
    expect(cell(off.el, 1, 1).draggable).toBe(false);
    const refused = await mount({ enableCellDragOut: true, onBeforeCopy: () => false });
    select(refused, 0, 0, 1, 1);
    press(cell(refused.el, 1, 1));
    expect(cell(refused.el, 1, 1).draggable).toBe(false);
  });
});

describe('enableCellDrop', () => {
  it('pastes dropped text from the cell it lands on, as a paste does', async () => {
    const onPasteResult = vi.fn();
    const m = await mount({ enableCellDrop: true, onPasteResult });
    const target = cell(m.el, 1, 0);
    const dt = transfer({ 'text/plain': 'x\ty\n7\t8' });
    expect(fire(target, 'dragover', dt).defaultPrevented).toBe(true);
    expect(target.classList.contains('cg-drop-cell')).toBe(true);
    expect(dt.dropEffect).toBe('copy');
    fire(target, 'drop', dt);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 5));
    });
    expect(target.classList.contains('cg-drop-cell')).toBe(false);
    expect(m.data()[1]).toMatchObject({ a: 'x', b: 'y' });
    expect(m.data()[2]).toMatchObject({ a: '7', b: '8' });
    expect(onPasteResult).toHaveBeenCalled();
  });

  it('reads a table from dropped HTML, and the text of a dropped file', async () => {
    const m = await mount({ enableCellDrop: true });
    fire(cell(m.el, 0, 0), 'drop', transfer({ 'text/html': '<table><tr><td>h1</td><td>h2</td></tr></table>' }));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 5));
    });
    expect(m.data()[0]).toMatchObject({ a: 'h1', b: 'h2' });
    const file = new File(['f1,f2'], 'rows.txt', { type: 'text/plain' });
    fire(cell(m.el, 2, 0), 'drop', transfer({}, [file]));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 10));
    });
    expect(m.data()[2].a).toBe('f1,f2');
  });

  it('leaves row drags, other drops and a grid with the prop off alone', async () => {
    const m = await mount({ enableCellDrop: true });
    const row = fire(cell(m.el, 0, 0), 'dragover', transfer({ 'text/plain': 'r1', 'application/x-cobalt-rows': '1' }));
    expect(row.defaultPrevented).toBe(false);
    expect(fire(cell(m.el, 0, 0), 'dragover', transfer({ 'image/png': 'x' })).defaultPrevented).toBe(false);
    const off = await mount({});
    expect(fire(cell(off.el, 0, 0), 'dragover', transfer({ 'text/plain': 'x' })).defaultPrevented).toBe(false);
  });

  it('leaves a dropped file to fileImport when that is set', async () => {
    const m = await mount({ enableCellDrop: true, fileImport: true });
    const file = new File(['z'], 'rows.txt', { type: 'text/plain' });
    fire(cell(m.el, 0, 0), 'dragover', transfer({}, [file]));
    expect(cell(m.el, 0, 0).classList.contains('cg-drop-cell')).toBe(false);
  });

  it('does not paste into a read-only grid', async () => {
    const m = await mount({ enableCellDrop: true, readOnly: true });
    fire(cell(m.el, 0, 0), 'drop', transfer({ 'text/plain': 'nope' }));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 5));
    });
    expect(m.data()[0].a).toBe('a1');
  });
});
