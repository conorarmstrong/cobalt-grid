import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { CellMerge, CellNote, ColourScale, ConditionalFormat } from '@cobalt-grid/core';
import { ColourScaleLegend } from '../components/ColourScaleLegend.js';
import { CobaltGrid, type CobaltGridApi, type CobaltGridProps } from '../components/CobaltGrid.js';
import type { CobaltGridColumn } from '../components/grid/GridRow.js';
import { preload } from '../components/lazyParts.js';

type Rec = Record<string, unknown>;

beforeAll(async () => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  await preload();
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
  { key: 'a', title: 'A', dataType: 'number', width: 100 },
  { key: 'b', title: 'B', dataType: 'number', width: 100 },
  { key: 'c', title: 'C', width: 100 },
];
const ROWS: Rec[] = [1, 2, 3, 4].map((n) => ({ id: n, a: n * 10, b: n, c: `row ${n}` }));

function mount(props: Partial<CobaltGridProps<Rec>> = {}) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  let api!: CobaltGridApi<Rec>;
  act(() =>
    root.render(<CobaltGrid<Rec> rows={ROWS} columns={COLUMNS} getRowId={(d) => d.id as number} onGridReady={(a) => (api = a)} {...props} />)
  );
  live.push({ root, container });
  return { container, rerender: (next: Partial<CobaltGridProps<Rec>>) => act(() => root.render(<CobaltGrid<Rec> rows={ROWS} columns={COLUMNS} getRowId={(d) => d.id as number} {...props} {...next} />)), get api() { return api; } };
}

const cell = (c: HTMLElement, ri: number, ci: number) => c.querySelector<HTMLElement>(`.cg-body [data-ri="${ri}"] [data-ci="${ci}"]`);
const down = (el: Element, init: MouseEventInit = {}) =>
  act(() => {
    el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0, ...init }));
    window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
  });
const contextMenu = (c: HTMLElement, ri: number, ci: number) =>
  act(() => {
    cell(c, ri, ci)!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 50, clientY: 50 }));
  });
const menuItem = (label: string) => [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((m) => m.textContent?.includes(label));
const click = (el: Element) => act(() => el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })));

describe('notes', () => {
  const notes: CellNote[] = [{ rowId: 2, colKey: 'b', text: 'Check this' }];
  it('marks a cell that has a note and reads it out', () => {
    const m = mount({ cellNotes: notes });
    const c = cell(m.container, 1, 1)!;
    expect(c.classList.contains('cg-cell-note')).toBe(true);
    expect(c.getAttribute('aria-description')).toBe('Check this');
    expect(c.title).toBe('Check this');
    expect(cell(m.container, 0, 1)!.classList.contains('cg-cell-note')).toBe(false);
  });
  it('adds a note from the cell menu and reports it', async () => {
    const onChange = vi.fn();
    const m = mount({ enableCellNotes: true, onCellNotesChange: onChange, cellNotes: [] });
    down(cell(m.container, 0, 0)!);
    contextMenu(m.container, 0, 0);
    click(menuItem('Add note')!);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    const box = document.querySelector<HTMLTextAreaElement>('textarea.cg-note-text')!;
    expect(box).toBeTruthy();
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(box, 'hello');
      box.dispatchEvent(new Event('input', { bubbles: true }));
    });
    click([...document.querySelectorAll('.cg-sheet-actions button')].find((b) => b.textContent === 'Save')!);
    expect(onChange).toHaveBeenCalledWith([{ rowId: 1, colKey: 'a', text: 'hello' }], { rowId: 1, colKey: 'a', text: 'hello' });
  });
  it('opens the editor with Shift+F2', async () => {
    const m = mount({ enableCellNotes: true });
    down(cell(m.container, 1, 1)!);
    act(() => {
      m.container.querySelector('.cg-viewport')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'F2', shiftKey: true, bubbles: true, cancelable: true }));
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(document.querySelector('textarea.cg-note-text')).toBeTruthy();
  });
  it('draws no notes and offers no menu item without the props', () => {
    const m = mount();
    down(cell(m.container, 0, 0)!);
    contextMenu(m.container, 0, 0);
    expect(menuItem('Add note')).toBeUndefined();
    expect(menuItem('Merge cells')).toBeUndefined();
    expect(menuItem('Conditional formatting')).toBeUndefined();
  });
});

describe('merged cells', () => {
  it('draws a merge as one cell', () => {
    const merges: CellMerge[] = [{ rowId: 2, colKey: 'a', rowSpan: 2, colSpan: 2 }];
    const m = mount({ mergedCells: merges });
    expect(cell(m.container, 1, 0)).toBeTruthy();
    expect(cell(m.container, 1, 1)).toBeNull();
    expect(cell(m.container, 2, 0)).toBeNull();
  });
  it('a value without a callback is applied again when it changes by value', () => {
    const m = mount({ mergedCells: [{ rowId: 2, colKey: 'a', rowSpan: 2, colSpan: 2 }] });
    expect(cell(m.container, 1, 1)).toBeNull();
    m.rerender({ mergedCells: [{ rowId: 2, colKey: 'a', rowSpan: 2, colSpan: 2 }] });
    expect(cell(m.container, 1, 1)).toBeNull();
    m.rerender({ mergedCells: [] });
    expect(cell(m.container, 1, 1)).toBeTruthy();
  });
  it('merges the selection from the cell menu and unmerges it again', () => {
    const onChange = vi.fn();
    const m = mount({ enableMergeCells: true, onMergedCellsChange: onChange, mergedCells: [] });
    down(cell(m.container, 0, 0)!);
    down(cell(m.container, 1, 1)!, { shiftKey: true });
    contextMenu(m.container, 1, 1);
    click(menuItem('Merge cells')!);
    expect(onChange).toHaveBeenCalledWith([{ rowId: 1, colKey: 'a', rowSpan: 2, colSpan: 2 }]);
    m.rerender({ mergedCells: [{ rowId: 1, colKey: 'a', rowSpan: 2, colSpan: 2 }] });
    expect(cell(m.container, 0, 1)).toBeNull();
    down(cell(m.container, 0, 0)!);
    contextMenu(m.container, 0, 0);
    expect(menuItem('Merge cells')).toBeUndefined();
    click(menuItem('Unmerge cells')!);
    expect(onChange).toHaveBeenLastCalledWith([]);
  });
});

describe('conditional formats', () => {
  const formats: ConditionalFormat[] = [{ id: 'r', columns: ['a'], operator: 'gt', value: 25, style: { backgroundColor: 'rgb(255, 199, 206)', bold: true } }];
  it('styles the cells that pass', () => {
    const m = mount({ conditionalFormats: formats });
    expect(cell(m.container, 2, 0)!.style.backgroundColor).toBe('rgb(255, 199, 206)');
    expect(cell(m.container, 2, 0)!.style.fontWeight).toBe('700');
    expect(cell(m.container, 0, 0)!.style.backgroundColor).toBe('');
    expect(cell(m.container, 2, 1)!.style.backgroundColor).toBe('');
  });
  it('draws again when the rules change', () => {
    const m = mount({ conditionalFormats: formats, onConditionalFormatsChange: () => undefined });
    m.rerender({ conditionalFormats: [], onConditionalFormatsChange: () => undefined });
    expect(cell(m.container, 2, 0)!.style.backgroundColor).toBe('');
  });
  it('adds a rule from the dialog', async () => {
    const onChange = vi.fn();
    const m = mount({ enableConditionalFormatting: true, onConditionalFormatsChange: onChange, conditionalFormats: [] });
    down(cell(m.container, 0, 0)!);
    contextMenu(m.container, 0, 0);
    click(menuItem('Conditional formatting')!);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    const set = (el: HTMLInputElement, v: string) =>
      act(() => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, v);
        el.dispatchEvent(new Event('input', { bubbles: true }));
      });
    const inputs = document.querySelectorAll<HTMLInputElement>('.cg-sheet-form input');
    set(inputs[0], '25');
    click([...document.querySelectorAll('.cg-sheet-actions button')].find((b) => b.textContent === 'Add rule')!);
    const arg = onChange.mock.calls[0][0].formats[0];
    expect(arg).toMatchObject({ columns: ['a'], operator: 'gt', value: 25 });
    expect(arg.style.backgroundColor).toBe('#ffc7ce');
  });
});

describe('named ranges', () => {
  const rows: Rec[] = [1, 2, 3, 4].map((n) => ({ id: n, a: n * 10, b: n, c: n === 4 ? '=SUM(Sales)' : '' }));
  it('lets a formula use a name, and follows a change of the map', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    const draw = (names: Record<string, string>) =>
      act(() => root.render(<CobaltGrid<Rec> rows={rows} columns={COLUMNS} getRowId={(d) => d.id as number} namedRanges={names} />));
    live.push({ root, container });
    draw({ Sales: 'B1:B3' });
    expect(cell(container, 3, 2)!.textContent).toBe('6');
    draw({ Sales: 'A1:A3' });
    expect(cell(container, 3, 2)!.textContent).toBe('60');
    draw({});
    expect(cell(container, 3, 2)!.textContent).toBe('#NAME?');
  });
  it('lists names with the suggestions', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    act(() => root.render(<CobaltGrid<Rec> rows={rows} columns={COLUMNS.map((c) => ({ ...c, editable: true }))} getRowId={(d) => d.id as number} namedRanges={{ Sales: 'B1:B3' }} />));
    live.push({ root, container });
    down(cell(container, 0, 2)!);
    act(() => {
      container.querySelector('.cg-viewport')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'F2', bubbles: true, cancelable: true }));
    });
    const input = container.querySelector<HTMLInputElement>('.cg-cell-editor')!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, '=Sal');
      input.setSelectionRange(4, 4);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect([...document.querySelectorAll('[role="option"]')].map((o) => o.textContent)).toContain('Sales');
  });
});

describe('undo of merges and notes', () => {
  const key = (c: HTMLElement, init: KeyboardEventInit) =>
    act(() => {
      c.querySelector('.cg-viewport')!.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }));
    });
  it('undoes and redoes a merge and an unmerge', () => {
    const m = mount({ enableMergeCells: true });
    down(cell(m.container, 0, 0)!);
    down(cell(m.container, 1, 1)!, { shiftKey: true });
    contextMenu(m.container, 1, 1);
    click(menuItem('Merge cells')!);
    expect(cell(m.container, 0, 1)).toBeNull();
    key(m.container, { key: 'z', ctrlKey: true });
    expect(cell(m.container, 0, 1)).toBeTruthy();
    key(m.container, { key: 'z', ctrlKey: true, shiftKey: true });
    expect(cell(m.container, 0, 1)).toBeNull();
    down(cell(m.container, 0, 0)!);
    contextMenu(m.container, 0, 0);
    click(menuItem('Unmerge cells')!);
    expect(cell(m.container, 0, 1)).toBeTruthy();
    key(m.container, { key: 'z', ctrlKey: true });
    expect(cell(m.container, 0, 1)).toBeNull();
  });
  it('undoes a merge without clobbering merges replaced from outside', () => {
    const m = mount({ enableMergeCells: true });
    down(cell(m.container, 0, 0)!);
    down(cell(m.container, 1, 1)!, { shiftKey: true });
    contextMenu(m.container, 1, 1);
    click(menuItem('Merge cells')!);
    expect(cell(m.container, 0, 1)).toBeNull();
    m.rerender({ enableMergeCells: true, mergedCells: [{ rowId: 3, colKey: 'a', rowSpan: 2, colSpan: 1 }] });
    expect(cell(m.container, 3, 0)).toBeNull();
    key(m.container, { key: 'z', ctrlKey: true });
    expect(cell(m.container, 0, 1)).toBeTruthy();
    expect(cell(m.container, 3, 0)).toBeNull();
    key(m.container, { key: 'z', ctrlKey: true, shiftKey: true });
    expect(cell(m.container, 0, 1)).toBeNull();
    expect(cell(m.container, 3, 0)).toBeNull();
  });
  it('undoes and redoes adding a note', async () => {
    const onChange = vi.fn();
    const m = mount({ enableCellNotes: true, onCellNotesChange: onChange });
    down(cell(m.container, 0, 0)!);
    contextMenu(m.container, 0, 0);
    click(menuItem('Add note')!);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    const box = document.querySelector<HTMLTextAreaElement>('textarea.cg-note-text')!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(box, 'hi');
      box.dispatchEvent(new Event('input', { bubbles: true }));
    });
    click([...document.querySelectorAll('.cg-sheet-actions button')].find((b) => b.textContent === 'Save')!);
    expect(cell(m.container, 0, 0)!.classList.contains('cg-cell-note')).toBe(true);
    key(m.container, { key: 'z', ctrlKey: true });
    expect(cell(m.container, 0, 0)!.classList.contains('cg-cell-note')).toBe(false);
    expect(onChange).toHaveBeenLastCalledWith([], expect.objectContaining({ text: null }));
    key(m.container, { key: 'z', ctrlKey: true, shiftKey: true });
    expect(cell(m.container, 0, 0)!.classList.contains('cg-cell-note')).toBe(true);
  });
  it('undoes removing a note', () => {
    const m = mount({ enableCellNotes: true, cellNotes: [{ rowId: 1, colKey: 'a', text: 'keep' }] });
    down(cell(m.container, 0, 0)!);
    contextMenu(m.container, 0, 0);
    click(menuItem('Delete note')!);
    expect(cell(m.container, 0, 0)!.classList.contains('cg-cell-note')).toBe(false);
    key(m.container, { key: 'z', ctrlKey: true });
    expect(cell(m.container, 0, 0)!.title).toBe('keep');
  });
});

describe('colour scales', () => {
  const scale: ColourScale = { id: 's', columns: ['a'], colours: ['#000000', '#ffffff'] };
  it('shades the numbers of a column between the colours', () => {
    const m = mount({ colourScales: [scale] });
    expect(cell(m.container, 0, 0)!.style.backgroundColor).toBe('rgb(0, 0, 0)');
    expect(cell(m.container, 3, 0)!.style.backgroundColor).toBe('rgb(255, 255, 255)');
    expect(cell(m.container, 1, 0)!.style.backgroundColor).toBe('rgb(85, 85, 85)');
    expect(cell(m.container, 1, 0)!.style.color).toBe('rgb(255, 255, 255)');
    expect(cell(m.container, 0, 1)!.style.backgroundColor).toBe('');
  });
  it('draws again when the scales change', () => {
    const m = mount({ colourScales: [scale] });
    m.rerender({ colourScales: [{ ...scale, colours: ['#ff0000', '#ff0000'] }] });
    expect(cell(m.container, 0, 0)!.style.backgroundColor).toBe('rgb(255, 0, 0)');
  });
  it('lets a conditional format that matches win', () => {
    const m = mount({
      colourScales: [scale],
      conditionalFormats: [{ id: 'r', columns: ['a'], operator: 'gt', value: 25, style: { backgroundColor: 'rgb(255, 199, 206)' } }],
    });
    expect(cell(m.container, 2, 0)!.style.backgroundColor).toBe('rgb(255, 199, 206)');
    expect(cell(m.container, 0, 0)!.style.backgroundColor).toBe('rgb(0, 0, 0)');
  });
  it('works out the scale again when a value changes', () => {
    const m = mount({ colourScales: [scale] });
    act(() => void m.api.engine.updateCell(4, 'a', 1000));
    expect(cell(m.container, 3, 0)!.style.backgroundColor).toBe('rgb(255, 255, 255)');
    expect(cell(m.container, 1, 0)!.style.backgroundColor).not.toBe('rgb(85, 85, 85)');
  });
});

describe('ColourScaleLegend', () => {
  const render = (el: React.ReactElement) => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    live.push({ root, container });
    act(() => root.render(el));
    return container;
  };
  it('shows the bar and the numbers, from values or a domain', () => {
    const s: ColourScale = { id: 'x', colours: ['#ff0000', '#ffff00', '#00ff00'] };
    const c = render(<ColourScaleLegend scale={s} values={[1, 2, 9]} label="Sales" />);
    const key = c.querySelector('[role="img"]') as HTMLElement;
    expect(key.getAttribute('aria-label')).toBe('Sales: 1, 2, 9');
    expect(key.textContent).toBe('Sales129');
    expect((key.children[1] as HTMLElement).style.background).toContain('linear-gradient');
    const d = render(<ColourScaleLegend scale={{ id: 'y', colours: ['#000', '#fff'] }} domain={{ min: 0, max: 100 }} format={(n) => `${n}%`} />);
    expect(d.textContent).toBe('0%100%');
  });
  it('draws nothing without numbers or with a bad scale', () => {
    expect(render(<ColourScaleLegend scale={{ id: 'y', colours: ['#000', '#fff'] }} values={['a']} />).innerHTML).toBe('');
    expect(render(<ColourScaleLegend scale={{ id: 'y', colours: ['red', 'blue'] }} domain={{ min: 0, max: 1 }} />).innerHTML).toBe('');
  });
});
