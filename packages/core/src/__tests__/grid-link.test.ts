import { describe, expect, it } from 'vitest';
import { GridEngine } from '../grid-engine.js';
import { createGridChannel, linkGrids } from '../grid-link.js';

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
