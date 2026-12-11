import { describe, expect, it } from 'vitest';
import { GridEngine } from '../grid-engine.js';
import type { ColumnDef, SerializedGridState } from '../types.js';

type Rec = Record<string, unknown>;

const columns: ColumnDef<Rec>[] = [
  { key: 'a', title: 'A' },
  { key: 'b', title: 'B', dataType: 'number' },
  { key: 'c', title: 'C' },
];

const make = (cols: ColumnDef<Rec>[] = columns) =>
  new GridEngine<Rec>({
    rows: [
      { id: 1, a: 'x', b: 1, c: 'p' },
      { id: 2, a: 'y', b: 2, c: 'q' },
    ],
    columns: cols,
    getRowId: (r) => r.id as number,
  });

/** What a saved view looks like after it has been through JSON, so any value can be in it. */
const saved = (json: string): Partial<SerializedGridState> => JSON.parse(json) as Partial<SerializedGridState>;

describe('restoreState checks what it is given', () => {
  it('restores a good snapshot unchanged and reports nothing dropped', () => {
    const a = make();
    a.setColumnWidth('a', 222);
    a.setSortModel([{ colKey: 'b', direction: 'desc' }]);
    a.setColumnFilter({ colKey: 'a', operator: 'contains', value: 'x' });
    a.setPagination({ enabled: true, pageSize: 10 });
    const snap = a.serializeState();
    const b = make();
    expect(b.restoreState(snap)).toEqual({ dropped: [] });
    expect(b.serializeState()).toEqual(snap);
  });

  it('drops unknown columns, operators and sort directions', () => {
    const e = make();
    const report = e.restoreState(
      saved(
        JSON.stringify({
          columnOrder: ['c', 'ghost', 'a', 'b'],
          hiddenColumns: ['ghost', 'b'],
          sortModel: [
            { colKey: 'a', direction: 'up' },
            { colKey: 'ghost', direction: 'asc' },
            { colKey: 'b', direction: 'desc' },
            null,
          ],
          filters: [
            { colKey: 'ghost', operator: 'contains', value: 'x' },
            { colKey: 'a', operator: 'like', value: 'x' },
            { colKey: 'a', operator: 'contains', value: 'x' },
            'nonsense',
          ],
        })
      )
    );
    const s = e.getState();
    expect(s.columnOrder).toEqual(['c', 'a', 'b']);
    expect(Array.from(s.hiddenColumns)).toEqual(['b']);
    expect(s.sortModel).toEqual([{ colKey: 'b', direction: 'desc' }]);
    expect(s.filters).toEqual([{ colKey: 'a', operator: 'contains', value: 'x' }]);
    expect(report.dropped.map((d) => d.path).sort()).toEqual(
      ['columnOrder', 'filters[0]', 'filters[1]', 'filters[3]', 'hiddenColumns', 'sortModel[0]', 'sortModel[1]', 'sortModel[3]'].sort()
    );
  });

  it('keeps the page size a whole number from 1 to 10000', () => {
    for (const bad of [0, -5, 2.5, 10001, 1e9, '20', null, Number.NaN]) {
      const e = make();
      const report = e.restoreState({ pagination: { enabled: true, pageIndex: 0, pageSize: bad as number } });
      expect(e.getState().pagination.pageSize, String(bad)).toBe(50);
      expect(report.dropped.some((d) => d.path === 'pagination.pageSize'), String(bad)).toBe(true);
    }
    const e = make();
    e.restoreState({ pagination: { enabled: true, pageIndex: 0, pageSize: 10000 } });
    expect(e.getState().pagination).toEqual({ enabled: true, pageIndex: 0, pageSize: 10000 });
    const f = make();
    f.restoreState({ pagination: { enabled: true, pageIndex: -1, pageSize: 20 } });
    expect(f.getState().pagination.pageIndex).toBe(0);
  });

  it('keeps only finite positive widths for known columns', () => {
    const e = make();
    const report = e.restoreState(
      saved('{"columnWidths":{"a":150,"b":-4,"c":0,"ghost":80,"x":"90"},"userSizedColumns":["a","ghost"]}')
    );
    expect(e.getState().columnWidths.a).toBe(150);
    expect(e.getState().columnWidths.b).toBeUndefined();
    expect(e.getState().columnWidths.c).toBeUndefined();
    expect(Object.keys(e.getState().columnWidths)).toEqual(['a']);
    expect(report.dropped.map((d) => d.path).sort()).toEqual(
      ['columnWidths.b', 'columnWidths.c', 'columnWidths.ghost', 'columnWidths.x', 'userSizedColumns'].sort()
    );
    const g = make();
    g.restoreState({ columnWidths: { a: Number.POSITIVE_INFINITY, b: Number.NaN } });
    expect(Object.keys(g.getState().columnWidths)).toEqual([]);
  });

  it('keeps only known pin positions, and group and pivot columns', () => {
    const e = make();
    e.restoreState(
      saved(
        '{"pinnedColumns":{"a":"left","b":"middle","ghost":"right"},"grouping":{"columns":["a","ghost"],"expandedGroups":{"a=x":true,"a=y":"yes"}},"pivot":{"enabled":true,"rowGroupColumns":["a","ghost"],"pivotColumns":[],"valueColumns":[{"colKey":"b","aggFunc":"sum"},{"colKey":"ghost","aggFunc":"sum"}]}}'
      )
    );
    const s = e.getState();
    expect(s.pinnedColumns).toEqual({ a: 'left' });
    expect(s.grouping.columns).toEqual(['a']);
    expect(s.grouping.expandedGroups).toEqual({ 'a=x': true });
    expect(s.pivot.rowGroupColumns).toEqual(['a']);
    expect(s.pivot.valueColumns).toEqual([{ colKey: 'b', aggFunc: 'sum' }]);
  });

  it('a snapshot that is not an object is ignored', () => {
    const e = make();
    expect(e.restoreState(null as never).dropped).toHaveLength(1);
    expect(e.restoreState('x' as never).dropped).toHaveLength(1);
  });
});

describe('keys that name object members', () => {
  const odd = ['constructor', 'toString', '__proto__', 'hasOwnProperty', 'prototype'];

  it('a column named like an object member gets its own width and position', () => {
    for (const key of odd) {
      const e = make([{ key, title: 'Odd', width: 130 }, { key: 'plain', title: 'P' }]);
      expect(e.getColumnWidth(key), key).toBe(130);
      const plain = e.getColumnWidth('plain');
      expect(Number.isFinite(plain), key).toBe(true);
      const unsized = make([{ key, title: 'Odd' }, { key: 'plain', title: 'P' }]);
      expect(Number.isFinite(unsized.getColumnWidth(key)), key).toBe(true);
      expect(Number.isFinite(unsized.getState().resolvedWidths[key]), key).toBe(true);
      expect(unsized.getState().visibleColumns.map((c) => c.key), key).toContain(key);
    }
  });

  it('a saved width for such a column round trips and does not change the prototype', () => {
    for (const key of odd) {
      const e = make([{ key, title: 'Odd' }, { key: 'plain', title: 'P' }]);
      e.setColumnWidth(key, 240);
      const snap = JSON.parse(JSON.stringify(e.serializeState())) as SerializedGridState;
      const f = make([{ key, title: 'Odd' }, { key: 'plain', title: 'P' }]);
      f.restoreState(snap);
      expect(f.getColumnWidth(key), key).toBe(240);
      expect(Object.getPrototypeOf(f.getState().columnWidths), key).toBe(Object.prototype);
      expect(({} as Rec).polluted, key).toBeUndefined();
    }
  });

  it('a tree node named like an object member toggles from its default', () => {
    for (const key of odd) {
      const e = make();
      e.setTreeData({ defaultExpanded: false });
      e.toggleTreeNodeExpanded(key);
      expect(Object.getOwnPropertyDescriptor(e.getState().treeData.expandedIds, key)?.value, key).toBe(true);
    }
  });

  it('pinning and toggling work for such a column', () => {
    for (const key of odd) {
      const e = make([{ key, title: 'Odd' }, { key: 'plain', title: 'P' }]);
      e.setColumnPinned(key, 'right');
      expect(e.getState().visibleColumns.map((c) => c.key), key).toEqual(['plain', key]);
      e.setColumnPinned(key, null);
      expect(e.getState().visibleColumns.map((c) => c.key), key).toEqual([key, 'plain']);
    }
  });
});
