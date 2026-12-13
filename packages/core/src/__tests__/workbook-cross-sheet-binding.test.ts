import { describe, expect, it } from 'vitest';
import { Workbook, createWorkbookFormulaProvider, type ColumnDef, type WorkbookSheet } from '../index.js';

type Rec = Record<string, unknown>;

const cols = (...keys: string[]): ColumnDef<Rec>[] =>
  keys.map((k) => ({ key: k, title: k, editable: true, dataType: 'number' as const }));

function build(formula = '=Data!B2'): Workbook {
  const wb = new Workbook({
    sheets: [
      {
        name: 'Data',
        columns: cols('A', 'B'),
        rows: [
          { id: 'r1', data: { A: 1, B: 10 } },
          { id: 'r2', data: { A: 2, B: 20 } },
          { id: 'r3', data: { A: 3, B: 30 } },
        ],
      },
      { name: 'View', columns: cols('A'), rows: [{ id: 'v1', data: { A: formula } }] },
    ],
  });
  for (const s of wb.sheets) s.formulas.wrapProvider((base) => createWorkbookFormulaProvider(wb, s.id, base));
  return wb;
}

const value = (s: WorkbookSheet): unknown => {
  const state = s.engine.getState();
  return s.formulas.evaluate(state.rawRows[0], state.columns[0]);
};

const text = (wb: Workbook, s: WorkbookSheet): unknown => {
  const row = wb.rowsAsText(s)[0];
  return row.formulas?.A ?? row.data.A;
};

describe('references to another sheet follow their records', () => {
  it('binds a loaded formula to the record and column keys', () => {
    const wb = build();
    const view = wb.sheets[1];
    const state = view.engine.getState();
    expect(view.formulas.boundFormula(state.rawRows[0], state.columns[0])).toBe('=Data![r2|B]');
    expect(value(view)).toBe(20);
  });

  it('binds a typed reference', () => {
    const wb = build();
    expect(wb.sheets[1].formulas.bind('=SUM(Data!A1:B2)+Data!$B$3')).toBe('=SUM(Data![r1|A]:[r2|B])+Data![$r3|$B]');
    expect(wb.sheets[1].formulas.bind('=SUM(Data!B:B)')).toBe('=SUM(Data![*|B]:[*|B])');
  });

  it('keeps pointing at the record when a row is inserted above it', () => {
    const wb = build();
    const data = wb.sheets[0];
    data.engine.insertRows([{ row: { id: 'new', data: { A: 0, B: 99 } }, index: 0 }]);
    expect(value(wb.sheets[1])).toBe(20);
    expect(text(wb, wb.sheets[1])).toBe('=Data!B3');
  });

  it('keeps pointing at the record when rows are moved or sorted', () => {
    const wb = build();
    const data = wb.sheets[0];
    data.engine.moveRow('r2', 'r1');
    expect(value(wb.sheets[1])).toBe(20);
    data.engine.setSortModel([{ colKey: 'B', direction: 'desc' }] as never);
    expect(value(wb.sheets[1])).toBe(20);
  });

  it('gives #REF! once the record is removed', () => {
    const wb = build();
    wb.sheets[0].engine.removeRows(['r2']);
    expect(String(value(wb.sheets[1]))).toContain('#REF!');
    expect(text(wb, wb.sheets[1])).toBe('=#REF!');
  });

  it('follows a rename and turns into #REF! when the sheet goes', () => {
    const wb = build();
    wb.renameSheet(wb.sheets[0].id, 'Facts');
    wb.sheets[0].engine.insertRows([{ row: { id: 'x', data: { A: 0, B: 5 } }, index: 0 }]);
    expect(value(wb.sheets[1])).toBe(20);
    expect(text(wb, wb.sheets[1])).toBe('=Facts!B3');
    wb.removeSheet(wb.sheets[0].id);
    expect(text(wb, wb.sheets[0])).toBe('=#REF!');
  });

  it('binds a reference to a sheet that is added later', () => {
    const wb = build('=Late!B2');
    expect(value(wb.sheets[1])).not.toBe(20);
    const late = wb.addSheet({
      name: 'Late',
      columns: cols('A', 'B'),
      rows: [
        { id: 'l1', data: { A: 1, B: 1 } },
        { id: 'l2', data: { A: 2, B: 2 } },
      ],
    });
    late.engine.insertRows([{ row: { id: 'l0', data: { A: 0, B: 0 } }, index: 0 }]);
    const view = wb.getSheet(wb.sheets[1].id) as WorkbookSheet;
    expect(value(view)).toBe(2);
  });

  it('round trips through a duplicate and a snapshot as A1 text', () => {
    const wb = build();
    const copy = wb.duplicateSheet(wb.sheets[1].id, 'Copy');
    wb.sheets[0].engine.insertRows([{ row: { id: 'n', data: { A: 0, B: 1 } }, index: 0 }]);
    expect(text(wb, copy)).toBe('=Data!B3');
    const back = Workbook.restore(wb.serialize());
    expect(text(back, back.sheets[1])).toBe('=Data!B3');
  });

  it('stays positional in positional mode', () => {
    const wb = build();
    const view = wb.sheets[1];
    view.formulas.setPositional(true);
    wb.sheets[0].engine.insertRows([{ row: { id: 'p', data: { A: 0, B: 5 } }, index: 0 }]);
    expect(value(view)).toBe(10);
  });
});

describe('a reference to a sheet that is not there yet', () => {
  it('keeps the references to its own sheet where they were loaded', () => {
    const wb = new Workbook({
      sheets: [
        {
          name: 'Own',
          columns: cols('A', 'B'),
          rows: [
            { id: 'o1', data: { A: '=B1+Late!B1', B: 1 } },
            { id: 'o2', data: { A: 0, B: 2 } },
          ],
        },
      ],
    });
    const own = wb.sheets[0];
    own.engine.insertRows([{ row: { id: 'o0', data: { A: 0, B: 50 } }, index: 0 }]);
    wb.addSheet({ name: 'Late', columns: cols('A', 'B'), rows: [{ id: 'l1', data: { A: 0, B: 7 } }] });
    const row = wb.sheets[0].engine.getState().rawRows.find((r) => r.id === 'o1')!;
    expect(wb.sheets[0].formulas.boundFormula(row, wb.sheets[0].engine.getState().columns[0])).toBe('=[o1|B]+Late![l1|B]');
  });
});
