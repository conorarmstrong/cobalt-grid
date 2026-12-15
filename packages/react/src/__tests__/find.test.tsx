import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { CobaltGrid, type CobaltGridApi, type CobaltGridProps } from '../components/CobaltGrid.js';
import type { CobaltGridColumn } from '../components/grid/GridRow.js';

type Rec = Record<string, unknown>;

beforeAll(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

const live: Array<{ root: Root; container: HTMLDivElement }> = [];
afterEach(() => {
  for (const { root, container } of live.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
  document.body.innerHTML = '';
  vi.useRealTimers();
});

const COLUMNS: CobaltGridColumn<Rec>[] = [
  { key: 'name', title: 'Name', width: 120 },
  { key: 'qty', title: 'Qty', dataType: 'number', width: 100, decimals: 1 },
];
const rows = (n: number): Rec[] =>
  Array.from({ length: n }, (_, i) => ({ id: i + 1, name: i % 4 === 0 ? `Needle ${i}` : `Hay ${i}`, qty: i }));

function mount(props: Partial<CobaltGridProps<Rec>> = {}) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  let api: CobaltGridApi<Rec> | null = null;
  act(() =>
    root.render(
      <CobaltGrid<Rec>
        rows={rows(40)}
        columns={COLUMNS}
        getRowId={(d) => d.id as number}
        enableFind
        {...props}
        onGridReady={(a) => {
          api = a;
        }}
      />
    )
  );
  live.push({ root, container });
  return { container, get api() { return api as CobaltGridApi<Rec>; } };
}

const q = <E extends Element = HTMLElement>(root: ParentNode, sel: string) => root.querySelector<E>(sel);
const wait = async (ms = 30) => {
  await act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });
};
function keydown(el: Element, key: string, mods: { ctrl?: boolean; shift?: boolean } = {}) {
  act(() => void el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ctrlKey: mods.ctrl, shiftKey: mods.shift })));
}
function setValue(el: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set as (v: string) => void;
  act(() => {
    setter.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
const status = (m: ReturnType<typeof mount>) => q(m.container, '.cg-find-count')?.textContent ?? '';

describe('find', () => {
  it('starts below the toolbar so it never covers a toolbar button, and at the top without one', async () => {
    const withToolbar = mount({ showToolbar: true });
    keydown(q(withToolbar.container, '.cg-viewport') as HTMLElement, 'f', { ctrl: true });
    await wait();
    const bar = q(withToolbar.container, '.cg-find-bar') as HTMLElement;
    expect(bar).not.toBeNull();
    // jsdom has no layout, so the toolbar is 0 high and the gap alone is left
    expect(bar.getAttribute('style')).toContain('inset-block-start: 8px');
    const plain = mount({ showToolbar: false });
    keydown(q(plain.container, '.cg-viewport') as HTMLElement, 'f', { ctrl: true });
    await wait();
    expect((q(plain.container, '.cg-find-bar') as HTMLElement).hasAttribute('style')).toBe(false);
  });

  it('Ctrl+F opens the bar, finds, steps and closes', async () => {
    const m = mount();
    expect(q(m.container, '.cg-find-bar')).toBeNull();
    keydown(q(m.container, '.cg-viewport') as HTMLElement, 'f', { ctrl: true });
    await wait();
    const input = q<HTMLInputElement>(m.container, '.cg-find-input') as HTMLInputElement;
    expect(input).not.toBeNull();
    setValue(input, 'needle');
    await wait();
    expect(status(m)).toBe('1 of 10');
    expect(m.api.engine.getState().activeCell?.rowIndex).toBe(0);
    keydown(input, 'Enter');
    expect(status(m)).toBe('2 of 10');
    expect(m.api.engine.getState().activeCell?.rowIndex).toBe(4);
    keydown(input, 'Enter', { shift: true });
    keydown(input, 'Enter', { shift: true });
    expect(status(m)).toBe('10 of 10');
    // it hides nothing
    expect(m.api.engine.getState().visibleRows).toHaveLength(40);
    keydown(input, 'Escape');
    await wait();
    expect(q(m.container, '.cg-find-bar')).toBeNull();
    expect(q(m.container, '.cg-find-hit')).toBeNull();
  });

  it('marks hits in built-in text and tints cells a custom renderer draws', async () => {
    const m = mount({
      columns: [COLUMNS[0], { ...COLUMNS[1], cellRenderer: ({ formattedValue }) => <b className="custom">{formattedValue}</b> }],
    });
    await act(async () => void (await m.api.find('needle')));
    const marks = Array.from(m.container.querySelectorAll('.cg-find-hit'));
    expect(marks.length).toBeGreaterThan(0);
    expect(marks[0].textContent?.toLowerCase()).toBe('needle');
    expect(marks.filter((x) => x.classList.contains('cg-find-current'))).toHaveLength(1);
    await act(async () => void (await m.api.find('1.0')));
    expect(q(m.container, '.custom')).not.toBeNull();
    expect(q(m.container, '.custom .cg-find-hit')).toBeNull();
    expect(q(m.container, '.cg-cell.cg-find-match .custom')).not.toBeNull();
  });

  it('searches rows that are not drawn, and rows left after a filter only', async () => {
    const m = mount({ rows: rows(5000) });
    const n = await act(async () => m.api.find('Needle 4996'));
    expect(n).toBe(1);
    expect(m.api.engine.getState().activeCell?.rowIndex).toBe(4996);
    act(() => m.api.engine.setFilters([{ colKey: 'qty', operator: 'lt', value: 100 }]));
    const k = await act(async () => m.api.find('Needle'));
    expect(k).toBe(25);
  });

  it('does nothing without enableFind', async () => {
    const m = mount({ enableFind: false });
    keydown(q(m.container, '.cg-viewport') as HTMLElement, 'f', { ctrl: true });
    await wait();
    expect(q(m.container, '.cg-find-bar')).toBeNull();
    expect(await m.api.find('needle')).toBe(0);
  });

  it('matches formula results', async () => {
    const m = mount({ rows: [{ id: 1, name: '=UPPER("zebra")', qty: 1 }, { id: 2, name: 'x', qty: 2 }] });
    await wait(60);
    const n = await act(async () => m.api.find('ZEBRA'));
    expect(n).toBe(1);
  });

  it('goes to the page of a match', async () => {
    const m = mount();
    act(() => m.api.engine.setPagination({ enabled: true, pageSize: 10, pageIndex: 0 }));
    await act(async () => void (await m.api.find('Needle 36')));
    await wait();
    expect(m.api.engine.getState().pagination.pageIndex).toBe(3);
  });

  it('finds and activates the right row when rows are pinned', async () => {
    const m = mount();
    act(() => void m.api.engine.pinRows([1, 2], 'top'));
    const n = await act(async () => m.api.find('Needle 4'));
    expect(n).toBe(1);
    await wait();
    const cell = m.api.engine.getState().activeCell;
    expect(cell?.rowId).toBe(5);
    // Row 5 is third in the data and has two pinned above it, so it is the third scrolling row
    expect(cell?.rowIndex).toBe(2);
    expect(m.api.engine.getState().visibleRows[cell?.rowIndex ?? -1]?.id).toBe(5);
  });
});
