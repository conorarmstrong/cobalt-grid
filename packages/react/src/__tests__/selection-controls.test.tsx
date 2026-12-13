import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { CobaltGrid, type CobaltGridApi, type CobaltGridProps } from '../components/CobaltGrid.js';
import { GridEngine, type GridRow } from '@cobalt-grid/core';
import { useCobaltGrid, type UseCobaltGridResult } from '../hooks/useCobaltGrid.js';
import { selectionSummary, useRowSelection, type RowSelection } from '../components/grid/rowSelection.js';

type Rec = Record<string, unknown>;

beforeAll(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

const live: Array<{ root: Root; container: HTMLDivElement }> = [];
afterEach(() => {
  vi.restoreAllMocks();
  for (const { root, container } of live.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
});

const ROWS: Rec[] = Array.from({ length: 8 }, (_, i) => ({
  id: i + 1,
  name: `Alpha ${i + 1}`,
  role: `Role ${i + 1}`,
  score: (i + 1) * 10,
}));

const COLUMNS = [
  { key: 'name', title: 'Name', width: 120, editable: true },
  { key: 'role', title: 'Role', width: 120, editable: true },
  { key: 'score', title: 'Score', width: 100, dataType: 'number' as const, editable: true },
];

function mount(extra: Partial<CobaltGridProps<Rec>> = {}) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  let api: CobaltGridApi<Rec> | null = null;
  const render = (nextExtra: Partial<CobaltGridProps<Rec>> = extra) => {
    act(() =>
      root.render(
        <CobaltGrid<Rec>
          rows={ROWS}
          columns={COLUMNS}
          getRowId={(d) => d.id as number}
          rowHeight={30}
          height={400}
          onGridReady={(a) => (api = a)}
          {...nextExtra}
        />
      )
    );
  };
  render(extra);
  live.push({ root, container });
  return { container, api: () => api as CobaltGridApi<Rec>, rerender: render };
}

const getCell = (c: HTMLElement, ri: number, ci: number) =>
  c.querySelector<HTMLElement>(`.cg-body [data-ri="${ri}"] [data-ci="${ci}"]`) as HTMLElement;

const getRowCheckbox = (c: HTMLElement, ri: number) =>
  c.querySelector<HTMLInputElement>(`.cg-body [data-ri="${ri}"] input.cg-checkbox`) as HTMLInputElement;

const getSelectAllCheckbox = (c: HTMLElement) =>
  c.querySelector<HTMLInputElement>('input[aria-label="Select all rows"]') as HTMLInputElement;

describe('enableCellTextSelection', () => {
  it('is disabled by default and drags across cells into a multi-cell range', () => {
    const m = mount();
    const rootEl = m.container.querySelector('.cg-root') as HTMLElement;
    expect(rootEl.classList.contains('cg-cell-text-selection')).toBe(false);

    const cell00 = getCell(m.container, 0, 0);
    const cell21 = getCell(m.container, 2, 1);
    act(() => {
      cell00.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }));
      cell21.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
      window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    });
    const range = m.api().engine.getState().selectionRanges[0];
    expect(range.start).toMatchObject({ rowIndex: 0, colIndex: 0 });
    expect(range.end).toMatchObject({ rowIndex: 2, colIndex: 1 });
  });

  it('adds cg-cell-text-selection class, does not preventDefault on cell mousedown, and does not hijack drag into multi-cell selection', () => {
    const m = mount({ enableCellTextSelection: true });
    const rootEl = m.container.querySelector('.cg-root') as HTMLElement;
    expect(rootEl.classList.contains('cg-cell-text-selection')).toBe(true);

    const cell00 = getCell(m.container, 0, 0);
    const cell21 = getCell(m.container, 2, 1);
    const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 });
    act(() => {
      cell00.dispatchEvent(down);
      cell21.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
      window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    });
    expect(down.defaultPrevented).toBe(false);
    // Focus stays on the viewport for keyboard navigation & Enter editing
    expect(document.activeElement).toBe(m.container.querySelector('.cg-viewport'));
    // Drag did NOT expand into a multi-cell range
    const range = m.api().engine.getState().selectionRanges[0];
    expect(range.start).toMatchObject({ rowIndex: 0, colIndex: 0 });
    expect(range.end).toMatchObject({ rowIndex: 0, colIndex: 0 });
  });

  it('preserves Shift-click range selection, double-click editing, and Enter editing when enabled', () => {
    const m = mount({ enableCellTextSelection: true });
    const cell00 = getCell(m.container, 0, 0);
    const cell21 = getCell(m.container, 2, 1);

    // Shift-click still extends range
    act(() => {
      cell00.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }));
      cell21.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0, shiftKey: true }));
    });
    expect(m.api().engine.getState().selectionRanges[0].end).toMatchObject({ rowIndex: 2, colIndex: 1 });

    // Double-click enters edit mode
    act(() => {
      cell00.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }));
    });
    expect(m.api().engine.getState().editingCell).toMatchObject({ rowIndex: 0, colIndex: 0 });

    // Cancel edit, then Enter enters edit mode
    act(() => m.api().engine.setEditingCell(null));
    const viewport = m.container.querySelector('.cg-viewport') as HTMLElement;
    act(() => {
      viewport.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    });
    expect(m.api().engine.getState().editingCell).toMatchObject({ rowIndex: 0, colIndex: 0 });
  });

  it('lets native browser copy handle highlighted cell text instead of overwriting clipboard', () => {
    const m = mount({ enableCellTextSelection: true });
    const cell00 = getCell(m.container, 0, 0);
    act(() => {
      cell00.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }));
    });

    // Simulate non-collapsed text selection inside cell00
    vi.spyOn(window, 'getSelection').mockReturnValue({
      isCollapsed: false,
      toString: () => 'Alpha',
      anchorNode: cell00.firstChild ?? cell00,
    } as unknown as Selection);

    const viewport = m.container.querySelector('.cg-viewport') as HTMLElement;
    const setData = vi.fn();
    const copyEv = new Event('copy', { bubbles: true, cancelable: true });
    Object.defineProperty(copyEv, 'clipboardData', { value: { setData } });
    act(() => {
      viewport.dispatchEvent(copyEv);
    });
    expect(copyEv.defaultPrevented).toBe(false);
    expect(setData).not.toHaveBeenCalled();

    // When selection is collapsed, grid copy handles it as usual
    vi.spyOn(window, 'getSelection').mockReturnValue({
      isCollapsed: true,
      toString: () => '',
      anchorNode: cell00.firstChild ?? cell00,
    } as unknown as Selection);

    const copyEv2 = new Event('copy', { bubbles: true, cancelable: true });
    Object.defineProperty(copyEv2, 'clipboardData', { value: { setData } });
    act(() => {
      viewport.dispatchEvent(copyEv2);
    });
    expect(copyEv2.defaultPrevented).toBe(true);
    expect(setData).toHaveBeenCalledWith('text/plain', 'Alpha 1');
  });
});

describe('maxSelectedRows in CobaltGrid', () => {
  it('enforces maxSelectedRows on row checkboxes, Shift-range selection, and select-all', () => {
    const m = mount({ enableRowSelection: true, maxSelectedRows: 2 });

    // Select first two rows via checkboxes
    act(() => getRowCheckbox(m.container, 0).click());
    act(() => getRowCheckbox(m.container, 1).click());
    act(() => getRowCheckbox(m.container, 2).click());
    expect([...m.api().engine.getState().selectedRowIds]).toEqual([1, 2]);

    // Deselect row 0, then select row 2
    act(() => getRowCheckbox(m.container, 0).click());
    act(() => getRowCheckbox(m.container, 2).click());
    expect([...m.api().engine.getState().selectedRowIds]).toEqual([2, 3]);

    // Select-all header checkbox shows checked when capped count is reached, and clicking clears all
    const selectAll = getSelectAllCheckbox(m.container);
    expect(selectAll.checked).toBe(true);
    act(() => selectAll.click());
    expect(m.api().engine.getState().selectedRowIds.size).toBe(0);

    // Clicking select-all again selects up to maxSelectedRows
    act(() => selectAll.click());
    expect([...m.api().engine.getState().selectedRowIds]).toEqual([1, 2]);
  });

  it('updates maxSelectedRows dynamically on rerender and trims existing selection', () => {
    const m = mount({ enableRowSelection: true, maxSelectedRows: 4 });
    act(() => m.api().engine.setSelectedRowIds([1, 2, 3, 4]));
    expect(m.api().engine.getState().selectedRowIds.size).toBe(4);

    m.rerender({ enableRowSelection: true, maxSelectedRows: 2 });
    expect([...m.api().engine.getState().selectedRowIds]).toEqual([1, 2]);
  });
});

describe('maxSelectedCells in CobaltGrid', () => {
  it('clamps drag and Shift-click cell range selection to maxSelectedCells', () => {
    const m = mount({ maxSelectedCells: 4 });
    const cell00 = getCell(m.container, 0, 0);
    const cell50 = getCell(m.container, 5, 0);

    act(() => {
      cell00.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }));
      cell50.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0, shiftKey: true }));
    });
    const range = m.api().engine.getState().selectionRanges[0];
    expect(range.start).toMatchObject({ rowIndex: 0, colIndex: 0 });
    expect(range.end).toMatchObject({ rowIndex: 3, colIndex: 0 });
  });

  it('updates maxSelectedCells dynamically on rerender and trims existing range', () => {
    const m = mount({ maxSelectedCells: 12 });
    act(() => m.api().engine.setSelectionRanges([{ start: { rowIndex: 0, colIndex: 0 }, end: { rowIndex: 3, colIndex: 2 } }]));
    expect(m.api().engine.getState().selectionRanges[0].end).toMatchObject({ rowIndex: 3, colIndex: 2 });

    m.rerender({ maxSelectedCells: 6 });
    expect(m.api().engine.getState().selectionRanges[0].end).toMatchObject({ rowIndex: 1, colIndex: 2 });
  });
});

describe('selection options, anchors and smart fill', () => {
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
});
