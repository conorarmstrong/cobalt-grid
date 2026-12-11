import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { validationCellKey, type ColumnDef, type GridRow } from '@cobalt-grid/core';
import { useCobaltGrid, type UseCobaltGridResult } from '../hooks/useCobaltGrid.js';

type Rec = Record<string, unknown>;

beforeAll(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

const cleanups: Array<() => void> = [];
afterEach(() => cleanups.splice(0).forEach((fn) => fn()));

function mount(withValidator = false): { current: UseCobaltGridResult<Rec> } {
  const result = { current: undefined as unknown as UseCobaltGridResult<Rec> };
  const rows: GridRow<Rec>[] = [
    { id: 1, data: { name: 'a', qty: 1, when: '2024-01-01', locked: 'x' } },
    { id: 2, data: { name: 'b', qty: 2, when: '2024-01-02', locked: 'y' } },
  ];
  const columns: ColumnDef<Rec>[] = [
    { key: 'name', title: 'Name', editable: true },
    {
      key: 'qty',
      title: 'Qty',
      dataType: 'number',
      editable: true,
      validators: withValidator ? [(v) => (typeof v === 'number' && v < 0 ? 'negative' : true)] : undefined,
    },
    { key: 'when', title: 'When', dataType: 'date', editable: true },
    { key: 'locked', title: 'Locked', editable: false },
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

const errors = (r: { current: UseCobaltGridResult<Rec> }) => r.current.engine.getState().validationErrors;

describe('paste result', () => {
  it('counts applied, skipped and unparsed cells', () => {
    const r = mount();
    let res: ReturnType<UseCobaltGridResult<Rec>['pasteTSVAt']> | undefined;
    // Row 0: name, qty (unreadable), when (unreadable), locked (not editable), one column past the end.
    // Row 1 is the last row, row 2 does not exist.
    act(() => {
      res = r.current.pasteTSVAt(0, 0, 'n\tabc\tsoon\tz\tq\nm\t5\t2024-03-05\tz\tq\nextra\t1');
    });
    expect(res).toEqual({ applied: 6, skipped: 6, unparsed: 2 });
  });

  it('flags and keeps unreadable text, then clears the warning when the value is valid', () => {
    const r = mount();
    act(() => {
      r.current.pasteTSVAt(0, 1, 'abc\tsoon');
    });
    const qty = errors(r)[validationCellKey(1, 'qty')];
    expect(qty).toMatchObject({ valid: false, severity: 'warning' });
    expect(qty.message).toMatch(/number/);
    expect(errors(r)[validationCellKey(1, 'when')].message).toMatch(/date/);
    expect(r.current.getRawFormulaOrValue(0, 1)).toBe('abc');
    act(() => r.current.commitCellEdit(1, 'qty', 7));
    expect(errors(r)[validationCellKey(1, 'qty')]).toBeUndefined();
    expect(errors(r)[validationCellKey(1, 'when')]).toBeDefined();
  });

  it('flags a typed edit and clears on undo', () => {
    const r = mount();
    act(() => r.current.commitCellEdit(2, 'qty', 'lots'));
    expect(errors(r)[validationCellKey(2, 'qty')]?.severity).toBe('warning');
    act(() => r.current.undo());
    expect(errors(r)[validationCellKey(2, 'qty')]).toBeUndefined();
  });

  it('works with validators: a validator error stands and the warning joins the others', () => {
    const r = mount(true);
    act(() => r.current.commitCellEdit(1, 'qty', -1));
    expect(errors(r)[validationCellKey(1, 'qty')]?.message).toBe('negative');
    act(() => r.current.commitCellEdit(2, 'qty', 'lots'));
    expect(errors(r)[validationCellKey(1, 'qty')]?.message).toBe('negative');
    expect(errors(r)[validationCellKey(2, 'qty')]?.severity).toBe('warning');
    act(() => r.current.commitCellEdit(2, 'qty', 3));
    expect(errors(r)[validationCellKey(2, 'qty')]).toBeUndefined();
    expect(errors(r)[validationCellKey(1, 'qty')]?.message).toBe('negative');
  });
});
