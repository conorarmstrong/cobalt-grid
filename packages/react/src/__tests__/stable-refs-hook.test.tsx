import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { GridRow } from '@cobalt-grid/core';
import { useCobaltGrid, type UseCobaltGridResult } from '../hooks/useCobaltGrid.js';

type Rec = Record<string, unknown>;
type Hook = { current: UseCobaltGridResult<Rec> };

beforeAll(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

const cleanups: Array<() => void> = [];
afterEach(() => cleanups.splice(0).forEach((fn) => fn()));

const columns = [
  { key: 'name', title: 'Name', editable: true },
  { key: 'qty', title: 'Qty', dataType: 'number' as const, editable: true },
  { key: 'price', title: 'Price', dataType: 'number' as const, editable: true },
  { key: 'total', title: 'Total', dataType: 'number' as const, editable: true },
];

// Totals are 6, 10, 12, 3, 4 and 3. The sum row adds them (38), adds B2 (5) and takes off B1 (6).
function makeRows(): GridRow<Rec>[] {
  const names = ['pear', 'apple', 'fig', 'kiwi', 'date', 'plum'];
  const rows: GridRow<Rec>[] = names.map((name, i) => ({
    id: `r${i + 1}`,
    data: { name, qty: 6 - i, price: (i % 3) + 1 },
    formulas: { total: `=B${i + 1}*C${i + 1}` },
  }));
  rows.push({
    id: 'sum',
    data: { name: 'sum' },
    formulas: { total: '=SUM(D1:D6)+$B$2-B1', price: '=MAX(C1:C6)' },
  });
  return rows;
}

function mount(options: Rec = {}): Hook {
  const result = { current: undefined as unknown as UseCobaltGridResult<Rec> };
  const rows = makeRows();
  function Probe() {
    result.current = useCobaltGrid<Rec>({ rows, columns, ...options });
    return null;
  }
  const container = document.createElement('div');
  const root = createRoot(container);
  act(() => root.render(<Probe />));
  cleanups.push(() => act(() => root.unmount()));
  return result;
}

/** Every evaluated cell in the current view, keyed by row id and column key */
function snapshot(h: Hook): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const s = h.current.state;
  s.visibleRows.forEach((row, ri) => {
    s.visibleColumns.forEach((col, ci) => {
      out[`${String(row.id)}.${col.key}`] = h.current.getEvaluatedValue(ri, ci);
    });
  });
  return out;
}

function sameWhereShown(base: Record<string, unknown>, view: Record<string, unknown>): void {
  expect(Object.keys(view).length).toBeGreaterThan(0);
  for (const [k, v] of Object.entries(view)) expect(v, k).toEqual(base[k]);
}

describe('stable formula references', () => {
  it('evaluates the sheet as written when nothing is sorted', () => {
    const h = mount();
    const base = snapshot(h);
    expect(base['r1.total']).toBe(6);
    expect(base['r3.total']).toBe(12);
    expect(base['sum.total']).toBe(37);
    expect(base['sum.price']).toBe(3);
  });

  it('gives identical results sorted, filtered and paged', () => {
    const h = mount();
    const base = snapshot(h);

    act(() => h.current.engine.setSortModel([{ colKey: 'name', direction: 'asc' }]));
    expect(h.current.state.visibleRows[0].id).toBe('r2');
    expect(snapshot(h)).toEqual(base);

    act(() => h.current.engine.setSortModel([{ colKey: 'qty', direction: 'desc' }]));
    expect(snapshot(h)).toEqual(base);

    act(() => h.current.engine.setFilters([{ colKey: 'qty', operator: 'gt', value: 3 }]));
    expect(h.current.state.visibleRows.length).toBeLessThan(7);
    sameWhereShown(base, snapshot(h));

    act(() => h.current.engine.setFilters([]));
    act(() => h.current.engine.setPagination({ enabled: true, pageSize: 3, pageIndex: 0 }));
    for (let page = 0; page < 3; page++) {
      act(() => h.current.engine.setPageIndex(page));
      sameWhereShown(base, snapshot(h));
    }
    act(() => h.current.engine.setSortModel([{ colKey: 'name', direction: 'desc' }]));
    for (let page = 0; page < 3; page++) {
      act(() => h.current.engine.setPageIndex(page));
      sameWhereShown(base, snapshot(h));
    }
  });

  it('shows A1 text for the current view and keeps the stored binding', () => {
    const h = mount();
    expect(h.current.getRawFormulaOrValue(0, 3)).toBe('=B1*C1');
    act(() => h.current.engine.setSortModel([{ colKey: 'name', direction: 'asc' }]));
    // r1 (pear) is now the fifth row, and its formula reads its own row
    const at = h.current.state.visibleRows.findIndex((r) => r.id === 'r1');
    expect(h.current.getRawFormulaOrValue(at, 3)).toBe(`=B${at + 1}*C${at + 1}`);
    const stored = h.current.engine.getRowById('r1')?.formulas?.total;
    expect(stored).toBe('=B1*C1');
  });

  it('keeps results when a column is hidden or moved', () => {
    const h = mount();
    const base = snapshot(h);
    act(() => h.current.engine.setColumnHidden('qty', true));
    sameWhereShown(base, snapshot(h));
    act(() => h.current.engine.setColumnHidden('qty', false));
    act(() => h.current.engine.moveColumn('total', 'name', 'before'));
    sameWhereShown(base, snapshot(h));
  });

  it('follows its records when rows are inserted and removed', () => {
    const h = mount();
    act(() =>
      h.current.engine.applyTransaction({
        add: [{ id: 'top', data: { name: 'new', qty: 100, price: 1 } }],
        addIndex: 0,
      })
    );
    const after = snapshot(h);
    expect(after['r1.total']).toBe(6);
    expect(after['sum.total']).toBe(37);
    act(() => h.current.engine.removeRows(['r3']));
    const gone = snapshot(h);
    expect(gone['sum.total']).toBe(25);
    act(() => h.current.engine.removeRows(['r1']));
    // B1 in the sum row pointed at r1, which no longer exists
    expect(snapshot(h)['sum.total']).toBe('#REF!');
  });

  it('binds a typed formula to the current view', () => {
    const h = mount();
    act(() => h.current.engine.setSortModel([{ colKey: 'name', direction: 'asc' }]));
    // Row 1 of the sorted view is r2 (apple, qty 5)
    act(() => h.current.commitCellEdit('r4', 'name', 'x'));
    act(() => h.current.commitCellEdit('r4', 'total', '=B1+1'));
    const stored = h.current.engine.getRowById('r4')?.data.total;
    expect(stored).toBe('=[r2|qty]+1');
    act(() => h.current.engine.setSortModel([]));
    const i = h.current.state.visibleRows.findIndex((r) => r.id === 'r4');
    expect(h.current.getEvaluatedValue(i, 3)).toBe(6);
    expect(h.current.getRawFormulaOrValue(i, 3)).toBe('=B2+1');
  });

  it('fills relative and absolute references from the view', () => {
    const h = mount();
    act(() => h.current.commitCellEdit('r1', 'price', '=$B$1+B1'));
    act(() =>
      h.current.applySmartFill(
        { start: { rowIndex: 0, colIndex: 2 }, end: { rowIndex: 0, colIndex: 2 } },
        { start: { rowIndex: 1, colIndex: 2 }, end: { rowIndex: 2, colIndex: 2 } }
      )
    );
    // r2 gets =$B$1+B2, r3 gets =$B$1+B3
    expect(h.current.getEvaluatedValue(1, 2)).toBe(6 + 5);
    expect(h.current.getEvaluatedValue(2, 2)).toBe(6 + 4);
    act(() => h.current.engine.setSortModel([{ colKey: 'name', direction: 'asc' }]));
    const at = h.current.state.visibleRows.findIndex((r) => r.id === 'r2');
    expect(h.current.getEvaluatedValue(at, 2)).toBe(11);
    expect(h.current.getRawFormulaOrValue(at, 2)).toBe(`=$B$${h.current.state.visibleRows.findIndex((r) => r.id === 'r1') + 1}+B${at + 1}`);
  });

  it('keeps the old positional reading behind an option', () => {
    const h = mount({ formulaReferences: 'positional' });
    const base = snapshot(h);
    expect(base['r1.total']).toBe(6);
    act(() => h.current.engine.setSortModel([{ colKey: 'name', direction: 'asc' }]));
    // The formula in r1 now reads the first row of the sorted view
    const at = h.current.state.visibleRows.findIndex((r) => r.id === 'r1');
    expect(h.current.getEvaluatedValue(at, 3)).toBe(10);
  });

  it('writes formulas as A1 text for the export layout', () => {
    const h = mount();
    act(() => h.current.engine.setSortModel([{ colKey: 'name', direction: 'asc' }]));
    const s = h.current.state;
    const out = h.current.prepareRowsForExport(s.processedRows, s.visibleColumns);
    const at = s.processedRows.findIndex((r) => r.id === 'r1');
    expect(out[at].formulas?.total).toBe(`=B${at + 1}*C${at + 1}`);
  });
});
