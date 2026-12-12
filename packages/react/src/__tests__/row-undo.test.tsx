import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { GridRow } from '@cobalt-grid/core';
import { useCobaltGrid, type UseCobaltGridResult } from '../hooks/useCobaltGrid.js';

type Rec = Record<string, unknown>;
type Hook = { current: UseCobaltGridResult<Rec> };

beforeAll(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

const cleanups: Array<() => void> = [];
afterEach(() => cleanups.splice(0).forEach((fn) => fn()));

function mount(onRowsChanged?: (e: { source: string }) => void): Hook {
  const result = { current: undefined as unknown as UseCobaltGridResult<Rec> };
  const rows: GridRow<Rec>[] = [
    { id: 'a', data: { b: 1 } },
    { id: 'b', data: { b: 2, t: 5 }, formulas: { t: '=B2*2' } },
    { id: 'c', data: { b: 3 } },
  ];
  const columns = [
    { key: 'b', title: 'B', dataType: 'number' as const, editable: true },
    { key: 't', title: 'T', dataType: 'number' as const, editable: true },
  ];
  function Probe() {
    result.current = useCobaltGrid<Rec>({ rows, columns, onRowsChanged });
    return null;
  }
  const root = createRoot(document.createElement('div'));
  act(() => root.render(<Probe />));
  cleanups.push(() => act(() => root.unmount()));
  return result;
}

const ids = (r: Hook) => r.current.engine.getState().rawRows.map((x) => x.id);

describe('row undo and redo', () => {
  it('undoes and redoes a delete with data, formulas and position', () => {
    const events: string[] = [];
    const r = mount((e) => events.push(e.source));
    act(() => r.current.deleteRows(['b']));
    expect(ids(r)).toEqual(['a', 'c']);
    expect(r.current.canUndo).toBe(true);
    act(() => r.current.undo());
    expect(ids(r)).toEqual(['a', 'b', 'c']);
    const row = r.current.engine.getRowById('b');
    expect(row?.formulas).toEqual({ t: '=B2*2' });
    expect(row?.data).toMatchObject({ b: 2 });
    expect([...r.current.engine.getState().selectedRowIds]).toEqual(['b']);
    expect(r.current.engine.getState().activeCell?.rowIndex).toBe(1);
    act(() => r.current.redo());
    expect(ids(r)).toEqual(['a', 'c']);
    expect(events).toEqual(['ui', 'undo', 'redo']);
  });

  it('puts a deleted row back beside its neighbours after other rows moved', () => {
    const r = mount();
    act(() => r.current.deleteRows(['b']));
    act(() => {
      r.current.engine.addRow({ id: 'x', b: 7 }, 0, 'remote');
      r.current.engine.addRow({ id: 'y', b: 8 }, 0, 'remote');
    });
    act(() => r.current.undo());
    expect(ids(r)).toEqual(['y', 'x', 'a', 'b', 'c']);
    act(() => r.current.redo());
    expect(ids(r)).toEqual(['y', 'x', 'a', 'c']);
    act(() => r.current.engine.removeRows(['a'], 'remote'));
    act(() => r.current.undo());
    expect(ids(r)).toEqual(['y', 'x', 'b', 'c']);
  });

  it('undoes an add and a move', () => {
    const r = mount();
    act(() => {
      r.current.engine.addRow({ id: 'n', b: 9 }, 1, 'api');
    });
    expect(ids(r)).toEqual(['a', 'n', 'b', 'c']);
    act(() => r.current.undo());
    expect(ids(r)).toEqual(['a', 'b', 'c']);
    act(() => {
      r.current.engine.moveRow('a', 'c', 'drag');
    });
    expect(ids(r)).toEqual(['b', 'c', 'a']);
    act(() => r.current.undo());
    expect(ids(r)).toEqual(['a', 'b', 'c']);
    act(() => r.current.redo());
    expect(ids(r)).toEqual(['b', 'c', 'a']);
  });

  it('insertRow adds a blank row that can be undone', () => {
    const r = mount();
    act(() => {
      r.current.insertRow(1);
    });
    expect(ids(r)).toHaveLength(4);
    expect(ids(r)[0]).toBe('a');
    expect(ids(r)[2]).toBe('b');
    act(() => r.current.undo());
    expect(ids(r)).toEqual(['a', 'b', 'c']);
  });

  it('writes audit entries for row steps and for undo', () => {
    const r = mount();
    act(() => r.current.deleteRows(['a']));
    act(() => r.current.undo());
    expect(r.current.audit.getLog().map((e) => e.action)).toEqual(['row-delete', 'undo']);
  });

  it('never records remote or transaction changes', () => {
    const r = mount();
    act(() => {
      r.current.engine.addRow({ id: 'r1' }, undefined, 'cobalt-sync');
      r.current.engine.removeRows(['r1'], 'remote:peer');
      r.current.engine.applyTransaction({ add: [{ id: 'tx' }] });
    });
    expect(r.current.canUndo).toBe(false);
    expect(r.current.audit.getLog()).toHaveLength(0);
  });

  it('a new step clears the redo stack', () => {
    const r = mount();
    act(() => r.current.deleteRows(['a']));
    act(() => r.current.undo());
    act(() => r.current.deleteRows(['c']));
    expect(r.current.canRedo).toBe(false);
  });

  it('keeps the active cell on a real row after deleting the last row', () => {
    const r = mount();
    act(() => r.current.engine.setActiveCell({ rowIndex: 2, colIndex: 0 }));
    act(() => r.current.deleteRows(['c']));
    expect(r.current.engine.getState().activeCell).toMatchObject({ rowIndex: 1, colIndex: 0, rowId: 'b' });
  });
});

describe('custom action history', () => {
  it('rows changed by a custom undo are not recorded and redo survives', () => {
    const r = mount();
    const row: GridRow<Rec> = { id: 'z', data: { b: 9 } };
    act(() => r.current.engine.addRow(row));
    act(() => {
      r.current.pushUndoAction('Dup', {
        undo: () => r.current.engine.removeRows(['z']),
        redo: () => r.current.engine.addRow(row),
      });
    });
    const h = r.current.engine.getHistory();
    const before = h.getUndoCount();
    act(() => r.current.undo());
    expect(ids(r)).not.toContain('z');
    expect(h.getUndoCount()).toBe(before - 1);
    expect(h.canRedo()).toBe(true);
    act(() => r.current.redo());
    expect(ids(r)).toContain('z');
    expect(h.getUndoCount()).toBe(before);
  });

  it('a throwing action is put back and rethrown', () => {
    const r = mount();
    act(() => {
      r.current.pushUndoAction('Bad', {
        undo: () => {
          throw new Error('nope');
        },
        redo: () => {},
      });
    });
    expect(() => act(() => r.current.undo())).toThrow('nope');
    expect(r.current.engine.canUndo()).toBe(true);
    expect(r.current.engine.canRedo()).toBe(false);
  });
});

describe('undo that throws while applying a cell step', () => {
  it('puts the step back so it can be retried, and hides it from listeners', () => {
    const result = { current: undefined as unknown as UseCobaltGridResult<Rec> };
    const columns = [
      {
        key: 'name',
        title: 'Name',
        editable: true,
        valueSetter: (row: GridRow<Rec>, value: unknown) => {
          if (value === 'boom') throw new Error('setter');
          return { ...row.data, name: value };
        },
      },
    ];
    const rows: GridRow<Rec>[] = [{ id: 'a', data: { name: 'next' } }];
    function Probe() {
      result.current = useCobaltGrid<Rec>({ rows, columns });
      return null;
    }
    const root = createRoot(document.createElement('div'));
    act(() => root.render(<Probe />));
    cleanups.push(() => act(() => root.unmount()));
    const heard: string[] = [];
    result.current.history.onUndo((e) => heard.push(e.entry.label));
    act(() => {
      result.current.history.push('edit', [{ rowId: 'a', colKey: 'name', before: 'boom', after: 'next' }]);
    });
    expect(() => act(() => result.current.undo())).toThrow('setter');
    expect(result.current.history.canUndo()).toBe(true);
    expect(result.current.history.canRedo()).toBe(false);
    expect(heard).toEqual([]);
  });
});
