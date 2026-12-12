import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { StableFormulaSheet } from '@cobalt-grid/core';
import { CobaltGrid, type CobaltGridApi, type CobaltGridProps } from '../components/CobaltGrid.js';
import type { CobaltGridColumn } from '../components/grid/GridRow.js';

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
  document.body.innerHTML = '';
});

function mount(props: Partial<Props> = {}): { container: HTMLDivElement; api: () => CobaltGridApi<Rec> } {
  const container = document.createElement('div');
  document.body.appendChild(container);
  let api: CobaltGridApi<Rec> | null = null;
  const root = createRoot(container);
  act(() => {
    root.render(
      <CobaltGrid
        columns={props.columns ?? []}
        rows={props.rows ?? []}
        height={320}
        onGridReady={(a) => {
          api = a;
        }}
        {...props}
      />
    );
  });
  live.push({ root, container });
  return { container, api: () => api as CobaltGridApi<Rec> };
}

describe('7.239 — CobaltGridApi.getRangeValues', () => {
  const columns: CobaltGridColumn<Rec>[] = [
    { key: 'name', title: 'Name', width: 120 },
    { key: 'price', title: 'Price', dataType: 'currency', currency: 'USD', locale: 'en-US', width: 100 },
    { key: 'qty', title: 'Qty', dataType: 'number', width: 80 },
    { key: 'total', title: 'Total', dataType: 'number', width: 100 },
  ];

  const rows: Rec[] = [
    { id: 1, name: 'Apple', price: 2.5, qty: 4, total: '=B1*C1' },
    { id: 2, name: 'Bread', price: 5, qty: 2, total: '=B2*C2' },
    { id: 3, name: 'Cheese', price: 8, qty: 3, total: '=B3*C3' },
  ];

  it('reads evaluated formula values, raw formulas, formatted strings, and headers', () => {
    const sheet = new StableFormulaSheet<Rec>();
    const m = mount({ columns, rows, formulaSheet: sheet });

    expect(
      m.api().getRangeValues({ start: { rowIndex: 0, colIndex: 0 }, end: { rowIndex: 1, colIndex: 3 } })
    ).toEqual([
      ['Apple', 2.5, 4, 10],
      ['Bread', 5, 2, 10],
    ]);

    expect(
      m.api().getRangeValues(
        { start: { rowIndex: 0, colIndex: 3 }, end: { rowIndex: 2, colIndex: 3 } },
        { raw: true }
      )
    ).toEqual([['=B1*C1'], ['=B2*C2'], ['=B3*C3']]);

    expect(
      m.api().getRangeValues(
        { start: { rowIndex: 0, colIndex: 0 }, end: { rowIndex: 0, colIndex: 3 } },
        { formatted: true, includeHeaders: true }
      )
    ).toEqual([
      ['Name', 'Price', 'Qty', 'Total'],
      ['Apple', '$2.50', '4', '10'],
    ]);
  });

  it('respects visible sorting/filtering and bounds clamping', () => {
    const sheet = new StableFormulaSheet<Rec>();
    const m = mount({ columns, rows, formulaSheet: sheet });

    act(() => {
      m.api().engine.setSortModel([{ colKey: 'price', direction: 'desc' }]);
    });

    expect(
      m.api().getRangeValues({ start: { rowIndex: 0, colIndex: 0 }, end: { rowIndex: 1, colIndex: 3 } })
    ).toEqual([
      ['Cheese', 8, 3, 24],
      ['Bread', 5, 2, 10],
    ]);

    expect(
      m.api().getRangeValues({ start: { rowIndex: 99, colIndex: 0 }, end: { rowIndex: 100, colIndex: 2 } })
    ).toEqual([]);
  });
});

describe('7.271 — Per-column formulas in CobaltGrid', () => {
  it('renders =... as literal text in formulas: false columns while evaluating formula-enabled columns', () => {
    const sheet = new StableFormulaSheet<Rec>();
    const columns: CobaltGridColumn<Rec>[] = [
      { key: 'note', title: 'Note', width: 120, editable: true, formulas: false },
      { key: 'a', title: 'A', dataType: 'number', width: 80, editable: true },
      { key: 'total', title: 'Total', dataType: 'number', width: 100, editable: true, formulas: true },
    ];
    const rows: Rec[] = [{ id: 1, note: '=1+1', a: 7, total: '=B1*2' }];
    const m = mount({ columns, rows, formulaSheet: sheet });

    expect(m.api().getEvaluatedValue(0, 0)).toBe('=1+1');
    expect(m.api().getEvaluatedValue(0, 2)).toBe(14);
    expect(
      m.api().getRangeValues({ start: { rowIndex: 0, colIndex: 0 }, end: { rowIndex: 0, colIndex: 2 } })
    ).toEqual([['=1+1', 7, 14]]);
  });

  it('respects formulas: false in positional formula mode', () => {
    const sheet = new StableFormulaSheet<Rec>();
    const columns: CobaltGridColumn<Rec>[] = [
      { key: 'note', title: 'Note', width: 120, formulas: false },
      { key: 'a', title: 'A', dataType: 'number', width: 80 },
      { key: 'total', title: 'Total', dataType: 'number', width: 100 },
    ];
    const rows: Rec[] = [{ id: 1, note: '=B1*3', a: 5, total: '=B1*3' }];
    const m = mount({ columns, rows, formulaSheet: sheet, formulaReferences: 'positional' });

    expect(m.api().getEvaluatedValue(0, 0)).toBe('=B1*3');
    expect(m.api().getEvaluatedValue(0, 2)).toBe(15);
  });

  it('keeps =... literal on edit, formula bar commit, paste, valueParser, and copy guard', () => {
    const sheet = new StableFormulaSheet<Rec>();
    const parser = vi.fn((text: string) => `parsed:${text}`);
    const columns: CobaltGridColumn<Rec>[] = [
      { key: 'note', title: 'Note', width: 120, editable: true, formulas: false },
      { key: 'custom', title: 'Custom', width: 120, editable: true, formulas: false, valueParser: parser },
      { key: 'calc', title: 'Calc', dataType: 'number', width: 100, editable: true },
    ];
    const rows: Rec[] = [{ id: 1, note: 'hi', custom: '', calc: 10 }];
    const m = mount({ columns, rows, formulaSheet: sheet, showFormulaBar: true });

    // Direct commitCellEdit stores verbatim text (not bound [1|calc])
    act(() => {
      m.api().commitCellEdit(1, 'note', '=C1*2');
    });
    expect(m.api().engine.getRowById(1)?.data.note).toBe('=C1*2');
    expect(m.api().getEvaluatedValue(0, 0)).toBe('=C1*2');

    // Paste into formulas: false column with valueParser invokes valueParser for =...
    act(() => {
      m.api().pasteMatrixAt(0, 1, [['=SUM(A1:C1)']]);
    });
    expect(parser).toHaveBeenCalledWith('=SUM(A1:C1)', expect.anything(), expect.anything());
    expect(m.api().engine.getRowById(1)?.data.custom).toBe('parsed:=SUM(A1:C1)');

    // copyRangeToTSV with guardFormulas prefixes literal =... in formulas: false column
    const tsv = m.api().copyRangeToTSV(
      { start: { rowIndex: 0, colIndex: 0 }, end: { rowIndex: 0, colIndex: 0 } },
      false,
      true
    );
    expect(tsv).toBe("'=C1*2");
  });

  it('supports opt-in formulas via defaultColumn={{ formulas: false }} and formulas: true on chosen columns', () => {
    const sheet = new StableFormulaSheet<Rec>();
    const columns: CobaltGridColumn<Rec>[] = [
      { key: 'label', title: 'Label', width: 120 },
      { key: 'val', title: 'Val', dataType: 'number', width: 80 },
      { key: 'doubled', title: 'Doubled', dataType: 'number', width: 100, formulas: true },
    ];
    const rows: Rec[] = [{ id: 1, label: '=B1*2', val: 6, doubled: '=B1*2' }];
    const m = mount({
      defaultColumn: { formulas: false },
      columns,
      rows,
      formulaSheet: sheet,
    });

    expect(m.api().getEvaluatedValue(0, 0)).toBe('=B1*2');
    expect(m.api().getEvaluatedValue(0, 2)).toBe(12);
  });
});
