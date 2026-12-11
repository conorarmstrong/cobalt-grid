import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { GridRow } from '@cobalt-grid/core';
import { CobaltGrid, type CobaltGridApi, type CobaltGridProps } from '../components/CobaltGrid.js';
import { buildRowNumber } from '../components/grid/rowNumbers.js';
import { computeColumnLayout } from '../components/grid/layout.js';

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

const COLUMNS = [
  { key: 'name', title: 'Name', width: 120 },
  { key: 'qty', title: 'Qty', dataType: 'number' as const, width: 100 },
  { key: 'team', title: 'Team', width: 100 },
];
const ROWS: Rec[] = Array.from({ length: 12 }, (_, i) => ({ id: i + 1, name: `n${i + 1}`, qty: i * 10, team: i % 2 ? 'a' : 'b' }));

function mount(props: Partial<Props> = {}) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  let api: CobaltGridApi<Rec> | null = null;
  let current = props;
  const render = () =>
    root.render(
      <CobaltGrid<Rec>
        rows={ROWS}
        columns={COLUMNS}
        getRowId={(d) => d.id as number}
        rowHeight={30}
        {...current}
        onGridReady={(a) => (api = a)}
      />
    );
  act(render);
  live.push({ root, container });
  return {
    container,
    api: () => api as CobaltGridApi<Rec>,
    rerender: (next: Partial<Props>) => {
      current = { ...current, ...next };
      act(render);
    },
  };
}

const row = (c: HTMLElement, ri: number) => c.querySelector<HTMLElement>(`.cg-body [data-ri="${ri}"]`) as HTMLElement;
const selected = (m: { api: () => CobaltGridApi<Rec> }) => [...m.api().engine.getState().selectedRowIds].sort((a, b) => Number(a) - Number(b));

function mouse(el: Element, type: string, mods: { shift?: boolean; ctrl?: boolean } = {}) {
  act(() => {
    el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, shiftKey: mods.shift, ctrlKey: mods.ctrl }));
  });
}
function click(m: { container: HTMLElement }, ri: number, mods: { shift?: boolean; ctrl?: boolean } = {}) {
  mouse(row(m.container, ri).querySelector('[data-ci="1"]') as HTMLElement, 'mousedown', mods);
  act(() => {
    window.dispatchEvent(new MouseEvent('mouseup'));
  });
}
function press(m: { container: HTMLElement }, key: string, mods: { shift?: boolean } = {}) {
  const vp = m.container.querySelector('.cg-viewport') as HTMLElement;
  act(() => {
    vp.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, shiftKey: mods.shift }));
  });
}

describe('row class and style', () => {
  it('puts the class and style on body, group and pinned rows', () => {
    const m = mount({
      grouping: { columns: ['team'] },
      pinnedTopRows: [{ id: 'top', name: 'T', qty: 0, team: '' }],
      pinnedBottomRows: [{ id: 'bot', name: 'B', qty: 0, team: '' }],
      getRowClass: () => 'k-row',
      getRowStyle: (r) => (r.kind === 'group' ? { color: 'red' } : undefined),
    });
    expect(m.container.querySelector('.cg-row-group.k-row')).not.toBeNull();
    expect((m.container.querySelector('.cg-row-group') as HTMLElement).style.color).toBe('red');
    expect(m.container.querySelector('.cg-pinned-rows-top .cg-row.k-row')).not.toBeNull();
    expect(m.container.querySelector('.cg-pinned-rows-bottom .cg-row.k-row')).not.toBeNull();
  });

  it('keeps the position when a style tries to move the row', () => {
    const m = mount({ getRowStyle: () => ({ top: 999, height: 3, background: 'blue' }) });
    const el = row(m.container, 1);
    expect(el.style.top).toBe('30px');
    expect(el.style.height).toBe('30px');
    expect(el.style.background).toBe('blue');
  });

  it('draws a row again only when its class or style changes', () => {
    const drawn = new Map<number, number>();
    const renderCell = vi.fn((p: { rowIndex: number; formattedValue: string }) => {
      drawn.set(p.rowIndex, (drawn.get(p.rowIndex) ?? 0) + 1);
      return p.formattedValue;
    });
    // A new style object and a new function on every render, with the same content
    const m = mount({ renderCell, getRowClass: (r) => (r.id === 2 ? 'hot' : ''), getRowStyle: (r) => ({ opacity: r.id === 3 ? 0.5 : 1 }) });
    const before = new Map(drawn);
    m.rerender({ getRowClass: (r) => (r.id === 2 ? 'hot' : ''), getRowStyle: (r) => ({ opacity: r.id === 3 ? 0.5 : 1 }) });
    expect(new Map(drawn)).toEqual(before);
    // Row 4 (index 3) changes its class
    m.rerender({ getRowClass: (r) => (r.id === 2 || r.id === 4 ? 'hot' : '') });
    expect(drawn.get(3)).toBeGreaterThan(before.get(3) ?? 0);
    expect(drawn.get(0)).toBe(before.get(0));
    expect(row(m.container, 3).classList.contains('hot')).toBe(true);
  });
});

describe('row selection', () => {
  it('selects by click with no checkbox column', () => {
    const m = mount({ selectRowOnClick: true });
    expect(m.container.querySelector('.cg-checkbox')).toBeNull();
    click(m, 2);
    expect(selected(m)).toEqual([3]);
    expect(row(m.container, 2).getAttribute('aria-selected')).toBe('true');
    click(m, 4);
    expect(selected(m)).toEqual([5]);
  });

  it('adds a range with Shift and toggles with Ctrl', () => {
    const m = mount({ selectRowOnClick: true });
    click(m, 1);
    click(m, 4, { shift: true });
    expect(selected(m)).toEqual([2, 3, 4, 5]);
    click(m, 7, { ctrl: true });
    expect(selected(m)).toEqual([2, 3, 4, 5, 8]);
    click(m, 3, { ctrl: true });
    expect(selected(m)).toEqual([2, 3, 5, 8]);
  });

  it('keeps one row in single mode', () => {
    const m = mount({ selectRowOnClick: true, selectionMode: 'single', enableRowSelection: true });
    click(m, 1);
    click(m, 3, { shift: true });
    expect(selected(m)).toEqual([4]);
    click(m, 4, { ctrl: true });
    expect(selected(m)).toEqual([5]);
    click(m, 4, { ctrl: true });
    expect(selected(m)).toEqual([]);
    // No select-all box in single mode
    expect(m.container.querySelector('.cg-header .cg-checkbox')).toBeNull();
    act(() => m.api().engine.selectAllRows(true));
    expect(selected(m)).toEqual([]);
    act(() => m.api().engine.setSelectedRowIds([1, 2, 3]));
    expect(selected(m)).toEqual([1]);
  });

  it('toggles the active row with Space', () => {
    const m = mount({ selectRowOnClick: true });
    click(m, 2);
    press(m, 'ArrowDown');
    press(m, ' ');
    expect(selected(m)).toEqual([3, 4]);
    press(m, ' ');
    expect(selected(m)).toEqual([3]);
  });

  it('refuses rows isRowSelectable rejects, everywhere', () => {
    const isRowSelectable = (r: GridRow<Rec>) => (r.data as Rec).qty !== 20;
    const m = mount({ enableRowSelection: true, selectRowOnClick: true, isRowSelectable });
    const box = (ri: number) => row(m.container, ri).querySelector<HTMLInputElement>('.cg-checkbox') as HTMLInputElement;
    expect(box(2).disabled).toBe(true);
    expect(box(1).disabled).toBe(false);
    click(m, 2);
    expect(selected(m)).toEqual([]);
    click(m, 0);
    click(m, 4, { shift: true });
    expect(selected(m)).toEqual([1, 2, 4, 5]);
    // Select all skips it, and the header box still reads as all selected
    const head = m.container.querySelector('.cg-header .cg-checkbox') as HTMLInputElement;
    act(() => m.api().engine.selectAllRows(true));
    expect(selected(m)).toHaveLength(11);
    expect(selected(m)).not.toContain(3);
    expect(m.container.querySelector<HTMLInputElement>('.cg-header .cg-checkbox')?.checked).toBe(true);
    expect(head).not.toBeNull();
    // The API refuses it too
    act(() => m.api().engine.toggleRowSelection(3, true));
    expect(selected(m)).not.toContain(3);
    // Space on the refused row does nothing
    act(() => m.api().engine.selectAllRows(false));
    click(m, 2);
    press(m, ' ');
    expect(selected(m)).toEqual([]);
  });

  it('leaves default selection alone', () => {
    const m = mount({ enableRowSelection: true });
    act(() => m.api().engine.setSelectedRowIds([1, 99]));
    expect(selected(m)).toEqual([1, 99]);
    expect(m.container.querySelector('.cg-body .cg-checkbox:disabled')).toBeNull();
  });
});

describe('row numbers', () => {
  it('adds a pinned row header column that counts records', () => {
    const m = mount({ rowNumbers: true });
    const cells = [...m.container.querySelectorAll('.cg-body [role="rowheader"]')].map((c) => c.textContent);
    expect(cells.slice(0, 3)).toEqual(['1', '2', '3']);
    expect(m.container.querySelector('.cg-header [role="columnheader"].cg-cell-rownum')).not.toBeNull();
    // A pinned column starts after the number column
    m.rerender({ columns: [{ ...COLUMNS[0], pinned: 'left' }, ...COLUMNS.slice(1)] });
    const first = row(m.container, 0).querySelector('[data-ci="0"]') as HTMLElement;
    expect(first.style.insetInlineStart).toBe('48px');
  });

  it('continues across pages and skips group rows', () => {
    const base = { visibleRows: [], processedRows: [] as GridRow<Rec>[] };
    const mk = (kind: string, id: number) => ({ id, kind, data: {} }) as unknown as GridRow<Rec>;
    const rows = [mk('group', 0), mk('data', 1), mk('data', 2), mk('group', 3), mk('data', 4)];
    const n = buildRowNumber<Rec>({ ...base, visibleRows: rows, processedRows: rows, pagination: { enabled: false, pageIndex: 0, pageSize: 5 } });
    expect([0, 1, 2, 3, 4].map(n.at)).toEqual([undefined, 1, 2, undefined, 3]);
    const page2 = buildRowNumber<Rec>({ ...base, visibleRows: rows.slice(3), processedRows: rows, pagination: { enabled: true, pageIndex: 1, pageSize: 3 } });
    expect([0, 1].map(page2.at)).toEqual([undefined, 3]);
    const plain = buildRowNumber<Rec>({ ...base, visibleRows: rows.slice(1, 3), processedRows: rows.slice(1, 3), pagination: { enabled: true, pageIndex: 2, pageSize: 2 } });
    expect([0, 1].map(plain.at)).toEqual([3, 4]);
  });

  it('numbers by view order after a sort', () => {
    const m = mount({ rowNumbers: true, sortModel: [{ colKey: 'qty', direction: 'desc' }] });
    const first = row(m.container, 0);
    expect(first.querySelector('[role="rowheader"]')?.textContent).toBe('1');
    expect(first.querySelector('[data-ci="0"]')?.textContent).toBe('n12');
  });

  it('selects the cells of a row on click, extends by Shift and drag, and all from the corner', () => {
    const m = mount({ rowNumbers: true });
    const num = (ri: number) => row(m.container, ri).querySelector('[data-rn]') as HTMLElement;
    const ranges = () => m.api().engine.getState().selectionRanges;
    mouse(num(2), 'mousedown');
    expect(ranges()).toHaveLength(1);
    expect([ranges()[0].start.rowIndex, ranges()[0].start.colIndex, ranges()[0].end.rowIndex, ranges()[0].end.colIndex]).toEqual([2, 0, 2, 2]);
    mouse(num(5), 'mouseover');
    expect(ranges()[0].end.rowIndex).toBe(5);
    act(() => {
      window.dispatchEvent(new MouseEvent('mouseup'));
    });
    mouse(num(7), 'mouseover');
    expect(ranges()[0].end.rowIndex).toBe(5);
    mouse(num(1), 'mousedown', { shift: true });
    act(() => {
      window.dispatchEvent(new MouseEvent('mouseup'));
    });
    expect(ranges()[0].start.rowIndex).toBe(2);
    expect(ranges()[0].end.rowIndex).toBe(1);
    act(() => (m.container.querySelector('.cg-rn-corner') as HTMLElement).click());
    expect([ranges()[0].end.rowIndex, ranges()[0].end.colIndex]).toEqual([11, 2]);
  });

  it('leaves the numbers out of copies', () => {
    const m = mount({ rowNumbers: true });
    act(() => m.api().engine.setSelectionRanges([{ start: { rowIndex: 0, colIndex: 0 }, end: { rowIndex: 1, colIndex: 2 } }]));
    const text = m.api().copyRangeToTSV(m.api().engine.getState().selectionRanges[0], false, true);
    expect(text).toBe('n1\t0\tb\nn2\t10\ta');
  });

  it('sits after the checkbox and drag columns, and sets the width', () => {
    const m = mount({ rowNumbers: { width: 60 }, enableRowSelection: true, enableRowDrag: true });
    const cell = row(m.container, 0).querySelector('[data-rn]') as HTMLElement;
    expect(cell.style.width).toBe('60px');
    expect(cell.style.insetInlineStart).toBe('68px');
    const state = m.api().engine.getState();
    const layout = computeColumnLayout(state, 150, true, true, 60);
    expect(layout.leading).toBe(128);
    // The blank cells in a floating filter row and a pinned row hold the same place
    m.rerender({ showFloatingFilters: true, pinnedTopRows: [{ id: 'p', name: 'P', qty: 1, team: 'x' }] });
    expect(m.container.querySelector('.cg-floating-filter-row .cg-cell-rownum')).not.toBeNull();
    expect(m.container.querySelector('.cg-pinned-rows-top .cg-cell-rownum')?.textContent).toBe('');
  });
});

describe('row height and spacing', () => {
  it('gives each row the height getRowHeight returns', () => {
    const m = mount({ getRowHeight: (r) => ((r.data as Rec).qty === 20 ? 80 : undefined) });
    const virt = m.api().engine.getVirtualizer();
    expect(virt.getRowHeight(2)).toBe(80);
    expect(virt.getRowHeight(1)).toBe(30);
    expect(virt.getRowOffset(3)).toBe(140);
    expect(row(m.container, 2).style.height).toBe('80px');
  });

  it('lets a row own height win over the function', () => {
    const rows: Array<Rec | GridRow<Rec>> = [{ id: 1, name: 'a', qty: 1, team: 'x' }, { id: 2, kind: 'data', height: 50, data: { id: 2, name: 'b', qty: 2, team: 'y' } } as unknown as GridRow<Rec>];
    const m = mount({ rows: rows as Rec[], getRowHeight: () => 70 });
    const virt = m.api().engine.getVirtualizer();
    expect(virt.getRowHeight(0)).toBe(70);
    expect(virt.getRowHeight(1)).toBe(50);
  });

  it('follows a changed function and ignores one that answers the same', () => {
    const m = mount({ getRowHeight: () => undefined });
    const virt = m.api().engine.getVirtualizer();
    const listener = vi.fn();
    const off = m.api().engine.subscribe(listener);
    m.rerender({ getRowHeight: () => undefined });
    expect(listener).not.toHaveBeenCalled();
    m.rerender({ getRowHeight: () => 40 });
    expect(virt.getRowHeight(0)).toBe(40);
    m.rerender({ getRowHeight: undefined });
    expect(virt.getRowHeight(0)).toBe(30);
    off();
  });

  it('adds spacing to every row, and draws a gap', () => {
    const m = mount({ rowSpacing: 6 });
    const virt = m.api().engine.getVirtualizer();
    expect(virt.getRowHeight(0)).toBe(36);
    expect(virt.getRowOffset(2)).toBe(72);
    expect(row(m.container, 2).style.top).toBe('72px');
    expect(row(m.container, 2).style.height).toBe('30px');
    m.rerender({ rowSpacing: 0 });
    expect(virt.getRowOffset(2)).toBe(60);
    expect(row(m.container, 2).style.height).toBe('30px');
  });

  it('keeps the same row at the top when the heights above change', () => {
    const rows = Array.from({ length: 200 }, (_, i) => ({ id: i + 1, name: `n${i}`, qty: i, team: 'a' }));
    const m = mount({ rows, getRowHeight: undefined });
    const vp = m.container.querySelector('.cg-viewport') as HTMLElement;
    vp.scrollTop = 30 * 50 + 10;
    m.rerender({ rowSpacing: 10 });
    expect(vp.scrollTop).toBe(40 * 50 + 10);
  });

  it('does not measure rows that getRowHeight sets', () => {
    const measure = vi.fn(() => new Map([['name', 99]]));
    mount({
      measureRow: measure,
      getRowHeight: () => 45,
      columns: [{ key: 'name', title: 'Name', width: 100, wrapText: true, autoHeight: true }],
    });
    expect(measure).not.toHaveBeenCalled();
  });
});

describe('height auto', () => {
  it('sizes the area to the rows and applies min and max height', () => {
    const m = mount({ height: 'auto', minHeight: 200, maxHeight: 600 });
    const root = m.container.querySelector('.cg-root') as HTMLElement;
    expect(root.style.height).toBe('auto');
    expect(root.style.minHeight).toBe('200px');
    expect(root.style.maxHeight).toBe('600px');
    const main = m.container.querySelector('.cg-main') as HTMLElement;
    // jsdom has no layout, so the header measures 0: 12 rows of 30
    expect(main.style.height).toBe('360px');
  });

  it('never asks for more than a bounded part of a huge set', () => {
    const rows = Array.from({ length: 50_000 }, (_, i) => ({ id: i + 1, name: `n${i}`, qty: i, team: 'a' }));
    const m = mount({ height: 'auto', rows });
    const main = m.container.querySelector('.cg-main') as HTMLElement;
    expect(main.style.height).toBe('3000px');
    expect(m.container.querySelectorAll('.cg-body .cg-row[data-ri]').length).toBeLessThan(120);
    const capped = mount({ height: 'auto', rows, maxHeight: 400 });
    const main2 = capped.container.querySelectorAll('.cg-main')[0] as HTMLElement;
    expect(main2.style.height).toBe('400px');
  });

  it('leaves a fixed height as it was', () => {
    const m = mount({});
    expect((m.container.querySelector('.cg-main') as HTMLElement).getAttribute('style')).toBeNull();
    expect((m.container.querySelector('.cg-root') as HTMLElement).style.height).toBe('540px');
  });
});
