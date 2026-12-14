import { describe, expect, it, vi } from 'vitest';
import { GridEngine } from '@cobalt-grid/core';
import { createRowDrag, type RowDragInput } from '@cobalt-grid/dom/row-extras';

type Rec = { id: number; name: string };

describe('the keyboard row move in the dom part', () => {
  it('works out where 200 000 selected rows end without stalling or throwing', () => {
    const N = 200_000;
    const rows: Rec[] = Array.from({ length: N }, (_, i) => ({ id: i + 1, name: `n${i + 1}` }));
    const engine = new GridEngine<Rec>({ columns: [{ key: 'name', title: 'Name' }], rows, getRowId: (d) => d.id });
    engine.setSelectedRowIds(rows.slice(0, N - 1).map((r) => r.id));
    engine.setActiveCell({ rowIndex: 0, colIndex: 0 });
    const input: RowDragInput<Rec> = {
      engine,
      stateRef: { get current() { return engine.getState(); } },
      gridId: 'g',
      // The last row is locked, so nothing moves and only the search for the row to swap with runs
      props: { rowDragMultiple: true, isRowLocked: (r) => r.id === N },
      dragRowId: { current: null },
      setDragOverRowId: () => undefined,
      setAnnouncement: () => undefined,
      t: (k) => k,
      focusRow: vi.fn(),
      commitEdits: () => ({ ok: true, mutations: [] }),
    };
    const drag = createRowDrag({ current: input }, () => undefined);
    const t0 = Date.now();
    expect(drag.moveByKey(1)).toBe(true);
    expect(Date.now() - t0).toBeLessThan(5000);
    expect(engine.getState().rawRows[0].id).toBe(1);
  }, 60_000);
});
