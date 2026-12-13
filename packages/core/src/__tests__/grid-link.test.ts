import { describe, expect, it } from 'vitest';
import { GridEngine } from '../grid-engine.js';
import { createGridChannel, createGridView, linkGrids } from '../grid-link.js';

type Cust = { id: number; name: string };
type Order = { id: number; customer: number; total: number };

const customers = () =>
  new GridEngine<Cust>({
    columns: [
      { key: 'id', title: 'id' },
      { key: 'name', title: 'name' },
    ],
    rows: [
      { id: 1, name: 'Ann' },
      { id: 2, name: 'Bo' },
      { id: 3, name: 'Cy' },
    ],
  });
const orders = () =>
  new GridEngine<Order>({
    columns: [
      { key: 'id', title: 'id' },
      { key: 'customer', title: 'customer' },
      { key: 'total', title: 'total' },
    ],
    rows: [
      { id: 10, customer: 1, total: 5 },
      { id: 11, customer: 2, total: 6 },
      { id: 12, customer: 2, total: 7 },
      { id: 13, customer: 3, total: 8 },
    ],
  });
const ids = (e: GridEngine<Order>) => e.getState().visibleRows.map((r) => r.id);

describe('createGridChannel', () => {
  it('delivers to subscribers of a topic until they leave', () => {
    const c = createGridChannel();
    const seen: unknown[] = [];
    const off = c.subscribe('a', (p) => seen.push(p));
    c.subscribe('b', (p) => seen.push(['b', p]));
    c.publish('a', 1);
    c.publish('b', 2);
    off();
    c.publish('a', 3);
    expect(seen).toEqual([1, ['b', 2]]);
  });
});

describe('linkGrids', () => {
  it('filters the target to the selected rows of the source', () => {
    const m = customers();
    const d = orders();
    linkGrids(m, d, { match: { from: 'id', to: 'customer' } });
    expect(ids(d)).toEqual([10, 11, 12, 13]);
    m.toggleRowSelection(2);
    expect(ids(d)).toEqual([11, 12]);
    m.toggleRowSelection(3);
    expect(ids(d)).toEqual([11, 12, 13]);
    m.setSelectedRowIds([]);
    expect(ids(d)).toEqual([10, 11, 12, 13]);
  });

  it('shows nothing for an empty selection with whenEmpty none', () => {
    const m = customers();
    const d = orders();
    linkGrids(m, d, { match: { from: 'id', to: 'customer' }, whenEmpty: 'none' });
    expect(ids(d)).toEqual([]);
    m.toggleRowSelection(1);
    expect(ids(d)).toEqual([10]);
  });

  it('follows the active row with from activeRow', () => {
    const m = customers();
    const d = orders();
    linkGrids(m, d, { from: 'activeRow', match: { from: 'id', to: 'customer' } });
    m.setActiveCell({ rowIndex: 1, colIndex: 0 });
    expect(ids(d)).toEqual([11, 12]);
  });

  it('stops and clears its filter when the returned function is called', () => {
    const m = customers();
    const d = orders();
    const unlink = linkGrids(m, d, { match: { from: 'id', to: 'customer' } });
    m.toggleRowSelection(1);
    expect(ids(d)).toEqual([10]);
    unlink();
    expect(ids(d)).toEqual([10, 11, 12, 13]);
    m.toggleRowSelection(2);
    expect(ids(d)).toEqual([10, 11, 12, 13]);
  });

  it('calls apply and publishes on a channel, once per change', () => {
    const m = customers();
    const d = orders();
    const channel = createGridChannel();
    const got: number[][] = [];
    channel.subscribe<{ ids: number[] }>('sel', (msg) => got.push(msg.ids));
    const applied: number[] = [];
    linkGrids(m, d, { channel, topic: 'sel', apply: (rows) => applied.push(rows.length) });
    m.toggleRowSelection(1);
    m.setActiveCell({ rowIndex: 0, colIndex: 0 });
    m.toggleRowSelection(3);
    expect(got).toEqual([[], [1], [1, 3]]);
    expect(applied).toEqual([0, 1, 2]);
  });
});

describe('createGridView', () => {
  type Row = { id: number; team: string; score: number };
  const make = () =>
    new GridEngine<Row>({
      columns: [
        { key: 'id', title: 'id' },
        { key: 'team', title: 'team' },
        { key: 'score', title: 'score', dataType: 'number' },
      ],
      rows: [
        { id: 1, team: 'a', score: 3 },
        { id: 2, team: 'b', score: 9 },
        { id: 3, team: 'a', score: 5 },
      ],
    });
  const ids = (e: GridEngine<Row>) => e.getState().visibleRows.map((r) => r.id);

  it('starts with the rows and columns of the source and keeps its own sort and filter', () => {
    const source = make();
    const view = createGridView(source);
    expect(ids(view.engine)).toEqual([1, 2, 3]);
    view.engine.setSortModel([{ colKey: 'score', direction: 'desc' }]);
    view.engine.setColumnFilter({ colKey: 'team', operator: 'equals', value: 'a' }, 'team');
    expect(ids(view.engine)).toEqual([3, 1]);
    expect(ids(source)).toEqual([1, 2, 3]);
    expect(source.getState().sortModel).toEqual([]);
    view.destroy();
  });

  it('shows an edit made in either engine in the other', () => {
    const source = make();
    const view = createGridView(source, { sortModel: [{ colKey: 'score', direction: 'desc' }] });
    source.updateCell(1, 'score', 20);
    expect(view.engine.getRowById(1)?.data.score).toBe(20);
    expect(ids(view.engine)).toEqual([1, 2, 3]);
    view.engine.updateCell(3, 'score', 50);
    expect(source.getRowById(3)?.data.score).toBe(50);
    expect(ids(view.engine)).toEqual([3, 1, 2]);
    expect(ids(source)).toEqual([1, 2, 3]);
    view.destroy();
  });

  it('passes on added, removed and replaced rows', () => {
    const source = make();
    const view = createGridView(source);
    view.engine.addRow({ id: 4, team: 'c', score: 1 });
    expect(source.getRowById(4)?.data.team).toBe('c');
    source.removeRows([1]);
    expect(view.engine.getRowById(1)).toBeUndefined();
    source.setRows([{ id: 9, team: 'z', score: 0 }]);
    expect(ids(view.engine)).toEqual([9]);
    view.destroy();
  });

  it('can group in the view only, with its own columns', () => {
    const source = make();
    const view = createGridView(source, { columns: [{ key: 'team', title: 'team' }], grouping: { columns: ['team'], expandedGroups: {} } });
    expect(view.engine.getState().visibleColumns.map((c) => c.key)).toEqual(['team']);
    expect(source.getState().grouping.columns).toEqual([]);
    view.destroy();
  });

  it('stops sharing after destroy', () => {
    const source = make();
    const view = createGridView(source);
    view.destroy();
    source.updateCell(1, 'score', 99);
    expect(source.getRowById(1)?.data.score).toBe(99);
  });
});
