import { describe, expect, it } from 'vitest';
import { GridEngine } from '../grid-engine.js';

type Rec = { id: number; name: string; qty: number; tags?: string[] };

const cols = [
  { key: 'id', title: 'id' },
  { key: 'name', title: 'name', editable: true },
  { key: 'qty', title: 'qty', editable: true },
];
const rows = (): Rec[] => [
  { id: 1, name: 'b', qty: 1 },
  { id: 2, name: 'a', qty: 2 },
  { id: 3, name: 'c', qty: 3 },
];
const names = (e: GridEngine<Rec>) => e.getState().visibleRows.map((r) => r.data.name);
const order = (e: GridEngine<Rec>) => e.getState().visibleRows.map((r) => r.id);
const tick = () => new Promise<void>((r) => queueMicrotask(r));

describe('refreshRows', () => {
  it('re-runs sort and filter for rows changed in place', () => {
    const data = rows();
    const e = new GridEngine<Rec>({ columns: cols, rows: data });
    e.setSortModel([{ colKey: 'name', direction: 'asc' }]);
    expect(names(e)).toEqual(['a', 'b', 'c']);
    data[0].name = 'z';
    expect(order(e)).toEqual([2, 1, 3]);
    expect(e.refreshRows([1])).toBe(1);
    expect(names(e)).toEqual(['a', 'c', 'z']);
  });

  it('gives refreshed rows a new identity and leaves the others', () => {
    const e = new GridEngine<Rec>({ columns: cols, rows: rows() });
    const before = e.getState().rawRows;
    e.refreshRows([2]);
    const after = e.getState().rawRows;
    expect(after[1]).not.toBe(before[1]);
    expect(after[0]).toBe(before[0]);
    expect(e.getRowById(2)).toBe(after[1]);
  });

  it('notifies once, and ignores unknown ids', () => {
    const e = new GridEngine<Rec>({ columns: cols, rows: rows() });
    let n = 0;
    e.subscribe(() => n++);
    expect(e.refreshRows([99])).toBe(0);
    expect(n).toBe(0);
    expect(e.refreshRows([1, 2, 99])).toBe(2);
    expect(n).toBe(1);
  });

  it('drops the quick search text cached for the old values', () => {
    const data = rows();
    const e = new GridEngine<Rec>({ columns: cols, rows: data });
    e.setQuickSearch('b');
    expect(names(e)).toEqual(['b']);
    data[2].name = 'bb';
    e.refreshRows([3]);
    expect(names(e)).toEqual(['b', 'bb']);
  });
});

describe('trackDataMutations', () => {
  it('is off by default: a write in place is not seen', async () => {
    const e = new GridEngine<Rec>({ columns: cols, rows: rows() });
    e.setSortModel([{ colKey: 'name', direction: 'asc' }]);
    e.getRowById(1)!.data.name = 'z';
    await tick();
    expect(order(e)).toEqual([2, 1, 3]);
  });

  it('refreshes after a write to the data the grid hands out', async () => {
    const e = new GridEngine<Rec>({ columns: cols, rows: rows(), trackDataMutations: true });
    e.setSortModel([{ colKey: 'name', direction: 'asc' }]);
    e.getRowById(1)!.data.name = 'z';
    expect(order(e)).toEqual([2, 1, 3]);
    await tick();
    expect(names(e)).toEqual(['a', 'c', 'z']);
  });

  it('joins writes to several rows into one refresh', async () => {
    const e = new GridEngine<Rec>({ columns: cols, rows: rows(), trackDataMutations: true });
    await tick();
    let n = 0;
    e.subscribe(() => n++);
    e.getRowById(1)!.data.qty = 10;
    e.getRowById(2)!.data.qty = 20;
    e.getRowById(2)!.data.name = 'q';
    await tick();
    expect(n).toBe(1);
  });

  it('sees writes inside nested arrays and objects', async () => {
    const e = new GridEngine<Rec>({
      columns: [...cols, { key: 'tags', title: 'tags' }],
      rows: [{ id: 1, name: 'a', qty: 1, tags: ['x'] }],
      trackDataMutations: true,
    });
    await tick();
    const before = e.getRowById(1);
    e.getRowById(1)!.data.tags!.push('y');
    await tick();
    expect(e.getRowById(1)).not.toBe(before);
    expect(e.getRowById(1)!.data.tags).toEqual(['x', 'y']);
  });

  it('keeps tracking after the grid edits a cell, and after setRows', async () => {
    const e = new GridEngine<Rec>({ columns: cols, rows: rows(), trackDataMutations: true });
    e.updateCell(1, 'name', 'k');
    e.getRowById(1)!.data.qty = 50;
    await tick();
    expect(e.getRowById(1)!.data).toMatchObject({ name: 'k', qty: 50 });
    e.setRows(rows());
    const before = e.getRowById(2);
    e.getRowById(2)!.data.qty = 7;
    await tick();
    expect(e.getRowById(2)).not.toBe(before);
  });

  it('does not wrap again when the grid data is passed back in', async () => {
    const e = new GridEngine<Rec>({ columns: cols, rows: rows(), trackDataMutations: true });
    const given = e.getState().rawRows.map((r) => r.data);
    e.setRows(given);
    expect(e.getRowById(1)!.data).toBe(given[0]);
  });

  it('refreshes rows in the pinned zones', async () => {
    const e = new GridEngine<Rec>({ columns: cols, rows: rows(), pinnedTopRows: [{ id: 9, name: 'p', qty: 0 }], trackDataMutations: true });
    const before = e.getState().pinnedTopRows[0];
    e.getState().pinnedTopRows[0].data.qty = 5;
    await tick();
    expect(e.getState().pinnedTopRows[0]).not.toBe(before);
  });
});

describe('setTrackDataMutations', () => {
  it('turns tracking on for the rows the engine holds and for rows it gets later', async () => {
    const e = new GridEngine<Rec>({ columns: cols, rows: rows() });
    e.setSortModel([{ colKey: 'name', direction: 'asc' }]);
    e.setTrackDataMutations(true);
    e.getRowById(1)!.data.name = 'z';
    await tick();
    expect(names(e)).toEqual(['a', 'c', 'z']);
    e.setRows(rows());
    e.getRowById(1)!.data.name = 'y';
    await tick();
    expect(names(e)).toEqual(['a', 'c', 'y']);
  });

  it('turns it off again, so a write is not seen', async () => {
    const e = new GridEngine<Rec>({ columns: cols, rows: rows(), trackDataMutations: true });
    e.setSortModel([{ colKey: 'name', direction: 'asc' }]);
    e.setTrackDataMutations(false);
    e.getRowById(1)!.data.name = 'z';
    await tick();
    // The write reached the data, and nothing re-ran the sort
    expect(order(e)).toEqual([2, 1, 3]);
  });

  it('does nothing when the setting is the same, and takes the setting before there are rows', async () => {
    const e = new GridEngine<Rec>({ columns: cols, rows: [] });
    const seen: number[] = [];
    e.subscribe(() => seen.push(1));
    e.setTrackDataMutations(false);
    e.setTrackDataMutations(true);
    expect(seen).toHaveLength(0);
    e.setRows(rows());
    e.getRowById(2)!.data.name = 'q';
    await tick();
    expect(names(e)).toContain('q');
  });
});
