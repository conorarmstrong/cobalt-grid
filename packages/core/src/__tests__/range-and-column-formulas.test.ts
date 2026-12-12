import { describe, expect, it } from 'vitest';
import {
  extractRangeValues,
  exportToXlsxBytes,
  FormulaEngine,
  FormulaSheet,
  GridEngine,
  isColumnFormulaEnabled,
  coercePastedValue,
  isUnreadableEntry,
  resolveColumns,
  type ColumnDef,
  type GridRow,
} from '../index.js';

interface Sale {
  id: number;
  name: string;
  price: number;
  qty: number;
  note?: string;
  total?: unknown;
  nested?: { tag: string };
}

const COLUMNS: ColumnDef<Sale>[] = [
  { key: 'name', title: 'Name' },
  { key: 'price', title: 'Price', dataType: 'currency', currency: 'USD', locale: 'en-US' },
  { key: 'qty', title: 'Qty', dataType: 'number' },
  { key: 'computed', title: 'Subtotal', valueGetter: (row) => row.data.price * row.data.qty },
  { key: 'tag', title: 'Tag', field: 'nested.tag' as keyof Sale & string },
];

const ROWS: Sale[] = [
  { id: 1, name: 'Apple', price: 2.5, qty: 4, nested: { tag: 'fruit' } },
  { id: 2, name: 'Bread', price: 5, qty: 2, nested: { tag: 'bakery' } },
  { id: 3, name: 'Cheese', price: 8, qty: 3, nested: { tag: 'dairy' } },
];

describe('7.239 — Read any rectangle of values from code', () => {
  it('extractRangeValues normalizes reversed ranges and clamps to bounds', () => {
    const grid = [
      ['a', 'b', 'c'],
      ['d', 'e', 'f'],
    ];
    const get = (r: number, c: number) => grid[r]?.[c];

    expect(
      extractRangeValues(
        { start: { rowIndex: 1, colIndex: 2 }, end: { rowIndex: 0, colIndex: 1 } },
        get,
        { rowCount: 2, colCount: 3 }
      )
    ).toEqual([
      ['b', 'c'],
      ['e', 'f'],
    ]);

    expect(
      extractRangeValues(
        { start: { rowIndex: -5, colIndex: -2 }, end: { rowIndex: 10, colIndex: 10 } },
        get,
        { rowCount: 2, colCount: 3 }
      )
    ).toEqual(grid);

    expect(
      extractRangeValues(
        { start: { rowIndex: 5, colIndex: 0 }, end: { rowIndex: 7, colIndex: 2 } },
        get,
        { rowCount: 2, colCount: 3 }
      )
    ).toEqual([]);

    expect(
      extractRangeValues(
        { start: { rowIndex: 0, colIndex: 0 }, end: { rowIndex: 0, colIndex: 0 } },
        get,
        { rowCount: 0, colCount: 3 }
      )
    ).toEqual([]);
  });

  it('GridEngine.getRangeValues reads values, valueGetters, and nested fields', () => {
    const engine = new GridEngine<Sale>({ columns: COLUMNS, rows: ROWS });
    const values = engine.getRangeValues({
      start: { rowIndex: 0, colIndex: 0 },
      end: { rowIndex: 2, colIndex: 4 },
    });
    expect(values).toEqual([
      ['Apple', 2.5, 4, 10, 'fruit'],
      ['Bread', 5, 2, 10, 'bakery'],
      ['Cheese', 8, 3, 24, 'dairy'],
    ]);

    // Single cell
    expect(
      engine.getRangeValues({ start: { rowIndex: 1, colIndex: 3 }, end: { rowIndex: 1, colIndex: 3 } })
    ).toEqual([[10]]);
  });

  it('GridEngine.getRangeValues supports formatted values and headers', () => {
    const engine = new GridEngine<Sale>({ columns: COLUMNS, rows: ROWS });
    const formatted = engine.getRangeValues(
      { start: { rowIndex: 0, colIndex: 0 }, end: { rowIndex: 1, colIndex: 2 } },
      { formatted: true, includeHeaders: true }
    );
    expect(formatted).toEqual([
      ['Name', 'Price', 'Qty'],
      ['Apple', '$2.50', '4'],
      ['Bread', '$5.00', '2'],
    ]);
  });

  it('GridEngine.getRangeValues follows visible row/column ordering after sort, filter, hide, and move', () => {
    const engine = new GridEngine<Sale>({ columns: COLUMNS, rows: ROWS });
    engine.setSortModel([{ colKey: 'price', direction: 'desc' }]);
    engine.setColumnHidden('price', true);
    engine.moveColumn('qty', 'name', 'before');

    // Visible columns: qty, name, computed, tag
    // Visible rows: Cheese (8), Bread (5), Apple (2.5)
    expect(
      engine.getRangeValues(
        { start: { rowIndex: 0, colIndex: 0 }, end: { rowIndex: 1, colIndex: 2 } },
        { includeHeaders: true }
      )
    ).toEqual([
      ['Qty', 'Name', 'Subtotal'],
      [3, 'Cheese', 24],
      [2, 'Bread', 10],
    ]);

    engine.setFilters([{ colKey: 'name', operator: 'contains', value: 'a' }]); // Apple, Bread
    expect(
      engine.getRangeValues({ start: { rowIndex: 0, colIndex: 0 }, end: { rowIndex: 10, colIndex: 1 } })
    ).toEqual([
      [2, 'Bread'],
      [4, 'Apple'],
    ]);
  });

  it('GridEngine.getRangeValues supports custom getValue (e.g. FormulaSheet) and raw formula text', () => {
    const cols: ColumnDef<Sale>[] = [
      { key: 'name', title: 'Name' },
      { key: 'price', title: 'Price', dataType: 'number' },
      { key: 'qty', title: 'Qty', dataType: 'number' },
      { key: 'total', title: 'Total', dataType: 'number' },
    ];
    const rows: GridRow<Sale>[] = [
      { id: 1, data: { id: 1, name: 'Apple', price: 2.5, qty: 4 }, formulas: { total: '=B1*C1' } },
      { id: 2, data: { id: 2, name: 'Bread', price: 5, qty: 2, total: '=B2*C2' } },
    ];
    const engine = new GridEngine<Sale>({ columns: cols, rows });
    const sheet = new FormulaSheet<Sale>(new FormulaEngine());
    const state = engine.getState();
    sheet.setData(state.rawRows, state.columns);
    sheet.setView(state.visibleRows, state.visibleColumns);

    const evaluated = engine.getRangeValues(
      { start: { rowIndex: 0, colIndex: 3 }, end: { rowIndex: 1, colIndex: 3 } },
      { getValue: (row, col) => sheet.evaluate(row, col) }
    );
    expect(evaluated).toEqual([[10], [10]]);

    const raw = engine.getRangeValues(
      { start: { rowIndex: 0, colIndex: 3 }, end: { rowIndex: 1, colIndex: 3 } },
      { raw: true }
    );
    expect(raw).toEqual([['=B1*C1'], ['=B2*C2']]);
  });
});

describe('7.271 — Allow formulas on chosen columns only', () => {
  it('isColumnFormulaEnabled respects gridFormulas and column.formulas', () => {
    expect(isColumnFormulaEnabled(undefined)).toBe(true);
    expect(isColumnFormulaEnabled({})).toBe(true);
    expect(isColumnFormulaEnabled({ formulas: true })).toBe(true);
    expect(isColumnFormulaEnabled({ formulas: false })).toBe(false);
    expect(isColumnFormulaEnabled({ formulas: true }, false)).toBe(false);
    expect(isColumnFormulaEnabled({ formulas: false }, false)).toBe(false);
    expect(isColumnFormulaEnabled({}, false)).toBe(false);
  });

  it('FormulaSheet treats =... as literal text in columns with formulas: false', () => {
    const cols: ColumnDef<Sale>[] = [
      { key: 'name', title: 'Name', formulas: false },
      { key: 'price', title: 'Price', dataType: 'number' },
      { key: 'qty', title: 'Qty', dataType: 'number' },
      { key: 'total', title: 'Total', dataType: 'number', formulas: true },
    ];
    const rows: GridRow<Sale>[] = [
      { id: 1, data: { id: 1, name: '=1+1', price: 10, qty: 3, total: '=B1*C1' } },
      { id: 2, data: { id: 2, name: '=B1+C1', price: 5, qty: 2, total: '=A1' } },
    ];
    const sheet = new FormulaSheet<Sale>(new FormulaEngine());
    sheet.setData(rows, cols);
    sheet.setView(rows, cols);

    // Disallowed column: literal text, not bound, not evaluated
    expect(sheet.boundFormula(rows[0], cols[0])).toBeUndefined();
    expect(sheet.evaluate(rows[0], cols[0])).toBe('=1+1');
    expect(sheet.display(rows[0], cols[0])).toBe('=1+1');
    expect(sheet.formulaTextAt(0, 0)).toBeUndefined();

    expect(sheet.evaluate(rows[1], cols[0])).toBe('=B1+C1');

    // Allowed column: evaluates normally
    expect(sheet.evaluate(rows[0], cols[3])).toBe(30);
    // Formula column referencing a disallowed column reads its literal text, not a formula result
    expect(sheet.evaluate(rows[1], cols[3])).toBe('=1+1');

    // forExport leaves disallowed column untouched and rewrites allowed formula column
    const exported = sheet.forExport(rows, cols);
    expect(exported[0].formulas?.name).toBeUndefined();
    expect(exported[0].data.name).toBe('=1+1');
    expect(exported[0].formulas?.total).toBe('=B1*C1');
  });

  it('supports opt-in formulas via resolveColumns with defaultColumn: { formulas: false } and formulas: true on chosen columns', () => {
    const columns = resolveColumns<Sale>(
      [
        { key: 'name', title: 'Name' },
        { key: 'price', title: 'Price', dataType: 'number' },
        { key: 'qty', title: 'Qty', dataType: 'number' },
        { key: 'total', title: 'Total', dataType: 'number', formulas: true },
      ],
      { formulas: false }
    );
    const engine = new GridEngine<Sale>({
      columns,
      rows: [{ id: 1, name: '=SUM(B1:C1)', price: 4, qty: 5, total: '=B1*C1' }],
    });
    const state = engine.getState();
    const sheet = new FormulaSheet<Sale>(new FormulaEngine());
    sheet.setData(state.rawRows, state.columns);
    sheet.setView(state.visibleRows, state.visibleColumns);

    expect(sheet.evaluate(state.visibleRows[0], state.visibleColumns[0])).toBe('=SUM(B1:C1)');
    expect(sheet.evaluate(state.visibleRows[0], state.visibleColumns[3])).toBe(20);
  });

  it('coercePastedValue and isUnreadableEntry respect column.formulas === false', () => {
    const numNoFormula: ColumnDef<Sale> = { key: 'price', title: 'Price', dataType: 'number', formulas: false };
    const numFormula: ColumnDef<Sale> = { key: 'qty', title: 'Qty', dataType: 'number' };
    const tagsNoFormula: ColumnDef<Sale> = { key: 'note', title: 'Tags', dataType: 'tags', formulas: false };

    expect(isUnreadableEntry('=1+1', numFormula)).toBe(false);
    expect(isUnreadableEntry('=1+1', numNoFormula)).toBe(true);
    expect(coercePastedValue('=a, b', tagsNoFormula)).toEqual(['=a', 'b']);
  });

  it('exportToXlsxBytes writes =... in a formulas: false column as literal text, not an Excel formula', () => {
    const cols: ColumnDef<Sale>[] = [
      { key: 'name', title: 'Name', formulas: false },
      { key: 'price', title: 'Price', dataType: 'number' },
      { key: 'qty', title: 'Qty', dataType: 'number' },
      { key: 'total', title: 'Total', dataType: 'number' },
    ];
    const rows: GridRow<Sale>[] = [
      { id: 1, data: { id: 1, name: '=1+1', price: 2, qty: 3, total: '=B1*C1' } },
    ];
    const bytes = exportToXlsxBytes(rows, cols);
    const xml = new TextDecoder().decode(bytes);
    // Column A (A2) should NOT have a <f> formula tag; Column D (D2) SHOULD have <f>B2*C2</f>
    expect(xml).not.toMatch(/r="A2"[^>]*>[^<]*<f>/);
    expect(xml).toContain('<f>B2*C2</f>');
  });
});

describe('extractRangeValues with non-finite coordinates', () => {
  it('returns [] for NaN and Infinity, with or without headers', () => {
    const get = () => 1;
    const opts = { headers: ['A', 'B'], rowCount: 3, colCount: 2 };
    expect(extractRangeValues({ start: { rowIndex: NaN, colIndex: 0 }, end: { rowIndex: 1, colIndex: 1 } }, get, opts)).toEqual([]);
    expect(extractRangeValues({ start: { rowIndex: 0, colIndex: 0 }, end: { rowIndex: 1, colIndex: NaN } }, get, opts)).toEqual([]);
    expect(extractRangeValues({ start: { rowIndex: 0, colIndex: 0 }, end: { rowIndex: Infinity, colIndex: 1 } }, get)).toEqual([]);
  });
});
