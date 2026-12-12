import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { GridEngine, type ColumnDef, type HistoryEvent } from '@cobalt-grid/core';
import { CobaltGrid, type CobaltGridApi } from '../components/CobaltGrid.js';
import { useCobaltGrid, type UseCobaltGridResult } from '../hooks/useCobaltGrid.js';
import { useGridSelector } from '../hooks/useGridSelector.js';

type Rec = { id: string; name: string; score: number };

const columns: ColumnDef<Rec>[] = [
  { key: 'name', title: 'Name', editable: true },
  { key: 'score', title: 'Score', dataType: 'number', editable: true },
];

const initialRows: Rec[] = [
  { id: '1', name: 'Alice', score: 10 },
  { id: '2', name: 'Bob', score: 20 },
  { id: '3', name: 'Cara', score: 30 },
];

beforeAll(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

const cleanups: Array<() => void> = [];
afterEach(() => cleanups.splice(0).forEach((fn) => fn()));

function mountNode(element: React.ReactElement): { container: HTMLDivElement; rerender: (el: React.ReactElement) => void } {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => root.render(element));
  cleanups.push(() => {
    act(() => root.unmount());
    container.remove();
  });
  return {
    container,
    rerender: (el: React.ReactElement) => act(() => root.render(el)),
  };
}

describe('useGridSelector (7.194)', () => {
  it('re-renders only when the selected slice changes', () => {
    const engine = new GridEngine<Rec>({ columns, rows: initialRows });
    const renders = vi.fn();

    function Probe() {
      const search = useGridSelector(engine, (s) => s.quickSearch);
      renders(search);
      return <span data-testid="search">{search}</span>;
    }

    const { container } = mountNode(<Probe />);
    expect(container.textContent).toBe('');
    expect(renders).toHaveBeenCalledTimes(1);

    // Unrelated change -> must not re-render
    act(() => engine.setSortModel([{ colKey: 'score', direction: 'desc' }]));
    expect(renders).toHaveBeenCalledTimes(1);

    // Selected slice changes -> re-renders
    act(() => engine.setQuickSearch('Bob'));
    expect(container.textContent).toBe('Bob');
    expect(renders).toHaveBeenCalledTimes(2);
  });

  it('supports custom equalityFn with derived object snapshots without infinite re-renders', () => {
    const engine = new GridEngine<Rec>({ columns, rows: initialRows });
    const renders = vi.fn();

    function Probe() {
      const summary = useGridSelector(
        engine,
        (s) => ({ count: s.visibleRows.length, hasSort: s.sortModel.length > 0 }),
        (a, b) => a.count === b.count && a.hasSort === b.hasSort
      );
      renders(summary);
      return <span>{`${summary.count}:${summary.hasSort}`}</span>;
    }

    const { container } = mountNode(<Probe />);
    expect(container.textContent).toBe('3:false');
    expect(renders).toHaveBeenCalledTimes(1);

    // Unrelated activeCell change -> no re-render
    act(() => engine.setActiveCell({ rowIndex: 1, colIndex: 0 }));
    expect(renders).toHaveBeenCalledTimes(1);

    // Sort changes hasSort -> re-renders
    act(() => engine.setSortModel([{ colKey: 'name', direction: 'asc' }]));
    expect(container.textContent).toBe('3:true');
    expect(renders).toHaveBeenCalledTimes(2);

    // Changing sort direction keeps hasSort=true and count=3 -> no re-render
    act(() => engine.setSortModel([{ colKey: 'name', direction: 'desc' }]));
    expect(renders).toHaveBeenCalledTimes(2);
  });

  it('keeps an equal result identical across renders with an inline selector', () => {
    const engine = new GridEngine<Rec>({ columns, rows: initialRows });
    const seen: unknown[] = [];

    function Probe({ tick }: { tick: number }) {
      const picked = useGridSelector(
        engine,
        (s) => ({ count: s.visibleRows.length }),
        (a, b) => a.count === b.count
      );
      seen.push(picked);
      return <span>{`${tick}:${picked.count}`}</span>;
    }

    const { container, rerender } = mountNode(<Probe tick={1} />);
    rerender(<Probe tick={2} />);
    act(() => engine.setActiveCell({ rowIndex: 0, colIndex: 0 }));
    rerender(<Probe tick={3} />);
    expect(container.textContent).toBe('3:3');
    expect(new Set(seen).size).toBe(1);
  });

  it('updates cleanly when the selector target changes across renders', () => {
    const engine = new GridEngine<Rec>({ columns, rows: initialRows });

    function Probe({ rowId }: { rowId: string }) {
      const score = useGridSelector(engine, (s) => s.rawRows.find((r) => r.id === rowId)?.data.score);
      return <span>{String(score)}</span>;
    }

    const { container, rerender } = mountNode(<Probe rowId="1" />);
    expect(container.textContent).toBe('10');

    // Switch selector to row '2' (score 20)
    rerender(<Probe rowId="2" />);
    expect(container.textContent).toBe('20');

    // Now update row '2' to 10 (the old value from row '1') — must still re-render!
    act(() => engine.updateCells([{ rowId: '2', colKey: 'score', value: 10 }]));
    expect(container.textContent).toBe('10');
  });
});

describe('useCobaltGrid undo/redo events and pushUndoAction (7.199)', () => {
  it('fires onUndo/onRedo for cell edits and custom actions without double-firing', () => {
    const hookRef = { current: undefined as unknown as UseCobaltGridResult<Rec> };
    const undoEvents: HistoryEvent[] = [];
    const redoEvents: HistoryEvent[] = [];
    const engineUndoEvents: HistoryEvent[] = [];

    function Probe() {
      hookRef.current = useCobaltGrid<Rec>({
        columns,
        rows: initialRows,
        onUndo: (ev) => undoEvents.push(ev),
        onRedo: (ev) => redoEvents.push(ev),
      });
      return null;
    }

    mountNode(<Probe />);
    const offEngineUndo = hookRef.current.engine.onUndo((ev) => engineUndoEvents.push(ev));

    // 1. Cell edit
    act(() => {
      hookRef.current.commitCellEdit('1', 'score', 99);
    });
    expect(hookRef.current.canUndo).toBe(true);

    // 2. Custom action
    let tag = 'off';
    act(() => {
      tag = 'on';
      hookRef.current.pushUndoAction('Toggle Tag', {
        undo: () => {
          tag = 'off';
        },
        redo: () => {
          tag = 'on';
        },
      });
    });
    expect(hookRef.current.history.getUndoCount()).toBe(2);

    // Undo custom action
    act(() => hookRef.current.undo());
    expect(tag).toBe('off');
    expect(undoEvents).toHaveLength(1);
    expect(engineUndoEvents).toHaveLength(1);
    expect(undoEvents[0]).toMatchObject({
      direction: 'undo',
      isAction: true,
      undoCount: 1,
      redoCount: 1,
    });
    expect(undoEvents[0].entry.label).toBe('Toggle Tag');

    // Undo cell edit
    act(() => hookRef.current.undo());
    expect(hookRef.current.engine.getRowById('1')?.data.score).toBe(10);
    expect(hookRef.current.canUndo).toBe(false);
    expect(hookRef.current.canRedo).toBe(true);
    expect(undoEvents).toHaveLength(2);
    expect(undoEvents[1]).toMatchObject({
      direction: 'undo',
      isAction: false,
      undoCount: 0,
      redoCount: 2,
    });

    // Redo cell edit, then redo custom action
    act(() => hookRef.current.redo());
    expect(hookRef.current.engine.getRowById('1')?.data.score).toBe(99);
    act(() => hookRef.current.redo());
    expect(tag).toBe('on');
    expect(hookRef.current.canRedo).toBe(false);
    expect(redoEvents).toHaveLength(2);
    expect(redoEvents[0].isAction).toBe(false);
    expect(redoEvents[1].isAction).toBe(true);
    expect(redoEvents[1].entry.label).toBe('Toggle Tag');

    offEngineUndo();
  });

  it('reactively updates canUndo/canRedo for pure external custom actions', () => {
    const hookRef = { current: undefined as unknown as UseCobaltGridResult<Rec> };
    let count = 0;

    function Probe() {
      hookRef.current = useCobaltGrid<Rec>({ columns, rows: initialRows });
      return null;
    }

    mountNode(<Probe />);
    expect(hookRef.current.canUndo).toBe(false);
    expect(hookRef.current.canRedo).toBe(false);

    act(() => {
      count = 1;
      hookRef.current.pushUndoAction('Increment', {
        undo: () => {
          count = 0;
        },
        redo: () => {
          count = 1;
        },
      });
    });
    expect(hookRef.current.canUndo).toBe(true);
    expect(hookRef.current.canRedo).toBe(false);

    act(() => hookRef.current.undo());
    expect(count).toBe(0);
    expect(hookRef.current.canUndo).toBe(false);
    expect(hookRef.current.canRedo).toBe(true);

    act(() => hookRef.current.redo());
    expect(count).toBe(1);
    expect(hookRef.current.canUndo).toBe(true);
    expect(hookRef.current.canRedo).toBe(false);
  });
});

describe('CobaltGrid onUndo, onRedo, and api.pushUndoAction (7.199)', () => {
  it('exposes pushUndoAction on GridApi and fires onUndo/onRedo props', () => {
    const apiRef: React.MutableRefObject<CobaltGridApi<Rec> | null> = { current: null };
    const undoEvents: HistoryEvent[] = [];
    const redoEvents: HistoryEvent[] = [];
    let highlight = false;

    mountNode(
      <CobaltGrid<Rec>
        rows={initialRows}
        columns={columns}
        apiRef={apiRef}
        onUndo={(ev) => undoEvents.push(ev)}
        onRedo={(ev) => redoEvents.push(ev)}
      />
    );

    expect(apiRef.current).not.toBeNull();

    act(() => {
      highlight = true;
      apiRef.current!.pushUndoAction('Highlight Selection', {
        undo: () => {
          highlight = false;
        },
        redo: () => {
          highlight = true;
        },
      });
    });
    expect(apiRef.current!.canUndo).toBe(true);

    act(() => apiRef.current!.undo());
    expect(highlight).toBe(false);
    expect(undoEvents).toHaveLength(1);
    expect(undoEvents[0]).toMatchObject({
      direction: 'undo',
      isAction: true,
      undoCount: 0,
      redoCount: 1,
    });
    expect(undoEvents[0].entry.label).toBe('Highlight Selection');

    act(() => apiRef.current!.redo());
    expect(highlight).toBe(true);
    expect(redoEvents).toHaveLength(1);
    expect(redoEvents[0]).toMatchObject({
      direction: 'redo',
      isAction: true,
      undoCount: 1,
      redoCount: 0,
    });
  });
});
