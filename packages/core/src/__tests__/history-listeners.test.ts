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

  it('a throwing valueSetter on undo puts the step back and hides it from listeners', () => {
    const e = new GridEngine<Rec>({
      columns: [
        {
          key: 'name',
          title: 'Name',
          valueSetter: (row, value) => {
            if (value === 'boom') throw new Error('setter');
            return { ...(row.data as Rec), name: value };
          },
        },
      ],
      rows: [{ id: 'a', name: 'next' }],
    });
    const heard = vi.fn();
    e.getHistory().onUndo(heard);
    e.onUndo(heard);
    e.getHistory().push('edit', [{ rowId: 'a', colKey: 'name', before: 'boom', after: 'next' }]);
    expect(() => e.undo()).toThrow('setter');
    expect(e.canUndo()).toBe(true);
    expect(e.canRedo()).toBe(false);
    expect(heard).not.toHaveBeenCalled();
  });

  it('history listeners run after the step is applied, with settled counts', () => {
    const e = make();
    let seen = '';
    e.getHistory().onUndo(() => {
      seen = String(e.getRowById('a')?.data && (e.getRowById('a')?.data as Rec).name);
    });
    e.updateCells([{ rowId: 'a', colKey: 'name', value: 'z' }]);
    e.getHistory().push('edit', [{ rowId: 'a', colKey: 'name', before: 'ann', after: 'z' }]);
    e.undo();
    expect(seen).toBe('ann');
  });

  it('a throwing row step on redo puts the step back', () => {
    const e = make();
    e.getHistory().pushRows('add', [{ kind: 'add', row: { id: 'n', data: { name: 'x' } }, index: 0 }]);
    e.undo();
    const spy = vi.spyOn(e, 'insertRows').mockImplementation(() => {
      throw new Error('insert');
    });
    expect(() => e.redo()).toThrow('insert');
    spy.mockRestore();
    expect(e.canRedo()).toBe(true);
    expect(e.canUndo()).toBe(false);
  });
});
