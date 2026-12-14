import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { GridRow } from '@cobalt-grid/core';
import { CobaltGrid, type CobaltGridApi, type CobaltGridProps } from '../components/CobaltGrid.js';
import type { CobaltGridColumn } from '../components/grid/GridRow.js';
import { selectionToolsPart, fillPart } from '../components/lazyParts.js';
import { transpose } from '../components/grid/selectionTools.js';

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
const data = (m: M, id: number | string) => (m.api().engine.getRowById(id) as GridRow<Rec>).data;

function clip(el: Element, type: 'copy' | 'cut' | 'paste', initial: Record<string, string> = {}) {
  const store: Record<string, string> = { ...initial };
  const ev = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(ev, 'clipboardData', { value: { setData: (t: string, v: string) => (store[t] = v), getData: (t: string) => store[t] ?? '' } });
  act(() => {
    el.dispatchEvent(ev);
  });
  return store;
}


const live_ = (m: M) => (m.container.querySelector('.cg-sr-only[aria-live]') as HTMLElement).textContent?.replace('\u200b', '');
const keyOn = (el: Element, k: string, init: KeyboardEventInit = {}) =>
  act(() => {
    el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init }));
  });

describe('paste special: transpose and skip blanks (8.6)', () => {
  it('transposes a matrix, padding short rows', () => {
    expect(transpose([['a', 'b', 'c'], ['d']])).toEqual([['a', 'd'], ['b', ''], ['c', '']]);
    expect(transpose([])).toEqual([]);
  });

  it('skipBlanks leaves a cell under a blank pasted cell alone', async () => {
    const m = await mount({ pasteSkipBlanks: true });
    select(m, 0, 0);
    clip(viewport(m), 'paste', { 'text/plain': 'Zed\t\t\nYan\t5\t' });
    expect(data(m, 1)).toMatchObject({ name: 'Zed', qty: 10, note: 'n0' });
    expect(data(m, 2)).toMatchObject({ name: 'Yan', qty: 5, note: 'n1' });
  });

  it('a blank clears the cell without skipBlanks', async () => {
    const m = await mount();
    select(m, 0, 0);
    clip(viewport(m), 'paste', { 'text/plain': 'Zed\t\tx' });
    expect(data(m, 1).qty).toBe('');
  });

  it('paste special in the cell menu transposes and skips blanks', async () => {
    for (const label of ['Paste transposed', 'Paste, skipping blanks']) {
      const m = await mount();
      select(m, 0, 0);
      const text = label === 'Paste transposed' ? 'A\tB\tC' : 'Q\t\tR';
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { readText: () => Promise.resolve(text) } });
      act(() => {
        cellAt(m, 0, 0).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
      });
      await act(async () => {
        await new Promise((r) => setTimeout(r, 50));
      });
      const find = (t: string) => [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((b) => b.textContent?.includes(t));
      act(() => find('Paste special')!.click());
      await act(async () => {
        find(label)!.click();
        await new Promise((r) => setTimeout(r, 20));
      });
      if (label === 'Paste transposed') expect([1, 2, 3].map((id) => data(m, id).name)).toEqual(['A', 'B', 'C']);
      else expect(data(m, 1)).toMatchObject({ name: 'Q', qty: 10, note: 'R' });
    }
  });

  it('a transposed paste is one undo step', async () => {
    const m = await mount({ pasteSkipBlanks: true, previewChanges: true });
    select(m, 0, 0);
    clip(viewport(m), 'paste', { 'text/plain': 'A\tB\nC\tD' });
    keyOn(m.container.querySelector('.cg-preview')!, 'Enter');
    expect(data(m, 1)).toMatchObject({ name: 'A', qty: 'B' });
    act(() => m.api().undo());
    expect(data(m, 1)).toMatchObject({ name: 'Alice', qty: 10 });
    expect(data(m, 2).name).toBe('Bob');
  });

  it('preview with transposed rows lists the transposed cells', async () => {
    const m = await mount({ previewChanges: true });
    select(m, 0, 0);
    const text = 'A\tB\tC';
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { readText: () => Promise.resolve(text) } });
    act(() => {
      cellAt(m, 0, 0).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });
    const find = (t: string) => [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((b) => b.textContent?.includes(t));
    act(() => find('Paste special')!.click());
    await act(async () => {
      find('Paste transposed')!.click();
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(m.container.querySelectorAll('.cg-preview tbody tr')).toHaveLength(3);
  });
});

describe('fill: Ctrl copies without a series (8.6)', () => {
  const drag = (m: M, to: [number, number], ctrl: boolean) => {
    const handle = m.container.querySelector('.cg-fill-handle') as HTMLElement;
    mouse(handle, 'mousedown');
    mouse(cellAt(m, to[0], to[1]), 'mouseover');
    act(() => void window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, ctrlKey: ctrl })));
  };

  it('continues a series by default', async () => {
    const m = await mount({ rows: [{ id: 1, name: 'a', qty: 1 }, { id: 2, name: 'b', qty: 2 }, { id: 3, name: 'c', qty: 0 }, { id: 4, name: 'd', qty: 0 }] });
    select(m, 0, 1, [1, 1]);
    drag(m, [3, 1], false);
    expect([3, 4].map((id) => data(m, id).qty)).toEqual([3, 4]);
  });

  it('repeats the source with Ctrl held, as one undo step', async () => {
    const m = await mount({ rows: [{ id: 1, name: 'a', qty: 1 }, { id: 2, name: 'b', qty: 2 }, { id: 3, name: 'c', qty: 0 }, { id: 4, name: 'd', qty: 0 }] });
    select(m, 0, 1, [1, 1]);
    drag(m, [3, 1], true);
    expect([3, 4].map((id) => data(m, id).qty)).toEqual([1, 2]);
    act(() => m.api().undo());
    expect([3, 4].map((id) => data(m, id).qty)).toEqual([0, 0]);
  });

  it('applySmartFill takes a copy flag', async () => {
    const m = await mount({ rows: [{ id: 1, qty: 1 }, { id: 2, qty: 2 }, { id: 3, qty: 0 }] });
    const src = { start: { rowIndex: 0, colIndex: 1 }, end: { rowIndex: 1, colIndex: 1 } };
    act(() => void m.api().applySmartFill(src, { start: { rowIndex: 0, colIndex: 1 }, end: { rowIndex: 2, colIndex: 1 } }, undefined, true));
    expect(data(m, 3).qty).toBe(1);
  });
});

describe('announcements (8.6)', () => {
  it('says a paste and a fill aloud', async () => {
    const m = await mount();
    select(m, 0, 0);
    clip(viewport(m), 'paste', { 'text/plain': 'x\t5' });
    expect(live_(m)).toBe('Pasted 2 cells');
    const handle = m.container.querySelector('.cg-fill-handle') as HTMLElement;
    mouse(handle, 'mousedown');
    mouse(cellAt(m, 2, 0), 'mouseover');
    act(() => void window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true })));
    expect(live_(m)).toBe('Filled 2 cells');
  });

  it('says a cancelled preview aloud', async () => {
    const m = await mount({ previewChanges: true });
    select(m, 0, 1);
    clip(viewport(m), 'paste', { 'text/plain': '5' });
    keyOn(m.container.querySelector('.cg-preview')!, 'Escape');
    expect(live_(m)).toBe('Change cancelled');
  });
});

describe('preview keyboard (8.6)', () => {
  it('keeps Tab inside the panel', async () => {
    const m = await mount({ previewChanges: true });
    select(m, 0, 1);
    clip(viewport(m), 'paste', { 'text/plain': '5' });
    const box = m.container.querySelector<HTMLElement>('.cg-preview')!;
    const [apply, cancel] = [...box.querySelectorAll('button')];
    expect(document.activeElement).toBe(box);
    keyOn(box, 'Tab');
    expect(document.activeElement).toBe(apply);
    keyOn(apply, 'Tab');
    expect(document.activeElement).toBe(cancel);
    keyOn(cancel, 'Tab');
    expect(document.activeElement).toBe(box);
    keyOn(box, 'Tab', { shiftKey: true });
    expect(document.activeElement).toBe(cancel);
  });
});

describe('bulk bar keyboard (8.6)', () => {
  const bar = (m: M) => m.container.querySelector<HTMLElement>('.cg-bulk-bar');
  const buttons = (m: M) => [...bar(m)!.querySelectorAll('button')];

  it('F6 in the grid focuses the bar, arrows move along it, Escape gives focus back', async () => {
    const m = await mount({ bulkActions: true, enableRowSelection: true });
    select(m, 0, 0);
    act(() => m.api().engine.setSelectedRowIds([1]));
    keyOn(viewport(m), 'F6');
    const [first, second, third] = buttons(m);
    expect(document.activeElement).toBe(first);
    keyOn(first, 'ArrowRight');
    expect(document.activeElement).toBe(second);
    keyOn(second, 'End');
    expect(document.activeElement).toBe(buttons(m).at(-1));
    keyOn(document.activeElement!, 'ArrowRight');
    expect(document.activeElement).toBe(first);
    keyOn(first, 'ArrowLeft');
    expect(document.activeElement).toBe(buttons(m).at(-1));
    keyOn(first, 'Home');
    expect(document.activeElement).toBe(first);
    expect(third).toBeTruthy();
    keyOn(first, 'Escape');
    expect(document.activeElement).toBe(viewport(m));
  });

  it('F6 does nothing without the bar', async () => {
    const m = await mount({ enableRowSelection: true });
    select(m, 0, 0);
    keyOn(viewport(m), 'F6');
    expect(document.activeElement).not.toBe(null);
    expect(bar(m)).toBeNull();
  });

  it('the arrows swap in a right to left grid', async () => {
    const m = await mount({ bulkActions: true, enableRowSelection: true, dir: 'rtl' });
    act(() => m.api().engine.setSelectedRowIds([1]));
    const [first, second] = buttons(m);
    first.focus();
    keyOn(first, 'ArrowLeft');
    expect(document.activeElement).toBe(second);
  });

  it('the key can be moved or switched off with keyboardShortcuts', async () => {
    const m = await mount({ bulkActions: true, enableRowSelection: true, keyboardShortcuts: { focusBulkBar: 'Ctrl+B' } });
    select(m, 0, 0);
    act(() => m.api().engine.setSelectedRowIds([1]));
    keyOn(viewport(m), 'F6');
    expect(document.activeElement).toBe(viewport(m));
    keyOn(viewport(m), 'b', { ctrlKey: true });
    expect(document.activeElement).toBe(buttons(m)[0]);
  });
});
