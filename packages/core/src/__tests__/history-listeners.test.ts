import { describe, expect, it, vi } from 'vitest';
import { GridEngine } from '../grid-engine.js';

type Rec = Record<string, unknown>;
const make = () =>
  new GridEngine<Rec>({
    columns: [{ key: 'name', title: 'Name' }],
    rows: [{ id: 'a', name: 'ann' }],
  });

describe('history robustness', () => {
  it('a throwing history listener does not break undo', () => {
    const e = make();
    const calls: string[] = [];
    e.getHistory().onUndo(() => {
      throw new Error('boom');
    });
    e.getHistory().onUndo(() => calls.push('second'));
    const undo = vi.fn();
    e.pushUndoAction('x', { undo, redo: () => {} });
    const queued: Array<() => void> = [];
    vi.stubGlobal('queueMicrotask', (fn: () => void) => queued.push(fn));
    try {
      expect(() => e.undo()).not.toThrow();
    } finally {
      vi.unstubAllGlobals();
    }
    expect(queued).toHaveLength(1);
    expect(() => queued[0]()).toThrow('boom');
    expect(undo).toHaveBeenCalled();
    expect(calls).toEqual(['second']);
    expect(e.canRedo()).toBe(true);
  });

  it('a throwing action puts the entry back, notifies and rethrows', () => {
    const e = make();
    e.pushUndoAction('x', {
      undo: () => {
        throw new Error('nope');
      },
      redo: () => {},
    });
    const sub = vi.fn();
    e.subscribe(sub);
    expect(() => e.undo()).toThrow('nope');
    expect(e.canUndo()).toBe(true);
    expect(e.canRedo()).toBe(false);
    expect(sub).toHaveBeenCalled();
  });

  it('a throwing redo action puts the entry back on the redo stack', () => {
    const e = make();
    let fail = false;
    e.pushUndoAction('x', {
      undo: () => {},
      redo: () => {
        if (fail) throw new Error('nope');
      },
    });
    e.undo();
    fail = true;
    expect(() => e.redo()).toThrow('nope');
    expect(e.canRedo()).toBe(true);
    expect(e.canUndo()).toBe(false);
  });

  it('notifies subscribers when a stale step is dropped', () => {
    const e = make();
    e.updateCells([{ rowId: 'a', colKey: 'name', value: 'z' }]);
    e.getHistory().push('edit', [{ rowId: 'a', colKey: 'name', before: 'ann', after: 'z' }]);
    const sub = vi.fn();
    e.subscribe(sub);
    e.undo(() => true);
    expect(e.canUndo()).toBe(false);
    expect(sub).toHaveBeenCalled();
  });

  it('destroy clears undo and redo listeners', () => {
    const e = make();
    const fn = vi.fn();
    e.onUndo(fn);
    e.onRedo(fn);
    e.destroy();
    e.pushUndoAction('x', { undo: () => {}, redo: () => {} });
    e.undo();
    e.redo();
    expect(fn).not.toHaveBeenCalled();
  });
});
