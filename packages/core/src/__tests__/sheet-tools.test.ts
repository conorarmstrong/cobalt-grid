import { describe, expect, it } from 'vitest';
import {
  applyCellMerges,
  cellNoteKey,
  compileConditionalFormats,
  mergeBlock,
  noteMap,
  unmergeBlock,
  withCellNote,
  type CellMerge,
} from '../sheet-tools.js';
import type { ColumnDef, GridRow } from '../types.js';

const columns: ColumnDef[] = [
  { key: 'a', title: 'A', dataType: 'number' },
  { key: 'b', title: 'B', dataType: 'number' },
  { key: 'c', title: 'C' },
];
const rows: GridRow[] = [1, 2, 3, 4].map((n) => ({ id: n, data: { a: n * 10, b: n, c: `row ${n}` } }));

describe('notes', () => {
  it('sets, replaces and removes by cell', () => {
    let notes = withCellNote([], 1, 'a', 'first');
    notes = withCellNote(notes, 1, 'a', 'second');
    notes = withCellNote(notes, 2, 'b', 'other');
    expect(notes).toHaveLength(2);
    expect(noteMap(notes).get(cellNoteKey(1, 'a'))).toBe('second');
    expect(withCellNote(notes, 1, 'a', '  ')).toHaveLength(1);
    expect(withCellNote(notes, 2, 'b', null).map((n) => n.rowId)).toEqual([1]);
  });
  it('keeps ids and keys apart', () => {
    expect(cellNoteKey('a::b', 'c')).not.toBe(cellNoteKey('a', 'b::c'));
  });
});

describe('merged cells', () => {
  it('draws a block as one cell and covers the rest', () => {
    const spans = applyCellMerges(new Map(), [{ rowId: 2, colKey: 'a', rowSpan: 2, colSpan: 2 }], rows, columns);
    expect(spans.get('1:0')).toEqual({ colSpan: 2, rowSpan: 2, covered: false });
    expect(spans.get('1:1')?.covered).toBe(true);
    expect(spans.get('2:0')?.covered).toBe(true);
    expect(spans.get('2:1')?.covered).toBe(true);
    expect(spans.has('3:0')).toBe(false);
  });
  it('cuts a block short at the edge, and skips one over another span', () => {
    const edge = applyCellMerges(new Map(), [{ rowId: 4, colKey: 'b', rowSpan: 3, colSpan: 5 }], rows, columns);
    expect(edge.get('3:1')).toEqual({ colSpan: 2, rowSpan: 1, covered: false });
    const own = new Map([['1:1', { colSpan: 2, rowSpan: 1, covered: false }]]);
    applyCellMerges(own, [{ rowId: 1, colKey: 'a', rowSpan: 3, colSpan: 2 }], rows, columns);
    expect(own.has('0:0')).toBe(false);
  });
  it('stops at a group row and ignores a merge whose row is gone', () => {
    const withGroup: GridRow[] = [rows[0], { id: 'g', kind: 'group', data: {} } as GridRow, rows[1]];
    const spans = applyCellMerges(new Map(), [{ rowId: 1, colKey: 'a', rowSpan: 3, colSpan: 1 }, { rowId: 99, colKey: 'a', rowSpan: 2, colSpan: 1 }], withGroup, columns);
    expect(spans.size).toBe(0);
  });
  it('follows its row when the view is sorted', () => {
    const sorted = [...rows].reverse();
    const spans = applyCellMerges(new Map(), [{ rowId: 4, colKey: 'a', rowSpan: 2, colSpan: 1 }], sorted, columns);
    expect(spans.get('0:0')).toEqual({ colSpan: 1, rowSpan: 2, covered: false });
  });
  it('merges and unmerges a block', () => {
    const one = mergeBlock([], rows, columns, { r0: 2, c0: 1, r1: 0, c1: 0 }) as CellMerge[];
    expect(one).toEqual([{ rowId: 1, colKey: 'a', rowSpan: 3, colSpan: 2 }]);
    expect(mergeBlock([], rows, columns, { r0: 1, c0: 1, r1: 1, c1: 1 })).toBeNull();
    expect(mergeBlock([], rows, columns, { r0: 0, c0: 0, r1: 9, c1: 0 })).toBeNull();
    const over = mergeBlock(one, rows, columns, { r0: 1, c0: 0, r1: 3, c1: 0 }) as CellMerge[];
    expect(over).toHaveLength(1);
    expect(over[0].rowId).toBe(2);
    expect(unmergeBlock(over, rows, columns, { r0: 3, c0: 2, r1: 3, c1: 2 })).toBe(over);
    expect(unmergeBlock(over, rows, columns, { r0: 3, c0: 0, r1: 3, c1: 0 })).toEqual([]);
  });
});

describe('conditional formats', () => {
  const style = (css: string) => ({ backgroundColor: css });
  it('styles matching cells, only in the columns named', () => {
    const fmt = compileConditionalFormats(
      [{ id: 'big', columns: ['a'], operator: 'gt', value: 25, style: style('red') }],
      columns
    );
    expect(fmt(rows[2], columns[0])).toEqual({ backgroundColor: 'red' });
    expect(fmt(rows[0], columns[0])).toBeUndefined();
    expect(fmt(rows[2], columns[1])).toBeUndefined();
  });
  it('applies to every column when none is named, and a later rule wins', () => {
    const fmt = compileConditionalFormats(
      [
        { id: '1', operator: 'isNotEmpty', style: { backgroundColor: 'yellow', bold: true } },
        { id: '2', columns: ['b'], operator: 'equals', value: 2, style: { backgroundColor: 'green' } },
      ],
      columns
    );
    expect(fmt(rows[1], columns[1])).toEqual({ backgroundColor: 'green', fontWeight: '700' });
    expect(fmt(rows[0], columns[2])).toEqual({ backgroundColor: 'yellow', fontWeight: '700' });
  });
  it('reads text with the filter rules', () => {
    const fmt = compileConditionalFormats([{ id: 't', columns: ['c'], operator: 'contains', value: 'ROW 3', style: { italic: true } }], columns);
    expect(fmt(rows[2], columns[2])).toEqual({ fontStyle: 'italic' });
  });
  it('gives nothing for no rules', () => {
    expect(compileConditionalFormats([], columns)(rows[0], columns[0])).toBeUndefined();
  });
});
