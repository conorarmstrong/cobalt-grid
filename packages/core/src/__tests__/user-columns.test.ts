import { describe, expect, it, beforeAll } from 'vitest';
import { columnEditsPart } from '../internal/lazy-parts.js';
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
beforeAll(() => columnEditsPart.preload());
const make = () => new GridEngine<Row>({ rows, columns, getRowId: (r) => r.id });
const keys = (e: GridEngine<Row>) => e.getState().visibleColumns.map((c) => c.key);

describe('addColumn', () => {
  it('adds an editable, typed, empty column after another', async () => {
    const e = make();
    const key = await addColumn(e, { title: 'Note', dataType: 'number', after: 'name' });
    expect(key).toBe('column1');
    expect(keys(e)).toEqual(['name', 'column1', 'qty']);
    const col = e.getState().columns.find((c) => c.key === key)!;
    expect(col.dataType).toBe('number');
    expect(col.title).toBe('Note');
    expect(e.updateCell(1, key, 9)).toBe(true);
    expect(e.getCellValue(e.getRowById(1)!, key)).toBe(9);
  });

  it('fills rows with an initial value and makes up a new key when one is taken', async () => {
    const e = make();
    expect(await addColumn(e, { key: 'name' })).toBe('column1');
    const k = await addColumn(e, { key: 'flag', initialValue: 'x' });
    expect(e.getCellValue(e.getRowById(2)!, k)).toBe('x');
  });

  it('is one undo step, and redo brings it back in place', async () => {
    const e = make();
    await addColumn(e, { key: 'n', after: 'name' });
    e.undo();
    expect(keys(e)).toEqual(['name', 'qty']);
    e.redo();
    expect(keys(e)).toEqual(['name', 'n', 'qty']);
  });
});

describe('duplicateColumn', () => {
  it('copies the definition and the values, next to the source', async () => {
    const e = make();
    const key = (await duplicateColumn(e, 'qty'))!;
    expect(keys(e)).toEqual(['name', 'qty', key]);
    const col = e.getState().columns.find((c) => c.key === key)!;
    expect(col.title).toBe('Qty copy');
    expect(col.dataType).toBe('number');
    expect(e.getCellValue(e.getRowById(2)!, key)).toBe(7);
    // the copy holds its own values
    e.updateCell(2, key, 70);
    expect(e.getCellValue(e.getRowById(2)!, 'qty')).toBe(7);
  });

  it('keeps a computed column computed', async () => {
    const e = new GridEngine<Row>({ rows, columns: [...columns, { key: 'dbl', title: 'Dbl', valueGetter: (r) => (r.data as Row).qty * 2 }], getRowId: (r) => r.id });
    const key = (await duplicateColumn(e, 'dbl', { title: 'Twice' }))!;
    expect(e.getState().columns.find((c) => c.key === key)!.title).toBe('Twice');
    expect(e.getCellValue(e.getRowById(1)!, key)).toBe(10);
  });

  it('returns null for an unknown column, and undoes', async () => {
    const e = make();
    expect(await duplicateColumn(e, 'nope')).toBeNull();
    await duplicateColumn(e, 'name');
    e.undo();
    expect(keys(e)).toEqual(['name', 'qty']);
  });
});

describe('removeColumn', () => {
  it('removes a column of the app, drops its sort, and undo brings it back in its place', async () => {
    const e = make();
    e.setSortModel([{ colKey: 'name', direction: 'asc' }]);
    expect(await removeColumn(e, 'name')).toBe(true);
    expect(keys(e)).toEqual(['qty']);
    expect(e.getState().sortModel).toEqual([]);
    e.undo();
    expect(keys(e)).toEqual(['name', 'qty']);
    e.redo();
    expect(keys(e)).toEqual(['qty']);
    expect(await removeColumn(e, 'name')).toBe(false);
  });

  it('removes a user column and its copies completely', async () => {
    const e = make();
    const a = await addColumn(e, { key: 'a' });
    await duplicateColumn(e, a);
    await removeColumn(e, a);
    expect(keys(e)).toEqual(['name', 'qty']);
    expect(e.getColumnEdits()).toBeNull();
  });
});

describe('persistence', () => {
  it('keeps edits when the columns are set again', async () => {
    const e = make();
    await addColumn(e, { key: 'n' });
    await removeColumn(e, 'qty');
    e.setColumns([...columns]);
    expect(keys(e)).toEqual(['name', 'n']);
  });

  it('round trips through serializeState and restoreState', async () => {
    const e = make();
    const copy = (await duplicateColumn(e, 'name', { title: 'Name 2' }))!;
    await addColumn(e, { key: 'n', dataType: 'number', width: 90 });
    await removeColumn(e, 'qty');
    const saved = JSON.parse(JSON.stringify(e.serializeState()));
    expect(saved.columnEdits.removed).toEqual(['qty']);
    const f = make();
    const report = f.restoreState(saved);
    expect(report.dropped).toEqual([]);
    expect(keys(f)).toEqual(keys(e));
    expect(f.getState().columns.find((c) => c.key === copy)!.title).toBe('Name 2');
    expect(f.getState().columns.find((c) => c.key === 'n')!.dataType).toBe('number');
  });

  it('saves nothing without edits and clears edits when restoring a state with none', async () => {
    const e = make();
    expect(e.serializeState().columnEdits).toBeUndefined();
    const plain = e.serializeState();
    await addColumn(e, { key: 'n' });
    e.restoreState(plain);
    expect(keys(e)).toEqual(['name', 'qty']);
  });

  it('leaves out saved columns that are not valid', async () => {
    const e = make();
    const report = e.restoreState({ columnEdits: { added: [{ key: '' }, { key: 'ok' }], removed: ['qty'] } as never });
    expect(report.dropped.length).toBe(1);
    expect(keys(e)).toEqual(['name', 'ok']);
  });
});

describe('column edits and the engine caches', () => {
  it('keeps added and removed columns unchanged through invalidateCaches', async () => {
    const e = make();
    await addColumn(e, { key: 'n', after: 'name' });
    await removeColumn(e, 'qty');
    const before = keys(e);
    expect(before).toEqual(['name', 'n']);
    e.invalidateCaches();
    expect(keys(e)).toEqual(before);
    // The edits stay reversible: a state with none brings the app columns back
    e.restoreState({ version: 2, columnEdits: undefined } as never);
    expect(keys(e)).toEqual(['name', 'qty']);
  });
  it('keeps edits when columns are renamed by a restore', async () => {
    const e = make();
    await addColumn(e, { key: 'n', after: 'name' });
    e.restoreState({ columnTitles: { name: 'Label' } });
    expect(keys(e)).toEqual(['name', 'n', 'qty']);
    expect(e.getState().columns.filter((c) => c.key === 'n')).toHaveLength(1);
    e.setColumnEdits(null);
    expect(keys(e)).toEqual(['name', 'qty']);
  });
});
