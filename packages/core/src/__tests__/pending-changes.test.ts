import { describe, expect, it } from 'vitest';
import { GridEngine } from '../grid-engine.js';

type Rec = Record<string, unknown>;

function make() {
  return new GridEngine<Rec>({
    columns: [
      { key: 'id', title: 'id' },
      { key: 'name', title: 'name' },
    ],
    rows: [
      { id: 1, name: 'a' },
      { id: 2, name: 'b' },
    ],
    getRowId: (d) => d.id as number,
  });
}

describe('pending changes', () => {
  it('starts empty', () => {
    const pc = make().getState().pendingChanges;
    expect(pc.cells).toEqual({});
    expect(pc.rows).toEqual({});
    expect(pc.rejections).toEqual({});
  });

  it('marks and confirms a cell', () => {
    const e = make();
    const v = e.getState().version;
    e.markPending({ rowId: 1, colKey: 'name' });
    expect(e.getState().pendingChanges.cells['1::name']).toBe(true);
    expect(e.getState().version).toBeGreaterThan(v);
    e.confirmChange({ rowId: 1, colKey: 'name' });
    expect(e.getState().pendingChanges.cells).toEqual({});
  });

  it('marks and confirms a row', () => {
    const e = make();
    e.markPending({ rowId: 2 });
    expect(e.getState().pendingChanges.rows['2']).toBe(true);
    expect(e.getState().pendingChanges.cells).toEqual({});
    e.confirmChange({ rowId: 2 });
    expect(e.getState().pendingChanges.rows).toEqual({});
  });

  it('rejects a cell, restores the value and records the reason', () => {
    const e = make();
    e.updateCell(1, 'name', 'typed');
    e.markPending({ rowId: 1, colKey: 'name' });
    e.rejectChange({ rowId: 1, colKey: 'name' }, { code: 'validation_failed', message: 'Too short' }, { value: 'a' });
    const s = e.getState();
    expect(s.rawRows[0].data.name).toBe('a');
    expect(s.pendingChanges.cells).toEqual({});
    expect(s.pendingChanges.rejections['1::name']).toMatchObject({
      rowId: 1,
      colKey: 'name',
      code: 'validation_failed',
      message: 'Too short',
      seq: 1,
    });
  });

  it('rejects without restoring when no value is given', () => {
    const e = make();
    e.updateCell(1, 'name', 'typed');
    e.rejectChange({ rowId: 1, colKey: 'name' }, { message: 'No' });
    expect(e.getState().rawRows[0].data.name).toBe('typed');
  });

  it('keeps a row rejection after the row is removed', () => {
    const e = make();
    e.markPending({ rowId: 2 });
    e.applyTransaction({ remove: [2] });
    e.rejectChange({ rowId: 2 }, { code: 'duplicate_key', message: 'Key taken' });
    const pc = e.getState().pendingChanges;
    expect(pc.rows).toEqual({});
    expect(pc.rejections['2']?.message).toBe('Key taken');
  });

  it('a new pending mark and clearRejection clear the reason', () => {
    const e = make();
    e.rejectChange({ rowId: 1, colKey: 'name' }, { message: 'No' });
    e.markPending({ rowId: 1, colKey: 'name' });
    expect(e.getState().pendingChanges.rejections).toEqual({});
    e.rejectChange({ rowId: 1, colKey: 'name' }, { message: 'No' });
    e.clearRejection({ rowId: 1, colKey: 'name' });
    expect(e.getState().pendingChanges.rejections).toEqual({});
  });

  it('numbers rejections in order', () => {
    const e = make();
    e.rejectChange({ rowId: 1, colKey: 'name' }, { message: 'one' });
    e.rejectChange({ rowId: 2 }, { message: 'two' });
    expect(e.getState().pendingChanges.rejectionSeq).toBe(2);
    expect(e.getState().pendingChanges.rejections['2'].seq).toBe(2);
  });

  it('follows a row to its new id', () => {
    const e = make();
    e.markPending({ rowId: 1 });
    e.markPending({ rowId: 1, colKey: 'name' });
    e.rejectChange({ rowId: 2, colKey: 'name' }, { message: 'x' });
    e.replaceRowId(1, 10);
    e.replaceRowId(2, 20);
    const pc = e.getState().pendingChanges;
    expect(pc.rows).toEqual({ '10': true });
    expect(pc.cells).toEqual({ '10::name': true });
    expect(pc.rejections['20::name'].rowId).toBe(20);
  });
});
