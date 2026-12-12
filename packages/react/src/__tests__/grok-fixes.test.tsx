import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { GridEngine, type GridRow } from '@cobalt-grid/core';
import { CobaltGrid, type CobaltGridApi } from '../components/CobaltGrid.js';
import { useCobaltGrid, type UseCobaltGridResult } from '../hooks/useCobaltGrid.js';
import { selectionSummary, useRowSelection, type RowSelection } from '../components/grid/rowSelection.js';

type Rec = { id: number; n: number };

beforeAll(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

const live: Array<{ root: Root; container: HTMLDivElement }> = [];
afterEach(() => {
  for (const { root, container } of live.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
});

const data = (): Rec[] => Array.from({ length: 10 }, (_, i) => ({ id: i + 1, n: 10 - i }));
const engineFor = (extra: Record<string, unknown> = {}) =>
  new GridEngine<Rec>({ rows: data(), columns: [{ key: 'n', title: 'N' }], getRowId: (d) => d.id, defaultRowHeight: 20, ...extra });

describe('setSelectionOptions emits (#7)', () => {
  it('emits for mode, scope, groupSelectsChildren and isRowSelectable', () => {
    const e = engineFor();
    const fn = vi.fn();
    e.subscribe(fn);
    e.setSelectionOptions({ selectionMode: 'single' });
    expect(fn).toHaveBeenCalledTimes(1);
    e.setSelectionOptions({ selectAllScope: 'page' });
    expect(fn).toHaveBeenCalledTimes(2);
    e.setSelectionOptions({ groupSelectsChildren: true });
    expect(fn).toHaveBeenCalledTimes(3);
    e.setSelectionOptions({ isRowSelectable: () => true });
    expect(fn).toHaveBeenCalledTimes(4);
    e.setSelectionOptions({ selectionMode: 'single', selectAllScope: 'page', groupSelectsChildren: true });
    expect(fn).toHaveBeenCalledTimes(4);
  });
});

describe('select-all indeterminate (#8)', () => {
  it('ignores selected ids outside the scope', () => {
    const e = engineFor({ selectAllScope: 'page' });
    e.setSelectedRowIds([100]);
    expect(selectionSummary(e, e.getState()).anySelected).toBe(false);
    e.setSelectedRowIds([100, 2]);
    expect(selectionSummary(e, e.getState()).anySelected).toBe(true);
  });
});

describe('shift-select anchor (#9)', () => {
  function setup() {
    const e = engineFor();
    let sel!: RowSelection<Rec>;
    const stateRef = { current: e.getState() };
    function Probe() {
      sel = useRowSelection(e, stateRef);
      return null;
    }
    const container = document.createElement('div');
    const root = createRoot(container);
    live.push({ root, container });
    act(() => root.render(<Probe />));
    const rowAt = (i: number): GridRow<Rec> => e.getState().visibleRows[i];
    return { e, sel: () => sel, stateRef, rowAt };
  }

  it('a pinned toggle does not set the anchor', () => {
    const { e, sel, rowAt } = setup();
    sel().toggle(rowAt(0), -1, false);
    sel().toggle(rowAt(4), 4, true);
    expect(e.getState().selectedRowIds.size).toBe(2);
    expect([...e.getState().selectedRowIds]).toEqual([1, 5]);
  });

  it('follows the row across a sort', () => {
    const { e, sel, stateRef, rowAt } = setup();
    sel().toggle(rowAt(0), 0, false); // id 1
    e.setSortModel([{ colKey: 'n', direction: 'asc' }]);
    stateRef.current = e.getState();
    // id 1 now sits at index 9, so index 7 covers ids 3, 2, 1
    sel().toggle(rowAt(7), 7, true);
    expect([...e.getState().selectedRowIds].sort((a, b) => Number(a) - Number(b))).toEqual([1, 2, 3]);
  });

  it('a missing anchor gives no range', () => {
    const { e, sel, stateRef, rowAt } = setup();
    sel().toggle(rowAt(0), 0, false);
    e.setHiddenRowIds([1]);
    stateRef.current = e.getState();
    const before = e.getState().selectedRowIds.size;
    sel().toggle(rowAt(2), 2, true);
    expect(e.getState().selectedRowIds.size).toBe(before + 1);
  });
});

describe('smart fill (#10)', () => {
  it('skips values that do not change, so no history step is recorded', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    live.push({ root, container });
    let api!: CobaltGridApi<Rec>;
    act(() =>
      root.render(
        <CobaltGrid<Rec>
          rows={data().map((r) => ({ ...r, n: 5 }))}
          columns={[{ key: 'n', title: 'N', dataType: 'number', width: 100, editable: true }]}
          getRowId={(d) => d.id}
          rowHeight={30}
          onGridReady={(a) => (api = a)}
        />
      )
    );
    const range = { start: { rowIndex: 0, colIndex: 0 }, end: { rowIndex: 0, colIndex: 0 } };
    const target = { start: { rowIndex: 1, colIndex: 0 }, end: { rowIndex: 3, colIndex: 0 } };
    await act(async () => {
      // The fill code is a lazy part: a first call loads it
      api.applySmartFill(range, range);
      await new Promise((r) => setTimeout(r, 200));
    });
    let result: { applied: number } | undefined;
    act(() => {
      result = api.applySmartFill(range, target);
    });
    expect(result?.applied).toBe(0);
    expect(api.engine.canUndo()).toBe(false);
  });

  it('reads and writes the live order when rows move before React renders', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    live.push({ root, container });
    const hook = { current: undefined as unknown as UseCobaltGridResult<Rec> };
    const rows = ['a', 'b', 'c', 'd'].map((id, i) => ({ id, n: i + 1, v: id.toUpperCase() })) as unknown as Rec[];
    const columns = [
      { key: 'n', title: 'N', dataType: 'number' as const },
      { key: 'v', title: 'V', editable: true },
    ];
    function Probe() {
      hook.current = useCobaltGrid<Rec>({ rows, columns, getRowId: (d) => (d as unknown as { id: string }).id });
      return null;
    }
    act(() => root.render(<Probe />));
    const one = { start: { rowIndex: 0, colIndex: 1 }, end: { rowIndex: 0, colIndex: 1 } };
    await act(async () => {
      hook.current.applySmartFill(one, one);
      await new Promise((r) => setTimeout(r, 200));
    });
    const rendered = hook.current;
    act(() => {
      // Both in one turn, through the rendered result: the sort has not been rendered when the fill runs
      rendered.engine.setSortModel([{ colKey: 'n', direction: 'desc' }]);
      rendered.applySmartFill(one, { start: { rowIndex: 1, colIndex: 1 }, end: { rowIndex: 1, colIndex: 1 } });
    });
    const v = (id: string) => (rendered.engine.getRowById(id)!.data as Record<string, unknown>).v;
    expect(v('c')).toBe('D');
    expect(v('b')).toBe('B');
  });
});
