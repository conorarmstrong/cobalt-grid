import { describe, it, expect, vi } from 'vitest';
import { GridEngine, type ColumnDef, type ServerBlockRequest } from '../index';

interface Rec {
  id: string;
  n: number;
}
const cols: ColumnDef<Rec>[] = [{ key: 'n', title: 'n' }];
const flush = () => new Promise<void>((r) => setTimeout(r, 0));

function make(extra: Record<string, unknown> = {}, total = 30) {
  const calls: ServerBlockRequest[] = [];
  const getRows = vi.fn(async (req: ServerBlockRequest) => {
    calls.push(req);
    return {
      rows: Array.from({ length: Math.max(0, Math.min(req.endRow, total) - req.startRow) }, (_, i) => ({ id: `r${req.startRow + i}`, n: req.startRow + i })),
      totalRows: total,
    };
  });
  const e = new GridEngine<Rec>({ rows: [], columns: cols, getRowId: (r) => r.id, defaultRowHeight: 20, serverSide: { blockSize: 10, getRows }, ...extra });
  return { e, calls };
}

describe('pinned rows in a server-side grid', () => {
  it('shows pinnedTopRows and pinnedBottomRows beside the server rows', async () => {
    const { e } = make({ pinnedTopRows: [{ id: 'top', n: -1 }], pinnedBottomRows: [{ id: 'bot', n: 999 }] });
    await flush();
    const s = e.getState();
    expect(s.pinnedTopRows.map((r) => r.id)).toEqual(['top']);
    expect(s.pinnedBottomRows.map((r) => r.id)).toEqual(['bot']);
    expect(s.visibleRows).toHaveLength(30);
    e.setPinnedTopRows([{ id: 'top2', n: -2 }]);
    expect(e.getState().pinnedTopRows.map((r) => r.id)).toEqual(['top2']);
  });

  it('pins a loaded row, keeps it when its block leaves the cache, and unpins it', async () => {
    const { e } = make({}, 100);
    await flush();
    expect(e.pinRows(['r3'], 'top')).toBe(1);
    expect(e.getState().pinnedTopRows.map((r) => r.id)).toEqual(['r3']);
    // The row keeps its place in the result
    expect(e.getState().visibleRows[3]?.id).toBe('r3');
    expect(e.pinRows(['r77'], 'bottom')).toBe(0);
    e.setSortModel([{ colKey: 'n', direction: 'desc' }]);
    await flush();
    expect(e.getState().pinnedTopRows.map((r) => r.id)).toEqual(['r3']);
    expect(e.pinRows(['r3'], null)).toBe(1);
    expect(e.getState().pinnedTopRows).toHaveLength(0);
  });
});

describe('detail rows in a server-side grid', () => {
  const md = { enabled: true, detailHeight: 100 };

  it('puts a detail row under an open master row and shifts the rows after it', async () => {
    const { e } = make({ masterDetail: md });
    await flush();
    e.toggleMasterRowExpanded('r2');
    const rows = e.getState().visibleRows;
    expect(rows).toHaveLength(31);
    expect(rows[2]?.id).toBe('r2');
    expect(rows[3]).toMatchObject({ kind: 'detail', masterRowId: 'r2', id: 'detail::r2' });
    expect(rows[4]?.id).toBe('r3');
    const v = e.getVirtualizer();
    expect(v.getRowHeight(3)).toBe(100);
    expect(v.getRowOffset(4)).toBe(3 * 20 + 100);
  });

  it('asks for the blocks of the result rows, not of positions shifted by detail rows', async () => {
    const { e, calls } = make({ masterDetail: md }, 100);
    await flush();
    e.toggleMasterRowExpanded('r2');
    e.toggleMasterRowExpanded('r5');
    calls.length = 0;
    // Position 12 shows result row 10, because two detail rows are above it
    e.ensureRowsLoaded(12, 13);
    await flush();
    expect(calls.map((c) => c.startRow)).toEqual([10]);
  });

  it('keeps the detail row while its master is out of the cache, and closes it', async () => {
    const { e } = make({ masterDetail: md });
    await flush();
    e.toggleMasterRowExpanded('r2');
    e.refreshServerSide();
    await flush();
    expect(e.getState().visibleRows[3]?.kind).toBe('detail');
    e.toggleMasterRowExpanded('r2');
    expect(e.getState().visibleRows).toHaveLength(30);
  });

  it('honours isRowMaster', async () => {
    const { e } = make({ masterDetail: { ...md, isRowMaster: (r: { data: Rec }) => r.data.n !== 2 } });
    await flush();
    e.toggleMasterRowExpanded('r2');
    expect(e.getState().visibleRows).toHaveLength(30);
  });
});
