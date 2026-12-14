import { describe, expect, it } from 'vitest';
import { GridEngine } from '../grid-engine.js';
import type { ColumnDef, GridRow } from '../types.js';
import { cellAfterCommit, DEFAULT_EDIT_RULES, pointerStartsEdit, remapEditMove } from '../controller/edit-rules.js';
import { editStartFor } from '../controller/edit-start.js';
import { RowEditDrafts, RowEditSession } from '../controller/row-edit.js';
import { toKeyDesc, type KeyDesc } from '../controller/keys.js';

type Item = { id: number; name: string; qty: number; spark: number[] };

const key = (k: string, extra: Partial<Parameters<typeof toKeyDesc>[0]> = {}): KeyDesc =>
  toKeyDesc({ key: k, code: '', ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, repeat: false, ...extra }, false, false, 'body');

describe('editStartFor', () => {
  it('does not start an edit for Enter or F2 with a modifier held', () => {
    expect(editStartFor({ ...key('Enter'), ctrl: true }, true)).toBeNull();
    expect(editStartFor({ ...key('Enter'), alt: true }, true)).toBeNull();
    expect(editStartFor({ ...key('F2'), meta: true }, true)).toBeNull();
    expect(editStartFor({ ...key('Enter'), shift: true }, true)).toEqual({ kind: 'enter' });
  });
  it('starts an edit for a character outside the basic plane', () => {
    expect(editStartFor(key('😀'), true)).toEqual({ kind: 'key', text: '😀' });
    expect(editStartFor(key('𠀋'), true)).toEqual({ kind: 'key', text: '𠀋' });
  });
  it('starts on a printable key, F2 and Enter', () => {
    expect(editStartFor(key('a'), true)).toEqual({ kind: 'key', text: 'a' });
    expect(editStartFor(key('F2'), true)).toEqual({ kind: 'f2' });
    expect(editStartFor(key('Enter'), true)).toEqual({ kind: 'enter' });
  });
  it('starts nothing on a cell that cannot be edited', () => {
    expect(editStartFor(key('a'), false)).toBeNull();
    expect(editStartFor(key('F2'), false)).toBeNull();
  });
  it('leaves shortcuts and other keys alone', () => {
    expect(editStartFor(key('c', { ctrlKey: true }), true)).toBeNull();
    expect(editStartFor(key('a', { altKey: true }), true)).toBeNull();
    expect(editStartFor(key('ArrowDown'), true)).toBeNull();
    expect(editStartFor(key('Delete'), true)).toBeNull();
  });
  it('opens an empty editor for a key an input method has', () => {
    expect(editStartFor(key('Process'), true)).toEqual({ kind: 'key', text: '' });
    expect(editStartFor(key('a', { keyCode: 229 }), true)).toEqual({ kind: 'key', text: 'a' });
    expect(editStartFor(key('Unidentified', { isComposing: true }), true)).toEqual({ kind: 'key', text: '' });
  });
});

describe('pointerStartsEdit', () => {
  it('follows the edit trigger', () => {
    const r = (editTrigger: 'doubleClick' | 'click' | 'secondClick' | 'keyboard') => ({ editTrigger });
    expect(pointerStartsEdit('dblclick', r('doubleClick'), false)).toBe(true);
    expect(pointerStartsEdit('dblclick', r('click'), false)).toBe(false);
    expect(pointerStartsEdit('click', r('click'), false)).toBe(true);
    expect(pointerStartsEdit('click', r('secondClick'), false)).toBe(false);
    expect(pointerStartsEdit('click', r('secondClick'), true)).toBe(true);
    expect(pointerStartsEdit('click', r('doubleClick'), true)).toBe(false);
    expect(pointerStartsEdit('dblclick', r('keyboard'), true)).toBe(false);
    expect(pointerStartsEdit('click', r('keyboard'), true)).toBe(false);
  });
});

describe('cellAfterCommit', () => {
  const bounds = { rows: 3, cols: 3 };
  const at = { rowIndex: 1, colIndex: 1 };
  it('moves down on Enter and right on Tab by default', () => {
    expect(cellAfterCommit('down', at, bounds, DEFAULT_EDIT_RULES)).toEqual({ rowIndex: 2, colIndex: 1 });
    expect(cellAfterCommit('up', at, bounds, DEFAULT_EDIT_RULES)).toEqual({ rowIndex: 0, colIndex: 1 });
    expect(cellAfterCommit('right', at, bounds, DEFAULT_EDIT_RULES)).toEqual({ rowIndex: 1, colIndex: 2 });
    expect(cellAfterCommit('left', at, bounds, DEFAULT_EDIT_RULES)).toEqual({ rowIndex: 1, colIndex: 0 });
  });
  it('remaps Enter to right and Tab to down, and Shift goes the other way', () => {
    const rules = { editEnterMoves: 'right', editTabMoves: 'down' } as const;
    expect(remapEditMove('down', rules)).toBe('right');
    expect(remapEditMove('up', rules)).toBe('left');
    expect(remapEditMove('right', rules)).toBe('down');
    expect(remapEditMove('left', rules)).toBe('up');
  });
  it('uses Enter down and Tab right when a setting is not given', () => {
    expect(remapEditMove('down', {})).toBe('down');
    expect(remapEditMove('left', {})).toBe('left');
    expect(remapEditMove('up', { editEnterMoves: 'right' })).toBe('left');
    expect(remapEditMove('left', { editTabMoves: 'down' })).toBe('up');
    expect(remapEditMove('down', { editEnterMoves: 'stay' })).toBeNull();
    expect(remapEditMove(null, { editEnterMoves: 'right', editTabMoves: 'down' })).toBeNull();
  });
  it('stays put when the setting is stay or the move is null', () => {
    const rules = { editEnterMoves: 'stay', editTabMoves: 'stay' } as const;
    expect(cellAfterCommit('down', at, bounds, rules)).toBe(at);
    expect(cellAfterCommit('right', at, bounds, rules)).toBe(at);
    expect(cellAfterCommit(null, at, bounds, DEFAULT_EDIT_RULES)).toBe(at);
  });
  it('stops at the edges', () => {
    expect(cellAfterCommit('down', { rowIndex: 2, colIndex: 0 }, bounds, DEFAULT_EDIT_RULES)).toEqual({ rowIndex: 2, colIndex: 0 });
    expect(cellAfterCommit('left', { rowIndex: 0, colIndex: 0 }, bounds, DEFAULT_EDIT_RULES)).toEqual({ rowIndex: 0, colIndex: 0 });
  });
});

describe('RowEditDrafts', () => {
  it('keeps drafts by row and column', () => {
    const d = new RowEditDrafts();
    d.set(1, 'a', 'x');
    d.set(1, 'b', 'y');
    d.set(2, 'a', 'z');
    expect(d.get(1, 'a')).toBe('x');
    expect(d.get(2, 'b')).toBeUndefined();
    expect(d.entries(1)).toEqual([['a', 'x'], ['b', 'y']]);
    d.clear(1);
    expect(d.entries(1)).toEqual([]);
    expect(d.get(2, 'a')).toBe('z');
    d.clear();
    expect(d.entries(2)).toEqual([]);
  });
  it('does not mix a row id that is a prefix of another', () => {
    const d = new RowEditDrafts();
    d.set('1', 'a', 1);
    d.set('10', 'a', 2);
    expect(d.entries('1')).toEqual([['a', 1]]);
  });
});

describe('RowEditSession', () => {
  const columns: ColumnDef<Item>[] = [
    { key: 'name', title: 'Name', editable: true },
    { key: 'qty', title: 'Qty', dataType: 'number', editable: true },
    { key: 'id', title: 'Id' },
    { key: 'spark', title: 'Spark', dataType: 'sparkline', editable: true },
  ];
  const engine = new GridEngine<Item>({ rows: [{ id: 1, data: { id: 1, name: 'a', qty: 1, spark: [] }, kind: 'data' } as GridRow<Item>], columns });
  const state = engine.getState();
  const row = state.visibleRows[0];

  it('opens every editable column and leaves out sparklines', () => {
    const s = new RowEditSession();
    const r = s.begin(state, row, 0, 'qty', '7');
    expect(r.keys).toEqual(['name', 'qty']);
    expect(r.focusKey).toBe('qty');
    expect(r.initialText).toBe('7');
    expect(s.current).toBe(r);
  });
  it('holds a draft, and a value the cell holds takes it back', () => {
    const s = new RowEditSession();
    s.begin(state, row, 0, 'name', null);
    s.draft('name', 'b', 'a');
    expect(s.drafts.entries(1)).toEqual([['name', 'b']]);
    s.draft('name', 'a', 'a');
    expect(s.drafts.entries(1)).toEqual([]);
  });
  it('clears an error when the cell is typed in again', () => {
    const s = new RowEditSession();
    const r = s.begin(state, row, 0, 'name', null);
    r.errors.set('name', 'no');
    s.draft('name', 'c', 'a');
    expect(r.errors.has('name')).toBe(false);
  });
  it('moves between editors and goes round at the ends', () => {
    const s = new RowEditSession();
    s.begin(state, row, 0, 'name', null);
    expect(s.nextKey('name', 'right')).toBe('qty');
    expect(s.nextKey('qty', 'right')).toBe('name');
    expect(s.nextKey('name', 'left')).toBe('qty');
  });
  it('cancel closes the row and drops its drafts', () => {
    const s = new RowEditSession();
    s.begin(state, row, 0, 'name', null);
    s.draft('name', 'b', 'a');
    expect(s.cancel()?.rowId).toBe(1);
    expect(s.current).toBeNull();
    expect(s.drafts.entries(1)).toEqual([]);
    expect(s.cancel()).toBeNull();
  });
  it('a new begin drops the drafts of an earlier edit of the row', () => {
    const s = new RowEditSession();
    s.begin(state, row, 0, 'name', null);
    s.draft('name', 'b', 'a');
    s.begin(state, row, 0, 'name', null);
    expect(s.drafts.entries(1)).toEqual([]);
  });
});
