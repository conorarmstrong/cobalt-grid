import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { GridRow } from '@cobalt-grid/core';
import { CobaltGrid, type CobaltGridApi, type CobaltGridProps } from '../components/CobaltGrid.js';
import type { CobaltGridColumn } from '../components/grid/GridRow.js';
import { selectionToolsPart, fillPart } from '../components/lazyParts.js';
import { buildMarks, matchRows } from '../components/grid/selectionTools.js';
import { useCobaltGrid, type PreviewChange, type UseCobaltGridResult } from '../hooks/useCobaltGrid.js';

type Rec = Record<string, unknown>;
type Props = CobaltGridProps<Rec>;

beforeAll(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

const live: Array<{ root: Root; container: HTMLDivElement }> = [];
afterEach(() => {
  for (const { root, container } of live.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
});

const COLUMNS: CobaltGridColumn<Rec>[] = [
  { key: 'name', title: 'Name', width: 120, editable: true },
  { key: 'qty', title: 'Qty', dataType: 'number', width: 100, editable: true },
  { key: 'note', title: 'Note', width: 100, editable: true },
];
const rows = (): Rec[] => ['Alice', 'Bob', 'Carol'].map((name, i) => ({ id: i + 1, name, qty: (i + 1) * 10, note: `n${i}` }));

async function mount(props: Partial<Props> = {}) {
  await act(async () => {
    await Promise.all([selectionToolsPart.load(), fillPart.load()]);
  });
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  let api: CobaltGridApi<Rec> | null = null;
  act(() =>
    root.render(
      <CobaltGrid<Rec>
        rows={rows()}
        columns={COLUMNS}
        getRowId={(d) => d.id as number}
        {...props}
        onGridReady={(a) => {
          api = a;
        }}
      />
    )
  );
  live.push({ root, container });
  return { container, api: () => api as CobaltGridApi<Rec> };
}
type M = Awaited<ReturnType<typeof mount>>;

const viewport = (m: M) => m.container.querySelector('.cg-viewport') as HTMLElement;
const cellAt = (m: M, ri: number, ci: number) => m.container.querySelector(`.cg-body [data-ri="${ri}"] [data-ci="${ci}"]`) as HTMLElement;
const mouse = (el: Element, type: string, shiftKey = false) =>
  act(() => {
    el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, shiftKey }));
  });
const select = (m: M, ri: number, ci: number, to?: [number, number]) => {
  mouse(cellAt(m, ri, ci), 'mousedown');
  act(() => void window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true })));
  if (to) {
    mouse(cellAt(m, to[0], to[1]), 'mousedown', true);
    act(() => void window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true })));
  }
};
const state = (m: M) => m.api().engine.getState();
const data = (m: M, id: number | string) => (m.api().engine.getRowById(id) as GridRow<Rec>).data;
const key = (m: M, k: string) =>
  act(() => {
    viewport(m).dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
  });

function clip(el: Element, type: 'copy' | 'cut' | 'paste', initial: Record<string, string> = {}) {
  const store: Record<string, string> = { ...initial };
  const ev = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(ev, 'clipboardData', { value: { setData: (t: string, v: string) => (store[t] = v), getData: (t: string) => store[t] ?? '' } });
  act(() => {
    el.dispatchEvent(ev);
  });
  return store;
}

describe('rangeHandle (7.200)', () => {
  it('draws a range handle in place of the fill handle, even when the grid is read only', async () => {
    const m = await mount({ rangeHandle: true, readOnly: true });
    select(m, 0, 0);
    expect(m.container.querySelector('.cg-range-handle')).not.toBeNull();
  });

  it('grows and shrinks the selection when dragged, and fills nothing', async () => {
    const m = await mount({ rangeHandle: true });
    select(m, 0, 0);
    const handle = m.container.querySelector('.cg-range-handle') as HTMLElement;
    mouse(handle, 'mousedown');
    mouse(cellAt(m, 2, 1), 'mouseover');
    mouse(cellAt(m, 1, 1), 'mouseover');
    act(() => void window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true })));
    const r = state(m).selectionRanges[0];
    expect([r.start.rowIndex, r.start.colIndex, r.end.rowIndex, r.end.colIndex]).toEqual([0, 0, 1, 1]);
    expect([1, 2, 3].map((id) => data(m, id).name)).toEqual(['Alice', 'Bob', 'Carol']);
  });

  it('leaves the fill handle alone without it', async () => {
    const m = await mount();
    select(m, 0, 0);
    expect(m.container.querySelector('.cg-fill-handle:not(.cg-range-handle)')).not.toBeNull();
    expect(m.container.querySelector('.cg-range-handle')).toBeNull();
  });
});

describe('range highlights (7.202)', () => {
  const box = { start: { rowIndex: 0, colIndex: 0 }, end: { rowIndex: 1, colIndex: 1 } };

  it('draws the prop in its colour, with edges only on the outside of the range', async () => {
    const m = await mount({ rangeHighlights: [{ id: 'a', range: box, color: '#f00', label: 'Late' }] });
    const marks = m.container.querySelectorAll('.cg-mark-h');
    expect(marks).toHaveLength(4);
    expect((marks[0] as HTMLElement).style.getPropertyValue('--cg-mark-color')).toBe('#f00');
    expect(cellAt(m, 0, 0).querySelector('.cg-mark')?.className).toContain('cg-mark-top');
    expect(cellAt(m, 0, 0).querySelector('.cg-mark')?.className).toContain('cg-mark-start');
    expect(cellAt(m, 0, 0).querySelector('.cg-mark')?.className).not.toContain('cg-mark-bottom');
    expect(cellAt(m, 0, 0).querySelector('.cg-sr-only')?.textContent).toBe('Late');
  });

  it('adds, replaces, removes and clears through the api', async () => {
    const m = await mount();
    expect(m.container.querySelector('.cg-mark')).toBeNull();
    act(() => m.api().addRangeHighlight({ id: 'a', range: box, color: 'red' }));
    expect(m.container.querySelectorAll('.cg-mark-h')).toHaveLength(4);
    act(() => m.api().addRangeHighlight({ id: 'a', range: { start: box.start, end: box.start }, color: 'blue' }));
    expect(m.container.querySelectorAll('.cg-mark-h')).toHaveLength(1);
    act(() => m.api().addRangeHighlight({ id: 'b', range: box, color: 'green' }));
    act(() => m.api().removeRangeHighlight('a'));
    expect(m.container.querySelectorAll('.cg-mark-h')).toHaveLength(4);
    act(() => m.api().clearRangeHighlights());
    expect(m.container.querySelector('.cg-mark')).toBeNull();
  });

  it('follows a row by id and drops one that is not on show', async () => {
    const m = await mount({
      sortModel: [{ colKey: 'qty', direction: 'desc' }],
      rangeHighlights: [
        { id: 'bob', range: { start: { rowIndex: 0, colIndex: 0, rowId: 2 }, end: { rowIndex: 0, colIndex: 0, rowId: 2 } }, color: 'red' },
        { id: 'gone', range: { start: { rowIndex: 0, colIndex: 0, rowId: 99 }, end: { rowIndex: 0, colIndex: 0, rowId: 99 } }, color: 'red' },
      ],
    });
    // Sorted by qty descending, Bob is the middle row
    expect(m.container.querySelectorAll('.cg-mark-h')).toHaveLength(1);
    expect(cellAt(m, 1, 0).querySelector('.cg-mark-h')).not.toBeNull();
  });

  it('drops a colour that could load a file', () => {
    const s = { visibleRows: [{ id: 1 }], visibleColumns: [{ key: 'a' }] } as never;
    const marks = buildMarks(s, [{ id: 'x', range: { start: { rowIndex: 0, colIndex: 0 }, end: { rowIndex: 0, colIndex: 0 } }, color: 'url(http://x/y)' }], null, undefined);
    expect(marks[0].color).toBe('');
  });
});

describe('copy outline (7.268)', () => {
  it('outlines the copied range, and Escape takes it off', async () => {
    const m = await mount({ copyOutline: true });
    select(m, 0, 0, [1, 1]);
    expect(m.container.querySelector('.cg-mark-c')).toBeNull();
    clip(viewport(m), 'copy');
    expect(m.container.querySelectorAll('.cg-mark-c')).toHaveLength(4);
    key(m, 'Escape');
    expect(m.container.querySelector('.cg-mark-c')).toBeNull();
  });

  it('goes after a paste or an edit', async () => {
    const m = await mount({ copyOutline: true });
    select(m, 0, 0);
    clip(viewport(m), 'copy');
    expect(m.container.querySelector('.cg-mark-c')).not.toBeNull();
    select(m, 1, 0);
    clip(viewport(m), 'paste', { 'text/plain': 'Zed' });
    expect(m.container.querySelector('.cg-mark-c')).toBeNull();
  });

  it('draws nothing unless asked', async () => {
    const m = await mount();
    select(m, 0, 0);
    clip(viewport(m), 'copy');
    expect(m.container.querySelector('.cg-mark')).toBeNull();
  });

  it('stops the animation for people who ask for less motion', async () => {
    const { readFileSync } = await import('node:fs');
    const css = readFileSync('packages/react/src/styles/cobalt-grid.css', 'utf8');
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\) \{\s*\.cg-mark-c \{\s*animation: none;/);
  });
});

describe('paste modes (7.234)', () => {
  it('overwrite is the default', async () => {
    const m = await mount();
    select(m, 0, 1);
    clip(viewport(m), 'paste', { 'text/plain': '5\n6' });
    expect([1, 2].map((id) => data(m, id).qty)).toEqual([5, 6]);
  });

  it('update writes into the rows whose key matches, and skips the rest', async () => {
    const m = await mount({ pasteMode: 'update', pasteKey: 'name' });
    select(m, 0, 0);
    clip(viewport(m), 'paste', { 'text/plain': 'Carol\t99\nNobody\t5\nAlice\t11' });
    expect([1, 2, 3].map((id) => data(m, id).qty)).toEqual([11, 20, 99]);
    expect(state(m).rawRows).toHaveLength(3);
  });

  it('update matches on the column the paste starts in by default', async () => {
    const m = await mount({ pasteMode: 'update' });
    select(m, 0, 0);
    clip(viewport(m), 'paste', { 'text/plain': 'Bob\t77' });
    expect(data(m, 2).qty).toBe(77);
    expect(data(m, 1).qty).toBe(10);
  });

  it('update skips every row when the paste does not reach the key column', async () => {
    const m = await mount({ pasteMode: 'update', pasteKey: 'name' });
    select(m, 0, 1);
    clip(viewport(m), 'paste', { 'text/plain': '5\n6' });
    expect([1, 2, 3].map((id) => data(m, id).qty)).toEqual([10, 20, 30]);
  });

  it('insert adds every row as a new row and leaves the cells alone', async () => {
    const m = await mount({ pasteMode: 'insert' });
    select(m, 0, 0);
    clip(viewport(m), 'paste', { 'text/plain': 'Dan\t40\nEve\t50' });
    expect(state(m).rawRows.map((r) => r.data.name)).toEqual(['Alice', 'Bob', 'Carol', 'Dan', 'Eve']);
    expect(data(m, 1).name).toBe('Alice');
  });

  it('insert skips the rows where rows cannot be added', async () => {
    const onPasteResult = vi.fn();
    const m = await mount({ pasteMode: 'insert', grouping: { columns: ['note'] }, onPasteResult });
    select(m, 1, 0);
    clip(viewport(m), 'paste', { 'text/plain': 'Dan\t40' });
    expect(onPasteResult).toHaveBeenCalledWith(expect.objectContaining({ applied: 0, skipped: 2 }));
    expect(state(m).rawRows).toHaveLength(3);
  });

  it('matches by key through the helper', () => {
    const s = {
      visibleRows: [
        { id: 1, data: { k: 'a' } },
        { id: 2, data: { k: 'b' } },
        { id: 3, data: { k: 'a' } },
      ],
      visibleColumns: [{ key: 'k', title: 'K' }],
    } as never;
    expect(matchRows(s, [['b'], ['a'], ['z']], 0, 0)).toEqual([1, 0, -1]);
    expect(matchRows(s, [['b']], 0, 1)).toEqual([-1]);
  });

  it('paste special in the cell menu chooses a mode for one paste', async () => {
    const m = await mount();
    select(m, 0, 0);
    const text = 'Dan\t40';
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { readText: () => Promise.resolve(text) } });
    act(() => {
      cellAt(m, 0, 0).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });
    const special = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((b) => b.textContent?.includes('Paste special'));
    expect(special).toBeTruthy();
    act(() => special!.click());
    const insert = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((b) => b.textContent?.includes('Insert as new rows'));
    expect(insert).toBeTruthy();
    await act(async () => {
      insert!.click();
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(state(m).rawRows.map((r) => r.data.name)).toEqual(['Alice', 'Bob', 'Carol', 'Dan']);
  });
});

describe('previewChanges (7.298)', () => {
  const dialog = (m: M) => m.container.querySelector<HTMLElement>('.cg-preview');
  const keyOn = (el: Element, k: string) =>
    act(() => {
      el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
    });

  it('shows the cells a paste would change, and writes nothing yet', async () => {
    const m = await mount({ previewChanges: true });
    select(m, 0, 1);
    clip(viewport(m), 'paste', { 'text/plain': '5\n6' });
    const box = dialog(m);
    expect(box).not.toBeNull();
    expect(box!.textContent).toContain('2 cells will change');
    expect(box!.textContent).toContain('10');
    expect(box!.textContent).toContain('5');
    expect([1, 2].map((id) => data(m, id).qty)).toEqual([10, 20]);
    expect(m.container.querySelectorAll('.cg-mark-p')).toHaveLength(2);
    expect(document.activeElement).toBe(box);
  });

  it('Enter applies it', async () => {
    const m = await mount({ previewChanges: true });
    select(m, 0, 1);
    clip(viewport(m), 'paste', { 'text/plain': '5\n6' });
    keyOn(dialog(m)!, 'Enter');
    expect([1, 2].map((id) => data(m, id).qty)).toEqual([5, 6]);
    expect(dialog(m)).toBeNull();
    expect(m.container.querySelector('.cg-mark-p')).toBeNull();
  });

  it('Escape cancels it', async () => {
    const m = await mount({ previewChanges: true });
    select(m, 0, 1);
    clip(viewport(m), 'paste', { 'text/plain': '5\n6' });
    keyOn(dialog(m)!, 'Escape');
    expect([1, 2].map((id) => data(m, id).qty)).toEqual([10, 20]);
    expect(dialog(m)).toBeNull();
  });

  it('the buttons apply and cancel', async () => {
    const m = await mount({ previewChanges: true });
    select(m, 0, 1);
    clip(viewport(m), 'paste', { 'text/plain': '5' });
    const [apply] = [...dialog(m)!.querySelectorAll('button')];
    act(() => apply.click());
    expect(data(m, 1).qty).toBe(5);
  });

  it('a paste that changes nothing is not held back', async () => {
    const m = await mount({ previewChanges: true });
    select(m, 0, 1);
    clip(viewport(m), 'paste', { 'text/plain': '10' });
    expect(dialog(m)).toBeNull();
  });

  it('shows a fill before it is written, and Escape puts the selection back', async () => {
    const m = await mount({ previewChanges: true });
    select(m, 0, 1);
    const handle = m.container.querySelector('.cg-fill-handle') as HTMLElement;
    mouse(handle, 'mousedown');
    mouse(cellAt(m, 2, 1), 'mouseover');
    act(() => void window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true })));
    expect(dialog(m)).not.toBeNull();
    expect([2, 3].map((id) => data(m, id).qty)).toEqual([20, 30]);
    keyOn(dialog(m)!, 'Escape');
    expect([2, 3].map((id) => data(m, id).qty)).toEqual([20, 30]);
    const r = state(m).selectionRanges[0];
    expect(r.end.rowIndex).toBe(0);
  });

  it('writes the fill on Enter', async () => {
    const m = await mount({ previewChanges: true });
    select(m, 0, 0);
    const handle = m.container.querySelector('.cg-fill-handle') as HTMLElement;
    mouse(handle, 'mousedown');
    mouse(cellAt(m, 2, 0), 'mouseover');
    act(() => void window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true })));
    keyOn(dialog(m)!, 'Enter');
    expect([2, 3].map((id) => data(m, id).name)).toEqual(['Alice', 'Alice']);
  });

  it('a paste goes straight in when the option is off', async () => {
    const m = await mount();
    select(m, 0, 1);
    clip(viewport(m), 'paste', { 'text/plain': '5' });
    expect(dialog(m)).toBeNull();
    expect(data(m, 1).qty).toBe(5);
  });
});

describe('pasteMatrixAt options', () => {
  function hook() {
    const result = { current: undefined as unknown as UseCobaltGridResult<Rec> };
    const data = rows();
    function Probe() {
      result.current = useCobaltGrid<Rec>({ rows: data, columns: COLUMNS as never, getRowId: (d: Rec) => d.id as number });
      return null;
    }
    const container = document.createElement('div');
    const root = createRoot(container);
    act(() => root.render(<Probe />));
    live.push({ root, container });
    return result;
  }

  it('preview reports the cells and writes none', () => {
    const r = hook();
    let seen: PreviewChange[] = [];
    r.current.pasteMatrixAt(0, 1, [['5'], ['6']], { preview: (c) => (seen = c) });
    expect(seen).toEqual([
      { rowIndex: 0, colIndex: 1, colKey: 'qty', before: 10, after: 5 },
      { rowIndex: 1, colIndex: 1, colKey: 'qty', before: 20, after: 6 },
    ]);
    expect(r.current.engine.getRowById(1)?.data.qty).toBe(10);
  });

  it('rowIndexes places each row, and -1 skips one', () => {
    const r = hook();
    let result!: ReturnType<typeof r.current.pasteMatrixAt>;
    act(() => {
      result = r.current.pasteMatrixAt(0, 1, [['5'], ['6'], ['7']], { rowIndexes: [2, -1, 0] });
    });
    expect(result.skipped).toBe(1);
    expect([1, 2, 3].map((id) => r.current.engine.getRowById(id)?.data.qty)).toEqual([7, 20, 5]);
  });

  it('addRows reports a row past the last one in a preview', () => {
    const r = hook();
    let seen: PreviewChange[] = [];
    r.current.pasteMatrixAt(3, 0, [['Dan']], { addRows: true, preview: (c) => (seen = c) });
    expect(seen).toEqual([{ rowIndex: 3, colIndex: 0, colKey: 'name', before: undefined, after: 'Dan' }]);
    expect(r.current.engine.getState().rawRows).toHaveLength(3);
  });
});

describe('bulk actions (7.237)', () => {
  const bar = (m: M) => m.container.querySelector<HTMLElement>('.cg-bulk-bar');
  const pick = (m: M, ids: number[]) => act(() => m.api().engine.setSelectedRowIds(ids));
  const button = (m: M, label: string) => [...bar(m)!.querySelectorAll('button')].find((b) => b.textContent === label) as HTMLButtonElement;

  it('shows while rows are selected, with the count', async () => {
    const m = await mount({ bulkActions: true, enableRowSelection: true });
    expect(bar(m)).toBeNull();
    pick(m, [1, 2]);
    expect(bar(m)!.textContent).toContain('2 selected');
    pick(m, []);
    expect(bar(m)).toBeNull();
  });

  it('Delete removes the selected rows', async () => {
    const m = await mount({ bulkActions: ['delete'], enableRowSelection: true });
    pick(m, [1, 3]);
    act(() => button(m, 'Delete').click());
    expect(state(m).rawRows.map((r) => r.id)).toEqual([2]);
    expect(bar(m)).toBeNull();
  });

  it('gives focus back to the grid when Clear or an action empties the selection', async () => {
    const m = await mount({ bulkActions: true, enableRowSelection: true });
    pick(m, [1, 2]);
    const clear = [...bar(m)!.querySelectorAll('button')].pop()!;
    act(() => clear.focus());
    expect(document.activeElement).toBe(clear);
    act(() => clear.click());
    expect(bar(m)).toBeNull();
    expect(document.activeElement).toBe(viewport(m));
    pick(m, [1]);
    act(() => button(m, 'Delete').focus());
    act(() => button(m, 'Delete').click());
    expect(bar(m)).toBeNull();
    expect(document.activeElement).toBe(viewport(m));
  });

  it('has no Delete in a read-only grid', async () => {
    const m = await mount({ bulkActions: true, enableRowSelection: true, readOnly: true });
    pick(m, [1]);
    expect(button(m, 'Delete')).toBeUndefined();
    expect(button(m, 'Export')).toBeDefined();
  });

  it('Export sends the selected rows to the export', async () => {
    const m = await mount({ bulkActions: ['export'], enableRowSelection: true });
    const spy = vi.spyOn(m.api(), 'exportAs').mockResolvedValue(undefined);
    pick(m, [2]);
    act(() => button(m, 'Export').click());
    expect(spy).toHaveBeenCalledWith('csv', { rows: 'selected' });
  });

  it('runs a custom action with the rows and ids', async () => {
    const onSelect = vi.fn();
    const m = await mount({ bulkActions: [{ key: 'tag', label: 'Tag', onSelect }], enableRowSelection: true });
    pick(m, [2, 3]);
    act(() => button(m, 'Tag').click());
    const params = onSelect.mock.calls[0][0];
    expect(params.rowIds).toEqual([2, 3]);
    expect(params.rows.map((r: GridRow<Rec>) => r.data.name)).toEqual(['Bob', 'Carol']);
    expect(params.api).toBe(m.api());
  });

  it('Clear selection empties the selection', async () => {
    const m = await mount({ bulkActions: true, enableRowSelection: true });
    pick(m, [1, 2]);
    act(() => button(m, 'Clear selection').click());
    expect(state(m).selectedRowIds.size).toBe(0);
  });
});

describe('ticks in a tree (7.255)', () => {
  const nodes = [
    { id: 'a', parent: null, name: 'A' },
    { id: 'b', parent: 'a', name: 'B' },
    { id: 'c', parent: 'a', name: 'C' },
    { id: 'd', parent: null, name: 'D' },
  ];

  it('shows a parent part ticked when some of its descendants are selected, and ticks them all with it', async () => {
    const m = await mount({
      rows: nodes,
      columns: [{ key: 'name', title: 'Name', width: 120 }],
      enableRowSelection: true,
      groupSelectsChildren: true,
      treeData: { enabled: true, parentIdField: 'parent', idField: 'id', defaultExpanded: true },
    } as Partial<Props>);
    const box = (ri: number) => m.container.querySelector<HTMLInputElement>(`.cg-body [data-ri="${ri}"] input.cg-checkbox`)!;
    act(() => m.api().engine.setSelectedRowIds(['b']));
    expect(box(0).indeterminate).toBe(true);
    expect(box(0).checked).toBe(false);
    act(() => box(0).click());
    expect([...state(m).selectedRowIds].sort()).toEqual(['a', 'b', 'c']);
    expect(box(0).indeterminate).toBe(false);
    expect(box(0).checked).toBe(true);
    act(() => box(0).click());
    expect(state(m).selectedRowIds.size).toBe(0);
  });
});
