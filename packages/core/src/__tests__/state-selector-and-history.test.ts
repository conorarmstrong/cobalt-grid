import { describe, expect, it, vi } from 'vitest';
import { GridEngine } from '../grid-engine.js';
import { HistoryManager, type HistoryEvent } from '../history.js';
import type { ColumnDef } from '../types.js';

type Rec = { id: string; name: string; score: number };

const columns: ColumnDef<Rec>[] = [
  { key: 'name', title: 'Name', editable: true },
  { key: 'score', title: 'Score', dataType: 'number', editable: true },
];

function makeEngine(maxUndoHistory?: number): GridEngine<Rec> {
  return new GridEngine<Rec>({
    columns,
    rows: [
      { id: '1', name: 'Alice', score: 10 },
      { id: '2', name: 'Bob', score: 20 },
      { id: '3', name: 'Cara', score: 30 },
    ],
    maxUndoHistory,
  });
}

describe('GridEngine.subscribeSelector (7.194)', () => {
  it('fires only when the selected slice changes and passes (next, prev)', () => {
    const engine = makeEngine();
    const calls: Array<[string, string]> = [];
    const unsub = engine.subscribeSelector(
      (s) => s.quickSearch,
      (next, prev) => calls.push([next, prev])
    );

    // Unrelated change: sort model
    engine.setSortModel([{ colKey: 'score', direction: 'desc' }]);
    expect(calls).toEqual([]);

    // Selected slice changes
    engine.setQuickSearch('ali');
    expect(calls).toEqual([['ali', '']]);

    // Same value again: no notification
    engine.setQuickSearch('ali');
    expect(calls).toEqual([['ali', '']]);

    // Unrelated change again
    engine.setActiveCell({ rowIndex: 0, colIndex: 0 });
    expect(calls).toEqual([['ali', '']]);

    // Selected slice changes again
    engine.setQuickSearch('bob');
    expect(calls).toEqual([
      ['ali', ''],
      ['bob', 'ali'],
    ]);

    // After unsubscribe, no more notifications
    unsub();
    engine.setQuickSearch('cara');
    expect(calls).toHaveLength(2);
  });

  it('uses Object.is by default (handles NaN without spurious notifications)', () => {
    const engine = makeEngine();
    const listener = vi.fn();
    engine.subscribeSelector(
      (s) => (s.quickSearch === '' ? Number.NaN : s.visibleRows.length),
      listener
    );

    engine.setSortModel([{ colKey: 'name', direction: 'asc' }]);
    expect(listener).not.toHaveBeenCalled();

    engine.setQuickSearch('Alice');
    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledWith(1, Number.NaN);
  });

  it('supports a custom equalityFn for derived objects', () => {
    const engine = makeEngine();
    const calls: Array<[{ count: number; query: string }, { count: number; query: string }]> = [];
    engine.subscribeSelector(
      (s) => ({ count: s.visibleRows.length, query: s.quickSearch }),
      (next, prev) => calls.push([next, prev]),
      (a, b) => a.count === b.count && a.query === b.query
    );

    // Unrelated change creates a new object in selector, but custom equalityFn says equal
    engine.setSortModel([{ colKey: 'score', direction: 'desc' }]);
    expect(calls).toEqual([]);

    engine.setQuickSearch('Alice');
    expect(calls).toEqual([
      [
        { count: 1, query: 'Alice' },
        { count: 3, query: '' },
      ],
    ]);
  });

  it('coalesces changes inside batch() and skips if net slice is unchanged', () => {
    const engine = makeEngine();
    const calls: Array<[string, string]> = [];
    engine.subscribeSelector(
      (s) => s.quickSearch,
      (next, prev) => calls.push([next, prev])
    );

    // Net unchanged within batch
    engine.batch(() => {
      engine.setQuickSearch('temp');
      engine.setQuickSearch('');
    });
    expect(calls).toEqual([]);

    // Net changed within batch -> single notification with pre-batch prev
    engine.batch(() => {
      engine.setQuickSearch('a');
      engine.setQuickSearch('al');
      engine.setQuickSearch('ali');
    });
    expect(calls).toEqual([['ali', '']]);
  });

  it('handles re-entrant engine updates inside a selector listener without stale prev', () => {
    const engine = makeEngine();
    const seen: Array<[string, string]> = [];
    engine.subscribeSelector(
      (s) => s.quickSearch,
      (next, prev) => {
        seen.push([next, prev]);
        if (next === 'trigger') {
          engine.setQuickSearch('chained');
        }
      }
    );

    engine.setQuickSearch('trigger');
    expect(seen).toEqual([
      ['trigger', ''],
      ['chained', 'trigger'],
    ]);
  });
});

describe('HistoryManager undo/redo events (7.199)', () => {
  it('emits typed HistoryEvent on undo and redo and respects unsubscribe', () => {
    const history = new HistoryManager();
    const undoEvents: HistoryEvent[] = [];
    const redoEvents: HistoryEvent[] = [];

    const offUndo = history.onUndo((e) => undoEvents.push(e));
    const offRedo = history.onRedo((e) => redoEvents.push(e));

    // Empty stack emits nothing
    expect(history.undo()).toBeNull();
    expect(history.redo()).toBeNull();
    expect(undoEvents).toHaveLength(0);
    expect(redoEvents).toHaveLength(0);

    history.push('Edit Score', [{ rowId: '1', colKey: 'score', before: 10, after: 99 }]);
    history.pushAction('Custom Step', { undo: () => {}, redo: () => {} });

    const u1 = history.undo();
    expect(u1?.label).toBe('Custom Step');
    expect(undoEvents).toHaveLength(1);
    expect(undoEvents[0]).toMatchObject({
      direction: 'undo',
      isAction: true,
      undoCount: 1,
      redoCount: 1,
    });
    expect(undoEvents[0].entry.id).toBe(u1?.id);

    const u2 = history.undo();
    expect(u2?.label).toBe('Edit Score');
    expect(undoEvents).toHaveLength(2);
    expect(undoEvents[1]).toMatchObject({
      direction: 'undo',
      isAction: false,
      undoCount: 0,
      redoCount: 2,
    });

    const r1 = history.redo();
    expect(r1?.label).toBe('Edit Score');
    expect(redoEvents).toHaveLength(1);
    expect(redoEvents[0]).toMatchObject({
      direction: 'redo',
      isAction: false,
      undoCount: 1,
      redoCount: 1,
    });

    offUndo();
    offRedo();
    history.redo();
    history.undo();
    expect(undoEvents).toHaveLength(2);
    expect(redoEvents).toHaveLength(1);
  });

  it('does not emit undo/redo events when all mutations are dropped as stale', () => {
    const history = new HistoryManager();
    const onUndo = vi.fn();
    history.onUndo(onUndo);

    history.push('Edit', [{ rowId: '1', colKey: 'score', before: 10, after: 20 }]);
    const dropped = history.undo(() => true);
    expect(dropped?.dropped).toHaveLength(1);
    expect(onUndo).not.toHaveBeenCalled();
  });
});

describe('GridEngine undo/redo events and custom actions (7.199)', () => {
  it('pushes custom undoable actions, runs undo/redo before events, and updates canUndo/canRedo', () => {
    const engine = makeEngine();
    let external = 'initial';
    const log: string[] = [];

    engine.onUndo((ev) => {
      log.push(`event:undo:${ev.entry.label}:${external}:isAction=${ev.isAction}:u=${ev.undoCount}:r=${ev.redoCount}`);
    });
    engine.onRedo((ev) => {
      log.push(`event:redo:${ev.entry.label}:${external}:isAction=${ev.isAction}:u=${ev.undoCount}:r=${ev.redoCount}`);
    });

    expect(engine.canUndo()).toBe(false);
    expect(engine.canRedo()).toBe(false);

    external = 'changed';
    const entry = engine.pushUndoAction('Toggle Flag', {
      undo: () => {
        external = 'initial';
        log.push('action:undo');
      },
      redo: () => {
        external = 'changed';
        log.push('action:redo');
      },
    });

    expect(entry.label).toBe('Toggle Flag');
    expect(engine.canUndo()).toBe(true);
    expect(engine.canRedo()).toBe(false);

    engine.undo();
    expect(external).toBe('initial');
    expect(engine.canUndo()).toBe(false);
    expect(engine.canRedo()).toBe(true);

    engine.redo();
    expect(external).toBe('changed');
    expect(engine.canUndo()).toBe(true);
    expect(engine.canRedo()).toBe(false);

    expect(log).toEqual([
      'action:undo',
      'event:undo:Toggle Flag:initial:isAction=true:u=0:r=1',
      'action:redo',
      'event:redo:Toggle Flag:changed:isAction=true:u=1:r=0',
    ]);
  });

  it('undoes and redoes cell mutations via GridEngine and fires events after state update', () => {
    const engine = makeEngine();
    const observedScores: Array<{ direction: string; score: unknown }> = [];

    engine.onUndo((ev) => {
      observedScores.push({
        direction: ev.direction,
        score: engine.getRowById('1')?.data.score,
      });
    });
    engine.onRedo((ev) => {
      observedScores.push({
        direction: ev.direction,
        score: engine.getRowById('1')?.data.score,
      });
    });

    engine.updateCells([{ rowId: '1', colKey: 'score', value: 42 }]);
    engine.getHistory().push('Edit Score', [{ rowId: '1', colKey: 'score', before: 10, after: 42 }]);

    engine.undo();
    expect(engine.getRowById('1')?.data.score).toBe(10);

    engine.redo();
    expect(engine.getRowById('1')?.data.score).toBe(42);

    expect(observedScores).toEqual([
      { direction: 'undo', score: 10 },
      { direction: 'redo', score: 42 },
    ]);
  });

  it('respects maxUndoHistory option on GridEngine', () => {
    const engine = makeEngine(2);
    engine.pushUndoAction('Step 1', { undo: () => {}, redo: () => {} });
    engine.pushUndoAction('Step 2', { undo: () => {}, redo: () => {} });
    engine.pushUndoAction('Step 3', { undo: () => {}, redo: () => {} });

    expect(engine.getHistory().getUndoCount()).toBe(2);
    expect(engine.undo()?.label).toBe('Step 3');
    expect(engine.undo()?.label).toBe('Step 2');
    expect(engine.undo()).toBeNull();
  });
});
