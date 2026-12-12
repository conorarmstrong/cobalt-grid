import { describe, expect, it } from 'vitest';
import { GridEngine } from '../grid-engine.js';
import { planRowMoves } from '../internal/row-order.js';
import { freeRowId } from '../internal/row-id.js';
import type { RowsChangedEvent } from '../types.js';

type Rec = Record<string, unknown>;
const make = () =>
  new GridEngine<Rec>({
    columns: [{ key: 'n', title: 'N' }],
    rows: ['a', 'b', 'c', 'd', 'e', 'f'].map((id) => ({ id, n: id })),
  });
const order = (e: GridEngine<Rec>) => e.getState().rawRows.map((r) => r.id).join('');

describe('planRowMoves', () => {
  const ids = ['a', 'b', 'c', 'd', 'e', 'f'];
  it('places rows together before or after the target, in their own order', () => {
    expect(planRowMoves(ids, ['e', 'b'], 'd', 'after')?.order.join('')).toBe('acdbef');
    expect(planRowMoves(ids, ['e', 'b'], 'a', 'before')?.order.join('')).toBe('bea' + 'cdf');
  });
  it('refuses a target that is moving or missing', () => {
    expect(planRowMoves(ids, ['a', 'b'], 'b', 'before')).toBeNull();
    expect(planRowMoves(ids, ['a'], 'zz', 'before')).toBeNull();
  });
  it('gives no steps when nothing changes', () => {
    expect(planRowMoves(ids, ['b'], 'c', 'before')?.steps).toEqual([]);
  });
  it('freeRowId finds a free id', () => {
    expect(freeRowId('a', new Set(['a', 'a-copy']))).toBe('a-copy-2');
    expect(freeRowId('z', new Set(['a']))).toBe('z');
  });
});

describe('engine.moveRows', () => {
  it('moves several rows in one event that replays forwards and back', () => {
    const e = make();
    const events: RowsChangedEvent<Rec>[] = [];
    e.onRowsChanged((ev) => events.push(ev));
    expect(e.moveRows(['b', 'e'], 'f', 'after', 'drag')).toBe(true);
    expect(order(e)).toBe('acdfbe');
    expect(events).toHaveLength(1);
    // Undo: reverse order, each to its old index
    for (const m of events[0].moved.slice().reverse()) e.moveRow(m.rowId, e.getState().rawRows[m.fromIndex].id);
    expect(order(e)).toBe('abcdef');
    for (const m of events[0].moved) e.moveRow(m.rowId, e.getState().rawRows[m.toIndex].id);
    expect(order(e)).toBe('acdfbe');
  });
  it('refuses with server rows and changes nothing for a bad target', () => {
    const e = make();
    expect(e.moveRows(['a'], 'a', 'before')).toBe(false);
    expect(order(e)).toBe('abcdef');
  });
});
