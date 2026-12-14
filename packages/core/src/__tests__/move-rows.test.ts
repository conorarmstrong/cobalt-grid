import { describe, expect, it } from 'vitest';
import { GridEngine } from '../grid-engine.js';
import { planRowMoves, replayRowMoves } from '../internal/row-order.js';
import { rowChangesFromEvent } from '../history-rows.js';
import { freeRowId } from '../internal/row-id.js';
import type { RowDropPosition, RowId, RowsChangedEvent } from '../types.js';
import type { RowMoveStep } from '../internal/row-order.js';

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

/** The planner as it was before 8.12 (O(n*m)), kept as the reference the fast one must match. */
function referencePlan(
  ids: readonly RowId[],
  moving: readonly RowId[],
  targetId: RowId,
  position: RowDropPosition
): { order: RowId[]; steps: RowMoveStep[] } | null {
  const set = new Set(moving);
  if (set.size === 0 || set.has(targetId)) return null;
  const at = new Map<RowId, number>();
  ids.forEach((id, i) => at.set(id, i));
  if (!at.has(targetId)) return null;
  const rows = [...set].filter((id) => at.has(id)).sort((a, b) => at.get(a)! - at.get(b)!);
  if (rows.length === 0) return null;
  const cur = ids.slice();
  const steps: RowMoveStep[] = [];
  let prev: RowId | undefined;
  for (const id of rows) {
    const from = cur.indexOf(id);
    cur.splice(from, 1);
    const to = prev === undefined ? cur.indexOf(targetId) + (position === 'after' ? 1 : 0) : cur.indexOf(prev) + 1;
    cur.splice(to, 0, id);
    if (from !== to) steps.push({ rowId: id, fromIndex: from, toIndex: to });
    prev = id;
  }
  return { order: cur, steps };
}

describe('planRowMoves against the reference', () => {
  it('gives the same order and steps on random inputs', () => {
    let seed = 12345;
    const rnd = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 0x100000000;
    };
    for (let round = 0; round < 3000; round++) {
      const n = 1 + Math.floor(rnd() * 40);
      const ids: RowId[] = Array.from({ length: n }, (_, i) => `r${i}`);
      for (let i = n - 1; i > 0; i--) {
        const j = Math.floor(rnd() * (i + 1));
        [ids[i], ids[j]] = [ids[j], ids[i]];
      }
      const density = rnd();
      const moving: RowId[] = [];
      for (const id of ids) if (rnd() < density) moving.push(id);
      if (rnd() < 0.2) moving.push('ghost', ...moving.slice(0, 2));
      for (let i = moving.length - 1; i > 0; i--) {
        const j = Math.floor(rnd() * (i + 1));
        [moving[i], moving[j]] = [moving[j], moving[i]];
      }
      const target = rnd() < 0.05 ? 'missing' : ids[Math.floor(rnd() * n)];
      const position: RowDropPosition = rnd() < 0.5 ? 'before' : 'after';
      const want = referencePlan(ids, moving, target, position);
      const got = planRowMoves(ids, moving, target, position);
      expect(got).toEqual(want);
      if (got) {
        // The steps replay to the same order, one single-row move at a time
        const cur = ids.slice();
        for (const s of got.steps) {
          expect(cur[s.fromIndex]).toBe(s.rowId);
          cur.splice(s.fromIndex, 1);
          cur.splice(s.toIndex, 0, s.rowId);
        }
        expect(cur).toEqual(got.order);
      }
    }
  });
  it('plans a very large move quickly', () => {
    const n = 200_000;
    const ids = Array.from({ length: n }, (_, i) => `r${i}`);
    const moving = ids.filter((_, i) => i % 2 === 0);
    const t0 = performance.now();
    const plan = planRowMoves(ids, moving, 'r99999', 'after')!;
    expect(performance.now() - t0).toBeLessThan(2000);
    expect(plan.order).toHaveLength(n);
    expect(new Set(plan.order).size).toBe(n);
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

describe('large moves and their undo', () => {
  const big = (n: number) =>
    new GridEngine<Rec>({
      columns: [{ key: 'n', title: 'N' }],
      rows: Array.from({ length: n }, (_, i) => ({ id: `r${i}`, n: i % 7 })),
    });
  const raw = (e: GridEngine<Rec>) => e.getState().rawRows.map((r) => r.id);

  it('undoes and redoes a big move as one step each, restoring the exact order', () => {
    const e = big(3000);
    const before = raw(e);
    let events: RowsChangedEvent<Rec>[] = [];
    e.onRowsChanged((ev) => {
      events.push(ev);
      if (ev.source === 'drag') e.getHistory().pushRows('Move Row', rowChangesFromEvent(ev, e.getState().rawRows));
    });
    const moving = before.filter((_, i) => i % 3 === 0);
    expect(e.moveRows(moving, 'r1501', 'before', 'drag')).toBe(true);
    const after = raw(e);
    expect(after).not.toEqual(before);
    events = [];
    e.undo();
    expect(raw(e)).toEqual(before);
    expect(events).toHaveLength(1);
    expect(events[0].source).toBe('undo');
    events = [];
    e.redo();
    expect(raw(e)).toEqual(after);
    expect(events).toHaveLength(1);
    e.undo();
    expect(raw(e)).toEqual(before);
  });

  it('fires one event when a move of a few rows is undone and redone', () => {
    const e = big(50);
    const before = raw(e);
    e.onRowsChanged((ev) => {
      if (ev.source === 'drag') e.getHistory().pushRows('Move Row', rowChangesFromEvent(ev, e.getState().rawRows));
    });
    expect(e.moveRows(['r1', 'r5', 'r9'], 'r30', 'after', 'drag')).toBe(true);
    const after = raw(e);
    let events: Array<{ source: string }> = [];
    e.onRowsChanged((ev) => events.push(ev));
    e.undo();
    expect(raw(e)).toEqual(before);
    expect(events.map((v) => v.source)).toEqual(['undo']);
    events = [];
    e.redo();
    expect(raw(e)).toEqual(after);
    expect(events.map((v) => v.source)).toEqual(['redo']);
  });

  it('keeps a sort and a filter while moving and undoing', () => {
    const e = big(500);
    e.setSortModel([{ colKey: 'n', direction: 'desc' }]);
    e.setFilters([{ colKey: 'n', operator: 'gt', value: 2 }]);
    const shown = () => e.getState().processedRows.map((r) => r.id);
    const before = raw(e);
    const shownBefore = shown();
    expect(shownBefore.length).toBeGreaterThan(0);
    e.onRowsChanged((ev) => {
      if (ev.source === 'drag') e.getHistory().pushRows('Move Row', rowChangesFromEvent(ev, e.getState().rawRows));
    });
    expect(e.moveRows(before.slice(0, 200), 'r499', 'after', 'drag')).toBe(true);
    expect(raw(e)).not.toEqual(before);
    expect(new Set(raw(e)).size).toBe(500);
    // The view is still sorted and filtered
    const values = e.getState().processedRows.map((r) => r.data.n as number);
    expect(values.every((v) => v > 2)).toBe(true);
    expect(values).toEqual(values.slice().sort((x, y) => y - x));
    expect(shown().length).toBe(shownBefore.length);
    e.undo();
    expect(raw(e)).toEqual(before);
    expect(shown()).toEqual(shownBefore);
  });

  it('replays moves the same as moveRow one at a time', () => {
    let seed = 99;
    const rnd = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 0x100000000;
    };
    for (let round = 0; round < 200; round++) {
      const n = 1 + Math.floor(rnd() * 1500);
      const ids = Array.from({ length: n }, (_, i) => `r${i}`);
      const moves = Array.from({ length: Math.floor(rnd() * 60) }, () => ({
        rowId: rnd() < 0.05 ? 'ghost' : ids[Math.floor(rnd() * n)],
        to: Math.floor(rnd() * (n + 3)),
        hint: rnd() < 0.5 ? -1 : Math.floor(rnd() * n),
      }));
      const cur = ids.slice();
      for (const m of moves) {
        const from = cur.indexOf(m.rowId);
        const to = Math.min(m.to, cur.length - 1);
        if (from < 0 || from === to) continue;
        cur.splice(from, 1);
        cur.splice(to, 0, m.rowId);
      }
      expect(replayRowMoves(ids, moves).order).toEqual(cur);
    }
  });
});
