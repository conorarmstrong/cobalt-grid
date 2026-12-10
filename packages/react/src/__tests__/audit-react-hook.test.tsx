import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { GridRow } from '@cobalt-grid/core';
import { useCobaltGrid, type UseCobaltGridResult } from '../hooks/useCobaltGrid.js';

type Rec = Record<string, unknown>;

beforeAll(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

const cleanups: Array<() => void> = [];
afterEach(() => cleanups.splice(0).forEach((fn) => fn()));

function mount(): { current: UseCobaltGridResult<Rec> } {
  const result = { current: undefined as unknown as UseCobaltGridResult<Rec> };
  const rows: GridRow<Rec>[] = [
    { id: 1, data: { b: 2, c: 3, total: 6 }, formulas: { total: '=B1*C1' } },
    { id: 2, data: { b: 4, c: 5 }, formulas: { total: '=B2*C2' } },
  ];
  const columns = [
    { key: 'id', title: 'Id' },
    { key: 'b', title: 'B', dataType: 'number' as const, editable: true },
    { key: 'c', title: 'C', dataType: 'number' as const, editable: true },
    { key: 'total', title: 'Total', dataType: 'number' as const, editable: true },
  ];
  function Probe() {
    result.current = useCobaltGrid<Rec>({ rows, columns });
    return null;
  }
  const container = document.createElement('div');
  const root = createRoot(container);
  act(() => root.render(<Probe />));
  cleanups.push(() => act(() => root.unmount()));
  return result;
}

const shown = (r: { current: UseCobaltGridResult<Rec> }, row: number) => r.current.getEvaluatedValue(row, 3);

describe('formula cells and plain edits', () => {
  it('commitCellEdit replaces the formula', () => {
    const r = mount();
    expect(shown(r, 0)).toBe(6);
    act(() => r.current.commitCellEdit(1, 'total', 99));
    expect(shown(r, 0)).toBe(99);
  });

  it('undo restores the formula', () => {
    const r = mount();
    act(() => r.current.commitCellEdit(1, 'total', 99));
    act(() => r.current.undo());
    expect(r.current.getRawFormulaOrValue(0, 3)).toBe('=B1*C1');
    expect(shown(r, 0)).toBe(6);
  });

  it('pasteTSVAt replaces the formula', () => {
    const r = mount();
    act(() => r.current.pasteTSVAt(0, 3, '42'));
    expect(shown(r, 0)).toBe(42);
  });

  it('clearRanges clears a formula-only cell', () => {
    const r = mount();
    const cell = { rowIndex: 1, colIndex: 3 };
    act(() => r.current.clearRanges([{ start: cell, end: cell }]));
    expect(r.current.getRawFormulaOrValue(1, 3)).toBeNull();
  });

  it('applySmartFill replaces the formula', () => {
    const r = mount();
    act(() =>
      r.current.applySmartFill(
        { start: { rowIndex: 0, colIndex: 2 }, end: { rowIndex: 0, colIndex: 2 } },
        { start: { rowIndex: 0, colIndex: 3 }, end: { rowIndex: 0, colIndex: 3 } }
      )
    );
    expect(shown(r, 0)).toBe(3);
  });
});

describe('undo after a change from someone else', () => {
  it('drops the step, leaves their value and reports it on the cell', () => {
    const r = mount();
    act(() => r.current.commitCellEdit(1, 'b', 10));
    act(() => {
      r.current.engine.applyExternalUpdate(1, { b: 77 });
    });
    act(() => r.current.undo());
    expect((r.current.engine.getRowById(1)?.data as Rec).b).toBe(77);
    const rejection = r.current.engine.getState().pendingChanges.rejections['1::b'];
    expect(rejection?.code).toBe('undo_dropped');
    expect(r.current.canUndo).toBe(false);
    expect(r.current.canRedo).toBe(false);
  });

  it('still undoes a step nobody else touched', () => {
    const r = mount();
    act(() => r.current.commitCellEdit(1, 'b', 10));
    act(() => {
      r.current.engine.applyExternalUpdate(2, { b: 77 });
    });
    act(() => r.current.undo());
    expect((r.current.engine.getRowById(1)?.data as Rec).b).toBe(2);
  });

  it('keeps pushed changes out of the undo stack', () => {
    const r = mount();
    act(() => {
      r.current.engine.applyExternalUpdate(1, { b: 77 });
    });
    expect(r.current.canUndo).toBe(false);
  });
});
