import { describe, it, expect } from 'vitest';
import { isCellEditable, isTreeAggregateCell, type ColumnDef, type GridRow } from '../index';
import { buildGroupedRows, buildPivotTable } from '../enterprise-engine.js';

interface Node {
  id: string;
  parent: string | null;
  label: string;
  size: number;
}

const cols: ColumnDef<Node>[] = [
  { key: 'label', title: 'Label', editable: true },
  { key: 'size', title: 'Size', dataType: 'number', aggFunc: 'sum', editable: true },
];
const data: Node[] = [
  { id: 'a', parent: null, label: 'A', size: 100 },
  { id: 'b', parent: 'a', label: 'B', size: 1 },
  { id: 'c', parent: 'a', label: 'C', size: 2 },
];
const asRows = (): GridRow<Node>[] => data.map((d) => ({ id: d.id, data: d, kind: 'data' }));
const tree = { enabled: true, aggregate: true };

describe('isCellEditable with tree aggregation', () => {
  const parent: GridRow<Node> = { id: 'a', data: data[0], hasChildren: true };
  const leaf: GridRow<Node> = { id: 'b', data: data[1], hasChildren: false };

  it('blocks the aggregate cell on a parent row', () => {
    expect(isCellEditable(cols[1], parent, tree)).toBe(false);
    expect(isTreeAggregateCell(cols[1], parent, tree)).toBe(true);
  });

  it('keeps other columns on a parent row editable', () => {
    expect(isCellEditable(cols[0], parent, tree)).toBe(true);
  });

  it('keeps leaf rows editable', () => {
    expect(isCellEditable(cols[1], leaf, tree)).toBe(true);
  });

  it('is unchanged when aggregation or the tree is off', () => {
    expect(isCellEditable(cols[1], parent, { ...tree, aggregate: false })).toBe(true);
    expect(isCellEditable(cols[1], parent, { ...tree, enabled: false })).toBe(true);
    expect(isCellEditable(cols[1], parent)).toBe(true);
  });

  it('still honours a column editable function', () => {
    const fn: ColumnDef<Node> = { key: 'label', title: 'L', editable: (r) => r.id === 'b' };
    expect(isCellEditable(fn, leaf, tree)).toBe(true);
    expect(isCellEditable(fn, parent, tree)).toBe(false);
  });
});

describe('group rows and pivot cells', () => {
  it('group rows carry kind group, which the grid never edits', () => {
    const out = buildGroupedRows(asRows(), cols, { columns: ['label'], expandedGroups: {}, defaultExpanded: true });
    expect(out.some((r) => r.kind === 'group')).toBe(true);
  });

  it('pivot output columns are never editable', () => {
    const res = buildPivotTable(asRows(), cols, {
      enabled: true,
      rowGroupColumns: ['parent'],
      pivotColumns: ['label'],
      valueColumns: [{ colKey: 'size', aggFunc: 'sum' }],
      showRowTotals: true,
      showGrandTotal: true,
    });
    expect(res.columns.length).toBeGreaterThan(0);
    expect(res.columns.some((c) => c.editable)).toBe(false);
  });
});

describe('isCellEditable with readOnly', () => {
  it('is false for every cell while the grid is read-only', () => {
    const row = { id: 'a', data: { id: 'a', parent: null, label: 'A', size: 1 }, kind: 'data' } as GridRow<Node>;
    expect(isCellEditable(cols[0], row)).toBe(true);
    expect(isCellEditable(cols[0], row, undefined, false)).toBe(true);
    expect(isCellEditable(cols[0], row, undefined, true)).toBe(false);
  });
});
