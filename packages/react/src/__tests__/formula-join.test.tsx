import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { Workbook, exportToCSV, type ColumnDef, type GridRow } from '@cobalt-grid/core';
import { useCobaltGrid, type UseCobaltGridOptions, type UseCobaltGridResult } from '../hooks/useCobaltGrid.js';
import { CobaltWorkbook } from '../components/CobaltWorkbook.js';

type Rec = Record<string, unknown>;
type Hook = { current: UseCobaltGridResult<Rec> };

beforeAll(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

const live: Array<{ root: Root; container: HTMLElement }> = [];
afterEach(() => {
  for (const { root, container } of live.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
  document.body.innerHTML = '';
});

const columns: ColumnDef<Rec>[] = [
  { key: 'name', title: 'Name', editable: true },
  { key: 'qty', title: 'Qty', dataType: 'number', editable: true },
  { key: 'price', title: 'Price', dataType: 'number', editable: true },
  { key: 'total', title: 'Total', dataType: 'number', editable: true },
];

function makeRows(): GridRow<Rec>[] {
  const names = ['pear', 'apple', 'fig', 'kiwi', 'date', 'plum'];
  const rows: GridRow<Rec>[] = names.map((name, i) => ({
    id: `r${i + 1}`,
    data: { name, qty: 6 - i, price: (i % 3) + 1 },
    formulas: { total: `=B${i + 1}*C${i + 1}` },
  }));
  // Column B sums to 21. Rows 1 and 2 hold 6, 1, 6 and 5, 2, 10.
  rows.push({ id: 'sum', data: { name: 'sum' }, formulas: { total: '=SUM(B:B)', price: '=SUM(1:2)' } });
  return rows;
}

function mount(options: Partial<UseCobaltGridOptions<Rec>> = {}, cols = columns): Hook {
  const result = { current: undefined as unknown as UseCobaltGridResult<Rec> };
  const rows = makeRows();
  function Probe() {
    result.current = useCobaltGrid<Rec>({ rows, columns: cols, ...options });
    return null;
  }
  const container = document.createElement('div');
  const root = createRoot(container);
  live.push({ root, container });
  act(() => root.render(<Probe />));
  return result;
}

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

describe('whole columns and rows in the hook', () => {
  it('gives the same results unsorted, sorted, filtered and with columns moved', () => {
    const h = mount();
    const base = snapshot(h);
    expect(base['sum.total']).toBe(21);
    expect(base['sum.price']).toBe(30);

    act(() => h.current.engine.setSortModel([{ colKey: 'name', direction: 'asc' }]));
    expect(snapshot(h)).toEqual(base);
    act(() => h.current.engine.setSortModel([{ colKey: 'qty', direction: 'desc' }]));
    expect(snapshot(h)).toEqual(base);

    act(() => h.current.engine.setFilters([{ colKey: 'name', operator: 'contains', value: 'p' }]));
    expect(h.current.state.visibleRows.length).toBeLessThan(7);
    sameWhereShown(base, snapshot(h));
    act(() => h.current.engine.setFilters([]));

    act(() => h.current.engine.moveColumn('total', 'name', 'before'));
    expect(snapshot(h)).toEqual(base);
  });

  it('shows A1 text for the view and stores the bound text', () => {
    const h = mount();
    const at = () => h.current.state.visibleRows.findIndex((r) => r.id === 'sum');
    const totalAt = () => h.current.state.visibleColumns.findIndex((c) => c.key === 'total');
    const priceAt = () => h.current.state.visibleColumns.findIndex((c) => c.key === 'price');
    expect(h.current.getRawFormulaOrValue(at(), totalAt())).toBe('=SUM(B:B)');
    act(() => h.current.engine.moveColumn('total', 'name', 'before'));
    expect(h.current.getRawFormulaOrValue(at(), totalAt())).toBe('=SUM(C:C)');
    act(() => h.current.engine.setSortModel([{ colKey: 'qty', direction: 'asc' }]));
    // Ascending quantity puts r6 first and r1 last of the six, and the sum row has none
    const text = String(h.current.getRawFormulaOrValue(at(), priceAt()));
    expect(text).toMatch(/^=SUM\(\d+:\d+\)$/);
    const rows = h.current.state.visibleRows;
    expect(text).toBe(`=SUM(${rows.findIndex((r) => r.id === 'r1') + 1}:${rows.findIndex((r) => r.id === 'r2') + 1})`);
  });

  it('binds a typed whole column and keeps it when sorted', () => {
    const h = mount();
    act(() => h.current.engine.setSortModel([{ colKey: 'name', direction: 'asc' }]));
    act(() => h.current.commitCellEdit('r1', 'name', '=SUM(B:B)'));
    expect(h.current.engine.getRowById('r1')?.data.name).toBe('=SUM([*|qty]:[*|qty])');
    act(() => h.current.engine.setSortModel([]));
    expect(h.current.getEvaluatedValue(0, 0)).toBe(21);
  });
});

describe('exports never carry bound text', () => {
  it('writes A1 text to CSV, JSON and XLSX rows', () => {
    const h = mount();
    act(() => h.current.commitCellEdit('r4', 'name', '=SUM(B:B)+B1'));
    act(() => h.current.engine.setSortModel([{ colKey: 'qty', direction: 'asc' }]));
    const s = h.current.state;
    const rows = h.current.prepareRowsForExport(s.processedRows, s.visibleColumns);
    const csv = exportToCSV(rows, s.visibleColumns);
    expect(csv).not.toContain('|');
    expect(csv).not.toContain('[');
    const at = rows.findIndex((r) => r.id === 'r4');
    expect(rows[at].data.name).toBe(`=SUM(B:B)+B${rows.findIndex((r) => r.id === 'r1') + 1}`);
  });
});

describe('invalidateCaches in the hook', () => {
  it('refreshes formulas that read a valueGetter', () => {
    let factor = 2;
    const cols: ColumnDef<Rec>[] = [
      { key: 'qty', title: 'Qty', dataType: 'number', valueGetter: (row) => (row.data.qty as number) * factor },
      { key: 'total', title: 'Total', dataType: 'number' },
    ];
    const rows: GridRow<Rec>[] = [
      { id: 'a', data: { qty: 5 } },
      { id: 'b', data: {}, formulas: { total: '=A1+1' } },
    ];
    const result = { current: undefined as unknown as UseCobaltGridResult<Rec> };
    function Probe() {
      result.current = useCobaltGrid<Rec>({ rows, columns: cols });
      return null;
    }
    const container = document.createElement('div');
    const root = createRoot(container);
    live.push({ root, container });
    act(() => root.render(<Probe />));
    expect(result.current.getEvaluatedValue(1, 1)).toBe(11);
    factor = 3;
    act(() => result.current.engine.invalidateCaches());
    expect(result.current.getEvaluatedValue(1, 1)).toBe(16);
    const tick = result.current.rowDataTick(result.current.state.visibleRows[1]);
    factor = 4;
    act(() => result.current.engine.invalidateCaches());
    expect(result.current.getEvaluatedValue(1, 1)).toBe(21);
    expect(result.current.rowDataTick(result.current.state.visibleRows[1])).not.toBe(tick);
  });
});

const wbCols = (): ColumnDef<Rec>[] => [
  { key: 'A', title: 'A', editable: true, width: 100 },
  { key: 'B', title: 'B', dataType: 'number', editable: true, width: 100 },
];

function mountWorkbook(wb: Workbook, gridProps?: Record<string, unknown>) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  live.push({ root, container });
  act(() => root.render(<CobaltWorkbook workbook={wb} gridProps={gridProps} />));
  return container;
}

const tabs = (c: HTMLElement) => Array.from(c.querySelectorAll<HTMLElement>('[role="tab"]'));
const click = (el: Element) =>
  act(() => {
    el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
  });
const panelText = (c: HTMLElement, hidden: boolean) =>
  c.querySelector(`[role="tabpanel"]${hidden ? '[aria-hidden="true"]' : ':not([aria-hidden="true"])'}`)?.textContent ?? '';

describe('workbook grids share the sheet formulas', () => {
  it('refreshes a mounted but hidden sheet after two edits on the other sheet', () => {
    const wb = new Workbook({
      sheets: [
        { name: 'Data', columns: wbCols(), rows: [{ A: 'x', B: 7 }] },
        { name: 'View', columns: wbCols(), rows: [{ A: '=Data!B1*2', B: 0 }] },
      ],
    });
    const c = mountWorkbook(wb);
    click(tabs(c)[1]);
    click(tabs(c)[0]);
    expect(panelText(c, true)).toContain('14');
    const data = wb.sheets[0];
    const id = data.engine.getState().rawRows[0].id;
    act(() => data.engine.updateCell(id, 'B', 10));
    expect(panelText(c, true)).toContain('20');
    act(() => data.engine.updateCell(id, 'B', 33));
    expect(panelText(c, true)).toContain('66');
  });

  it('keeps a formula loaded as A1 on its own record after a row is inserted above it', () => {
    const wb = new Workbook({
      sheets: [
        {
          name: 'Data',
          columns: wbCols(),
          rows: [
            { A: '=B1*2', B: 4 },
            { A: '=B2*2', B: 5 },
          ],
        },
        { name: 'View', columns: wbCols(), rows: [{ A: '=Data!A2', B: 0 }] },
      ],
    });
    const c = mountWorkbook(wb);
    click(tabs(c)[1]);
    expect(panelText(c, false)).toContain('10');
    act(() => {
      wb.sheets[0].engine.addRow({ B: 100 }, 0);
    });
    // Data!A2 still names the second record, and its formula still reads its own row
    expect(panelText(c, false)).toContain('10');
    expect(panelText(c, false)).not.toContain('200');
  });

  it('uses the sheet formula sheet in the grid, in stable and positional mode', () => {
    for (const mode of ['stable', 'positional'] as const) {
      const wb = new Workbook({
        sheets: [
          { name: 'Data', columns: wbCols(), rows: [{ A: '=SUM(B:B)', B: 7 }, { A: '', B: 8 }] },
          { name: 'View', columns: wbCols(), rows: [{ A: '=SUM(Data!B:B)*2', B: 0 }] },
        ],
      });
      const c = mountWorkbook(wb, { formulaReferences: mode });
      expect(panelText(c, false), mode).toContain('15');
      click(tabs(c)[1]);
      expect(panelText(c, false), mode).toContain('30');
      act(() => wb.sheets[0].engine.updateCell(wb.sheets[0].engine.getState().rawRows[1].id, 'B', 10));
      expect(panelText(c, false), mode).toContain('34');
      act(() => live.splice(0).forEach(({ root, container }) => (root.unmount(), container.remove())));
    }
  });
});
