import { describe, expect, it } from 'vitest';
import { GridEngine } from '../grid-engine.js';
import type { ColumnDef, GridOptions, RowId } from '../types.js';

type Rec = Record<string, unknown>;

const cols: ColumnDef<Rec>[] = [
  { key: 'id', title: 'id' },
  { key: 'n', title: 'n', type: 'number' },
  { key: 'g', title: 'g' },
];

function make(count: number, extra: Partial<GridOptions<Rec>> = {}) {
  return new GridEngine<Rec>({
    columns: cols,
    rows: Array.from({ length: count }, (_, i) => ({ id: i, n: (i * 7) % count, g: i % 2 ? 'a' : 'b' })),
    getRowId: (d) => d.id as number,
    sortModel: [{ colKey: 'n', direction: 'asc' }],
    ...extra,
  });
}

const ids = (e: GridEngine<Rec>): RowId[] => e.getState().visibleRows.map((r) => r.id);
const valueOf = (e: GridEngine<Rec>, id: RowId, key: string) =>
  e.getState().visibleRows.find((r) => r.id === id)?.data[key];

/** A new engine over the same data, sort and filters */
function fresh(e: GridEngine<Rec>) {
  const s = e.getState();
  return new GridEngine<Rec>({
    columns: cols,
    rows: s.rawRows.map((r) => r.data),
    getRowId: (d) => d.id as number,
    sortModel: s.sortModel,
    filters: s.filters,
  });
}

const onlyA = [{ colKey: 'g', operator: 'equals' as const, value: 'a' }];

describe('deferred reordering while editing', () => {
  it('keeps a row in place when an open editor is up and its sort key changes', () => {
    const e = make(10);
    const before = ids(e);
    e.setEditingCell({ rowIndex: 0, colIndex: 1 });
    e.updateCell(before[0], 'n', 999);
    expect(ids(e)).toEqual(before);
    expect(valueOf(e, before[0], 'n')).toBe(999);
    expect(e.getState().reorderHeld).toBe(true);
    expect(e.getState().reorderHeldCount).toBe(1);
  });

  it('settles when the edit ends', () => {
    const e = make(10);
    const first = ids(e)[0];
    e.setEditingCell({ rowIndex: 0, colIndex: 1 });
    e.updateCell(first, 'n', 999);
    e.setEditingCell(null);
    expect(ids(e)[9]).toBe(first);
    expect(e.getState().reorderHeld).toBe(false);
    expect(e.getState().reorderHeldCount).toBe(0);
  });

  it('holds a row that leaves the filter and one that would join it', () => {
    const e = make(10, { filters: onlyA });
    const before = ids(e);
    e.setEditingCell({ rowIndex: 0, colIndex: 1 });
    e.updateCell(before[0], 'g', 'b');
    e.updateCell(0, 'g', 'a');
    expect(ids(e)).toEqual(before);
    e.setEditingCell(null);
    expect(ids(e)).not.toContain(before[0]);
    expect(ids(e)).toContain(0);
  });

  it('holds changes from applyTransaction during an edit', () => {
    const e = make(6);
    const before = ids(e);
    e.setEditingCell({ rowIndex: 2, colIndex: 1 });
    e.applyTransaction({ update: [{ id: before[0], n: 100, g: 'a' }] });
    expect(ids(e)).toEqual(before);
    e.setEditingCell(null);
    expect(ids(e).at(-1)).toBe(before[0]);
  });

  it('does not hold when no editor is open', () => {
    const e = make(10);
    const first = ids(e)[0];
    e.updateCell(first, 'n', 999);
    expect(ids(e).at(-1)).toBe(first);
    expect(e.getState().reorderHeld).toBe(false);
  });

  it('does not hold when holdRowsWhileEditing is false', () => {
    const e = make(10, { holdRowsWhileEditing: false });
    const first = ids(e)[0];
    e.setEditingCell({ rowIndex: 0, colIndex: 1 });
    e.updateCell(first, 'n', 999);
    expect(ids(e).at(-1)).toBe(first);
  });

  it('does not report an edit that cannot move the row', () => {
    const e = make(10);
    const before = ids(e);
    e.setEditingCell({ rowIndex: 0, colIndex: 1 });
    e.updateCell(before[3], 'g', 'zzz');
    expect(ids(e)).toEqual(before);
    expect(e.getState().reorderHeld).toBe(false);
  });
});

describe('deferReordering until refreshOrder', () => {
  it('holds every changed row until refreshOrder', () => {
    const e = make(10, { deferReordering: true });
    const before = ids(e);
    e.updateCell(before[0], 'n', 999);
    e.updateCells([{ rowId: before[1], colKey: 'n', value: -5 }]);
    expect(ids(e)).toEqual(before);
    expect(e.getState().reorderHeldCount).toBe(2);
    e.setEditingCell({ rowIndex: 0, colIndex: 0 });
    e.setEditingCell(null);
    expect(e.getState().reorderHeld).toBe(true);
    e.refreshOrder();
    expect(e.getState().reorderHeld).toBe(false);
    expect(ids(e)).toEqual(ids(fresh(e)));
  });

  it('places a new row after the row before it and drops removed rows', () => {
    const e = make(6, { deferReordering: true });
    const before = ids(e);
    const lastRaw = e.getState().rawRows.at(-1)!.id;
    e.applyTransaction({ add: [{ id: 100, n: -1, g: 'a' }], remove: [before[2]] });
    const expected = before.filter((id) => id !== before[2]);
    expected.splice(expected.indexOf(lastRaw) + 1, 0, 100);
    expect(ids(e)).toEqual(expected);
    e.refreshOrder();
    expect(ids(e)[0]).toBe(100);
  });

  it('keeps a new row out when it fails the filter', () => {
    const e = make(6, { deferReordering: true, filters: onlyA });
    const before = ids(e);
    e.applyTransaction({ add: [{ id: 100, n: -1, g: 'b' }] });
    expect(ids(e)).toEqual(before);
  });

  it('releases the hold when the sort changes', () => {
    const e = make(10, { deferReordering: true });
    e.updateCell(ids(e)[0], 'n', 999);
    e.toggleSort('n');
    expect(e.getState().reorderHeld).toBe(false);
    expect(ids(e)).toEqual(ids(fresh(e)));
  });

  it('setDeferReordering(false) settles held rows', () => {
    const e = make(10, { deferReordering: true });
    e.updateCell(ids(e)[0], 'n', 999);
    e.setDeferReordering(false);
    expect(e.getState().reorderHeld).toBe(false);
    expect(ids(e)).toEqual(ids(fresh(e)));
  });

  it('keeps a held row in place across a key swap', () => {
    const e = make(6, { deferReordering: true });
    const before = ids(e);
    e.updateCell(before[0], 'n', 999);
    e.replaceRowId(before[0], 'new-key');
    expect(ids(e)).toEqual(['new-key', ...before.slice(1)]);
  });

  it('leaves the memoised stages sound: edits after a release match a fresh engine', () => {
    const e = make(20, { deferReordering: true });
    e.updateCell(3, 'n', 500);
    e.refreshOrder();
    e.setDeferReordering(false);
    e.updateCell(4, 'g', 'q');
    e.updateCell(5, 'n', -7);
    expect(ids(e)).toEqual(ids(fresh(e)));
  });
});

/** Small seeded generator so a failure reproduces */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('deferred reordering properties', () => {
  for (let seed = 1; seed <= 40; seed++) {
    it(`seed ${seed}: held order is the old order with new values, release equals a fresh engine`, () => {
      const rand = rng(seed);
      const count = 5 + Math.floor(rand() * 40);
      const filtered = rand() < 0.5;
      const e = make(count, { deferReordering: true, filters: filtered ? onlyA : [] });
      let nextId = 1000;
      const live = new Set<RowId>(e.getState().rawRows.map((r) => r.id));
      const expectedOrder: RowId[] = [...ids(e)];

      for (let step = 0; step < 25; step++) {
        const pickId = (): RowId => [...live][Math.floor(rand() * live.size)];
        const roll = rand();
        if (roll < 0.5) {
          e.updateCell(pickId(), 'n', Math.floor(rand() * 1000));
        } else if (roll < 0.6) {
          e.updateCell(pickId(), 'g', rand() < 0.5 ? 'a' : 'b');
        } else if (roll < 0.75) {
          e.applyTransaction({ update: [{ id: pickId(), n: Math.floor(rand() * 1000), g: 'a' }] });
        } else if (roll < 0.9) {
          const g = rand() < 0.5 ? 'a' : 'b';
          // The new row lands after the last raw row that is in the held order
          const rawIds = e.getState().rawRows.map((r) => r.id);
          const anchor = rawIds.reverse().find((id) => expectedOrder.includes(id));
          e.applyTransaction({ add: [{ id: nextId, n: Math.floor(rand() * 1000), g }] });
          live.add(nextId);
          if (!filtered || g === 'a') {
            expectedOrder.splice(anchor === undefined ? 0 : expectedOrder.indexOf(anchor) + 1, 0, nextId);
          }
          nextId++;
        } else if (live.size > 1) {
          const id = pickId();
          e.applyTransaction({ remove: [id] });
          live.delete(id);
          const at = expectedOrder.indexOf(id);
          if (at !== -1) expectedOrder.splice(at, 1);
        }
        // Nothing moved, joined or left except by add and remove
        expect(ids(e)).toEqual(expectedOrder);
        // Held rows carry the current values
        const raw = new Map(e.getState().rawRows.map((r) => [r.id, r.data]));
        for (const row of e.getState().visibleRows) expect(row.data).toBe(raw.get(row.id));
      }

      e.refreshOrder();
      expect(e.getState().reorderHeld).toBe(false);
      const reference = fresh(e);
      expect(ids(e)).toEqual(ids(reference));
      expect(e.getState().filteredRowCount).toBe(reference.getState().filteredRowCount);
    });
  }
});

describe('rows re-inserted during a hold', () => {
  it('returns to its held position', () => {
    const e = make(5, { deferReordering: true });
    // Start the hold with an edit that would move row 0
    e.updateCell(0, 'n', 99);
    const before = ids(e);
    const row = e.getState().rawRows.find((r) => r.id === before[1])!;
    const at = e.getState().rawRows.indexOf(row);
    e.removeRows([before[1]]);
    expect(ids(e)).toEqual(before.filter((id) => id !== before[1]));
    e.addRow(row, at);
    expect(ids(e)).toEqual(before);
  });

  it('is not hidden by the filter when it was visible in the hold', () => {
    const e = make(6, { deferReordering: true, filters: onlyA });
    const target = ids(e)[0];
    e.updateCell(target, 'g', 'b');
    const before = ids(e);
    expect(before).toContain(target);
    const row = e.getState().rawRows.find((r) => r.id === target)!;
    const at = e.getState().rawRows.indexOf(row);
    e.removeRows([target]);
    expect(ids(e)).not.toContain(target);
    e.addRow(row, at);
    expect(ids(e)).toEqual(before);
  });

  it('stops counting a deleted row as changed', () => {
    const e = make(5, { deferReordering: true });
    e.updateCell(0, 'n', 99);
    const edited = e.getState().rawRows[0].id;
    expect(e.getState().reorderHeldCount).toBe(1);
    e.removeRows([edited]);
    expect(e.getState().reorderHeldCount).toBe(0);
  });

  it('puts a row deleted before the hold started back in its sorted place', () => {
    const e = new GridEngine<Rec>({
      columns: cols,
      rows: [{ id: 'a', n: 1 }, { id: 'b', n: 2 }, { id: 'c', n: 3 }, { id: 'd', n: 4 }],
      getRowId: (d) => d.id as string,
      sortModel: [{ colKey: 'n', direction: 'desc' }],
      deferReordering: true,
    });
    const b = e.getState().rawRows[1];
    e.removeRows(['b']);
    e.updateCell('d', 'n', 0);
    expect(ids(e)).toEqual(['d', 'c', 'a']);
    e.insertRows([{ row: b, index: 1 }], 'undo');
    expect(ids(e)).toEqual(['d', 'c', 'b', 'a']);
  });

  it('does the same under a filter', () => {
    const e = new GridEngine<Rec>({
      columns: cols,
      rows: [{ id: 'a', n: 1 }, { id: 'b', n: 2 }, { id: 'c', n: 3 }, { id: 'd', n: 4 }],
      getRowId: (d) => d.id as string,
      sortModel: [{ colKey: 'n', direction: 'desc' }],
      filters: [{ colKey: 'n', operator: 'gt', value: 1 }],
      deferReordering: true,
    });
    const c = e.getState().rawRows[2];
    e.removeRows(['c']);
    e.updateCell('d', 'n', -5);
    e.insertRows([{ row: c, index: 2 }], 'undo');
    expect(ids(e)).toEqual(['d', 'c', 'b']);
  });
});

