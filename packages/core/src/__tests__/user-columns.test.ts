import { describe, expect, it } from 'vitest';
import { GridEngine, addColumn, duplicateColumn, removeColumn, type ColumnDef } from '../index.js';

type Row = { id: number; name: string; qty: number };
const rows: Row[] = [
  { id: 1, name: 'a', qty: 5 },
  { id: 2, name: 'b', qty: 7 },
];
const columns: ColumnDef<Row>[] = [
  { key: 'name', title: 'Name' },
  { key: 'qty', title: 'Qty', dataType: 'number' },
];
const make = () => new GridEngine<Row>({ rows, columns, getRowId: (r) => r.id });
const keys = (e: GridEngine<Row>) => e.getState().visibleColumns.map((c) => c.key);

describe('addColumn', () => {
  it('adds an editable, typed, empty column after another', () => {
    const e = make();
    const key = addColumn(e, { title: 'Note', dataType: 'number', after: 'name' });
    expect(key).toBe('column1');
    expect(keys(e)).toEqual(['name', 'column1', 'qty']);
    const col = e.getState().columns.find((c) => c.key === key)!;
    expect(col.dataType).toBe('number');
    expect(col.title).toBe('Note');
    expect(e.updateCell(1, key, 9)).toBe(true);
    expect(e.getCellValue(e.getRowById(1)!, key)).toBe(9);
  });

  it('fills rows with an initial value and makes up a new key when one is taken', () => {
    const e = make();
    expect(addColumn(e, { key: 'name' })).toBe('column1');
    const k = addColumn(e, { key: 'flag', initialValue: 'x' });
    expect(e.getCellValue(e.getRowById(2)!, k)).toBe('x');
  });

  it('is one undo step, and redo brings it back in place', () => {
    const e = make();
    addColumn(e, { key: 'n', after: 'name' });
    e.undo();
    expect(keys(e)).toEqual(['name', 'qty']);
    e.redo();
    expect(keys(e)).toEqual(['name', 'n', 'qty']);
  });
});

describe('duplicateColumn', () => {
  it('copies the definition and the values, next to the source', () => {
    const e = make();
    const key = duplicateColumn(e, 'qty')!;
    expect(keys(e)).toEqual(['name', 'qty', key]);
    const col = e.getState().columns.find((c) => c.key === key)!;
    expect(col.title).toBe('Qty copy');
    expect(col.dataType).toBe('number');
    expect(e.getCellValue(e.getRowById(2)!, key)).toBe(7);
    // the copy holds its own values
    e.updateCell(2, key, 70);
    expect(e.getCellValue(e.getRowById(2)!, 'qty')).toBe(7);
  });

  it('keeps a computed column computed', () => {
    const e = new GridEngine<Row>({ rows, columns: [...columns, { key: 'dbl', title: 'Dbl', valueGetter: (r) => (r.data as Row).qty * 2 }], getRowId: (r) => r.id });
    const key = duplicateColumn(e, 'dbl', { title: 'Twice' })!;
    expect(e.getState().columns.find((c) => c.key === key)!.title).toBe('Twice');
    expect(e.getCellValue(e.getRowById(1)!, key)).toBe(10);
  });

  it('returns null for an unknown column, and undoes', () => {
    const e = make();
    expect(duplicateColumn(e, 'nope')).toBeNull();
    duplicateColumn(e, 'name');
    e.undo();
    expect(keys(e)).toEqual(['name', 'qty']);
  });
});

describe('removeColumn', () => {
  it('removes a column of the app, drops its sort, and undo brings it back in its place', () => {
    const e = make();
    e.setSortModel([{ colKey: 'name', direction: 'asc' }]);
    expect(removeColumn(e, 'name')).toBe(true);
    expect(keys(e)).toEqual(['qty']);
    expect(e.getState().sortModel).toEqual([]);
    e.undo();
    expect(keys(e)).toEqual(['name', 'qty']);
    e.redo();
    expect(keys(e)).toEqual(['qty']);
    expect(removeColumn(e, 'name')).toBe(false);
  });

  it('removes a user column and its copies completely', () => {
    const e = make();
    const a = addColumn(e, { key: 'a' });
    duplicateColumn(e, a);
    removeColumn(e, a);
    expect(keys(e)).toEqual(['name', 'qty']);
    expect(e.getColumnEdits().added).toEqual([]);
    expect(e.getColumnEdits().removed).toEqual([]);
  });
});

describe('persistence', () => {
  it('keeps edits when the columns are set again', () => {
    const e = make();
    addColumn(e, { key: 'n' });
    removeColumn(e, 'qty');
    e.setColumns([...columns]);
    expect(keys(e)).toEqual(['name', 'n']);
  });

  it('round trips through serializeState and restoreState', () => {
    const e = make();
    const copy = duplicateColumn(e, 'name', { title: 'Name 2' })!;
    addColumn(e, { key: 'n', dataType: 'number', width: 90 });
    removeColumn(e, 'qty');
    const saved = JSON.parse(JSON.stringify(e.serializeState()));
    expect(saved.columnEdits.removed).toEqual(['qty']);
    const f = make();
    const report = f.restoreState(saved);
    expect(report.dropped).toEqual([]);
    expect(keys(f)).toEqual(keys(e));
    expect(f.getState().columns.find((c) => c.key === copy)!.title).toBe('Name 2');
    expect(f.getState().columns.find((c) => c.key === 'n')!.dataType).toBe('number');
  });

  it('saves nothing without edits and clears edits when restoring a state with none', () => {
    const e = make();
    expect(e.serializeState().columnEdits).toBeUndefined();
    const plain = e.serializeState();
    addColumn(e, { key: 'n' });
    e.restoreState(plain);
    expect(keys(e)).toEqual(['name', 'qty']);
  });

  it('leaves out saved columns that are not valid', () => {
    const e = make();
    const report = e.restoreState({ columnEdits: { added: [{ key: '' }, { key: 'ok' }], removed: ['qty'] } as never });
    expect(report.dropped.length).toBe(1);
    expect(keys(e)).toEqual(['name', 'ok']);
  });
});
