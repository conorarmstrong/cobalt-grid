import { describe, expect, it, vi } from 'vitest';
import type { ColumnDef, GridRow, GridState } from '@cobalt-grid/core';
import { commitToRange, type RangeEditHost } from '../components/grid/rangeEdit.js';
import type { UseCobaltGridResult } from '../hooks/useCobaltGrid.js';

type Rec = { id: number; v: number };

function setup(n: number, withCheck: boolean) {
  const rows = Array.from({ length: n }, (_, i) => ({ id: i, kind: 'data', data: { id: i, v: i } }) as unknown as GridRow<Rec>);
  const columns = [{ key: 'v', title: 'V', editable: true }] as unknown as ColumnDef<Rec>[];
  const state = {
    selectionRanges: [{ start: { rowIndex: 0, colIndex: 0 }, end: { rowIndex: n - 1, colIndex: 0 } }],
    serverSide: { enabled: false },
    visibleRows: rows,
    visibleColumns: columns,
    readOnly: false,
    treeData: { enabled: false },
  } as unknown as GridState<Rec>;
  const commitCellEdits = vi.fn(() => ({ ok: true, mutations: [{}], invalid: [], refused: 0 }));
  const shownValue = vi.fn((_r: GridRow<Rec>, _c: ColumnDef<Rec>, ri?: number, ci?: number) => (ri === undefined || ci === undefined ? -1 : rows[ri].data.v));
  const check = vi.fn((_c: unknown[], go: () => void) => go());
  const host = {
    state,
    hook: { commitCellEdits } as unknown as UseCobaltGridResult<Rec>,
    rowIndex: 0,
    colIndex: 0,
    parse: (_r, _c, v) => v,
    blocked: vi.fn(),
    done: vi.fn(),
    single: vi.fn(),
    shownValue,
    check: withCheck ? check : undefined,
  } as RangeEditHost<Rec>;
  return { host, shownValue, check, commitCellEdits };
}

describe('commitToRange cost', () => {
  it('reads no old values when there is no checkEdits', () => {
    const t = setup(1000, false);
    commitToRange(t.host, -5);
    expect(t.shownValue).not.toHaveBeenCalled();
    expect(t.commitCellEdits).toHaveBeenCalledTimes(1);
  });

  it('passes row and column indices to shownValue when checking', () => {
    const t = setup(50, true);
    commitToRange(t.host, -5);
    expect(t.shownValue).toHaveBeenCalledTimes(50);
    expect(t.shownValue.mock.calls.every(([, , ri, ci]) => ri !== undefined && ci === 0)).toBe(true);
    expect(t.check).toHaveBeenCalledTimes(1);
    expect((t.check.mock.calls[0][0] as unknown[]).length).toBe(50);
  });
});
